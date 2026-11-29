import crypto from 'node:crypto';
import env from '../../config/env.js';
import AppError from '../../utils/AppError.js';

const ALGORITHM = 'aes-256-gcm';
const MIN_SECRET_LENGTH = 16;

const V1_HKDF_SALT = 'kisanvision-llm-settings-salt-v1';
const V1_HKDF_INFO = 'kisanvision:custom-gemini-api-key:aes-256-gcm:v1';

const V2_HKDF_SALT = 'kisanvision-settings-explicit-salt-v2';
const V2_HKDF_INFO = 'kisanvision:custom-gemini-api-key:aes-256-gcm:v2';

const resolveExplicitEncryptionSecret = () => {
  const raw =
    process.env.SETTINGS_ENCRYPTION_KEY ||
    process.env.ENCRYPTION_KEY ||
    env.settingsEncryptionKey ||
    '';
  return String(raw).trim();
};

const resolveJwtBaseSecret = () => {
  const raw = process.env.JWT_SECRET || env.jwtSecret || '';
  return String(raw).trim();
};

const deriveKeyFromVersion = (version) => {
  if (version === 'v2') {
    const explicit = resolveExplicitEncryptionSecret();
    if (explicit.length < MIN_SECRET_LENGTH) {
      throw new AppError(
        'Stored v2 encrypted key requires SETTINGS_ENCRYPTION_KEY (minimum 16 characters).',
        503,
        'ENCRYPTION_NOT_CONFIGURED'
      );
    }
    if (/^[a-f0-9]{64}$/i.test(explicit)) {
      return Buffer.from(explicit, 'hex');
    }
    return Buffer.from(
      crypto.hkdfSync('sha256', explicit, V2_HKDF_SALT, V2_HKDF_INFO, 32)
    );
  }

  if (version === 'v1') {
    const jwtSecret = resolveJwtBaseSecret();
    if (jwtSecret.length < MIN_SECRET_LENGTH) {
      throw new AppError(
        'Cannot encrypt or decrypt personal API keys because JWT_SECRET is missing or too short (minimum 16 characters). Plaintext storage is never permitted.',
        503,
        'ENCRYPTION_NOT_CONFIGURED'
      );
    }
    return Buffer.from(
      crypto.hkdfSync('sha256', jwtSecret, V1_HKDF_SALT, V1_HKDF_INFO, 32)
    );
  }

  throw new AppError('Unsupported encryption payload version.', 500, 'DECRYPTION_FAILED');
};

const getActiveEncryptionSpec = () => {
  const explicit = resolveExplicitEncryptionSecret();
  if (explicit.length >= MIN_SECRET_LENGTH) {
    return {
      version: 'v2',
      source: 'SETTINGS_ENCRYPTION_KEY',
      method: 'HKDF-SHA256 + AES-256-GCM',
      key: deriveKeyFromVersion('v2'),
    };
  }

  const jwtSecret = resolveJwtBaseSecret();
  if (jwtSecret.length >= MIN_SECRET_LENGTH) {
    return {
      version: 'v1',
      source: 'JWT_SECRET_HKDF',
      method: 'HKDF-SHA256 + AES-256-GCM',
      key: deriveKeyFromVersion('v1'),
    };
  }

  throw new AppError(
    'Server encryption secret unavailable. Configure JWT_SECRET or SETTINGS_ENCRYPTION_KEY (minimum 16 characters). Plaintext storage is disabled.',
    503,
    'ENCRYPTION_NOT_CONFIGURED'
  );
};

/**
 * Checks whether server-side AES-256-GCM key derivation is available via SETTINGS_ENCRYPTION_KEY or JWT_SECRET.
 */
export const isKeyEncryptionConfigured = () => {
  const explicit = resolveExplicitEncryptionSecret();
  if (explicit.length >= MIN_SECRET_LENGTH) return true;
  const jwtSecret = resolveJwtBaseSecret();
  return jwtSecret.length >= MIN_SECRET_LENGTH;
};

/**
 * Returns non-sensitive encryption status details for settings diagnostics.
 */
export const getKeyEncryptionStatus = () => {
  const explicit = resolveExplicitEncryptionSecret();
  if (explicit.length >= MIN_SECRET_LENGTH) {
    return {
      configured: true,
      mode: 'SETTINGS_ENCRYPTION_KEY',
      method: 'AES-256-GCM (HKDF-SHA256 via SETTINGS_ENCRYPTION_KEY)',
      notice: null,
    };
  }

  const jwtSecret = resolveJwtBaseSecret();
  if (jwtSecret.length >= MIN_SECRET_LENGTH) {
    return {
      configured: true,
      mode: 'JWT_SECRET_HKDF',
      method: 'AES-256-GCM (HKDF-SHA256 derived)',
      notice: null,
    };
  }

  return {
    configured: false,
    mode: 'UNCONFIGURED',
    method: null,
    notice:
      'Server encryption secret (JWT_SECRET or SETTINGS_ENCRYPTION_KEY, >=16 chars) is required before saving personal API keys.',
  };
};

/**
 * Encrypts a user's personal Gemini API key using authenticated AES-256-GCM with versioned HKDF key derivation.
 */
export const encryptApiKey = (plaintextKey) => {
  if (typeof plaintextKey !== 'string' || !plaintextKey.trim()) {
    throw new AppError('API key cannot be empty.', 400, 'INVALID_API_KEY');
  }

  const { version, key } = getActiveEncryptionSpec();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([
    cipher.update(plaintextKey.trim(), 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return `${version}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
};

/**
 * Decrypts a versioned AES-256-GCM stored API key strictly in server memory.
 */
export const decryptApiKey = (storedCiphertext) => {
  if (typeof storedCiphertext !== 'string') {
    throw new AppError('Stored API key format is invalid.', 500, 'DECRYPTION_FAILED');
  }

  const parts = storedCiphertext.split(':');
  if (parts.length !== 4 || !['v1', 'v2'].includes(parts[0])) {
    throw new AppError('Stored API key payload is malformed.', 500, 'DECRYPTION_FAILED');
  }

  const [version, ivHex, authTagHex, cipherHex] = parts;
  const key = deriveKeyFromVersion(version);

  try {
    const decipher = crypto.createDecipheriv(
      ALGORITHM,
      key,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));

    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      'Unable to decrypt stored custom API key. Server encryption key may have changed; re-save your custom key or remove it.',
      500,
      'DECRYPTION_FAILED'
    );
  }
};

/**
 * Extracts only the final 4 characters for safe masked display.
 */
export const extractKeyLast4 = (plaintextKey) => {
  const cleaned = String(plaintextKey || '').trim();
  if (cleaned.length < 8) return null;
  return cleaned.slice(-4);
};

export const formatMaskedKey = (last4) => {
  if (!last4) return null;
  return `••••••••••••${last4}`;
};

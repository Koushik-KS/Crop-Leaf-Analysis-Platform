import mongoose from 'mongoose';
import {
  SUPPORTED_GEMINI_MODELS,
  SUPPORTED_LLM_PROVIDERS,
} from '../../config/constants.js';
import { isDatabaseConnected } from '../../config/database.js';
import env from '../../config/env.js';
import User from '../../models/User.js';
import AppError from '../../utils/AppError.js';
import {
  clearKeyCooldownForKey,
  getKeyHealthSnapshot,
  testGeminiConnection,
} from '../ai/geminiService.js';
import { verifyCloudinaryConnection } from '../cloudinary/cloudinaryService.js';
import {
  decryptApiKey,
  encryptApiKey,
  extractKeyLast4,
  formatMaskedKey,
  getKeyEncryptionStatus,
  isKeyEncryptionConfigured,
} from './keyCryptoService.js';

export const getSupportedGeminiModels = () => {
  const models = [...SUPPORTED_GEMINI_MODELS];
  const backendDefault = env.geminiModel || 'gemini-3.5-flash';
  if (!models.some((m) => m.id === backendDefault)) {
    models.unshift({
      id: backendDefault,
      label: backendDefault,
      description: 'Backend-configured Gemini default model',
    });
  }
  return models;
};

const resolveEffectiveModelForUser = (user) => {
  const supportedIds = getSupportedGeminiModels().map((m) => m.id);
  const selected = user?.llmSettings?.model;
  if (selected && supportedIds.includes(selected)) {
    return selected;
  }
  return env.geminiModel || 'gemini-3.5-flash';
};

const resolvePrimaryAndBackupForUser = (user) => {
  const primaryKey = typeof env.geminiApiKey === 'string' ? env.geminiApiKey.trim() : '';
  const encryptedCustomKey = user?.llmSettings?.customGeminiKeyEncrypted || null;

  let backupKey = '';
  let backupDecryptionError = null;
  if (encryptedCustomKey) {
    try {
      backupKey = decryptApiKey(encryptedCustomKey).trim();
    } catch (err) {
      backupDecryptionError = err;
    }
  }

  return {
    primaryKey,
    backupKey,
    backupDecryptionError,
    hasEncryptedBackup: Boolean(encryptedCustomKey),
  };
};

const selectActiveKeyFromPair = ({ primaryKey, backupKey }) => {
  const primaryHealth = getKeyHealthSnapshot(primaryKey);
  const backupHealth = getKeyHealthSnapshot(backupKey);

  if (primaryKey && (primaryHealth.eligible || !backupKey)) {
    return {
      activeKey: primaryKey,
      activeKeySource: 'PRIMARY_ENV',
      primaryHealth,
      backupHealth,
    };
  }

  if (backupKey) {
    return {
      activeKey: backupKey,
      activeKeySource: 'BACKUP_CUSTOM',
      primaryHealth,
      backupHealth,
    };
  }

  return {
    activeKey: '',
    activeKeySource: 'NONE',
    primaryHealth,
    backupHealth,
  };
};

const formatSafeUserLlmSettings = (user, keyMeta = null) => {
  const hasCustomKey = Boolean(user?.llmSettings?.customGeminiKeyLast4);
  const selectedModel = user?.llmSettings?.model || null;
  const effectiveModel = resolveEffectiveModelForUser(user);
  const selectionAdjusted = Boolean(selectedModel && selectedModel !== effectiveModel);
  const resolvedSource =
    keyMeta?.activeKeySource ||
    (env.geminiApiKey ? 'PRIMARY_ENV' : hasCustomKey ? 'BACKUP_CUSTOM' : 'NONE');

  return {
    provider: user?.llmSettings?.provider || 'google-gemini',
    selectedModel,
    effectiveModel,
    selectionAdjusted,
    activeKeySource: resolvedSource,
    hasCustomKey,
    hasBackupKey: hasCustomKey,
    maskedCustomKey: hasCustomKey
      ? formatMaskedKey(user.llmSettings.customGeminiKeyLast4)
      : null,
    customKeyLast4: hasCustomKey ? user.llmSettings.customGeminiKeyLast4 : null,
    customKeyUpdatedAt: user?.llmSettings?.customGeminiKeyUpdatedAt || null,
  };
};

/**
 * Resolves the Primary (.env) -> Backup (User Encrypted Custom) Gemini key pool and model
 * strictly for one authenticated user. Never mixes another user's encrypted backup key.
 */
export const resolveEffectiveGeminiConfigForUser = async (userId) => {
  const user = await User.findById(userId)
    .select('+llmSettings.customGeminiKeyEncrypted')
    .lean();

  if (!user) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
  }

  const effectiveModel = resolveEffectiveModelForUser(user);
  const fallbackModel = env.geminiFallbackModel || null;
  const { primaryKey, backupKey, backupDecryptionError } = resolvePrimaryAndBackupForUser(user);

  // If no primary backend key exists and the user's only saved key failed decryption, surface clear error
  if (!primaryKey && backupDecryptionError) {
    throw backupDecryptionError;
  }

  const keyPool = [];
  if (primaryKey) {
    keyPool.push({
      apiKey: primaryKey,
      keySource: 'PRIMARY_ENV',
      role: 'primary',
    });
  }
  if (backupKey) {
    keyPool.push({
      apiKey: backupKey,
      keySource: 'BACKUP_CUSTOM',
      role: 'backup',
    });
  }

  const { activeKey, activeKeySource } = selectActiveKeyFromPair({ primaryKey, backupKey });

  return {
    apiKey: activeKey,
    primaryKey,
    backupKey,
    keyPool,
    model: effectiveModel,
    fallbackModel,
    keySource: activeKeySource,
    backupDecryptionWarning: backupDecryptionError ? backupDecryptionError.message : null,
  };
};

/**
 * Builds complete live system status, MongoDB state, Primary/Backup Gemini key health,
 * and safe user LLM settings (never exposing secret keys).
 */
export const getSystemAndUserSettings = async (
  userId,
  { refreshCloudinary = false } = {}
) => {
  const user = await User.findById(userId)
    .select('+llmSettings.customGeminiKeyEncrypted')
    .lean();
  if (!user) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
  }

  const dbConnected = isDatabaseConnected();
  const encryptionStatus = getKeyEncryptionStatus();
  const cloudinaryStatus = await verifyCloudinaryConnection({
    forceRefresh: refreshCloudinary,
  });

  const {
    primaryKey,
    backupKey,
    backupDecryptionError,
    hasEncryptedBackup,
  } = resolvePrimaryAndBackupForUser(user);

  const selection = selectActiveKeyFromPair({ primaryKey, backupKey });
  const primaryHealth = selection.primaryHealth;
  const backupHealth = backupDecryptionError
    ? {
        status: 'DECRYPTION_FAILED',
        eligible: false,
        cooldownRemainingMs: 0,
        lastErrorCode: 'DECRYPTION_FAILED',
        lastErrorCategory: 'DECRYPTION_FAILED',
        lastCheckedAt: null,
        message: backupDecryptionError.message,
      }
    : selection.backupHealth;

  return {
    infrastructure: {
      apiStatus: 'ONLINE',
      environment: env.nodeEnv,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    },
    database: {
      configured: Boolean(env.mongodbUri),
      connected: dbConnected,
      status: dbConnected
        ? 'CONNECTED'
        : env.mongodbUri
          ? 'DISCONNECTED'
          : 'UNAVAILABLE',
      host: dbConnected ? mongoose.connection.host : null,
    },
    cloudinary: cloudinaryStatus,
    gemini: {
      provider: 'google-gemini',
      providerLabel: 'Google Gemini',
      backendKeyConfigured: Boolean(env.geminiApiKey),
      backendDefaultModel: env.geminiModel || 'gemini-3.5-flash',
      fallbackModel: env.geminiFallbackModel || null,
      fallbackConfigured: Boolean(
        env.geminiFallbackModel &&
          getSupportedGeminiModels().some((m) => m.id === env.geminiFallbackModel)
      ),
      activeKeySource: selection.activeKeySource,
      primaryKeyStatus: {
        configured: Boolean(primaryKey),
        keySource: 'PRIMARY_ENV',
        label: 'Primary Key (.env)',
        ...primaryHealth,
      },
      backupKeyStatus: {
        configured: Boolean(user?.llmSettings?.customGeminiKeyLast4 || hasEncryptedBackup),
        keySource: 'BACKUP_CUSTOM',
        label: 'Backup Key (Encrypted MongoDB)',
        maskedKey: user?.llmSettings?.customGeminiKeyLast4
          ? formatMaskedKey(user.llmSettings.customGeminiKeyLast4)
          : null,
        ...backupHealth,
      },
      supportedProviders: SUPPORTED_LLM_PROVIDERS,
      supportedModels: getSupportedGeminiModels(),
      fallbackChain: env.geminiFallbackModel ? [env.geminiFallbackModel] : [],
      encryptionConfigured: encryptionStatus.configured,
      encryptionMode: encryptionStatus.mode,
      encryptionMethod: encryptionStatus.method,
      encryptionRequirementNotice: encryptionStatus.notice,
    },
    userSettings: formatSafeUserLlmSettings(user, selection),
  };
};

/**
 * Validates and saves user LLM provider, model selection, and optionally an encrypted custom Gemini API key.
 */
export const updateUserLlmSettings = async (userId, payload = {}) => {
  const { provider, model, customGeminiKey } = payload;

  const updates = {};

  if (provider !== undefined) {
    const validProviders = SUPPORTED_LLM_PROVIDERS.map((p) => p.id);
    if (!validProviders.includes(provider)) {
      throw new AppError(
        `Unsupported LLM provider "${provider}". Only Google Gemini is currently supported.`,
        400,
        'UNSUPPORTED_PROVIDER'
      );
    }
    updates['llmSettings.provider'] = provider;
  }

  if (model !== undefined) {
    if (model === null || model === '') {
      updates['llmSettings.model'] = null;
    } else {
      const supportedModelIds = getSupportedGeminiModels().map((m) => m.id);
      if (!supportedModelIds.includes(model)) {
        throw new AppError(
          `Unsupported Gemini model "${model}". Select one of the verified supported models.`,
          400,
          'UNSUPPORTED_MODEL'
        );
      }
      updates['llmSettings.model'] = model;
    }
  }

  if (customGeminiKey !== undefined && customGeminiKey !== null && String(customGeminiKey).trim() !== '') {
    if (typeof customGeminiKey !== 'string') {
      throw new AppError('Custom API key must be a text string.', 400, 'INVALID_API_KEY');
    }

    const trimmedKey = customGeminiKey.trim();
    if (trimmedKey.length < 16 || /\s/.test(trimmedKey)) {
      throw new AppError(
        'Invalid Gemini API key format. API keys must be at least 16 characters without spaces.',
        400,
        'INVALID_API_KEY'
      );
    }

    if (!isKeyEncryptionConfigured()) {
      throw new AppError(
        'Cannot save custom API key because no valid server encryption secret (JWT_SECRET or SETTINGS_ENCRYPTION_KEY) is configured. Plaintext storage is never permitted.',
        503,
        'ENCRYPTION_NOT_CONFIGURED'
      );
    }

    const encrypted = encryptApiKey(trimmedKey);
    const last4 = extractKeyLast4(trimmedKey);
    clearKeyCooldownForKey(trimmedKey);

    updates['llmSettings.customGeminiKeyEncrypted'] = encrypted;
    updates['llmSettings.customGeminiKeyLast4'] = last4;
    updates['llmSettings.customGeminiKeyUpdatedAt'] = new Date();
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError(
      'Provide provider, model, or customGeminiKey to update settings.',
      400,
      'INVALID_SETTINGS_UPDATE'
    );
  }

  const updatedUser = await User.findByIdAndUpdate(
    userId,
    { $set: updates },
    { new: true, runValidators: true }
  ).lean();

  if (!updatedUser) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
  }

  return getSystemAndUserSettings(userId);
};

/**
 * Tests either a newly supplied API key (without saving), the user's saved encrypted key,
 * or the backend default key against the real Gemini API.
 */
export const testActiveGeminiKey = async (userId, { apiKey, model, keyTarget = 'auto' } = {}) => {
  const user = await User.findById(userId)
    .select('+llmSettings.customGeminiKeyEncrypted')
    .lean();

  if (!user) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
  }

  let effectiveModel = resolveEffectiveModelForUser(user);
  if (model !== undefined && model !== null && String(model).trim() !== '') {
    const supportedModelIds = getSupportedGeminiModels().map((m) => m.id);
    if (!supportedModelIds.includes(model)) {
      throw new AppError(
        `Unsupported Gemini model "${model}". Select one of the verified supported models.`,
        400,
        'UNSUPPORTED_MODEL'
      );
    }
    effectiveModel = model;
  }

  const {
    primaryKey,
    backupKey,
    backupDecryptionError,
    hasEncryptedBackup,
  } = resolvePrimaryAndBackupForUser(user);

  let keyToTest = '';
  let testedSource = 'PRIMARY_ENV';

  if (typeof apiKey === 'string' && apiKey.trim().length > 0) {
    const trimmed = apiKey.trim();
    if (trimmed.length < 16 || /\s/.test(trimmed)) {
      throw new AppError(
        'Invalid Gemini API key format. API keys must be at least 16 characters without spaces.',
        400,
        'INVALID_API_KEY'
      );
    }
    keyToTest = trimmed;
    testedSource = 'ENTERED_KEY';
  } else if (keyTarget === 'primary') {
    keyToTest = primaryKey;
    testedSource = 'PRIMARY_ENV';
  } else if (keyTarget === 'backup') {
    if (backupDecryptionError) throw backupDecryptionError;
    if (!hasEncryptedBackup || !backupKey) {
      throw new AppError(
        'No backup Gemini API key is saved for this account.',
        400,
        'BACKUP_KEY_NOT_CONFIGURED'
      );
    }
    keyToTest = backupKey;
    testedSource = 'BACKUP_CUSTOM';
  } else {
    // 'auto' — test whichever key is currently active in Primary -> Backup priority
    const selected = selectActiveKeyFromPair({ primaryKey, backupKey });
    if (selected.activeKeySource === 'BACKUP_CUSTOM') {
      if (backupDecryptionError) throw backupDecryptionError;
      keyToTest = backupKey;
      testedSource = 'BACKUP_CUSTOM';
    } else if (primaryKey) {
      keyToTest = primaryKey;
      testedSource = 'PRIMARY_ENV';
    } else if (backupDecryptionError) {
      throw backupDecryptionError;
    } else if (backupKey) {
      keyToTest = backupKey;
      testedSource = 'BACKUP_CUSTOM';
    } else {
      keyToTest = '';
      testedSource = 'PRIMARY_ENV';
    }
  }

  const result = await testGeminiConnection({
    apiKey: keyToTest,
    model: effectiveModel,
    keySource: testedSource,
  });

  const labelMap = {
    ENTERED_KEY: 'Entered Backup Key (Not Saved Yet)',
    BACKUP_CUSTOM: 'Saved Backup Key (Personal)',
    PRIMARY_ENV: 'Primary Key (.env)',
  };

  return {
    tested: true,
    connected: result.connected,
    generationVerified: Boolean(result.generationVerified),
    structuredJsonVerified: Boolean(result.structuredJsonVerified),
    visionVerified: Boolean(result.visionVerified),
    keySource: testedSource,
    testedSource,
    testedSourceLabel: labelMap[testedSource] || 'Primary Key (.env)',
    testedModel: result.testedModel || result.model,
    modelTested: result.model,
    latencyMs: result.latencyMs,
    errorCode: null,
    errorCategory: null,
    message: result.message || 'Gemini generation verified successfully.',
    savedKeyUsed: testedSource === 'BACKUP_CUSTOM',
    testedAt: new Date().toISOString(),
  };
};

/**
 * Permanently clears the authenticated user's custom Gemini key and reverts to backend default.
 */
export const removeUserCustomGeminiKey = async (userId) => {
  const updatedUser = await User.findByIdAndUpdate(
    userId,
    {
      $set: {
        'llmSettings.customGeminiKeyEncrypted': null,
        'llmSettings.customGeminiKeyLast4': null,
        'llmSettings.customGeminiKeyUpdatedAt': null,
      },
    },
    { new: true }
  ).lean();

  if (!updatedUser) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
  }

  return getSystemAndUserSettings(userId);
};

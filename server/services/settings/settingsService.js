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
  buildOrderedModelsForKey,
  clearKeyCooldownForKey,
  discoverEligibleModelsForKey,
  getBaselineModelCatalog,
  getKeyDiscoverySnapshot,
  getKeyHealthSnapshot,
  getLastRuntimeTelemetry,
  isCompatibleGeminiModel,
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

const formatModelLabel = (modelId) => {
  const known = SUPPORTED_GEMINI_MODELS.find((m) => m.id === modelId);
  if (known) return known;
  const readable = String(modelId || '')
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ');
  return {
    id: modelId,
    label: readable,
    description: 'Discovered generateContent-compatible Gemini model',
  };
};

export const getSupportedGeminiModels = (extraModelIds = []) => {
  const mergedIds = Array.from(
    new Set([
      ...getBaselineModelCatalog(),
      ...(Array.isArray(extraModelIds) ? extraModelIds : []),
    ])
  ).filter((id) => isCompatibleGeminiModel(id));

  return mergedIds.map(formatModelLabel);
};

const isAutoModelSelectionEnabled = (user) =>
  user?.llmSettings?.autoModelSelection !== false;

const resolveEffectivePreferredModelForUser = (user) => {
  const selected = user?.llmSettings?.model;
  if (selected && isCompatibleGeminiModel(selected)) {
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
  const autoModelSelection = isAutoModelSelectionEnabled(user);
  const selectedModel = user?.llmSettings?.model || null;
  const effectiveModel = resolveEffectivePreferredModelForUser(user);
  const selectionAdjusted = Boolean(selectedModel && selectedModel !== effectiveModel);
  const resolvedSource =
    keyMeta?.activeKeySource ||
    (env.geminiApiKey ? 'PRIMARY_ENV' : hasCustomKey ? 'BACKUP_CUSTOM' : 'NONE');

  return {
    provider: user?.llmSettings?.provider || 'google-gemini',
    autoModelSelection,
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
 * Resolves Primary (.env) -> Backup (Encrypted User Key) dual key pool, auto/manual model settings,
 * and authenticated user scoping for every AI workflow.
 */
export const resolveEffectiveGeminiConfigForUser = async (userId) => {
  const user = await User.findById(userId)
    .select('+llmSettings.customGeminiKeyEncrypted')
    .lean();

  if (!user) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
  }

  const autoModelSelection = isAutoModelSelectionEnabled(user);
  const preferredBackupModel = user?.llmSettings?.model || null;
  const effectiveModel = resolveEffectivePreferredModelForUser(user);
  const primaryPreferredModel = env.geminiModel || 'gemini-3.5-flash';
  const fallbackModel = env.geminiFallbackModel || 'gemini-3.5-flash-lite';
  const { primaryKey, backupKey, backupDecryptionError } = resolvePrimaryAndBackupForUser(user);

  if (!primaryKey && backupDecryptionError) {
    throw backupDecryptionError;
  }

  const keyPool = [];
  if (primaryKey) {
    keyPool.push({
      apiKey: primaryKey,
      keySource: 'PRIMARY_ENV',
      role: 'primary',
      preferredModel: primaryPreferredModel,
      autoModelSelection: true,
    });
  }
  if (backupKey) {
    keyPool.push({
      apiKey: backupKey,
      keySource: 'BACKUP_CUSTOM',
      role: 'backup',
      preferredModel: preferredBackupModel || primaryPreferredModel,
      autoModelSelection,
    });
  }

  const { activeKey, activeKeySource } = selectActiveKeyFromPair({ primaryKey, backupKey });

  return {
    userId: user._id.toString(),
    apiKey: activeKey,
    primaryKey,
    backupKey,
    keyPool,
    model: effectiveModel,
    fallbackModel,
    autoModelSelection,
    keySource: activeKeySource,
    backupDecryptionWarning: backupDecryptionError ? backupDecryptionError.message : null,
  };
};

/**
 * Builds complete live system status, MongoDB state, Primary/Backup key discovery & health,
 * latest runtime telemetry, and safe user LLM settings without exposing API keys.
 */
export const getSystemAndUserSettings = async (
  userId,
  { refreshCloudinary = false, refreshDiscovery = false } = {}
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

  // Trigger non-blocking cached/fast discovery on refresh or initial cache miss (max 4s, never fails settings load)
  await Promise.all([
    primaryKey
      ? discoverEligibleModelsForKey({
          apiKey: primaryKey,
          keySource: 'PRIMARY_ENV',
          forceRefresh: refreshDiscovery || refreshCloudinary,
          timeoutMs: 4000,
        }).catch(() => null)
      : Promise.resolve(),
    backupKey
      ? discoverEligibleModelsForKey({
          apiKey: backupKey,
          keySource: 'BACKUP_CUSTOM',
          forceRefresh: refreshDiscovery || refreshCloudinary,
          timeoutMs: 4000,
        }).catch(() => null)
      : Promise.resolve(),
  ]);

  const primaryDiscovery = getKeyDiscoverySnapshot(primaryKey);
  const backupDiscovery = getKeyDiscoverySnapshot(backupKey);
  const selection = selectActiveKeyFromPair({ primaryKey, backupKey });

  const autoModelSelection = isAutoModelSelectionEnabled(user);
  const primaryPreferred = env.geminiModel || 'gemini-3.5-flash';
  const backupPreferred = user?.llmSettings?.model || null;

  const primaryOrdered = primaryKey
    ? buildOrderedModelsForKey({
        apiKey: primaryKey,
        discoveredModels: primaryDiscovery.models,
        preferredModel: primaryPreferred,
        fallbackModel: env.geminiFallbackModel,
        autoModelSelection: true,
      })
    : [];

  const backupOrdered = backupKey
    ? buildOrderedModelsForKey({
        apiKey: backupKey,
        discoveredModels: backupDiscovery.models,
        preferredModel: backupPreferred || primaryPreferred,
        fallbackModel: env.geminiFallbackModel,
        autoModelSelection,
      })
    : [];

  const primaryHealth = selection.primaryHealth;
  const backupHealth = backupDecryptionError
    ? {
        status: 'DECRYPTION_FAILED',
        eligible: false,
        cooldownRemainingMs: 0,
        lastErrorCode: 'DECRYPTION_FAILED',
        lastErrorCategory: 'DECRYPTION_FAILED',
        lastCheckedAt: null,
        lastModel: null,
        message: backupDecryptionError.message,
      }
    : selection.backupHealth;

  const discoveredUnion = Array.from(
    new Set([...primaryDiscovery.models, ...backupDiscovery.models])
  );
  const lastRuntime = getLastRuntimeTelemetry(user._id.toString());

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
      backendDefaultModel: primaryPreferred,
      fallbackModel: env.geminiFallbackModel || null,
      fallbackConfigured: Boolean(env.geminiFallbackModel),
      activeKeySource: selection.activeKeySource,
      autoModelSelection,
      timeouts: {
        attemptTimeoutMs: env.geminiAttemptTimeoutMs,
        stageTimeoutMs: env.geminiTimeoutMs,
        batchTimeoutMs: env.geminiBatchTimeoutMs,
      },
      primaryKeyStatus: {
        configured: Boolean(primaryKey),
        keySource: 'PRIMARY_ENV',
        label: 'Primary API (.env)',
        preferredModel: primaryPreferred,
        autoModelSelection: true,
        eligibleModelCount: primaryDiscovery.eligibleModelCount,
        eligibleModels: primaryDiscovery.eligibleModels,
        discoverySource: primaryDiscovery.source,
        activeModel: primaryOrdered[0] || primaryPreferred,
        ...primaryHealth,
      },
      backupKeyStatus: {
        configured: Boolean(user?.llmSettings?.customGeminiKeyLast4 || hasEncryptedBackup),
        keySource: 'BACKUP_CUSTOM',
        label: 'Backup API (Settings)',
        maskedKey: user?.llmSettings?.customGeminiKeyLast4
          ? formatMaskedKey(user.llmSettings.customGeminiKeyLast4)
          : null,
        preferredModel: backupPreferred,
        autoModelSelection,
        eligibleModelCount: backupDiscovery.eligibleModelCount,
        eligibleModels: backupDiscovery.eligibleModels,
        discoverySource: backupDiscovery.source,
        activeModel: backupOrdered[0] || backupPreferred || primaryPreferred,
        ...backupHealth,
      },
      runtime: lastRuntime
        ? {
            activeKeySource: lastRuntime.keySource,
            requestedModel: lastRuntime.requestedModel || null,
            lastModelUsed: lastRuntime.modelUsed || null,
            fallbackUsed: Boolean(lastRuntime.fallbackUsed || lastRuntime.switchedFromPrimary),
            switchedFromPrimary: Boolean(lastRuntime.switchedFromPrimary),
            switchReason: lastRuntime.switchReason || lastRuntime.primaryFailureReason || null,
            errorCode: lastRuntime.errorCode || null,
            errorMessage: lastRuntime.errorMessage || null,
            attempts: lastRuntime.attempts || null,
            updatedAt: lastRuntime.updatedAt || null,
          }
        : {
            activeKeySource: selection.activeKeySource,
            requestedModel: resolveEffectivePreferredModelForUser(user),
            lastModelUsed: null,
            fallbackUsed: false,
            switchedFromPrimary: false,
            switchReason: null,
            errorCode: null,
            errorMessage: null,
            attempts: null,
            updatedAt: null,
          },
      supportedProviders: SUPPORTED_LLM_PROVIDERS,
      supportedModels: getSupportedGeminiModels(discoveredUnion),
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
 * Validates and saves user LLM provider, autoModelSelection, optional preferred model,
 * and/or encrypted backup Gemini API key.
 */
export const updateUserLlmSettings = async (userId, payload = {}) => {
  const { provider, model, autoModelSelection, customGeminiKey } = payload;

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

  if (autoModelSelection !== undefined) {
    if (typeof autoModelSelection !== 'boolean') {
      throw new AppError(
        'autoModelSelection must be a boolean.',
        400,
        'INVALID_SETTINGS_UPDATE'
      );
    }
    updates['llmSettings.autoModelSelection'] = autoModelSelection;
  }

  if (model !== undefined) {
    if (model === null || model === '' || model === 'auto') {
      updates['llmSettings.model'] = null;
    } else {
      if (typeof model !== 'string' || !isCompatibleGeminiModel(model)) {
        throw new AppError(
          `Unsupported or incompatible Gemini model "${model}".`,
          400,
          'UNSUPPORTED_MODEL'
        );
      }
      updates['llmSettings.model'] = model.trim().replace(/^models\//i, '');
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
        'Cannot save backup API key because no valid server encryption secret (JWT_SECRET or SETTINGS_ENCRYPTION_KEY) is configured. Plaintext storage is never permitted.',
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
      'Provide provider, autoModelSelection, model, or customGeminiKey to update settings.',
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

  return getSystemAndUserSettings(userId, { refreshDiscovery: true });
};

/**
 * Tests either a newly supplied API key (without saving), the Primary (.env) key,
 * or the user's saved encrypted Backup key against the real Gemini API.
 * Never falls back silently to the other key on failure.
 */
export const testActiveGeminiKey = async (userId, { apiKey, model, keyTarget = 'auto' } = {}) => {
  const user = await User.findById(userId)
    .select('+llmSettings.customGeminiKeyEncrypted')
    .lean();

  if (!user) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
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

  let effectiveModel = null;
  if (model !== undefined && model !== null && String(model).trim() !== '' && model !== 'auto') {
    if (!isCompatibleGeminiModel(model)) {
      throw new AppError(
        `Unsupported or incompatible Gemini model "${model}".`,
        400,
        'UNSUPPORTED_MODEL'
      );
    }
    effectiveModel = model.trim().replace(/^models\//i, '');
  } else {
    // Auto mode: pick the healthiest eligible discovered model for this exact key
    const discovery = await discoverEligibleModelsForKey({
      apiKey: keyToTest,
      keySource: testedSource,
      timeoutMs: 4000,
    }).catch(() => ({ models: getBaselineModelCatalog() }));

    const ordered = buildOrderedModelsForKey({
      apiKey: keyToTest,
      discoveredModels: discovery.models,
      preferredModel: resolveEffectivePreferredModelForUser(user),
      fallbackModel: env.geminiFallbackModel,
      autoModelSelection: isAutoModelSelectionEnabled(user),
    });
    effectiveModel = ordered[0] || resolveEffectivePreferredModelForUser(user);
  }

  const result = await testGeminiConnection({
    apiKey: keyToTest,
    model: effectiveModel,
    keySource: testedSource,
  });

  const labelMap = {
    ENTERED_KEY: 'Entered Backup Key (Not Saved Yet)',
    BACKUP_CUSTOM: 'Saved Backup Key (Settings)',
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
 * Permanently clears the authenticated user's encrypted backup Gemini key.
 */
export const removeUserCustomGeminiKey = async (userId) => {
  const existing = await User.findById(userId)
    .select('+llmSettings.customGeminiKeyEncrypted')
    .lean();

  if (!existing) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
  }

  if (existing?.llmSettings?.customGeminiKeyEncrypted) {
    try {
      clearKeyCooldownForKey(decryptApiKey(existing.llmSettings.customGeminiKeyEncrypted));
    } catch {
      // Safe to clear record even if ciphertext can no longer decrypt
    }
  }

  await User.findByIdAndUpdate(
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

  return getSystemAndUserSettings(userId);
};

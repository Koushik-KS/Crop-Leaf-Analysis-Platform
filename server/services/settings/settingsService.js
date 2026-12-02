import mongoose from 'mongoose';
import {
  SUPPORTED_GEMINI_MODELS,
  SUPPORTED_LLM_PROVIDERS,
} from '../../config/constants.js';
import { isDatabaseConnected } from '../../config/database.js';
import env from '../../config/env.js';
import User from '../../models/User.js';
import AppError from '../../utils/AppError.js';
import { testGeminiConnection } from '../ai/geminiService.js';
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

const formatSafeUserLlmSettings = (user) => {
  const hasCustomKey = Boolean(user?.llmSettings?.customGeminiKeyLast4);
  const selectedModel = user?.llmSettings?.model || null;
  const effectiveModel = resolveEffectiveModelForUser(user);
  const selectionAdjusted = Boolean(selectedModel && selectedModel !== effectiveModel);

  return {
    provider: user?.llmSettings?.provider || 'google-gemini',
    selectedModel,
    effectiveModel,
    selectionAdjusted,
    activeKeySource: hasCustomKey ? 'USER_CUSTOM' : 'SERVER_DEFAULT',
    hasCustomKey,
    maskedCustomKey: hasCustomKey
      ? formatMaskedKey(user.llmSettings.customGeminiKeyLast4)
      : null,
    customKeyLast4: hasCustomKey ? user.llmSettings.customGeminiKeyLast4 : null,
    customKeyUpdatedAt: user?.llmSettings?.customGeminiKeyUpdatedAt || null,
  };
};

/**
 * Resolves the effective Gemini API key and model strictly for one authenticated user.
 * Custom key takes priority when saved; otherwise falls back to backend default key.
 */
export const resolveEffectiveGeminiConfigForUser = async (userId) => {
  const user = await User.findById(userId)
    .select('+llmSettings.customGeminiKeyEncrypted')
    .lean();

  if (!user) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
  }

  const effectiveModel = resolveEffectiveModelForUser(user);
  const encryptedCustomKey = user?.llmSettings?.customGeminiKeyEncrypted;
  const fallbackModel = env.geminiFallbackModel || null;

  if (encryptedCustomKey) {
    const decryptedKey = decryptApiKey(encryptedCustomKey);
    return {
      apiKey: decryptedKey,
      model: effectiveModel,
      fallbackModel,
      keySource: 'USER_CUSTOM',
    };
  }

  return {
    apiKey: env.geminiApiKey || '',
    model: effectiveModel,
    fallbackModel,
    keySource: 'SERVER_DEFAULT',
  };
};

/**
 * Builds complete live system status, MongoDB state, Gemini readiness, and safe user LLM settings.
 */
export const getSystemAndUserSettings = async (
  userId,
  { refreshCloudinary = false } = {}
) => {
  const user = await User.findById(userId).lean();
  if (!user) {
    throw new AppError('Authenticated user not found.', 404, 'USER_NOT_FOUND');
  }

  const dbConnected = isDatabaseConnected();
  const encryptionStatus = getKeyEncryptionStatus();
  const cloudinaryStatus = await verifyCloudinaryConnection({
    forceRefresh: refreshCloudinary,
  });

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
      supportedProviders: SUPPORTED_LLM_PROVIDERS,
      supportedModels: getSupportedGeminiModels(),
      fallbackChain: env.geminiFallbackModel ? [env.geminiFallbackModel] : [],
      encryptionConfigured: encryptionStatus.configured,
      encryptionMode: encryptionStatus.mode,
      encryptionMethod: encryptionStatus.method,
      encryptionRequirementNotice: encryptionStatus.notice,
    },
    userSettings: formatSafeUserLlmSettings(user),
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
export const testActiveGeminiKey = async (userId, { apiKey, model } = {}) => {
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

  let keyToTest = '';
  let testedSource = 'SERVER_DEFAULT';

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
  } else if (user?.llmSettings?.customGeminiKeyEncrypted) {
    keyToTest = decryptApiKey(user.llmSettings.customGeminiKeyEncrypted);
    testedSource = 'USER_CUSTOM';
  } else {
    keyToTest = env.geminiApiKey || '';
    testedSource = 'SERVER_DEFAULT';
  }

  const result = await testGeminiConnection({
    apiKey: keyToTest,
    model: effectiveModel,
    keySource: testedSource,
  });

  return {
    tested: true,
    connected: result.connected,
    generationVerified: Boolean(result.generationVerified),
    structuredJsonVerified: Boolean(result.structuredJsonVerified),
    visionVerified: Boolean(result.visionVerified),
    keySource: testedSource,
    testedSource,
    testedSourceLabel:
      testedSource === 'ENTERED_KEY'
        ? 'Entered Key (Not Saved Yet)'
        : testedSource === 'USER_CUSTOM'
          ? 'Saved Personal Custom Key'
          : 'Backend Default Key',
    testedModel: result.testedModel || result.model,
    modelTested: result.model,
    latencyMs: result.latencyMs,
    errorCode: null,
    errorCategory: null,
    message: result.message || 'Gemini generation verified successfully.',
    savedKeyUsed: testedSource === 'USER_CUSTOM',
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

import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import env from '../../config/env.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  SUPPORTED_GEMINI_MODELS,
} from '../../config/constants.js';
import AppError from '../../utils/AppError.js';

export const AI_META_SYMBOL = Symbol('geminiExecutionMeta');

const DEFAULT_STAGE_TIMEOUT_MS = 60000;
const SINGLE_ATTEMPT_TIMEOUT_MS = 16000;
const MODEL_VERIFICATION_TTL_MS = 10 * 60 * 1000;

const COOLDOWN_MS_QUOTA = 45000;
const COOLDOWN_MS_TRANSIENT = 15000;
const COOLDOWN_MS_AUTH = 5 * 60 * 1000;

const clientCache = new Map();
const verifiedModelCache = new Map();
const keyHealthMap = new Map();

const DIAGNOSTIC_TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const getSupportedModelIds = () => {
  const ids = new Set(SUPPORTED_GEMINI_MODELS.map((m) => m.id));
  if (env.geminiModel) ids.add(env.geminiModel);
  if (env.geminiFallbackModel) ids.add(env.geminiFallbackModel);
  return ids;
};

const getKeyDigest = (apiKey) =>
  crypto.createHash('sha256').update(String(apiKey || '')).digest('hex');

const getCachedModelVerification = (keyDigest, modelName) => {
  const entry = verifiedModelCache.get(`${keyDigest}:${modelName}`);
  if (!entry) return null;
  if (Date.now() - entry.checkedAt > MODEL_VERIFICATION_TTL_MS) {
    verifiedModelCache.delete(`${keyDigest}:${modelName}`);
    return null;
  }
  return entry;
};

const setCachedModelVerification = (keyDigest, modelName, payload) => {
  if (verifiedModelCache.size >= 200) {
    const oldestKey = verifiedModelCache.keys().next().value;
    verifiedModelCache.delete(oldestKey);
  }
  verifiedModelCache.set(`${keyDigest}:${modelName}`, {
    ...payload,
    checkedAt: Date.now(),
  });
};

const parseProviderRetryDelayMs = (err) => {
  const raw =
    err?.retryDelay ||
    err?.error?.details?.find?.((d) => d?.retryDelay)?.retryDelay ||
    String(err?.message || '');
  const match = String(raw).match(/(\d+(?:\.\d+)?)s\b/i);
  if (!match) return COOLDOWN_MS_QUOTA;
  const parsedMs = Math.round(Number(match[1]) * 1000);
  if (!Number.isFinite(parsedMs) || parsedMs <= 0) return COOLDOWN_MS_QUOTA;
  return Math.min(Math.max(parsedMs, 15000), 90000);
};

export const getKeyHealthSnapshot = (apiKey) => {
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
    return {
      status: 'NOT_CONFIGURED',
      eligible: false,
      cooldownRemainingMs: 0,
      lastErrorCode: null,
      lastErrorCategory: null,
      lastCheckedAt: null,
    };
  }

  const keyDigest = getKeyDigest(apiKey.trim());
  const record = keyHealthMap.get(keyDigest);
  if (!record) {
    return {
      status: 'READY',
      eligible: true,
      cooldownRemainingMs: 0,
      lastErrorCode: null,
      lastErrorCategory: null,
      lastCheckedAt: null,
    };
  }

  const now = Date.now();
  const cooldownRemainingMs = Math.max(0, (record.cooldownUntil || 0) - now);
  if (cooldownRemainingMs === 0 && record.cooldownUntil > 0 && record.status !== 'HEALTHY') {
    // Cooldown expired: key becomes eligible again (especially preferred primary key)
    return {
      status: 'COOLDOWN_EXPIRED',
      eligible: true,
      cooldownRemainingMs: 0,
      lastErrorCode: record.lastErrorCode || null,
      lastErrorCategory: record.lastErrorCategory || null,
      lastCheckedAt: record.updatedAt || null,
    };
  }

  return {
    status: record.status,
    eligible: cooldownRemainingMs === 0,
    cooldownRemainingMs,
    lastErrorCode: record.lastErrorCode || null,
    lastErrorCategory: record.lastErrorCategory || null,
    lastCheckedAt: record.updatedAt || null,
  };
};

const markKeySuccess = (keyDigest, modelName) => {
  keyHealthMap.set(keyDigest, {
    status: 'HEALTHY',
    cooldownUntil: 0,
    lastErrorCode: null,
    lastErrorCategory: null,
    lastModel: modelName,
    updatedAt: new Date().toISOString(),
  });
};

const markKeyFailure = (keyDigest, mappedErr, rawErr = null) => {
  const code = mappedErr?.code;
  if (
    !code ||
    code === 'AI_INVALID_REQUEST' ||
    code === 'AI_MALFORMED_RESPONSE' ||
    code === 'REQUEST_ABORTED' ||
    code === 'AI_MODEL_UNAVAILABLE'
  ) {
    // Input/schema/abort/missing-model errors do not mean the API key itself is quota-blocked
    return;
  }

  let status = 'TEMPORARILY_UNAVAILABLE';
  let cooldownMs = COOLDOWN_MS_TRANSIENT;

  if (code === 'AI_RATE_LIMIT') {
    status = 'QUOTA_EXCEEDED';
    cooldownMs = parseProviderRetryDelayMs(rawErr);
  } else if (code === 'AI_AUTH_ERROR' || code === 'AI_PERMISSION_DENIED') {
    status = 'INVALID_CREDENTIALS';
    cooldownMs = COOLDOWN_MS_AUTH;
  } else if (code === 'AI_TIMEOUT') {
    status = 'TIMED_OUT';
    cooldownMs = COOLDOWN_MS_TRANSIENT;
  }

  keyHealthMap.set(keyDigest, {
    status,
    cooldownUntil: Date.now() + cooldownMs,
    lastErrorCode: code,
    lastErrorCategory: mappedErr?.errorCategory || null,
    updatedAt: new Date().toISOString(),
  });
};

export const clearKeyCooldownForKey = (apiKey) => {
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) return;
  keyHealthMap.delete(getKeyDigest(apiKey.trim()));
};

export const clearGeminiCaches = () => {
  clientCache.clear();
  verifiedModelCache.clear();
  keyHealthMap.clear();
};

const getClientForKey = (apiKeyOverride, keySource = 'PRIMARY_ENV', clientFactory = null) => {
  const explicitProvided =
    typeof apiKeyOverride === 'string' && apiKeyOverride.trim().length > 0;

  if (
    (keySource === 'USER_CUSTOM' ||
      keySource === 'BACKUP_CUSTOM' ||
      keySource === 'ENTERED_KEY') &&
    !explicitProvided
  ) {
    throw new AppError(
      'Selected personal/backup or entered Gemini API key is missing or unavailable.',
      401,
      'AI_AUTH_ERROR',
      {
        errorCategory: 'AUTHENTICATION',
        details: {
          connected: false,
          generationVerified: false,
          keySource,
          errorCode: 'AI_AUTH_ERROR',
          errorCategory: 'AUTHENTICATION',
        },
      }
    );
  }

  const effectiveKey = explicitProvided ? apiKeyOverride.trim() : env.geminiApiKey;

  if (!effectiveKey) {
    throw new AppError(
      'AI analysis service is not configured. Configure server GEMINI_API_KEY or save a backup Gemini API key in Settings.',
      503,
      'AI_NOT_CONFIGURED',
      {
        errorCategory: 'NOT_CONFIGURED',
        details: {
          connected: false,
          generationVerified: false,
          keySource: keySource || 'NONE',
          errorCode: 'AI_NOT_CONFIGURED',
          errorCategory: 'NOT_CONFIGURED',
        },
      }
    );
  }

  const keyDigest = getKeyDigest(effectiveKey);
  if (typeof clientFactory === 'function') {
    return {
      client: clientFactory(effectiveKey),
      effectiveKey,
      keyDigest,
    };
  }

  if (!clientCache.has(keyDigest)) {
    if (clientCache.size >= 50) {
      const oldestKey = clientCache.keys().next().value;
      clientCache.delete(oldestKey);
    }
    clientCache.set(keyDigest, new GoogleGenAI({ apiKey: effectiveKey }));
  }

  return {
    client: clientCache.get(keyDigest),
    effectiveKey,
    keyDigest,
  };
};

export const stripJsonCodeFence = (rawText) => {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  const exactMatch = cleaned.match(
    /^```(?:json)?\s*\r?\n?([\s\S]*)\r?\n?\s*```$/i
  );
  if (exactMatch) {
    return exactMatch[1].trim();
  }

  const embeddedMatch = cleaned.match(
    /```(?:json)?\s*\r?\n?([\s\S]*?)\r?\n?\s*```/i
  );
  if (embeddedMatch) {
    return embeddedMatch[1].trim();
  }

  return cleaned;
};

export const sanitizeProviderMessage = (rawMessage, effectiveKey = '') => {
  let msg = String(rawMessage || '')
    .replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED_KEY]')
    .replace(/AQ\.[0-9A-Za-z_.-]+/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');

  for (const candidate of [env.geminiApiKey, effectiveKey]) {
    if (candidate && msg.includes(candidate)) {
      msg = msg.split(candidate).join('[REDACTED_KEY]');
    }
  }
  return msg;
};

/**
 * Inspects multiple error shape locations across @google/genai ApiError, fetch errors,
 * and nested JSON payloads so status classification does not rely on a single property.
 */
export const extractSdkErrorStatus = (err) => {
  const numericCandidates = [
    err?.status,
    err?.statusCode,
    err?.code,
    err?.error?.code,
    err?.response?.status,
    err?.cause?.status,
    err?.cause?.statusCode,
  ];

  for (const candidate of numericCandidates) {
    const parsed = Number(candidate);
    if (Number.isInteger(parsed) && parsed >= 100 && parsed <= 599) {
      return parsed;
    }
  }

  const rawMessage = typeof err?.message === 'string' ? err.message.trim() : '';
  if (rawMessage.startsWith('{')) {
    try {
      const parsedJson = JSON.parse(rawMessage);
      const nestedCode = Number(parsedJson?.error?.code ?? parsedJson?.code);
      if (Number.isInteger(nestedCode) && nestedCode >= 100 && nestedCode <= 599) {
        return nestedCode;
      }
    } catch {
      // Fall back to regex scanning
    }
  }

  const statusMatch = rawMessage.match(/"code"\s*:\s*(\d{3})/);
  if (statusMatch) {
    const codeNum = Number(statusMatch[1]);
    if (codeNum >= 100 && codeNum <= 599) {
      return codeNum;
    }
  }

  return 0;
};

const logSafeGeminiAttempt = ({
  stage,
  keySource,
  model,
  attempt,
  result,
  durationMs,
  fallbackUsed = false,
  requestedModel = null,
  switchedFrom = null,
}) => {
  const slugStage = String(stage || 'AIRequest').replace(/\s+/g, '');
  const fallbackNote = fallbackUsed
    ? ` fallbackUsed=true requestedModel=${requestedModel}`
    : '';
  const switchNote = switchedFrom ? ` switchedFrom=${switchedFrom}` : '';
  console.info(
    `[GeminiService] stage=${slugStage} keySource=${keySource || 'UNKNOWN'} model=${model} attempt=${attempt}${switchNote}${fallbackNote} result=${result} durationMs=${durationMs}`
  );
};

const logDevGeminiDiagnostic = (err, modelName, effectiveKey) => {
  if (env.nodeEnv !== 'development') return;
  const status = extractSdkErrorStatus(err) || 'N/A';
  const name = err?.name || 'Error';
  const safeMsg = sanitizeProviderMessage(err?.message, effectiveKey);
  console.error(
    `[GeminiService Error] model=${modelName} name=${name} status=${status} message=${safeMsg}`
  );
};

export const mapGeminiError = (
  err,
  modelName = env.geminiModel,
  effectiveKey = '',
  stageName = 'AI image analysis',
  { keySource = null } = {}
) => {
  if (err instanceof AppError) {
    if (keySource && (!err.meta?.details?.keySource || !err.meta?.details?.testedModel)) {
      err.meta = {
        ...(err.meta || {}),
        details: {
          ...(err.meta?.details || {}),
          keySource,
          testedModel: err.meta?.details?.testedModel || modelName,
          errorCode: err.code,
          errorCategory: err.errorCategory || null,
        },
      };
    }
    return err;
  }

  logDevGeminiDiagnostic(err, modelName, effectiveKey);

  const status = extractSdkErrorStatus(err);
  const providerStatusText = String(err?.error?.status || err?.statusText || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();

  const buildError = (message, statusCode, code, errorCategory) =>
    new AppError(message, statusCode, code, {
      errorCategory,
      details: {
        connected: false,
        generationVerified: false,
        ...(keySource ? { keySource } : {}),
        testedModel: modelName,
        errorCode: code,
        errorCategory,
      },
    });

  if (
    status === 499 ||
    msg.includes('client disconnected') ||
    msg.includes('request was canceled')
  ) {
    return buildError(
      'Client disconnected before AI analysis finished.',
      499,
      'REQUEST_ABORTED',
      'CLIENT_ABORT'
    );
  }

  if (
    status === 401 ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('invalid api key') ||
    providerStatusText === 'unauthenticated'
  ) {
    return buildError(
      'Gemini API credentials are invalid, revoked, or expired. Verify your API keys in Settings.',
      401,
      'AI_AUTH_ERROR',
      'AUTHENTICATION'
    );
  }

  if (
    status === 403 ||
    providerStatusText === 'permission_denied' ||
    msg.includes('permission_denied') ||
    msg.includes('permission denied') ||
    msg.includes('does not have permission') ||
    msg.includes('forbidden')
  ) {
    return buildError(
      `Gemini API access or permissions denied for key (${keySource || 'active'})${modelName ? ` on model "${modelName}"` : ''}.`,
      403,
      'AI_PERMISSION_DENIED',
      'PERMISSION'
    );
  }

  if (
    status === 404 ||
    providerStatusText === 'not_found' ||
    msg.includes('not_found') ||
    msg.includes('no longer available') ||
    msg.includes('not found for api version')
  ) {
    return buildError(
      `Selected Gemini model "${modelName}" is unavailable or unsupported for this API key. Choose a supported model in Settings.`,
      404,
      'AI_MODEL_UNAVAILABLE',
      'MODEL_UNAVAILABLE'
    );
  }

  if (
    status === 429 ||
    providerStatusText === 'resource_exhausted' ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit')
  ) {
    return buildError(
      'Gemini API quota or rate limit exceeded. Please wait briefly or verify backup key availability in Settings.',
      429,
      'AI_RATE_LIMIT',
      'QUOTA_EXCEEDED'
    );
  }

  if (
    status === 504 ||
    err?.name === 'AbortError' ||
    msg.includes('timed out') ||
    msg.includes('timeout')
  ) {
    return buildError(
      `${stageName} timed out waiting for Gemini model "${modelName}". Please retry without changing your image.`,
      504,
      'AI_TIMEOUT',
      'TIMEOUT'
    );
  }

  if (
    status === 400 ||
    providerStatusText === 'invalid_argument' ||
    msg.includes('invalid_argument')
  ) {
    return buildError(
      'Gemini rejected this request or image format. Upload a clear JPG, PNG, or WEBP image.',
      400,
      'AI_INVALID_REQUEST',
      'INVALID_REQUEST'
    );
  }

  if (
    status === 503 ||
    providerStatusText === 'unavailable' ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('enotfound')
  ) {
    return buildError(
      `Gemini model "${modelName}" is temporarily unavailable due to high demand. Please retry shortly.`,
      503,
      'AI_UNAVAILABLE',
      'PROVIDER_OVERLOAD'
    );
  }

  if (
    status === 500 ||
    status === 502 ||
    providerStatusText === 'internal'
  ) {
    return buildError(
      `Gemini encountered a temporary internal error on model "${modelName}". Please try again.`,
      500,
      'AI_PROVIDER_ERROR',
      'PROVIDER_ERROR'
    );
  }

  return buildError(
    'Unable to complete AI image analysis at this time.',
    502,
    'AI_SERVICE_ERROR',
    'SERVICE_ERROR'
  );
};

export const isRetryableTransientError = (mappedErr) =>
  mappedErr?.code === 'AI_UNAVAILABLE' ||
  mappedErr?.code === 'AI_PROVIDER_ERROR' ||
  mappedErr?.code === 'AI_TIMEOUT';

export const isRecoverableForBackupKey = (mappedErr) =>
  mappedErr?.code === 'AI_RATE_LIMIT' ||
  mappedErr?.code === 'AI_UNAVAILABLE' ||
  mappedErr?.code === 'AI_PROVIDER_ERROR' ||
  mappedErr?.code === 'AI_TIMEOUT' ||
  mappedErr?.code === 'AI_AUTH_ERROR' ||
  mappedErr?.code === 'AI_PERMISSION_DENIED' ||
  mappedErr?.code === 'AI_MODEL_UNAVAILABLE';

export const buildCandidateModels = (
  primaryModel,
  fallbackModel,
  allowModelFallback = true
) => {
  const candidates = [primaryModel];
  const supportedIds = getSupportedModelIds();
  if (
    allowModelFallback &&
    typeof fallbackModel === 'string' &&
    fallbackModel.trim() &&
    fallbackModel.trim() !== primaryModel &&
    supportedIds.has(fallbackModel.trim())
  ) {
    candidates.push(fallbackModel.trim());
  }
  return candidates;
};

const abortableSleep = (delayMs, abortSignal) =>
  new Promise((resolve, reject) => {
    if (delayMs <= 0) {
      resolve();
      return;
    }
    if (abortSignal?.aborted) {
      reject(
        new AppError(
          'Client disconnected before AI analysis finished.',
          499,
          'REQUEST_ABORTED',
          { errorCategory: 'CLIENT_ABORT' }
        )
      );
      return;
    }

    let onAbort;
    const timer = setTimeout(() => {
      if (abortSignal && onAbort) {
        abortSignal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, delayMs);

    if (abortSignal) {
      onAbort = () => {
        clearTimeout(timer);
        reject(
          new AppError(
            'Client disconnected before AI analysis finished.',
            499,
            'REQUEST_ABORTED',
            { errorCategory: 'CLIENT_ABORT' }
          )
        );
      };
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }
  });

export const runSingleGeminiAttempt = async ({
  client,
  modelName,
  effectiveKey,
  keySource = null,
  stageName,
  timeoutMs,
  abortSignal,
  requestFactory,
}) => {
  if (abortSignal?.aborted) {
    throw new AppError(
      'Client disconnected before AI analysis finished.',
      499,
      'REQUEST_ABORTED',
      { errorCategory: 'CLIENT_ABORT' }
    );
  }

  const effectiveTimeoutMs = Math.max(100, Number(timeoutMs) || SINGLE_ATTEMPT_TIMEOUT_MS);
  const controller = new AbortController();
  let timeoutId;
  let onExternalAbort;

  const abortPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(
        new AppError(
          `${stageName} timed out after ${Math.round(effectiveTimeoutMs / 1000)}s waiting for Gemini model "${modelName}". Please retry.`,
          504,
          'AI_TIMEOUT',
          {
            errorCategory: 'TIMEOUT',
            details: {
              connected: false,
              generationVerified: false,
              ...(keySource ? { keySource } : {}),
              testedModel: modelName,
              errorCode: 'AI_TIMEOUT',
              errorCategory: 'TIMEOUT',
            },
          }
        )
      );
    }, effectiveTimeoutMs);

    if (abortSignal) {
      onExternalAbort = () => {
        clearTimeout(timeoutId);
        controller.abort();
        reject(
          new AppError(
            'Client disconnected before AI analysis finished.',
            499,
            'REQUEST_ABORTED',
            { errorCategory: 'CLIENT_ABORT' }
          )
        );
      };
      abortSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  });

  try {
    return await Promise.race([
      requestFactory({ client, model: modelName, signal: controller.signal }),
      abortPromise,
    ]);
  } catch (err) {
    if (abortSignal?.aborted) {
      throw new AppError(
        'Client disconnected before AI analysis finished.',
        499,
        'REQUEST_ABORTED',
        { errorCategory: 'CLIENT_ABORT' }
      );
    }
    const mapped = mapGeminiError(err, modelName, effectiveKey, stageName, { keySource });
    if (err && mapped !== err) {
      mapped.rawProviderError = err;
    }
    throw mapped;
  } finally {
    clearTimeout(timeoutId);
    if (abortSignal && onExternalAbort) {
      abortSignal.removeEventListener('abort', onExternalAbort);
    }
  }
};

/**
 * Verifies model metadata, auth, actual generateContent() execution, non-empty output,
 * structured JSON support, and safe multimodal image input readiness for the exact
 * selected key and selected model without falling back to another key.
 */
export const testGeminiConnection = async ({
  apiKey,
  model,
  keySource = 'PRIMARY_ENV',
  timeoutMs = 20000,
  verifyVision = true,
  clientFactory = null,
} = {}) => {
  const effectiveModel = model || env.geminiModel || 'gemini-3.5-flash';
  const { client, effectiveKey, keyDigest } = getClientForKey(
    apiKey,
    keySource,
    clientFactory
  );
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  const getRemainingMs = () => Math.max(0, deadline - Date.now());

  try {
    const modelMeta = await runSingleGeminiAttempt({
      client,
      modelName: effectiveModel,
      effectiveKey,
      keySource,
      stageName: 'Gemini model metadata check',
      timeoutMs: getRemainingMs(),
      requestFactory: ({ client: sdkClient, model: targetModel }) =>
        sdkClient.models.get({ model: targetModel }),
    });

    if (
      Array.isArray(modelMeta?.supportedActions) &&
      !modelMeta.supportedActions.includes('generateContent')
    ) {
      throw new AppError(
        `Model "${effectiveModel}" does not support generateContent(). Choose a supported Gemini model.`,
        404,
        'AI_MODEL_UNAVAILABLE',
        {
          errorCategory: 'MODEL_UNAVAILABLE',
          details: {
            connected: false,
            generationVerified: false,
            keySource,
            testedModel: effectiveModel,
            errorCode: 'AI_MODEL_UNAVAILABLE',
            errorCategory: 'MODEL_UNAVAILABLE',
          },
        }
      );
    }

    const generationBudgetMs = getRemainingMs();
    if (generationBudgetMs < 1500) {
      throw new AppError(
        'Gemini key verification timed out before generation check completed. Please try again.',
        504,
        'AI_TIMEOUT',
        {
          errorCategory: 'TIMEOUT',
          details: {
            connected: false,
            generationVerified: false,
            keySource,
            testedModel: effectiveModel,
            errorCode: 'AI_TIMEOUT',
            errorCategory: 'TIMEOUT',
          },
        }
      );
    }

    const jsonResponse = await runSingleGeminiAttempt({
      client,
      modelName: effectiveModel,
      effectiveKey,
      keySource,
      stageName: 'Gemini generation test',
      timeoutMs: generationBudgetMs,
      requestFactory: ({ client: sdkClient, model: targetModel, signal }) =>
        sdkClient.models.generateContent({
          model: targetModel,
          contents: 'Return JSON {"ok": true, "status": "OK"} only.',
          config: {
            abortSignal: signal,
            temperature: 0,
            maxOutputTokens: 32,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                ok: { type: Type.BOOLEAN },
                status: { type: Type.STRING },
              },
              required: ['ok', 'status'],
            },
          },
        }),
    });

    const rawText = jsonResponse?.text;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      throw new AppError(
        `Gemini model "${effectiveModel}" returned an empty response during connection testing.`,
        502,
        'AI_MALFORMED_RESPONSE',
        {
          errorCategory: 'MALFORMED_RESPONSE',
          details: {
            connected: false,
            generationVerified: false,
            keySource,
            testedModel: effectiveModel,
            errorCode: 'AI_MALFORMED_RESPONSE',
            errorCategory: 'MALFORMED_RESPONSE',
          },
        }
      );
    }

    let structuredJsonVerified = false;
    try {
      const parsed = JSON.parse(stripJsonCodeFence(rawText));
      structuredJsonVerified = Boolean(parsed && typeof parsed === 'object');
    } catch {
      structuredJsonVerified = false;
    }

    if (!structuredJsonVerified) {
      throw new AppError(
        `Gemini model "${effectiveModel}" failed structured JSON verification.`,
        502,
        'AI_MALFORMED_RESPONSE',
        {
          errorCategory: 'MALFORMED_RESPONSE',
          details: {
            connected: false,
            generationVerified: false,
            structuredJsonVerified: false,
            keySource,
            testedModel: effectiveModel,
            errorCode: 'AI_MALFORMED_RESPONSE',
            errorCategory: 'MALFORMED_RESPONSE',
          },
        }
      );
    }

    let visionVerified = false;
    const visionBudgetMs = getRemainingMs();
    if (verifyVision && visionBudgetMs >= 2500) {
      try {
        const visionResp = await runSingleGeminiAttempt({
          client,
          modelName: effectiveModel,
          effectiveKey,
          keySource,
          stageName: 'Gemini vision capability diagnostic',
          timeoutMs: visionBudgetMs,
          requestFactory: ({ client: sdkClient, model: targetModel, signal }) =>
            sdkClient.models.generateContent({
              model: targetModel,
              contents: [
                {
                  inlineData: {
                    mimeType: 'image/png',
                    data: DIAGNOSTIC_TINY_PNG_BASE64,
                  },
                },
                {
                  text: 'Confirm image payload receipt with JSON {"imageAccepted": true}.',
                },
              ],
              config: {
                abortSignal: signal,
                temperature: 0,
                maxOutputTokens: 24,
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    imageAccepted: { type: Type.BOOLEAN },
                  },
                  required: ['imageAccepted'],
                },
              },
            }),
        });
        visionVerified = Boolean(
          typeof visionResp?.text === 'string' && visionResp.text.trim().length > 0
        );
      } catch (visionErr) {
        if (
          [
            'AI_AUTH_ERROR',
            'AI_PERMISSION_DENIED',
            'AI_MODEL_UNAVAILABLE',
            'AI_RATE_LIMIT',
            'AI_UNAVAILABLE',
            'AI_TIMEOUT',
          ].includes(visionErr?.code)
        ) {
          throw visionErr;
        }
        visionVerified = false;
      }
    }

    const normalizedModel =
      modelMeta?.name?.replace(/^models\//, '') || effectiveModel;

    markKeySuccess(keyDigest, normalizedModel);
    setCachedModelVerification(keyDigest, effectiveModel, {
      verified: true,
      structuredJsonVerified,
      visionVerified,
    });

    logSafeGeminiAttempt({
      stage: 'SettingsTestKey',
      keySource,
      model: normalizedModel,
      attempt: '1/1',
      result: 'SUCCESS',
      durationMs: Date.now() - startedAt,
    });

    return {
      connected: true,
      generationVerified: true,
      structuredJsonVerified,
      visionVerified,
      keySource,
      testedModel: normalizedModel,
      model: normalizedModel,
      latencyMs: Date.now() - startedAt,
      errorCode: null,
      errorCategory: null,
      message: 'Gemini generation verified successfully.',
    };
  } catch (err) {
    markKeyFailure(keyDigest, err, err?.rawProviderError || err);
    throw err;
  }
};

const normalizeExecutionKeyPool = ({ apiKey, keySource, keyPool }) => {
  if (Array.isArray(keyPool) && keyPool.length > 0) {
    return keyPool
      .filter((entry) => typeof entry?.apiKey === 'string' && entry.apiKey.trim())
      .map((entry, idx) => ({
        apiKey: entry.apiKey.trim(),
        keySource: entry.keySource || (idx === 0 ? 'PRIMARY_ENV' : 'BACKUP_CUSTOM'),
        role: entry.role || (idx === 0 ? 'primary' : 'backup'),
      }));
  }

  return [
    {
      apiKey,
      keySource: keySource || 'PRIMARY_ENV',
      role: 'primary',
    },
  ];
};

const verifyFallbackModelReadiness = async ({
  client,
  keyDigest,
  effectiveKey,
  keySource,
  fallbackModel,
  primaryModel,
  stageName,
  remainingMs,
  abortSignal,
}) => {
  const cached = getCachedModelVerification(keyDigest, fallbackModel);
  if (cached) {
    return cached.verified;
  }

  const metaStart = Date.now();
  try {
    const fallbackMeta = await runSingleGeminiAttempt({
      client,
      modelName: fallbackModel,
      effectiveKey,
      keySource,
      stageName: `${stageName} fallback readiness check`,
      timeoutMs: Math.min(5000, Math.max(1500, remainingMs - 2500)),
      abortSignal,
      requestFactory: ({ client: sdkClient, model: targetModel }) =>
        sdkClient.models.get({ model: targetModel }),
    });
    if (
      Array.isArray(fallbackMeta?.supportedActions) &&
      !fallbackMeta.supportedActions.includes('generateContent')
    ) {
      setCachedModelVerification(keyDigest, fallbackModel, {
        verified: false,
        errorCode: 'AI_MODEL_UNAVAILABLE',
      });
      return false;
    }
    return true;
  } catch (metaErr) {
    if (metaErr?.code === 'REQUEST_ABORTED' || abortSignal?.aborted) {
      throw metaErr;
    }
    const isPermanentModelOrAuthErr = [
      'AI_AUTH_ERROR',
      'AI_PERMISSION_DENIED',
      'AI_MODEL_UNAVAILABLE',
    ].includes(metaErr?.code);

    if (isPermanentModelOrAuthErr) {
      setCachedModelVerification(keyDigest, fallbackModel, {
        verified: false,
        errorCode: metaErr.code,
      });
      logSafeGeminiAttempt({
        stage: stageName,
        keySource,
        model: fallbackModel,
        attempt: 'precheck',
        fallbackUsed: true,
        requestedModel: primaryModel,
        result: `FALLBACK_PRECHECK_FAILED(${metaErr.code})`,
        durationMs: Date.now() - metaStart,
      });
      return false;
    }

    // Transient timeout/503 on metadata check should not block trying the actual fallback generateContent call
    logSafeGeminiAttempt({
      stage: stageName,
      keySource,
      model: fallbackModel,
      attempt: 'precheck',
      fallbackUsed: true,
      requestedModel: primaryModel,
      result: `FALLBACK_PRECHECK_TRANSIENT(${metaErr?.code || 'ERROR'})`,
      durationMs: Date.now() - metaStart,
    });
    return true;
  }
};

/**
 * Shared execution wrapper for Gemini generateContent calls with:
 * - Primary (.env) -> Backup (User encrypted key) automatic failover with cooldown awareness
 * - Bounded per-attempt timeouts (default 22s) within stage deadline (default 55s)
 * - Limited jittered exponential backoff retry ONLY for transient 503/500/504 errors
 * - Verified fallback model execution when model overload/unavailability requires it
 * - Safe structured diagnostic logging without secrets
 * - Strict client abort cancellation
 */
export const executeGeminiGenerateContent = async ({
  apiKey,
  model,
  fallbackModel = env.geminiFallbackModel,
  keySource = 'PRIMARY_ENV',
  keyPool = null,
  allowModelFallback = true,
  timeoutMs: timeoutOverride,
  attemptTimeoutMs: attemptTimeoutOverride = null,
  stageName = 'AI request',
  abortSignal,
  requestFactory,
  clientFactory = null,
  sleepFn = abortableSleep,
  verifyFallbackCapability = true,
}) => {
  const effectiveModel = model || env.geminiModel || 'gemini-3.5-flash';
  const totalTimeoutMs =
    typeof timeoutOverride === 'number' && timeoutOverride > 0
      ? timeoutOverride
      : Math.min(env.geminiTimeoutMs || DEFAULT_STAGE_TIMEOUT_MS, 70000);
  const perAttemptCapMs =
    typeof attemptTimeoutOverride === 'number' && attemptTimeoutOverride > 0
      ? attemptTimeoutOverride
      : Math.min(SINGLE_ATTEMPT_TIMEOUT_MS, totalTimeoutMs);

  if (abortSignal?.aborted) {
    throw new AppError(
      'Request was canceled before AI execution.',
      499,
      'REQUEST_ABORTED',
      { errorCategory: 'CLIENT_ABORT' }
    );
  }

  const normalizedPool = normalizeExecutionKeyPool({ apiKey, keySource, keyPool });
  const hasMultipleKeys = normalizedPool.length > 1;

  // Separate immediately eligible keys from quota/auth/transient cooldown keys
  const eligiblePool = [];
  const cooldownPool = [];

  for (const entry of normalizedPool) {
    const health = entry.apiKey ? getKeyHealthSnapshot(entry.apiKey) : { eligible: true, status: 'READY' };
    if (health.eligible) {
      eligiblePool.push({ ...entry, health });
    } else {
      cooldownPool.push({ ...entry, health });
    }
  }

  // If primary is in quota cooldown and backup is eligible, skip primary immediately.
  // If ALL keys are in active QUOTA_EXCEEDED cooldown, fail fast instead of hammering 429 again.
  let executionKeys = eligiblePool;
  if (executionKeys.length === 0) {
    const allQuotaBlocked = cooldownPool.every(
      (k) => k.health.status === 'QUOTA_EXCEEDED'
    );
    if (allQuotaBlocked && cooldownPool.length > 0) {
      const soonest = cooldownPool.reduce((min, cur) =>
        cur.health.cooldownRemainingMs < min.health.cooldownRemainingMs ? cur : min
      );
      const waitSec = Math.max(1, Math.ceil(soonest.health.cooldownRemainingMs / 1000));
      throw new AppError(
        `Gemini API quota recently exceeded for all available keys. Retry in about ${waitSec}s or verify your backup key in Settings.`,
        429,
        'AI_RATE_LIMIT',
        {
          errorCategory: 'QUOTA_EXCEEDED',
          details: {
            keySource: soonest.keySource,
            testedModel: effectiveModel,
            retryAfterSeconds: waitSec,
            errorCode: 'AI_RATE_LIMIT',
            errorCategory: 'QUOTA_EXCEEDED',
          },
        }
      );
    }

    // Transient or auth cooldown keys sorted by earliest cooldown expiration
    executionKeys = [...cooldownPool].sort(
      (a, b) => a.health.cooldownRemainingMs - b.health.cooldownRemainingMs
    );
  }

  const deadline = Date.now() + totalTimeoutMs;
  const candidateModels = buildCandidateModels(
    effectiveModel,
    fallbackModel,
    allowModelFallback
  );

  let lastError = null;
  let primaryFailureReason = null;
  let firstAttemptedSource = null;

  for (let keyIdx = 0; keyIdx < executionKeys.length; keyIdx += 1) {
    const keyEntry = executionKeys[keyIdx];
    const hasNextKey = keyIdx < executionKeys.length - 1;
    const resolvedSource = keyEntry.keySource;
    if (!firstAttemptedSource) firstAttemptedSource = resolvedSource;

    const { client, effectiveKey, keyDigest } = getClientForKey(
      keyEntry.apiKey,
      resolvedSource,
      clientFactory
    );

    const switchedFromPrimary =
      keyIdx > 0 || (firstAttemptedSource === 'BACKUP_CUSTOM' && normalizedPool.length > 1);

    // Build model attempt plan per key:
    // When both Primary & Backup keys exist, try Primary once cleanly (fast failover on quota/overload/timeout),
    // then let Backup try user's selectedModel first and verified fallbackModel second inside the remaining budget.
    // When only a single key is configured, allow up to 2 attempts on selectedModel before verified fallbackModel.
    const modelsToTryForKey =
      hasMultipleKeys && keyIdx === 0
        ? [candidateModels[0]]
        : hasMultipleKeys && keyIdx > 0
          ? candidateModels.length > 1
            ? [candidateModels[0], candidateModels[1]]
            : [candidateModels[0], candidateModels[0]]
          : candidateModels.length > 1
            ? [candidateModels[0], candidateModels[0], candidateModels[1]]
            : [candidateModels[0], candidateModels[0], candidateModels[0]];

    let lastKeyError = null;

    for (let i = 0; i < modelsToTryForKey.length; i += 1) {
      const modelForAttempt = modelsToTryForKey[i];
      const isFallbackModel = modelForAttempt !== effectiveModel;
      const remainingMs = deadline - Date.now();

      if (remainingMs < 2000) {
        break;
      }

      if (isFallbackModel && verifyFallbackCapability) {
        const ready = await verifyFallbackModelReadiness({
          client,
          keyDigest,
          effectiveKey,
          keySource: resolvedSource,
          fallbackModel: modelForAttempt,
          primaryModel: effectiveModel,
          stageName,
          remainingMs,
          abortSignal,
        });
        if (!ready) {
          break;
        }
      }

      const afterRemainingMs = deadline - Date.now();
      if (afterRemainingMs < 1500) {
        break;
      }

      const moreWorkRemains = i < modelsToTryForKey.length - 1 || hasNextKey;
      const perAttemptTimeoutMs = moreWorkRemains
        ? Math.min(afterRemainingMs, perAttemptCapMs)
        : afterRemainingMs;

      const attemptStart = Date.now();
      try {
        const response = await runSingleGeminiAttempt({
          client,
          modelName: modelForAttempt,
          effectiveKey,
          keySource: resolvedSource,
          stageName,
          timeoutMs: perAttemptTimeoutMs,
          abortSignal,
          requestFactory,
        });

        const durationMs = Date.now() - attemptStart;
        markKeySuccess(keyDigest, modelForAttempt);
        setCachedModelVerification(keyDigest, modelForAttempt, { verified: true });

        logSafeGeminiAttempt({
          stage: stageName,
          keySource: resolvedSource,
          model: modelForAttempt,
          attempt: `${i + 1}/${modelsToTryForKey.length}`,
          switchedFrom: switchedFromPrimary && firstAttemptedSource !== resolvedSource
            ? firstAttemptedSource
            : null,
          fallbackUsed: isFallbackModel,
          requestedModel: effectiveModel,
          result: 'SUCCESS',
          durationMs,
        });

        if (response && typeof response === 'object') {
          Object.defineProperty(response, AI_META_SYMBOL, {
            value: {
              stage: stageName,
              keySource: resolvedSource,
              switchedFromPrimary:
                resolvedSource === 'BACKUP_CUSTOM' && normalizedPool.some((k) => k.role === 'primary'),
              primaryFailureReason,
              requestedModel: effectiveModel,
              modelUsed: modelForAttempt,
              fallbackUsed: isFallbackModel,
              attempts: i + 1,
              durationMs,
            },
            enumerable: false,
            configurable: true,
          });
        }

        return response;
      } catch (mappedErr) {
        lastError = mappedErr;
        lastKeyError = mappedErr;
        const durationMs = Date.now() - attemptStart;

        logSafeGeminiAttempt({
          stage: stageName,
          keySource: resolvedSource,
          model: modelForAttempt,
          attempt: `${i + 1}/${modelsToTryForKey.length}`,
          fallbackUsed: isFallbackModel,
          requestedModel: effectiveModel,
          result: mappedErr?.code || 'ERROR',
          durationMs,
        });

        if (mappedErr?.code === 'REQUEST_ABORTED' || abortSignal?.aborted) {
          throw mappedErr;
        }

        if (
          ['AI_AUTH_ERROR', 'AI_PERMISSION_DENIED', 'AI_MODEL_UNAVAILABLE'].includes(
            mappedErr?.code
          )
        ) {
          setCachedModelVerification(keyDigest, modelForAttempt, {
            verified: false,
            errorCode: mappedErr.code,
          });
        }

        if (mappedErr?.code === 'AI_INVALID_REQUEST') {
          throw mappedErr;
        }

        if (mappedErr?.code === 'AI_RATE_LIMIT') {
          // Immediately mark key in quota cooldown and switch to backup key if available
          markKeyFailure(keyDigest, mappedErr, mappedErr.rawProviderError || mappedErr);
          if (keyEntry.role === 'primary') {
            primaryFailureReason = mappedErr.code;
          }
          break;
        }

        if (
          mappedErr?.code === 'AI_AUTH_ERROR' ||
          mappedErr?.code === 'AI_PERMISSION_DENIED'
        ) {
          markKeyFailure(keyDigest, mappedErr, mappedErr.rawProviderError || mappedErr);
          if (keyEntry.role === 'primary') {
            primaryFailureReason = mappedErr.code;
          }
          break;
        }

        if (mappedErr?.code === 'AI_MODEL_UNAVAILABLE') {
          // If this key has a fallback model next, try fallback model on same key; otherwise try backup key (different Google project)
          const hasFallbackNextOnSameKey =
            i + 1 < modelsToTryForKey.length && modelsToTryForKey[i + 1] !== modelForAttempt;
          if (!hasFallbackNextOnSameKey) {
            if (keyEntry.role === 'primary') {
              primaryFailureReason = mappedErr.code;
            }
            break;
          }
          continue;
        }

        if (!isRetryableTransientError(mappedErr)) {
          throw mappedErr;
        }

        // Transient error (503/500/504)
        if (i === modelsToTryForKey.length - 1) {
          markKeyFailure(keyDigest, mappedErr, mappedErr.rawProviderError || mappedErr);
          if (keyEntry.role === 'primary') {
            primaryFailureReason = mappedErr.code;
          }
          break;
        }

        const nextRemainingMs = deadline - Date.now();
        const baseDelayMs = 600 * 2 ** i;
        const jitterMs = Math.floor(Math.random() * 250);
        const backoffMs = Math.min(2000, baseDelayMs + jitterMs);

        if (nextRemainingMs <= backoffMs + 3000) {
          const nextModel = modelsToTryForKey[i + 1];
          if (nextModel !== modelForAttempt && nextRemainingMs >= 4000) {
            continue;
          }
          markKeyFailure(keyDigest, mappedErr, mappedErr.rawProviderError || mappedErr);
          if (keyEntry.role === 'primary') {
            primaryFailureReason = mappedErr.code;
          }
          break;
        }

        await sleepFn(backoffMs, abortSignal);
      }
    }

    if (!hasNextKey || !isRecoverableForBackupKey(lastKeyError)) {
      break;
    }

    const remainingBeforeBackupMs = deadline - Date.now();
    if (remainingBeforeBackupMs < 1500) {
      break;
    }
  }

  throw (
    lastError ||
    new AppError(
      `${stageName} timed out waiting for Gemini model "${effectiveModel}". Please retry.`,
      504,
      'AI_TIMEOUT',
      { errorCategory: 'TIMEOUT' }
    )
  );
};

/**
 * Execute a structured-JSON multimodal Gemini call with timeout, safe error mapping,
 * and Primary -> Backup API key failover & model fallback resolution.
 */
export const generateStructuredVisionJSON = async ({
  imageBuffer,
  mimeType,
  systemInstruction,
  userPrompt,
  responseSchema,
  temperature = 0.1,
  apiKey,
  model,
  fallbackModel = env.geminiFallbackModel,
  keySource = 'PRIMARY_ENV',
  keyPool = null,
  timeoutMs,
  attemptTimeoutMs = null,
  stageName = 'AI image analysis',
  abortSignal,
  clientFactory = null,
}) => {
  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    throw new AppError('Uploaded image buffer is empty or invalid.', 400, 'INVALID_IMAGE', {
      errorCategory: 'INVALID_REQUEST',
    });
  }
  const rawMime = String(mimeType || '').toLowerCase().trim();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(rawMime)) {
    throw new AppError(
      'Unsupported image format. Upload JPEG, PNG, or WEBP.',
      400,
      'INVALID_FILE_TYPE',
      { errorCategory: 'INVALID_REQUEST' }
    );
  }
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

  const base64Image = imageBuffer.toString('base64');

  const response = await executeGeminiGenerateContent({
    apiKey,
    model,
    fallbackModel,
    keySource,
    keyPool,
    timeoutMs,
    attemptTimeoutMs,
    stageName,
    abortSignal,
    clientFactory,
    requestFactory: ({ client, model: effectiveModel, signal }) =>
      client.models.generateContent({
        model: effectiveModel,
        contents: [
          {
            inlineData: {
              data: base64Image,
              mimeType: normalizedMime,
            },
          },
          {
            text: userPrompt,
          },
        ],
        config: {
          abortSignal: signal,
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
          temperature,
        },
      }),
  });

  const rawText = response?.text;
  if (!rawText || typeof rawText !== 'string') {
    throw new AppError(
      'AI returned an empty response.',
      502,
      'AI_MALFORMED_RESPONSE',
      { errorCategory: 'MALFORMED_RESPONSE' }
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(stripJsonCodeFence(rawText));
  } catch {
    throw new AppError(
      'AI returned malformed structured data.',
      502,
      'AI_MALFORMED_RESPONSE',
      { errorCategory: 'MALFORMED_RESPONSE' }
    );
  }

  if (parsed && typeof parsed === 'object' && response?.[AI_META_SYMBOL]) {
    Object.defineProperty(parsed, AI_META_SYMBOL, {
      value: response[AI_META_SYMBOL],
      enumerable: false,
      configurable: true,
    });
  }

  return parsed;
};

/**
 * Execute a conversational text Gemini call with system instructions and chat history,
 * reusing Primary -> Backup API key failover, timeouts, and error sanitization.
 */
export const generateContextualChatReply = async ({
  systemInstruction,
  contents,
  temperature = 0.35,
  apiKey,
  model,
  fallbackModel = env.geminiFallbackModel,
  keySource = 'PRIMARY_ENV',
  keyPool = null,
  timeoutMs,
  attemptTimeoutMs = null,
  stageName = 'AI Context Chat',
  abortSignal,
  clientFactory = null,
  onTelemetry = null,
}) => {
  const response = await executeGeminiGenerateContent({
    apiKey,
    model,
    fallbackModel,
    keySource,
    keyPool,
    timeoutMs,
    attemptTimeoutMs,
    stageName,
    abortSignal,
    clientFactory,
    requestFactory: ({ client, model: effectiveModel, signal }) =>
      client.models.generateContent({
        model: effectiveModel,
        contents,
        config: {
          abortSignal: signal,
          systemInstruction,
          temperature,
        },
      }),
  });

  const replyText = response?.text;
  if (!replyText || typeof replyText !== 'string' || !replyText.trim()) {
    throw new AppError(
      'AI returned an empty chat response.',
      502,
      'AI_MALFORMED_RESPONSE',
      { errorCategory: 'MALFORMED_RESPONSE' }
    );
  }

  if (typeof onTelemetry === 'function' && response?.[AI_META_SYMBOL]) {
    onTelemetry(response[AI_META_SYMBOL]);
  }

  return replyText.trim();
};

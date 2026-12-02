import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import env from '../../config/env.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  SUPPORTED_GEMINI_MODELS,
} from '../../config/constants.js';
import AppError from '../../utils/AppError.js';

export const AI_META_SYMBOL = Symbol('geminiExecutionMeta');

const clientCache = new Map();
const verifiedModelCache = new Map();
const MODEL_VERIFICATION_TTL_MS = 10 * 60 * 1000;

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

export const clearGeminiCaches = () => {
  clientCache.clear();
  verifiedModelCache.clear();
};

const getClientForKey = (apiKeyOverride, keySource = 'SERVER_DEFAULT', clientFactory = null) => {
  const explicitProvided =
    typeof apiKeyOverride === 'string' && apiKeyOverride.trim().length > 0;

  if ((keySource === 'USER_CUSTOM' || keySource === 'ENTERED_KEY') && !explicitProvided) {
    throw new AppError(
      'Selected personal or entered Gemini API key is missing or unavailable.',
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
      'AI analysis service is not configured. Configure server GEMINI_API_KEY or save a personal Gemini API key.',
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
      // Fall back to substring scanning below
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
}) => {
  const slugStage = String(stage || 'AIRequest').replace(/\s+/g, '');
  const fallbackNote = fallbackUsed
    ? ` fallbackUsed=true requestedModel=${requestedModel}`
    : '';
  console.info(
    `[GeminiService] stage=${slugStage} keySource=${keySource || 'UNKNOWN'} model=${model} attempt=${attempt}${fallbackNote} result=${result} durationMs=${durationMs}`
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
      'Gemini API credentials are invalid or expired. Check your API key in Settings.',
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
      `Gemini API access or permissions denied for the active key${modelName ? ` on model "${modelName}"` : ''}.`,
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
      'Gemini API quota or rate limit exceeded. Please wait briefly or check your plan limits.',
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

export const isRetryableGeminiError = (mappedErr) =>
  mappedErr?.code === 'AI_UNAVAILABLE' ||
  mappedErr?.code === 'AI_PROVIDER_ERROR' ||
  mappedErr?.code === 'AI_TIMEOUT';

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

  const effectiveTimeoutMs = Math.max(100, Number(timeoutMs) || 60000);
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
    throw mapGeminiError(err, modelName, effectiveKey, stageName, { keySource });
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
 * active key and selected model. Never reports Connected on metadata alone.
 */
export const testGeminiConnection = async ({
  apiKey,
  model,
  keySource = 'SERVER_DEFAULT',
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

  // 1. Verify actual generateContent + non-empty response + structured JSON capability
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

  // 2. Separate safe multimodal image diagnostic where practical within remaining time budget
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
      // Auth, permission, model unavailability, overload, quota, or timeout failures on multimodal calls must surface
      if (
        ['AI_AUTH_ERROR', 'AI_PERMISSION_DENIED', 'AI_MODEL_UNAVAILABLE', 'AI_RATE_LIMIT', 'AI_UNAVAILABLE', 'AI_TIMEOUT'].includes(
          visionErr?.code
        )
      ) {
        throw visionErr;
      }
      visionVerified = false;
    }
  }

  const normalizedModel =
    modelMeta?.name?.replace(/^models\//, '') || effectiveModel;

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
};

/**
 * Shared execution wrapper for Gemini generateContent calls with:
 * - bounded per-attempt and total stage deadlines
 * - bounded exponential backoff retry ONLY for transient 503/500/504 availability errors
 * - verified fallback model execution using the same active API key
 * - safe structured logging (never logs keys or secrets)
 * - strict client abort cancellation
 */
export const executeGeminiGenerateContent = async ({
  apiKey,
  model,
  fallbackModel = env.geminiFallbackModel,
  keySource = 'SERVER_DEFAULT',
  allowModelFallback = true,
  timeoutMs: timeoutOverride,
  stageName = 'AI request',
  abortSignal,
  requestFactory,
  clientFactory = null,
  sleepFn = abortableSleep,
  verifyFallbackCapability = true,
}) => {
  const effectiveModel = model || env.geminiModel || 'gemini-3.5-flash';
  const { client, effectiveKey, keyDigest } = getClientForKey(
    apiKey,
    keySource,
    clientFactory
  );
  const totalTimeoutMs =
    typeof timeoutOverride === 'number' && timeoutOverride > 0
      ? timeoutOverride
      : env.geminiTimeoutMs || 60000;

  if (abortSignal?.aborted) {
    throw new AppError(
      'Request was canceled before AI execution.',
      499,
      'REQUEST_ABORTED',
      { errorCategory: 'CLIENT_ABORT' }
    );
  }

  const deadline = Date.now() + totalTimeoutMs;
  const candidateModels = buildCandidateModels(
    effectiveModel,
    fallbackModel,
    allowModelFallback
  );

  const attemptPlan =
    candidateModels.length > 1
      ? [candidateModels[0], candidateModels[0], candidateModels[1]]
      : [candidateModels[0], candidateModels[0], candidateModels[0]];

  let lastError = null;

  for (let i = 0; i < attemptPlan.length; i += 1) {
    const modelForAttempt = attemptPlan[i];
    const isFallbackAttempt = modelForAttempt !== effectiveModel;
    const remainingMs = deadline - Date.now();

    if (remainingMs < 3000) {
      break;
    }

    if (isFallbackAttempt && verifyFallbackCapability) {
      const cached = getCachedModelVerification(keyDigest, modelForAttempt);
      if (cached && cached.verified === false) {
        logSafeGeminiAttempt({
          stage: stageName,
          keySource,
          model: modelForAttempt,
          attempt: `${i + 1}/${attemptPlan.length}`,
          fallbackUsed: true,
          requestedModel: effectiveModel,
          result: `SKIPPED_UNVERIFIED(${cached.errorCode || 'UNAVAILABLE'})`,
          durationMs: 0,
        });
        break;
      }

      if (!cached) {
        const metaStart = Date.now();
        try {
          const fallbackMeta = await runSingleGeminiAttempt({
            client,
            modelName: modelForAttempt,
            effectiveKey,
            keySource,
            stageName: `${stageName} fallback readiness check`,
            timeoutMs: Math.min(5000, Math.max(1500, remainingMs - 3000)),
            abortSignal,
            requestFactory: ({ client: sdkClient, model: targetModel }) =>
              sdkClient.models.get({ model: targetModel }),
          });
          if (
            Array.isArray(fallbackMeta?.supportedActions) &&
            !fallbackMeta.supportedActions.includes('generateContent')
          ) {
            setCachedModelVerification(keyDigest, modelForAttempt, {
              verified: false,
              errorCode: 'AI_MODEL_UNAVAILABLE',
            });
            break;
          }
        } catch (metaErr) {
          if (metaErr?.code === 'REQUEST_ABORTED' || abortSignal?.aborted) {
            throw metaErr;
          }
          setCachedModelVerification(keyDigest, modelForAttempt, {
            verified: false,
            errorCode: metaErr?.code || 'AI_MODEL_UNAVAILABLE',
          });
          logSafeGeminiAttempt({
            stage: stageName,
            keySource,
            model: modelForAttempt,
            attempt: `${i + 1}/${attemptPlan.length}`,
            fallbackUsed: true,
            requestedModel: effectiveModel,
            result: `FALLBACK_PRECHECK_FAILED(${metaErr?.code || 'ERROR'})`,
            durationMs: Date.now() - metaStart,
          });
          break;
        }
      }
    }

    const afterRemainingMs = deadline - Date.now();
    if (afterRemainingMs < 2500) {
      break;
    }

    const attemptsRemainingAfter = attemptPlan.length - 1 - i;
    const perAttemptTimeoutMs =
      attemptsRemainingAfter > 0
        ? Math.min(afterRemainingMs, Math.max(15000, Math.floor(totalTimeoutMs * 0.55)))
        : afterRemainingMs;

    const attemptStart = Date.now();
    try {
      const response = await runSingleGeminiAttempt({
        client,
        modelName: modelForAttempt,
        effectiveKey,
        keySource,
        stageName,
        timeoutMs: perAttemptTimeoutMs,
        abortSignal,
        requestFactory,
      });

      const durationMs = Date.now() - attemptStart;
      setCachedModelVerification(keyDigest, modelForAttempt, { verified: true });
      logSafeGeminiAttempt({
        stage: stageName,
        keySource,
        model: modelForAttempt,
        attempt: `${i + 1}/${attemptPlan.length}`,
        fallbackUsed: isFallbackAttempt,
        requestedModel: effectiveModel,
        result: 'SUCCESS',
        durationMs,
      });

      if (response && typeof response === 'object') {
        Object.defineProperty(response, AI_META_SYMBOL, {
          value: {
            stage: stageName,
            keySource,
            requestedModel: effectiveModel,
            modelUsed: modelForAttempt,
            fallbackUsed: isFallbackAttempt,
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
      const durationMs = Date.now() - attemptStart;

      logSafeGeminiAttempt({
        stage: stageName,
        keySource,
        model: modelForAttempt,
        attempt: `${i + 1}/${attemptPlan.length}`,
        fallbackUsed: isFallbackAttempt,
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

      if (!isRetryableGeminiError(mappedErr)) {
        throw mappedErr;
      }

      if (i === attemptPlan.length - 1) {
        break;
      }

      const nextRemainingMs = deadline - Date.now();
      const baseDelayMs = 700 * 2 ** i;
      const jitterMs = Math.floor(Math.random() * 300);
      const backoffMs = Math.min(2500, baseDelayMs + jitterMs);

      if (nextRemainingMs <= backoffMs + 4000) {
        const nextModel = attemptPlan[i + 1];
        if (nextModel !== modelForAttempt && nextRemainingMs >= 5000) {
          continue;
        }
        break;
      }

      await sleepFn(backoffMs, abortSignal);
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
 * and per-user isolated API key & model resolution.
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
  keySource = 'SERVER_DEFAULT',
  timeoutMs,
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
    timeoutMs,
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
 * reusing per-user isolated API keys, timeouts, and error sanitization.
 */
export const generateContextualChatReply = async ({
  systemInstruction,
  contents,
  temperature = 0.35,
  apiKey,
  model,
  fallbackModel = env.geminiFallbackModel,
  keySource = 'SERVER_DEFAULT',
  timeoutMs,
  stageName = 'AI Context Chat',
  abortSignal,
  clientFactory = null,
}) => {
  const response = await executeGeminiGenerateContent({
    apiKey,
    model,
    fallbackModel,
    keySource,
    timeoutMs,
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

  return replyText.trim();
};

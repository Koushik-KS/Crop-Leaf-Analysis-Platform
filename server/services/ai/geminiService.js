import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import env from '../../config/env.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  SUPPORTED_GEMINI_MODELS,
} from '../../config/constants.js';
import AppError from '../../utils/AppError.js';

const clientCache = new Map();
const SUPPORTED_GEMINI_MODEL_IDS = new Set(SUPPORTED_GEMINI_MODELS.map((m) => m.id));

const getClientForKey = (apiKeyOverride) => {
  const effectiveKey =
    typeof apiKeyOverride === 'string' && apiKeyOverride.trim()
      ? apiKeyOverride.trim()
      : env.geminiApiKey;

  if (!effectiveKey) {
    throw new AppError(
      'AI analysis service is not configured. Configure server GEMINI_API_KEY or save a personal Gemini API key.',
      503,
      'AI_NOT_CONFIGURED'
    );
  }

  const keyDigest = crypto.createHash('sha256').update(effectiveKey).digest('hex');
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

const logDevGeminiDiagnostic = (err, modelName, effectiveKey) => {
  if (env.nodeEnv !== 'development') return;
  const status = err?.status || err?.statusCode || 'N/A';
  const name = err?.name || 'Error';
  const safeMsg = sanitizeProviderMessage(err?.message, effectiveKey);
  console.error(
    `[GeminiService Error] model=${modelName} name=${name} status=${status} message=${safeMsg}`
  );
};

const mapGeminiError = (
  err,
  modelName = env.geminiModel,
  effectiveKey = '',
  stageName = 'AI image analysis'
) => {
  if (err instanceof AppError) {
    return err;
  }

  logDevGeminiDiagnostic(err, modelName, effectiveKey);

  const status = err?.status || err?.statusCode || 0;
  const msg = String(err?.message || '').toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('permission_denied')
  ) {
    return new AppError(
      'Gemini API authentication failed. Verify that your Gemini API key is valid and active.',
      502,
      'AI_AUTH_ERROR'
    );
  }

  if (
    status === 404 ||
    msg.includes('not_found') ||
    msg.includes('no longer available') ||
    msg.includes('not found for api version')
  ) {
    return new AppError(
      `Configured Gemini model "${modelName}" is unavailable. Select a supported Gemini model in Settings.`,
      502,
      'AI_MODEL_UNAVAILABLE'
    );
  }

  if (
    status === 429 ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit')
  ) {
    return new AppError(
      'AI service rate limit or quota exceeded. Please try again later.',
      429,
      'AI_RATE_LIMIT'
    );
  }

  if (err?.name === 'AbortError' || msg.includes('timed out') || msg.includes('timeout')) {
    return new AppError(
      `${stageName} timed out waiting for the Gemini model. Please retry without changing your image.`,
      504,
      'AI_TIMEOUT'
    );
  }

  if (
    status === 400 ||
    msg.includes('invalid_argument')
  ) {
    return new AppError(
      'The AI service could not process this image or request format. Please upload a clear JPG, PNG, or WEBP image.',
      400,
      'AI_INVALID_REQUEST'
    );
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('fetch failed') ||
    msg.includes('econnreset') ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('enotfound')
  ) {
    return new AppError(
      'AI analysis service is temporarily unavailable due to high demand. Please try again shortly.',
      503,
      'AI_UNAVAILABLE'
    );
  }

  return new AppError(
    'Unable to complete AI image analysis at this time.',
    502,
    'AI_SERVICE_ERROR'
  );
};

const isRetryableGeminiError = (mappedErr) =>
  mappedErr?.code === 'AI_UNAVAILABLE' || mappedErr?.code === 'AI_TIMEOUT';

const buildCandidateModels = (primaryModel, fallbackModel, allowModelFallback = true) => {
  const candidates = [primaryModel];
  if (
    allowModelFallback &&
    typeof fallbackModel === 'string' &&
    fallbackModel.trim() &&
    fallbackModel.trim() !== primaryModel &&
    SUPPORTED_GEMINI_MODEL_IDS.has(fallbackModel.trim())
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
      reject(new AppError('Client disconnected before AI analysis finished.', 499, 'REQUEST_ABORTED'));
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
        reject(new AppError('Client disconnected before AI analysis finished.', 499, 'REQUEST_ABORTED'));
      };
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }
  });

const runSingleGeminiAttempt = async ({
  client,
  modelName,
  effectiveKey,
  stageName,
  timeoutMs,
  abortSignal,
  requestFactory,
}) => {
  if (abortSignal?.aborted) {
    throw new AppError('Client disconnected before AI analysis finished.', 499, 'REQUEST_ABORTED');
  }

  const controller = new AbortController();
  let timeoutId;
  let onExternalAbort;

  const abortPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(
        new AppError(
          `${stageName} timed out after ${Math.round(timeoutMs / 1000)}s waiting for the Gemini model. Please retry.`,
          504,
          'AI_TIMEOUT'
        )
      );
    }, timeoutMs);

    if (abortSignal) {
      onExternalAbort = () => {
        clearTimeout(timeoutId);
        controller.abort();
        reject(new AppError('Client disconnected before AI analysis finished.', 499, 'REQUEST_ABORTED'));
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
        'REQUEST_ABORTED'
      );
    }
    throw mapGeminiError(err, modelName, effectiveKey, stageName);
  } finally {
    clearTimeout(timeoutId);
    if (abortSignal && onExternalAbort) {
      abortSignal.removeEventListener('abort', onExternalAbort);
    }
  }
};

/**
 * Verifies BOTH Gemini model availability AND live minimal generateContent execution.
 * Prevents reporting "Connected" when the selected model fails generation (e.g. 503/404).
 */
export const testGeminiConnection = async ({
  apiKey,
  model,
  timeoutMs = 15000,
} = {}) => {
  const effectiveModel = model || env.geminiModel || 'gemini-3.5-flash';
  const { client, effectiveKey } = getClientForKey(apiKey);
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;

  const getRemainingMs = () => Math.max(0, deadline - Date.now());

  const modelMeta = await runSingleGeminiAttempt({
    client,
    modelName: effectiveModel,
    effectiveKey,
    stageName: 'Gemini model metadata check',
    timeoutMs: getRemainingMs(),
    requestFactory: ({ client: sdkClient, model: targetModel }) =>
      sdkClient.models.get({ model: targetModel }),
  });

  const generationBudgetMs = getRemainingMs();
  if (generationBudgetMs < 1500) {
    throw new AppError(
      'Gemini key verification timed out before generation check completed. Please try again.',
      504,
      'AI_TIMEOUT'
    );
  }

  await runSingleGeminiAttempt({
    client,
    modelName: effectiveModel,
    effectiveKey,
    stageName: 'Gemini generation test',
    timeoutMs: generationBudgetMs,
    requestFactory: ({ client: sdkClient, model: targetModel, signal }) =>
      sdkClient.models.generateContent({
        model: targetModel,
        contents: 'Reply with OK.',
        config: {
          abortSignal: signal,
          temperature: 0,
          maxOutputTokens: 8,
        },
      }),
  });

  return {
    connected: true,
    generationVerified: true,
    model: modelMeta?.name?.replace(/^models\//, '') || effectiveModel,
    latencyMs: Date.now() - startedAt,
  };
};

/**
 * Shared execution wrapper for Gemini generateContent calls with:
 * - bounded per-attempt and total stage deadlines
 * - bounded exponential backoff retry ONLY for transient 503/504 availability errors
 * - explicit verified fallback model execution if primary model exhausts transient retries
 * - strict client abort cancellation
 */
const executeGeminiGenerateContent = async ({
  apiKey,
  model,
  fallbackModel = env.geminiFallbackModel,
  allowModelFallback = true,
  timeoutMs: timeoutOverride,
  stageName = 'AI request',
  abortSignal,
  requestFactory,
}) => {
  const effectiveModel = model || env.geminiModel || 'gemini-3.5-flash';
  const { client, effectiveKey } = getClientForKey(apiKey);
  const totalTimeoutMs =
    typeof timeoutOverride === 'number' && timeoutOverride > 0
      ? timeoutOverride
      : env.geminiTimeoutMs || 60000;

  if (abortSignal?.aborted) {
    throw new AppError('Request was canceled before AI execution.', 499, 'REQUEST_ABORTED');
  }

  const deadline = Date.now() + totalTimeoutMs;
  const candidateModels = buildCandidateModels(
    effectiveModel,
    fallbackModel,
    allowModelFallback
  );

  // Build explicit bounded attempt schedule:
  // Up to 2 attempts on primary model, then 1 attempt on verified fallback model (or up to 3 on primary if no distinct fallback).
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

    const attemptsRemainingAfter = attemptPlan.length - 1 - i;
    const perAttemptTimeoutMs =
      attemptsRemainingAfter > 0
        ? Math.min(remainingMs, Math.max(15000, Math.floor(totalTimeoutMs * 0.55)))
        : remainingMs;

    if (i > 0) {
      console.warn(
        `[GeminiService Retry] stage="${stageName}" attempt=${i + 1}/${attemptPlan.length} model=${modelForAttempt}${isFallbackAttempt ? ' (configured fallback)' : ''}`
      );
    }

    try {
      return await runSingleGeminiAttempt({
        client,
        modelName: modelForAttempt,
        effectiveKey,
        stageName,
        timeoutMs: perAttemptTimeoutMs,
        abortSignal,
        requestFactory,
      });
    } catch (mappedErr) {
      lastError = mappedErr;

      if (mappedErr?.code === 'REQUEST_ABORTED' || abortSignal?.aborted) {
        throw mappedErr;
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
        // Not enough budget left to sleep + retry meaningfully.
        // If the next attempt is a distinct fallback model and >= 5s remain, skip sleep and try fallback immediately.
        const nextModel = attemptPlan[i + 1];
        if (nextModel !== modelForAttempt && nextRemainingMs >= 5000) {
          continue;
        }
        break;
      }

      await abortableSleep(backoffMs, abortSignal);
    }
  }

  throw (
    lastError ||
    new AppError(
      `${stageName} timed out waiting for the Gemini model. Please retry.`,
      504,
      'AI_TIMEOUT'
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
  timeoutMs,
  stageName = 'AI image analysis',
  abortSignal,
}) => {
  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    throw new AppError('Uploaded image buffer is empty or invalid.', 400, 'INVALID_IMAGE');
  }
  const rawMime = String(mimeType || '').toLowerCase().trim();
  if (!ALLOWED_IMAGE_MIME_TYPES.includes(rawMime)) {
    throw new AppError(
      'Unsupported image format. Upload JPEG, PNG, or WEBP.',
      400,
      'INVALID_FILE_TYPE'
    );
  }
  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

  const base64Image = imageBuffer.toString('base64');

  const response = await executeGeminiGenerateContent({
    apiKey,
    model,
    timeoutMs,
    stageName,
    abortSignal,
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
      'AI_MALFORMED_RESPONSE'
    );
  }

  try {
    return JSON.parse(stripJsonCodeFence(rawText));
  } catch {
    throw new AppError(
      'AI returned malformed structured data.',
      502,
      'AI_MALFORMED_RESPONSE'
    );
  }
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
  timeoutMs,
  stageName = 'AI Context Chat',
  abortSignal,
}) => {
  const response = await executeGeminiGenerateContent({
    apiKey,
    model,
    timeoutMs,
    stageName,
    abortSignal,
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
      'AI_MALFORMED_RESPONSE'
    );
  }

  return replyText.trim();
};

import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import env from '../../config/env.js';
import AppError from '../../utils/AppError.js';

const clientCache = new Map();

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

const stripJsonCodeFence = (rawText) => {
  const trimmed = rawText.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
};

const sanitizeProviderMessage = (rawMessage, effectiveKey = '') => {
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
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    msg.includes('unavailable') ||
    msg.includes('fetch failed') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound')
  ) {
    return new AppError(
      'AI analysis service is temporarily unavailable. Please try again shortly.',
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

/**
 * Lightweight metadata check against real Gemini API without generating tokens/quota waste.
 */
export const testGeminiConnection = async ({
  apiKey,
  model,
  timeoutMs = 12000,
} = {}) => {
  const effectiveModel = model || env.geminiModel || 'gemini-3.5-flash';
  const { client, effectiveKey } = getClientForKey(apiKey);
  const startedAt = Date.now();

  let timeoutId;
  const timeoutPromise = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new AppError(
          'Gemini key verification timed out. Check network connectivity and try again.',
          504,
          'AI_TIMEOUT'
        )
      );
    }, timeoutMs);
  });

  try {
    const modelMeta = await Promise.race([
      client.models.get({ model: effectiveModel }),
      timeoutPromise,
    ]);

    return {
      connected: true,
      model: modelMeta?.name?.replace(/^models\//, '') || effectiveModel,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    throw mapGeminiError(err, effectiveModel, effectiveKey);
  } finally {
    clearTimeout(timeoutId);
  }
};

/**
 * Shared execution wrapper for Gemini generateContent calls with timeout + client disconnect handling.
 */
const executeGeminiGenerateContent = async ({
  apiKey,
  model,
  timeoutMs: timeoutOverride,
  stageName = 'AI request',
  abortSignal,
  requestFactory,
}) => {
  const effectiveModel = model || env.geminiModel || 'gemini-3.5-flash';
  const { client, effectiveKey } = getClientForKey(apiKey);
  const timeoutMs =
    typeof timeoutOverride === 'number' && timeoutOverride > 0
      ? timeoutOverride
      : env.geminiTimeoutMs || 60000;

  if (abortSignal?.aborted) {
    throw new AppError('Request was canceled before AI execution.', 499, 'REQUEST_ABORTED');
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
      requestFactory({ client, model: effectiveModel, signal: controller.signal }),
      abortPromise,
    ]);
  } catch (err) {
    throw mapGeminiError(err, effectiveModel, effectiveKey, stageName);
  } finally {
    clearTimeout(timeoutId);
    if (abortSignal && onExternalAbort) {
      abortSignal.removeEventListener('abort', onExternalAbort);
    }
  }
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
              mimeType,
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

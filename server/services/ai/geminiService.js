import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import env from '../../config/env.js';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  SUPPORTED_GEMINI_MODELS,
} from '../../config/constants.js';
import AppError from '../../utils/AppError.js';

export const AI_META_SYMBOL = Symbol('geminiExecutionMeta');

export const DEFAULT_ATTEMPT_TIMEOUT_MS = env.geminiAttemptTimeoutMs || 14000;
export const DEFAULT_STAGE_TIMEOUT_MS = env.geminiTimeoutMs || 45000;
export const MIN_ATTEMPT_BUDGET_MS = 3500;
const DISCOVERY_TIMEOUT_MS = 6000;
const DISCOVERY_TTL_MS = 20 * 60 * 1000;
const MODEL_VERIFICATION_TTL_MS = 10 * 60 * 1000;

const COOLDOWN_MS_MODEL_TRANSIENT = 20000;
const COOLDOWN_MS_MODEL_QUOTA = 45000;
const COOLDOWN_MS_MODEL_UNAVAILABLE = 15 * 60 * 1000;
const COOLDOWN_MS_KEY_QUOTA = 45000;
const COOLDOWN_MS_KEY_AUTH = 5 * 60 * 1000;
const SHARED_QUOTA_WINDOW_MS = 60000;

const clientCache = new Map();
const discoveryCache = new Map(); // keyDigest -> { models, fetchedAt, expiresAt, source }
const lastKnownValidDiscovery = new Map(); // keyDigest -> { models, updatedAt }
const keyHealthMap = new Map(); // keyDigest -> { status, cooldownUntil, lastErrorCode, lastErrorCategory, recentQuotaModels: Map<model, ts>, updatedAt }
const modelHealthMap = new Map(); // `${keyDigest}:${model}` -> { status, verified, cooldownUntil, lastErrorCode, lastErrorCategory, structuredJsonVerified, visionVerified, updatedAt }
const runtimeTelemetryMap = new Map(); // scopeKey ('global' | userId) -> telemetry snapshot

const DIAGNOSTIC_TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Non-agricultural / non-JSON / deprecated / audio / image-generation / robotics models excluded from eligible list
const EXCLUDED_MODEL_PATTERNS = [
  /^gemini-1\./i,
  /^gemini-2\.0-/i,
  /^gemini-2\.5-pro$/i,
  /^gemini-2\.5-flash$/i,
  /^gemini-2\.5-flash-lite$/i,
  /embedding/i,
  /-tts\b/i,
  /transcribe/i,
  /-image\b/i,
  /image-preview/i,
  /imagen/i,
  /veo/i,
  /nano-banana/i,
  /aqa/i,
  /robotics/i,
  /computer-use/i,
  /customtools/i,
  /omni/i,
  /argon/i,
];

const PREFERRED_DISCOVERY_RANK = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-3.6-flash',
  'gemini-3.7-flash',
  'gemini-3.8-flash',
  'gemini-pro-latest',
  'gemini-3.1-pro-preview',
];

export const getBaselineModelCatalog = () => {
  const ordered = [
    ...SUPPORTED_GEMINI_MODELS.map((m) => m.id),
    env.geminiModel,
    env.geminiFallbackModel,
  ].filter((id) => typeof id === 'string' && id.trim());
  return Array.from(new Set(ordered.map((id) => id.trim())));
};

const normalizeModelId = (rawName) =>
  String(rawName || '')
    .trim()
    .replace(/^models\//i, '');

export const isCompatibleGeminiModel = (modelObj) => {
  const id = typeof modelObj === 'string' ? normalizeModelId(modelObj) : normalizeModelId(modelObj?.name);
  if (!id || !id.toLowerCase().includes('gemini')) {
    return false;
  }

  if (
    typeof modelObj === 'object' &&
    Array.isArray(modelObj.supportedActions) &&
    !modelObj.supportedActions.includes('generateContent')
  ) {
    return false;
  }

  if (EXCLUDED_MODEL_PATTERNS.some((pattern) => pattern.test(id))) {
    return false;
  }

  return true;
};

const scoreDiscoveredModel = (modelId) => {
  const exactIdx = PREFERRED_DISCOVERY_RANK.indexOf(modelId);
  if (exactIdx !== -1) return exactIdx;
  if (/lite/i.test(modelId) && !/preview/i.test(modelId)) return 50;
  if (/flash/i.test(modelId) && !/preview/i.test(modelId)) return 60;
  if (/preview/i.test(modelId)) return 80;
  return 100;
};

const getKeyDigest = (apiKey) =>
  crypto.createHash('sha256').update(String(apiKey || '')).digest('hex');

const parseProviderRetryDelayMs = (err, fallbackMs = COOLDOWN_MS_MODEL_QUOTA) => {
  const raw =
    err?.retryDelay ||
    err?.error?.details?.find?.((d) => d?.retryDelay)?.retryDelay ||
    String(err?.message || '');
  const match = String(raw).match(/(\d+(?:\.\d+)?)s\b/i);
  if (!match) return fallbackMs;
  const parsedMs = Math.round(Number(match[1]) * 1000);
  if (!Number.isFinite(parsedMs) || parsedMs <= 0) return fallbackMs;
  return Math.min(Math.max(parsedMs, 15000), 90000);
};

/**
 * Inspects @google/genai 429 error details to distinguish model-specific RPM limits
 * from account/project-wide quota exhaustion.
 */
export const detectQuotaScope = (err, modelName, existingRecord = null) => {
  const rawMessage = String(err?.message || '');
  const lower = rawMessage.toLowerCase();
  const details = Array.isArray(err?.error?.details) ? err.error.details : [];

  const mentionedModels = new Set();
  let mentionsProjectQuotaId = false;
  let hasZeroQuotaValue = false;

  for (const detail of details) {
    const violations = Array.isArray(detail?.violations) ? detail.violations : [];
    for (const v of violations) {
      const qId = String(v?.quotaId || '');
      const dimModel = v?.quotaDimensions?.model;
      if (dimModel) mentionedModels.add(normalizeModelId(dimModel));
      if (String(v?.quotaValue) === '0') hasZeroQuotaValue = true;
      if (/perproject(?!.*permodel)/i.test(qId)) {
        mentionsProjectQuotaId = true;
      }
    }
  }

  if (
    mentionsProjectQuotaId ||
    lower.includes('billing') ||
    lower.includes('exceeded your current quota, please check your plan') &&
      (hasZeroQuotaValue || (!lower.includes('per_model') && !lower.includes('permodel') && !lower.includes('model:')))
  ) {
    // However, free-tier errors with "PerProjectPerModel" and a model quotaDimension target a specific model first
    if (!lower.includes('perprojectpermodel') && !lower.includes('"model"')) {
      return { scope: 'PROJECT_SHARED', mentionedModels: Array.from(mentionedModels) };
    }
  }

  // Track distinct models hitting 429 on this same key within 60s -> indicates shared project exhaustion
  const now = Date.now();
  const recentQuotaModels = new Map(existingRecord?.recentQuotaModels || []);
  for (const [m, ts] of recentQuotaModels.entries()) {
    if (now - ts > SHARED_QUOTA_WINDOW_MS) {
      recentQuotaModels.delete(m);
    }
  }
  const activeHitModel = normalizeModelId(
    Array.from(mentionedModels)[0] || modelName || 'unknown'
  );
  recentQuotaModels.set(activeHitModel, now);

  if (recentQuotaModels.size >= 2) {
    return {
      scope: 'PROJECT_SHARED',
      mentionedModels: Array.from(recentQuotaModels.keys()),
      recentQuotaModels,
    };
  }

  return {
    scope: 'MODEL_SPECIFIC',
    mentionedModels: [activeHitModel],
    recentQuotaModels,
  };
};

export const getModelHealthSnapshot = (apiKey, modelName) => {
  const normalizedModel = normalizeModelId(modelName);
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim() || !normalizedModel) {
    return {
      model: normalizedModel,
      status: 'UNKNOWN',
      eligible: false,
      cooldownRemainingMs: 0,
      lastErrorCode: null,
    };
  }

  const keyDigest = getKeyDigest(apiKey.trim());
  const rec = modelHealthMap.get(`${keyDigest}:${normalizedModel}`);
  if (!rec) {
    return {
      model: normalizedModel,
      status: 'READY',
      eligible: true,
      cooldownRemainingMs: 0,
      lastErrorCode: null,
      verified: false,
    };
  }

  const cooldownRemainingMs = Math.max(0, (rec.cooldownUntil || 0) - Date.now());
  if (cooldownRemainingMs === 0 && rec.cooldownUntil > 0 && rec.status !== 'HEALTHY') {
    return {
      model: normalizedModel,
      status: 'COOLDOWN_EXPIRED',
      eligible: true,
      cooldownRemainingMs: 0,
      lastErrorCode: rec.lastErrorCode || null,
      verified: Boolean(rec.verified),
    };
  }

  return {
    model: normalizedModel,
    status: rec.status,
    eligible: cooldownRemainingMs === 0,
    cooldownRemainingMs,
    lastErrorCode: rec.lastErrorCode || null,
    verified: Boolean(rec.verified),
  };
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
      lastModel: null,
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
      lastModel: null,
    };
  }

  const cooldownRemainingMs = Math.max(0, (record.cooldownUntil || 0) - Date.now());
  if (cooldownRemainingMs === 0 && record.cooldownUntil > 0 && record.status !== 'HEALTHY') {
    return {
      status: 'COOLDOWN_EXPIRED',
      eligible: true,
      cooldownRemainingMs: 0,
      lastErrorCode: record.lastErrorCode || null,
      lastErrorCategory: record.lastErrorCategory || null,
      lastCheckedAt: record.updatedAt || null,
      lastModel: record.lastModel || null,
    };
  }

  return {
    status: record.status,
    eligible: cooldownRemainingMs === 0,
    cooldownRemainingMs,
    lastErrorCode: record.lastErrorCode || null,
    lastErrorCategory: record.lastErrorCategory || null,
    lastCheckedAt: record.updatedAt || null,
    lastModel: record.lastModel || null,
  };
};

const markModelSuccess = (
  keyDigest,
  modelName,
  { structuredJsonVerified = false, visionVerified = false } = {}
) => {
  const normalizedModel = normalizeModelId(modelName);
  const key = `${keyDigest}:${normalizedModel}`;
  const prev = modelHealthMap.get(key);
  modelHealthMap.set(key, {
    status: 'HEALTHY',
    verified: true,
    cooldownUntil: 0,
    lastErrorCode: null,
    lastErrorCategory: null,
    structuredJsonVerified: structuredJsonVerified || Boolean(prev?.structuredJsonVerified),
    visionVerified: visionVerified || Boolean(prev?.visionVerified),
    updatedAt: new Date().toISOString(),
  });

  // Also restore key-level health cleanly
  keyHealthMap.set(keyDigest, {
    status: 'HEALTHY',
    cooldownUntil: 0,
    lastErrorCode: null,
    lastErrorCategory: null,
    lastModel: normalizedModel,
    recentQuotaModels: new Map(),
    updatedAt: new Date().toISOString(),
  });
};

const markKeyOrModelFailure = (keyDigest, modelName, mappedErr, rawErr = null) => {
  const code = mappedErr?.code;
  const normalizedModel = normalizeModelId(modelName);

  if (
    !code ||
    code === 'AI_INVALID_REQUEST' ||
    code === 'REQUEST_ABORTED'
  ) {
    return { keyBlocked: false, modelBlocked: false };
  }

  const existingKeyRec = keyHealthMap.get(keyDigest);

  // Key-wide credential failures invalidate all models on that key immediately
  if (code === 'AI_AUTH_ERROR' || code === 'AI_PERMISSION_DENIED') {
    keyHealthMap.set(keyDigest, {
      status: 'INVALID_CREDENTIALS',
      cooldownUntil: Date.now() + COOLDOWN_MS_KEY_AUTH,
      lastErrorCode: code,
      lastErrorCategory: mappedErr?.errorCategory || 'AUTHENTICATION',
      lastModel: existingKeyRec?.lastModel || null,
      recentQuotaModels: new Map(),
      updatedAt: new Date().toISOString(),
    });
    return { keyBlocked: true, modelBlocked: true };
  }

  // Quota failures: distinguish model-specific RPM limit vs shared project quota
  if (code === 'AI_RATE_LIMIT') {
    const cooldownMs = parseProviderRetryDelayMs(rawErr, COOLDOWN_MS_MODEL_QUOTA);
    const scopeInfo = detectQuotaScope(rawErr, normalizedModel, existingKeyRec);

    for (const m of scopeInfo.mentionedModels) {
      modelHealthMap.set(`${keyDigest}:${m}`, {
        status: 'QUOTA_EXCEEDED',
        verified: false,
        cooldownUntil: Date.now() + cooldownMs,
        lastErrorCode: code,
        lastErrorCategory: 'QUOTA_EXCEEDED',
        updatedAt: new Date().toISOString(),
      });
    }

    if (scopeInfo.scope === 'PROJECT_SHARED') {
      keyHealthMap.set(keyDigest, {
        status: 'QUOTA_EXCEEDED',
        cooldownUntil: Date.now() + Math.max(cooldownMs, COOLDOWN_MS_KEY_QUOTA),
        lastErrorCode: code,
        lastErrorCategory: 'QUOTA_EXCEEDED',
        lastModel: existingKeyRec?.lastModel || null,
        recentQuotaModels: scopeInfo.recentQuotaModels || new Map(),
        updatedAt: new Date().toISOString(),
      });
      return { keyBlocked: true, modelBlocked: true };
    }

    // Single-model quota only: record recent hit on key without blocking other healthy models on this key
    keyHealthMap.set(keyDigest, {
      status: existingKeyRec?.status === 'HEALTHY' ? 'HEALTHY' : 'READY',
      cooldownUntil: 0,
      lastErrorCode: code,
      lastErrorCategory: 'QUOTA_EXCEEDED',
      lastModel: existingKeyRec?.lastModel || null,
      recentQuotaModels: scopeInfo.recentQuotaModels || new Map(),
      updatedAt: new Date().toISOString(),
    });
    return { keyBlocked: false, modelBlocked: true };
  }

  // Permanent/long model unavailability for this API key (404 / lacks generateContent)
  if (code === 'AI_MODEL_UNAVAILABLE') {
    modelHealthMap.set(`${keyDigest}:${normalizedModel}`, {
      status: 'UNAVAILABLE_MODEL',
      verified: false,
      cooldownUntil: Date.now() + COOLDOWN_MS_MODEL_UNAVAILABLE,
      lastErrorCode: code,
      lastErrorCategory: 'MODEL_UNAVAILABLE',
      updatedAt: new Date().toISOString(),
    });
    return { keyBlocked: false, modelBlocked: true };
  }

  // Recoverable per-model transient failures (503, 500, 502, 504, malformed JSON) -> short cooldown, NEVER permanent blacklist
  const transientStatus =
    code === 'AI_TIMEOUT'
      ? 'TIMED_OUT'
      : code === 'AI_MALFORMED_RESPONSE'
        ? 'INVALID_JSON'
        : 'TEMPORARILY_UNAVAILABLE';

  modelHealthMap.set(`${keyDigest}:${normalizedModel}`, {
    status: transientStatus,
    verified: false,
    cooldownUntil: Date.now() + COOLDOWN_MS_MODEL_TRANSIENT,
    lastErrorCode: code,
    lastErrorCategory: mappedErr?.errorCategory || 'PROVIDER_OVERLOAD',
    updatedAt: new Date().toISOString(),
  });
  return { keyBlocked: false, modelBlocked: true };
};

export const recordRuntimeTelemetry = (scopeKey = 'global', telemetry) => {
  if (!telemetry) return;
  const payload = {
    ...telemetry,
    updatedAt: new Date().toISOString(),
  };
  runtimeTelemetryMap.set('global', payload);
  if (scopeKey && scopeKey !== 'global') {
    runtimeTelemetryMap.set(String(scopeKey), payload);
  }
};

export const getLastRuntimeTelemetry = (scopeKey = 'global') =>
  (scopeKey && runtimeTelemetryMap.get(String(scopeKey))) ||
  runtimeTelemetryMap.get('global') ||
  null;

export const clearKeyCooldownForKey = (apiKey) => {
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) return;
  const keyDigest = getKeyDigest(apiKey.trim());
  keyHealthMap.delete(keyDigest);
  discoveryCache.delete(keyDigest);
  for (const cacheKey of modelHealthMap.keys()) {
    if (cacheKey.startsWith(`${keyDigest}:`)) {
      modelHealthMap.delete(cacheKey);
    }
  }
};

export const clearGeminiCaches = () => {
  clientCache.clear();
  discoveryCache.clear();
  lastKnownValidDiscovery.clear();
  keyHealthMap.clear();
  modelHealthMap.clear();
  runtimeTelemetryMap.clear();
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
      `Gemini model "${modelName}" is unavailable or unsupported for this API key.`,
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
      'Gemini API quota or rate limit exceeded across eligible models/keys. Please wait briefly or verify backup quota.',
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
      `Gemini encountered a temporary provider error on model "${modelName}". Please try again.`,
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

  const effectiveTimeoutMs = Math.max(100, Number(timeoutMs) || DEFAULT_ATTEMPT_TIMEOUT_MS);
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
      requestFactory({
        client,
        model: modelName,
        signal: controller.signal,
        timeoutMs: effectiveTimeoutMs,
      }),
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
    if (controller.signal.aborted) {
      throw new AppError(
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
 * Discovers generateContent-compatible Gemini models for a specific API key with caching
 * and safe fallback to the last known valid list on transient discovery failures.
 */
export const discoverEligibleModelsForKey = async ({
  apiKey,
  keySource = 'PRIMARY_ENV',
  forceRefresh = false,
  timeoutMs = DISCOVERY_TIMEOUT_MS,
  abortSignal = null,
  clientFactory = null,
} = {}) => {
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
    return {
      models: getBaselineModelCatalog(),
      source: 'BASELINE_UNCONFIGURED',
      stale: true,
      fetchedAt: null,
    };
  }

  const trimmedKey = apiKey.trim();
  const keyDigest = getKeyDigest(trimmedKey);
  const cached = discoveryCache.get(keyDigest);

  if (!forceRefresh && cached && cached.expiresAt > Date.now()) {
    return {
      models: cached.models,
      source: cached.source,
      stale: false,
      fetchedAt: cached.fetchedAt,
    };
  }

  // If key is already known invalid credentials, avoid spamming models.list
  const keyHealth = getKeyHealthSnapshot(trimmedKey);
  if (keyHealth.status === 'INVALID_CREDENTIALS' && !forceRefresh) {
    const lastKnown = lastKnownValidDiscovery.get(keyDigest);
    return {
      models: lastKnown?.models || getBaselineModelCatalog(),
      source: lastKnown ? 'LAST_KNOWN' : 'BASELINE_FALLBACK',
      stale: true,
      fetchedAt: lastKnown?.updatedAt || null,
    };
  }

  const { client, effectiveKey } = getClientForKey(trimmedKey, keySource, clientFactory);
  if (typeof client?.models?.list !== 'function') {
    const lastKnown = lastKnownValidDiscovery.get(keyDigest);
    return {
      models: lastKnown?.models || getBaselineModelCatalog(),
      source: lastKnown ? 'LAST_KNOWN' : 'BASELINE_FALLBACK',
      stale: true,
      fetchedAt: lastKnown?.updatedAt || null,
    };
  }
  const controller = new AbortController();
  let timer;
  let onExternalAbort;

  const listWork = async () => {
    const pager = await client.models.list({
      config: {
        abortSignal: controller.signal,
        httpOptions: { timeout: timeoutMs },
      },
    });
    const discovered = [];
    for await (const modelObj of pager) {
      if (isCompatibleGeminiModel(modelObj)) {
        discovered.push(normalizeModelId(modelObj.name));
      }
      if (discovered.length >= 60) break;
    }
    return discovered;
  };

  try {
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new AppError('Model discovery timed out.', 504, 'AI_TIMEOUT'));
      }, timeoutMs);
      if (abortSignal) {
        onExternalAbort = () => {
          clearTimeout(timer);
          controller.abort();
          reject(new AppError('Client disconnected during model discovery.', 499, 'REQUEST_ABORTED'));
        };
        abortSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    });

    const rawDiscovered = await Promise.race([listWork(), timeoutPromise]);
    const uniqueSorted = Array.from(new Set(rawDiscovered)).sort(
      (a, b) => scoreDiscoveredModel(a) - scoreDiscoveredModel(b)
    );

    const finalModels = uniqueSorted.length > 0 ? uniqueSorted : getBaselineModelCatalog();
    const fetchedAt = new Date().toISOString();

    discoveryCache.set(keyDigest, {
      models: finalModels,
      source: uniqueSorted.length > 0 ? 'LIVE_DISCOVERED' : 'BASELINE_FALLBACK',
      fetchedAt,
      expiresAt: Date.now() + DISCOVERY_TTL_MS,
    });
    if (uniqueSorted.length > 0) {
      lastKnownValidDiscovery.set(keyDigest, {
        models: finalModels,
        updatedAt: fetchedAt,
      });
    }

    return {
      models: finalModels,
      source: uniqueSorted.length > 0 ? 'LIVE_DISCOVERED' : 'BASELINE_FALLBACK',
      stale: false,
      fetchedAt,
    };
  } catch (err) {
    if (err?.code === 'REQUEST_ABORTED' || abortSignal?.aborted) {
      throw err;
    }
    const mapped = mapGeminiError(err, 'models.list', effectiveKey, 'Model discovery', {
      keySource,
    });
    if (mapped.code === 'AI_AUTH_ERROR' || mapped.code === 'AI_PERMISSION_DENIED') {
      markKeyOrModelFailure(keyDigest, 'models.list', mapped, err);
    }

    const lastKnown = lastKnownValidDiscovery.get(keyDigest);
    const fallbackModels = lastKnown?.models || getBaselineModelCatalog();

    // Cache brief negative backoff so transient discovery failure does not hammer API on back-to-back calls
    discoveryCache.set(keyDigest, {
      models: fallbackModels,
      source: lastKnown ? 'LAST_KNOWN' : 'BASELINE_FALLBACK',
      fetchedAt: lastKnown?.updatedAt || null,
      expiresAt: Date.now() + 60000,
    });

    return {
      models: fallbackModels,
      source: lastKnown ? 'LAST_KNOWN' : 'BASELINE_FALLBACK',
      stale: true,
      fetchedAt: lastKnown?.updatedAt || null,
      errorCode: mapped.code,
    };
  } finally {
    clearTimeout(timer);
    if (abortSignal && onExternalAbort) {
      abortSignal.removeEventListener('abort', onExternalAbort);
    }
  }
};

export const getKeyDiscoverySnapshot = (apiKey) => {
  if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
    return {
      models: [],
      eligibleModels: [],
      eligibleModelCount: 0,
      source: 'NOT_CONFIGURED',
      fetchedAt: null,
    };
  }

  const trimmedKey = apiKey.trim();
  const keyDigest = getKeyDigest(trimmedKey);
  const cached = discoveryCache.get(keyDigest);
  const lastKnown = lastKnownValidDiscovery.get(keyDigest);
  const models = cached?.models || lastKnown?.models || getBaselineModelCatalog();
  const eligibleModels = models.filter((m) => getModelHealthSnapshot(trimmedKey, m).eligible);

  return {
    models,
    eligibleModels,
    eligibleModelCount: eligibleModels.length,
    source: cached?.source || (lastKnown ? 'LAST_KNOWN' : 'BASELINE_CATALOG'),
    fetchedAt: cached?.fetchedAt || lastKnown?.updatedAt || null,
  };
};

/**
 * Selects ordered candidate models for one API key:
 * - Never repeats the same model for that key
 * - Excludes models currently in active cooldown when healthy alternatives exist
 * - In Automatic Mode: prefers currently HEALTHY/READY models (preferred first if healthy)
 * - In Manual Override Mode: tries manual preferredModel first (unless permanently dead/quota-blocked), then alternatives
 */
export const buildOrderedModelsForKey = ({
  apiKey,
  discoveredModels = [],
  preferredModel = null,
  fallbackModel = env.geminiFallbackModel,
  autoModelSelection = true,
}) => {
  const poolSet = new Set();

  const addIfCompatible = (m) => {
    const clean = normalizeModelId(m);
    if (clean && isCompatibleGeminiModel(clean)) {
      poolSet.add(clean);
    }
  };

  // Manual override preferred model goes first if valid
  if (preferredModel) addIfCompatible(preferredModel);
  if (fallbackModel) addIfCompatible(fallbackModel);
  for (const m of discoveredModels) addIfCompatible(m);
  for (const m of getBaselineModelCatalog()) addIfCompatible(m);

  const allCandidates = Array.from(poolSet);
  const healthyReady = [];
  const transientCooldown = [];
  const hardBlocked = [];

  for (const m of allCandidates) {
    const mh = getModelHealthSnapshot(apiKey, m);
    if (mh.eligible) {
      healthyReady.push({ model: m, health: mh });
    } else if (
      mh.status === 'TEMPORARILY_UNAVAILABLE' ||
      mh.status === 'TIMED_OUT' ||
      mh.status === 'INVALID_JSON'
    ) {
      transientCooldown.push({ model: m, health: mh });
    } else {
      hardBlocked.push({ model: m, health: mh });
    }
  }

  // Sort eligible healthy models: verified HEALTHY first, then PREFERRED_DISCOVERY_RANK
  const sortedHealthy = healthyReady.sort((a, b) => {
    // Verified healthy models always rank highest in auto selection
    if (autoModelSelection) {
      if (a.health.status === 'HEALTHY' && b.health.status !== 'HEALTHY') return -1;
      if (b.health.status === 'HEALTHY' && a.health.status !== 'HEALTHY') return 1;
    }

    const cleanPreferred = preferredModel ? normalizeModelId(preferredModel) : null;
    if (cleanPreferred) {
      if (a.model === cleanPreferred && b.model !== cleanPreferred) return -1;
      if (b.model === cleanPreferred && a.model !== cleanPreferred) return 1;
    }

    const cleanFallback = fallbackModel ? normalizeModelId(fallbackModel) : null;
    if (cleanFallback) {
      if (a.model === cleanFallback && b.model !== cleanFallback) return -1;
      if (b.model === cleanFallback && a.model !== cleanFallback) return 1;
    }

    return scoreDiscoveredModel(a.model) - scoreDiscoveredModel(b.model);
  });

  if (sortedHealthy.length > 0) {
    return sortedHealthy.map((x) => x.model);
  }

  // Only if ALL models on this key are in short transient cooldown (and none are healthy)
  if (transientCooldown.length > 0) {
    return transientCooldown
      .sort((a, b) => a.health.cooldownRemainingMs - b.health.cooldownRemainingMs)
      .slice(0, 2)
      .map((x) => x.model);
  }

  return [];
};

/**
 * Verifies metadata, auth, actual generateContent(), non-empty structured JSON output,
 * and safe multimodal image readiness for the exact requested key & model without silent cross-key switching.
 */
export const testGeminiConnection = async ({
  apiKey,
  model,
  keySource = 'PRIMARY_ENV',
  timeoutMs = 20000,
  verifyVision = true,
  clientFactory = null,
} = {}) => {
  const effectiveModel = normalizeModelId(model || env.geminiModel || 'gemini-3.5-flash');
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
      timeoutMs: Math.min(8000, getRemainingMs()),
      requestFactory: ({ client: sdkClient, model: targetModel, signal, timeoutMs: reqTimeout }) =>
        sdkClient.models.get({
          model: targetModel,
          config: {
            abortSignal: signal,
            httpOptions: { timeout: reqTimeout },
          },
        }),
    });

    if (
      Array.isArray(modelMeta?.supportedActions) &&
      !modelMeta.supportedActions.includes('generateContent')
    ) {
      throw new AppError(
        `Model "${effectiveModel}" does not support generateContent().`,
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
    if (generationBudgetMs < 2000) {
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
      requestFactory: ({ client: sdkClient, model: targetModel, signal, timeoutMs: reqTimeout }) =>
        sdkClient.models.generateContent({
          model: targetModel,
          contents: 'Return JSON {"ok": true, "status": "OK"} only.',
          config: {
            abortSignal: signal,
            httpOptions: { timeout: reqTimeout },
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
          requestFactory: ({ client: sdkClient, model: targetModel, signal, timeoutMs: reqTimeout }) =>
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
                httpOptions: { timeout: reqTimeout },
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
      normalizeModelId(modelMeta?.name) || effectiveModel;

    markModelSuccess(keyDigest, normalizedModel, {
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
    markKeyOrModelFailure(keyDigest, effectiveModel, err, err?.rawProviderError || err);
    throw err;
  }
};

const normalizeExecutionKeyPool = ({
  apiKey,
  keySource,
  keyPool,
  preferredModel,
  autoModelSelection = true,
}) => {
  if (Array.isArray(keyPool) && keyPool.length > 0) {
    return keyPool
      .filter((entry) => typeof entry?.apiKey === 'string' && entry.apiKey.trim())
      .map((entry, idx) => ({
        apiKey: entry.apiKey.trim(),
        keySource: entry.keySource || (idx === 0 ? 'PRIMARY_ENV' : 'BACKUP_CUSTOM'),
        role: entry.role || (idx === 0 ? 'primary' : 'backup'),
        preferredModel: entry.preferredModel || preferredModel || null,
        autoModelSelection:
          typeof entry.autoModelSelection === 'boolean'
            ? entry.autoModelSelection
            : autoModelSelection,
      }));
  }

  return [
    {
      apiKey,
      keySource: keySource || 'PRIMARY_ENV',
      role: 'primary',
      preferredModel: preferredModel || null,
      autoModelSelection,
    },
  ];
};

/**
 * Unified Automatic Gemini Execution Engine:
 * - Automatic model discovery per API key (with caching & safe fallback list)
 * - Priority 1: Primary API key (.env) -> tries preferred model + ALL eligible models (skipping cooldowns)
 * - Priority 2: Backup API key (MongoDB encrypted) -> tries preferred/healthiest + ALL eligible models
 * - Never repeats the same (key, model) combination inside one request
 * - Real per-attempt timeout (default 14s) + SDK abortSignal cancellation + total deadline (default 45s)
 * - Distinguishes model-scoped 429 vs shared-project 429, 503, 504, 404, 401/403, invalid JSON
 */
export const executeGeminiGenerateContent = async ({
  apiKey,
  model,
  fallbackModel = env.geminiFallbackModel,
  keySource = 'PRIMARY_ENV',
  keyPool = null,
  autoModelSelection = true,
  allowModelFallback = true,
  discoverModels = true,
  userId = null,
  timeoutMs: timeoutOverride,
  deadlineAt: deadlineAtOverride = null,
  attemptTimeoutMs: attemptTimeoutOverride = null,
  stageName = 'AI request',
  abortSignal,
  requestFactory,
  validateParsedResponse = null,
  clientFactory = null,
}) => {
  const defaultRequestedModel = normalizeModelId(model || env.geminiModel || 'gemini-3.5-flash');
  const stageStartedAt = Date.now();
  const requestedTimeoutMs =
    typeof timeoutOverride === 'number' && timeoutOverride > 0
      ? timeoutOverride
      : DEFAULT_STAGE_TIMEOUT_MS;
  const deadlineAt =
    typeof deadlineAtOverride === 'number' && deadlineAtOverride > 0
      ? deadlineAtOverride
      : stageStartedAt + requestedTimeoutMs;
  const effectiveTotalBudgetMs = Math.max(1, deadlineAt - stageStartedAt);
  const perAttemptCapMs =
    typeof attemptTimeoutOverride === 'number' && attemptTimeoutOverride > 0
      ? Math.min(attemptTimeoutOverride, effectiveTotalBudgetMs)
      : Math.min(DEFAULT_ATTEMPT_TIMEOUT_MS, effectiveTotalBudgetMs);

  if (abortSignal?.aborted) {
    throw new AppError(
      'Request was canceled before AI execution.',
      499,
      'REQUEST_ABORTED',
      { errorCategory: 'CLIENT_ABORT' }
    );
  }

  const normalizedPool = normalizeExecutionKeyPool({
    apiKey,
    keySource,
    keyPool,
    preferredModel: model,
    autoModelSelection,
  });

  // Order keys: eligible keys first (Primary preferred when eligible), then transient cooldown keys
  const eligiblePool = [];
  const cooldownPool = [];

  for (const entry of normalizedPool) {
    const health = entry.apiKey
      ? getKeyHealthSnapshot(entry.apiKey)
      : { eligible: true, status: 'READY', cooldownRemainingMs: 0 };
    if (health.eligible) {
      eligiblePool.push({ ...entry, health });
    } else {
      cooldownPool.push({ ...entry, health });
    }
  }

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
        `Gemini API quota exceeded across all configured keys. Retry in about ${waitSec}s or update keys in Settings.`,
        429,
        'AI_RATE_LIMIT',
        {
          errorCategory: 'QUOTA_EXCEEDED',
          details: {
            keySource: soonest.keySource,
            testedModel: defaultRequestedModel,
            retryAfterSeconds: waitSec,
            errorCode: 'AI_RATE_LIMIT',
            errorCategory: 'QUOTA_EXCEEDED',
          },
        }
      );
    }

    const allAuthBlocked = cooldownPool.every(
      (k) => k.health.status === 'INVALID_CREDENTIALS'
    );
    if (allAuthBlocked && cooldownPool.length > 0) {
      throw new AppError(
        'Configured Gemini API keys failed authentication or permissions. Update valid API credentials in Settings.',
        401,
        'AI_AUTH_ERROR',
        {
          errorCategory: 'AUTHENTICATION',
          details: {
            keySource: cooldownPool[0].keySource,
            testedModel: defaultRequestedModel,
            errorCode: 'AI_AUTH_ERROR',
            errorCategory: 'AUTHENTICATION',
          },
        }
      );
    }

    executionKeys = [...cooldownPool].sort(
      (a, b) => a.health.cooldownRemainingMs - b.health.cooldownRemainingMs
    );
  }

  const triedPairs = new Set();
  let lastError = null;
  let primaryFailureReason = null;
  let fallbackFailureReason = null;
  let firstAttemptedSource = null;
  let firstAttemptedModel = null;

  for (let keyIdx = 0; keyIdx < executionKeys.length; keyIdx += 1) {
    const keyEntry = executionKeys[keyIdx];
    const hasNextKey = keyIdx < executionKeys.length - 1;
    const resolvedSource = keyEntry.keySource;
    if (!firstAttemptedSource) firstAttemptedSource = resolvedSource;

    const remainingBeforeKeyMs = deadlineAt - Date.now();
    const minKeyStartMs = triedPairs.size > 0 ? MIN_ATTEMPT_BUDGET_MS : 50;
    if (remainingBeforeKeyMs < minKeyStartMs) {
      break;
    }

    const { client, effectiveKey, keyDigest } = getClientForKey(
      keyEntry.apiKey,
      resolvedSource,
      clientFactory
    );

    // Only run network models.list() discovery when fresh cache exists OR ample deadline headroom remains;
    // never let discovery eat into Backup key's remaining attempt budget under tight failover deadlines.
    let discoveredModels = [];
    if (discoverModels) {
      const cachedDiscovery = discoveryCache.get(keyDigest);
      const hasFreshCache = Boolean(cachedDiscovery && cachedDiscovery.expiresAt > Date.now());
      const minNetworkDiscoveryHeadroom =
        keyIdx === 0
          ? MIN_ATTEMPT_BUDGET_MS + 4000
          : perAttemptCapMs + 4000;

      if (hasFreshCache || remainingBeforeKeyMs >= minNetworkDiscoveryHeadroom) {
        const discoveryBudgetCap = Math.min(
          DISCOVERY_TIMEOUT_MS,
          Math.max(1000, remainingBeforeKeyMs - MIN_ATTEMPT_BUDGET_MS - 1000)
        );
        const discoveryResult = await discoverEligibleModelsForKey({
          apiKey: effectiveKey,
          keySource: resolvedSource,
          timeoutMs: discoveryBudgetCap,
          abortSignal,
          clientFactory,
        });
        discoveredModels = discoveryResult.models || [];
      } else {
        discoveredModels = getKeyDiscoverySnapshot(effectiveKey).models || [];
      }
    }

    const remainingAfterDiscoveryMs = deadlineAt - Date.now();
    if (remainingAfterDiscoveryMs < minKeyStartMs) {
      break;
    }

    const preferredForKey = normalizeModelId(
      keyEntry.preferredModel || model || env.geminiModel || 'gemini-3.5-flash'
    );

    const candidateModels = allowModelFallback
      ? buildOrderedModelsForKey({
          apiKey: effectiveKey,
          discoveredModels,
          preferredModel: preferredForKey,
          fallbackModel,
          autoModelSelection: keyEntry.autoModelSelection !== false,
        })
      : [preferredForKey].filter(Boolean);

    if (candidateModels.length === 0) {
      if (keyEntry.role === 'primary') {
        primaryFailureReason = primaryFailureReason || 'NO_ELIGIBLE_MODELS';
      }
      continue;
    }

    // Cap per-key exploration so Primary leaves real remaining time for Backup when Backup is configured
    const maxModelsForKey = hasNextKey ? Math.min(candidateModels.length, 4) : candidateModels.length;

    for (let i = 0; i < maxModelsForKey; i += 1) {
      const modelForAttempt = candidateModels[i];
      if (!firstAttemptedModel) firstAttemptedModel = modelForAttempt;

      const pairKey = `${keyDigest}:${modelForAttempt}`;
      if (triedPairs.has(pairKey)) {
        continue;
      }

      const remainingMs = deadlineAt - Date.now();
      const minRequiredMs = triedPairs.size === 0 ? 50 : MIN_ATTEMPT_BUDGET_MS;
      if (remainingMs < minRequiredMs) {
        break;
      }

      // Reserve enough time for Backup key attempt when Primary already failed >= 1 model
      let stepAttemptCapMs = perAttemptCapMs;
      if (hasNextKey && i >= 1) {
        const backupReserveMs = Math.min(
          perAttemptCapMs,
          Math.max(MIN_ATTEMPT_BUDGET_MS + 2500, Math.floor(effectiveTotalBudgetMs * 0.3))
        );
        if (remainingMs < backupReserveMs + MIN_ATTEMPT_BUDGET_MS) {
          break;
        }
        stepAttemptCapMs = Math.min(
          perAttemptCapMs,
          Math.max(MIN_ATTEMPT_BUDGET_MS, remainingMs - backupReserveMs)
        );
      }

      triedPairs.add(pairKey);

      const isFallbackModel = modelForAttempt !== firstAttemptedModel;
      const switchedFromPrimary =
        resolvedSource === 'BACKUP_CUSTOM' &&
        normalizedPool.some((k) => k.role === 'primary');

      const remainingNowMs = deadlineAt - Date.now();
      if (remainingNowMs < minRequiredMs) {
        break;
      }

      const attemptTimeoutMs = Math.min(remainingNowMs, stepAttemptCapMs);
      const attemptStart = Date.now();

      try {
        const rawResponse = await runSingleGeminiAttempt({
          client,
          modelName: modelForAttempt,
          effectiveKey,
          keySource: resolvedSource,
          stageName,
          timeoutMs: attemptTimeoutMs,
          abortSignal,
          requestFactory,
        });

        // Optional response/JSON validation INSIDE the failover loop so invalid JSON cleanly switches model!
        let parsedOrValidated = null;
        if (typeof validateParsedResponse === 'function') {
          try {
            parsedOrValidated = validateParsedResponse(rawResponse);
          } catch (validationErr) {
            const mappedValidationErr =
              validationErr instanceof AppError
                ? validationErr
                : new AppError(
                    'AI returned malformed structured data.',
                    502,
                    'AI_MALFORMED_RESPONSE',
                    { errorCategory: 'MALFORMED_RESPONSE' }
                  );
            throw mappedValidationErr;
          }
        }

        const durationMs = Date.now() - attemptStart;
        markModelSuccess(keyDigest, modelForAttempt);

        const switchReason = switchedFromPrimary
          ? primaryFailureReason || 'PRIMARY_FAILOVER'
          : isFallbackModel
            ? fallbackFailureReason || 'MODEL_FAILOVER'
            : null;

        logSafeGeminiAttempt({
          stage: stageName,
          keySource: resolvedSource,
          model: modelForAttempt,
          attempt: `${i + 1}/${maxModelsForKey}`,
          switchedFrom: switchedFromPrimary && firstAttemptedSource !== resolvedSource
            ? firstAttemptedSource
            : null,
          fallbackUsed: isFallbackModel || switchedFromPrimary,
          requestedModel: firstAttemptedModel,
          result: 'SUCCESS',
          durationMs,
        });

        const telemetry = {
          stage: stageName,
          keySource: resolvedSource,
          switchedFromPrimary,
          primaryFailureReason,
          switchReason,
          requestedModel: firstAttemptedModel,
          modelUsed: modelForAttempt,
          fallbackUsed: isFallbackModel,
          attempts: triedPairs.size,
          durationMs,
        };

        recordRuntimeTelemetry(userId || 'global', telemetry);

        const returnObj = parsedOrValidated !== null ? parsedOrValidated : rawResponse;
        if (returnObj && typeof returnObj === 'object') {
          Object.defineProperty(returnObj, AI_META_SYMBOL, {
            value: telemetry,
            enumerable: false,
            configurable: true,
          });
        }
        if (
          parsedOrValidated === null &&
          rawResponse &&
          typeof rawResponse === 'object'
        ) {
          Object.defineProperty(rawResponse, AI_META_SYMBOL, {
            value: telemetry,
            enumerable: false,
            configurable: true,
          });
        }

        return returnObj;
      } catch (mappedErr) {
        lastError = mappedErr;
        const durationMs = Date.now() - attemptStart;

        logSafeGeminiAttempt({
          stage: stageName,
          keySource: resolvedSource,
          model: modelForAttempt,
          attempt: `${i + 1}/${maxModelsForKey}`,
          fallbackUsed: isFallbackModel || switchedFromPrimary,
          requestedModel: firstAttemptedModel,
          result: mappedErr?.code || 'ERROR',
          durationMs,
        });

        if (mappedErr?.code === 'REQUEST_ABORTED' || abortSignal?.aborted) {
          throw mappedErr;
        }

        if (mappedErr?.code === 'AI_INVALID_REQUEST') {
          throw mappedErr;
        }

        const failureResult = markKeyOrModelFailure(
          keyDigest,
          modelForAttempt,
          mappedErr,
          mappedErr?.rawProviderError || mappedErr
        );

        if (keyEntry.role === 'primary') {
          primaryFailureReason = mappedErr.code;
        } else {
          fallbackFailureReason = mappedErr.code;
        }
        if (!fallbackFailureReason) {
          fallbackFailureReason = mappedErr.code;
        }

        if (failureResult.keyBlocked) {
          // Project-wide quota or invalid key credentials -> immediately move to next key without probing remaining models on this key
          break;
        }
      }
    }

    if (!hasNextKey) {
      break;
    }
  }

  recordRuntimeTelemetry(userId || 'global', {
    stage: stageName,
    keySource: firstAttemptedSource || 'NONE',
    switchedFromPrimary: false,
    primaryFailureReason: lastError?.code || 'AI_UNAVAILABLE',
    switchReason: lastError?.code || 'AI_UNAVAILABLE',
    requestedModel: firstAttemptedModel || defaultRequestedModel,
    modelUsed: null,
    fallbackUsed: false,
    attempts: triedPairs.size,
    errorCode: lastError?.code || 'AI_TIMEOUT',
    errorMessage: lastError?.message || null,
  });

  throw (
    lastError ||
    new AppError(
      `${stageName} could not complete because all configured Gemini keys and eligible models failed or timed out. Please retry.`,
      504,
      'AI_TIMEOUT',
      { errorCategory: 'TIMEOUT' }
    )
  );
};

/**
 * Execute a structured-JSON multimodal Gemini call with Automatic Discovery,
 * Multi-Model Failover, Primary->Backup Key Failover, and Strict Response Parsing.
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
  autoModelSelection = true,
  discoverModels = true,
  userId = null,
  timeoutMs,
  deadlineAt = null,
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

  return executeGeminiGenerateContent({
    apiKey,
    model,
    fallbackModel,
    keySource,
    keyPool,
    autoModelSelection,
    discoverModels,
    userId,
    timeoutMs,
    deadlineAt,
    attemptTimeoutMs,
    stageName,
    abortSignal,
    clientFactory,
    requestFactory: ({ client, model: effectiveModel, signal, timeoutMs: reqTimeout }) =>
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
          httpOptions: { timeout: reqTimeout },
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
          temperature,
        },
      }),
    validateParsedResponse: (response) => {
      const rawText = response?.text;
      if (!rawText || typeof rawText !== 'string') {
        throw new AppError(
          'AI returned an empty response.',
          502,
          'AI_MALFORMED_RESPONSE',
          { errorCategory: 'MALFORMED_RESPONSE' }
        );
      }

      try {
        const parsed = JSON.parse(stripJsonCodeFence(rawText));
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('Non-object JSON');
        }
        return parsed;
      } catch {
        throw new AppError(
          'AI returned malformed structured data.',
          502,
          'AI_MALFORMED_RESPONSE',
          { errorCategory: 'MALFORMED_RESPONSE' }
        );
      }
    },
  });
};

/**
 * Execute a conversational text Gemini call with Automatic Discovery, Multi-Model
 * Failover, Primary->Backup Key Failover, and Error Sanitization.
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
  autoModelSelection = true,
  discoverModels = true,
  userId = null,
  timeoutMs,
  deadlineAt = null,
  attemptTimeoutMs = null,
  stageName = 'AI Context Chat',
  abortSignal,
  clientFactory = null,
  onTelemetry = null,
}) => {
  const validated = await executeGeminiGenerateContent({
    apiKey,
    model,
    fallbackModel,
    keySource,
    keyPool,
    autoModelSelection,
    discoverModels,
    userId,
    timeoutMs,
    deadlineAt,
    attemptTimeoutMs,
    stageName,
    abortSignal,
    clientFactory,
    requestFactory: ({ client, model: effectiveModel, signal, timeoutMs: reqTimeout }) =>
      client.models.generateContent({
        model: effectiveModel,
        contents,
        config: {
          abortSignal: signal,
          httpOptions: { timeout: reqTimeout },
          systemInstruction,
          temperature,
        },
      }),
    validateParsedResponse: (response) => {
      const replyText = response?.text;
      if (!replyText || typeof replyText !== 'string' || !replyText.trim()) {
        throw new AppError(
          'AI returned an empty chat response.',
          502,
          'AI_MALFORMED_RESPONSE',
          { errorCategory: 'MALFORMED_RESPONSE' }
        );
      }
      return { text: replyText.trim() };
    },
  });

  if (typeof onTelemetry === 'function' && validated?.[AI_META_SYMBOL]) {
    onTelemetry(validated[AI_META_SYMBOL]);
  }

  return validated.text;
};

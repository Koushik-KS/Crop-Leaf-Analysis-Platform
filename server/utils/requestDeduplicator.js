const inFlightRequests = new Map();
const completedResponses = new Map();
const MAX_CACHE_ENTRIES = 250;

const pruneExpired = () => {
  const now = Date.now();
  for (const [key, entry] of completedResponses.entries()) {
    if (entry.expiresAt <= now) {
      completedResponses.delete(key);
    }
  }
  while (completedResponses.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = completedResponses.keys().next().value;
    completedResponses.delete(oldestKey);
  }
};

export const extractClientRequestId = (req) => {
  const raw =
    req?.headers?.['x-client-request-id'] ??
    req?.body?.clientRequestId ??
    '';
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().slice(0, 120);
  return /^[A-Za-z0-9_.:-]{8,120}$/.test(cleaned) ? cleaned : null;
};

/**
 * Deduplicates in-flight and recently completed requests scoped strictly to (userId + endpoint + clientRequestId).
 * Prevents duplicate Gemini calls and duplicate MongoDB writes on double-clicks or response-loss retries.
 */
export const runIdempotentOperation = async ({
  scopeKey,
  clientRequestId,
  ttlMs = 120000,
  operation,
}) => {
  if (!clientRequestId) {
    return operation();
  }

  pruneExpired();
  const compositeKey = `${scopeKey}:${clientRequestId}`;

  const cached = completedResponses.get(compositeKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  if (inFlightRequests.has(compositeKey)) {
    return inFlightRequests.get(compositeKey);
  }

  const promise = (async () => {
    const result = await operation();
    if (result && typeof result === 'object') {
      pruneExpired();
      completedResponses.set(compositeKey, {
        result,
        expiresAt: Date.now() + ttlMs,
      });
    }
    return result;
  })();

  inFlightRequests.set(compositeKey, promise);
  try {
    return await promise;
  } finally {
    inFlightRequests.delete(compositeKey);
  }
};

export const clearIdempotencyStore = () => {
  inFlightRequests.clear();
  completedResponses.clear();
};

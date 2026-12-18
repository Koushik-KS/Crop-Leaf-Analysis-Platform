import { MAX_BATCH_IMAGES } from '../../../config/constants.js';
import AppError from '../../../utils/AppError.js';
import { normalizeLanguage } from '../languageUtils.js';
import { calculateBatchSummary } from '../schemas/multiImageSchema.js';

const buildRejectedBinaryItem = (item, isKn = false) => ({
  index: item.index,
  fileName: item.fileName,
  mimeType: item.mimeType || null,
  sizeBytes: item.size || 0,
  imageUrl: null,
  imagePublicId: null,
  processingStatus: 'REJECTED',
  validationStatus: item.errorCode || 'INVALID_FILE',
  crop: null,
  diseaseStatus: 'REJECTED',
  diseaseName: null,
  confidence: null,
  severity: null,
  estimatedAffectedAreaPercent: null,
  symptoms: [],
  visualEvidence: [],
  diseaseExplanation: null,
  possibleCauses: [],
  managementRecommendations: [],
  treatmentGuidance: [],
  preventiveMeasures: [],
  summary: null,
  rejectionReason:
    item.reason || (isKn ? 'ಅಮಾನ್ಯ ಚಿತ್ರ ಫೈಲ್.' : 'Invalid image file.'),
  errorCode: item.errorCode || 'INVALID_FILE',
  validation: null,
  diseaseAnalysis: null,
});

const buildNotProcessedItem = (item, reason, errorCode = 'NOT_PROCESSED', validationStatus = 'NOT_PROCESSED') => ({
  index: item.index,
  fileName: item.fileName,
  mimeType: item.mimeType || null,
  sizeBytes: item.size || 0,
  imageUrl: null,
  imagePublicId: null,
  processingStatus: 'NOT_PROCESSED',
  validationStatus,
  crop: null,
  diseaseStatus: 'NOT_PROCESSED',
  diseaseName: null,
  confidence: null,
  severity: null,
  estimatedAffectedAreaPercent: null,
  symptoms: [],
  visualEvidence: [],
  diseaseExplanation: null,
  possibleCauses: [],
  managementRecommendations: [],
  treatmentGuidance: [],
  preventiveMeasures: [],
  summary: null,
  rejectionReason: reason,
  errorCode,
  validation: null,
  diseaseAnalysis: null,
});

const MAX_BATCH_CONCURRENCY = 2;
const MIN_ITEM_DEADLINE_BUDGET_MS = 5000;

const buildQuotaStoppedItem = (item, isKn) =>
  buildNotProcessedItem(
    item,
    isKn
      ? 'ಈ ಬ್ಯಾಚ್‌ನಲ್ಲಿ Gemini AI ಕೋಟಾ ಅಥವಾ ದರ ಮಿತಿ ಮುಗಿದಿರುವುದರಿಂದ ಈ ಚಿತ್ರವನ್ನು ವಿಶ್ಲೇಷಿಸಲಾಗಿಲ್ಲ.'
      : 'Not processed because Gemini AI quota or rate limit was exceeded earlier in this batch.',
    'QUOTA_STOPPED',
    'NOT_PROCESSED'
  );

const buildDeadlineStoppedItem = (item, isKn) =>
  buildNotProcessedItem(
    item,
    isKn
      ? 'ಬ್ಯಾಚ್ ವಿಶ್ಲೇಷಣೆಯ ಒಟ್ಟು ಸಮಯ ಮಿತಿ ಮುಗಿದಿರುವುದರಿಂದ ಈ ಚಿತ್ರವನ್ನು ಪ್ರಾರಂಭಿಸಲಾಗಿಲ್ಲ.'
      : 'Not processed because the batch total time budget was exhausted by earlier images.',
    'BATCH_DEADLINE_EXCEEDED',
    'NOT_PROCESSED'
  );

/**
 * Multi Image Analysis Agent:
 * Processes up to 5 images with controlled concurrency (warming key-pool health on item 0,
 * then running remaining valid images at concurrency=2), respects overall batch deadline,
 * and halts unstarted items cleanly if quota is exhausted.
 */
export const runMultiImageAgent = async ({
  items,
  language = 'en',
  runSingleImageAnalysis,
  abortSignal,
  concurrency = MAX_BATCH_CONCURRENCY,
  batchTimeoutMs = 135000,
}) => {
  const isKn = normalizeLanguage(language) === 'kn';
  if (!Array.isArray(items) || items.length === 0) {
    throw new AppError(
      'At least one image is required for multi-image analysis.',
      400,
      'IMAGES_REQUIRED'
    );
  }

  if (items.length > MAX_BATCH_IMAGES) {
    throw new AppError(
      `Maximum ${MAX_BATCH_IMAGES} images allowed per batch.`,
      400,
      'TOO_MANY_FILES'
    );
  }

  const batchDeadlineAt =
    Date.now() + Math.max(1000, Number(batchTimeoutMs) || 135000);
  const results = new Array(items.length);
  let quotaExceeded = false;
  let quotaErrorMessage = null;
  let fatalError = null;

  const processItemAt = async (pos) => {
    const item = items[pos];
    if (abortSignal?.aborted) {
      throw new AppError(
        'Client disconnected before Multi-Image Analysis finished.',
        499,
        'REQUEST_ABORTED'
      );
    }

    if (fatalError) {
      throw fatalError;
    }

    if (!item.binaryValid) {
      results[pos] = buildRejectedBinaryItem(item, isKn);
      return;
    }

    if (quotaExceeded) {
      results[pos] = buildQuotaStoppedItem(item, isKn);
      return;
    }

    const remainingBatchMs = batchDeadlineAt - Date.now();
    if (remainingBatchMs < MIN_ITEM_DEADLINE_BUDGET_MS) {
      results[pos] = buildDeadlineStoppedItem(item, isKn);
      return;
    }

    try {
      const outcome = await runSingleImageAnalysis({
        imageBuffer: item.buffer,
        mimeType: item.mimeType,
        remainingBatchMs,
        batchDeadlineAt,
      });

      if (!outcome.executedDiseaseAgent || !outcome.diseaseAnalysis) {
        results[pos] = {
          index: item.index,
          fileName: item.fileName,
          mimeType: item.mimeType,
          sizeBytes: item.size,
          imageUrl: null,
          imagePublicId: null,
          processingStatus: 'REJECTED',
          validationStatus: outcome.validation.status,
          crop: null,
          diseaseStatus: 'REJECTED',
          diseaseName: null,
          confidence: outcome.validation.confidence,
          severity: null,
          estimatedAffectedAreaPercent: null,
          symptoms: [],
          visualEvidence: [],
          diseaseExplanation: null,
          possibleCauses: [],
          managementRecommendations: [],
          treatmentGuidance: [],
          preventiveMeasures: [],
          summary: null,
          rejectionReason:
            outcome.validation.reason || outcome.validation.message,
          errorCode: outcome.validation.status,
          validation: outcome.validation,
          diseaseAnalysis: null,
        };
        return;
      }

      const { validation, diseaseAnalysis } = outcome;
      results[pos] = {
        index: item.index,
        fileName: item.fileName,
        mimeType: item.mimeType,
        sizeBytes: item.size,
        imageUrl: null,
        imagePublicId: null,
        processingStatus: 'ANALYZED',
        validationStatus: validation.status,
        crop: diseaseAnalysis.crop,
        diseaseStatus: diseaseAnalysis.status,
        diseaseName: diseaseAnalysis.diseaseName,
        confidence: diseaseAnalysis.confidence,
        severity: diseaseAnalysis.severity,
        estimatedAffectedAreaPercent:
          diseaseAnalysis.estimatedAffectedAreaPercent,
        symptoms: diseaseAnalysis.symptoms,
        visualEvidence: diseaseAnalysis.visualEvidence,
        diseaseExplanation: diseaseAnalysis.diseaseExplanation,
        possibleCauses: diseaseAnalysis.possibleCauses,
        managementRecommendations: diseaseAnalysis.managementRecommendations,
        treatmentGuidance: diseaseAnalysis.treatmentGuidance,
        preventiveMeasures: diseaseAnalysis.preventiveMeasures,
        summary: diseaseAnalysis.summary,
        rejectionReason: null,
        errorCode: null,
        validation,
        diseaseAnalysis,
      };
    } catch (err) {
      if (err?.code === 'AI_RATE_LIMIT' || err?.statusCode === 429) {
        quotaExceeded = true;
        quotaErrorMessage =
          err.message ||
          'AI service rate limit or quota exceeded. Please try again later.';
        results[pos] = buildNotProcessedItem(
          item,
          quotaErrorMessage,
          'AI_RATE_LIMIT',
          'AI_RATE_LIMIT'
        );
        return;
      }

      if (
        abortSignal?.aborted ||
        err?.code === 'REQUEST_ABORTED' ||
        err?.code === 'AI_NOT_CONFIGURED' ||
        err?.code === 'AI_AUTH_ERROR' ||
        err?.code === 'AI_PERMISSION_DENIED' ||
        err?.code === 'AI_MODEL_UNAVAILABLE'
      ) {
        fatalError = err;
        throw err;
      }

      results[pos] = {
        ...buildNotProcessedItem(
          item,
          err.message || 'Unable to analyze this image.',
          err.code || 'AI_SERVICE_ERROR',
          err.code || 'AI_SERVICE_ERROR'
        ),
        processingStatus: 'FAILED',
      };
    }
  };

  let startCursor = 0;
  while (startCursor < items.length) {
    await processItemAt(startCursor);
    const ranAi = items[startCursor].binaryValid;
    startCursor += 1;
    if (ranAi) break;
  }

  if (startCursor < items.length) {
    const remainingIndices = [];
    for (let i = startCursor; i < items.length; i += 1) {
      remainingIndices.push(i);
    }

    const effectiveConcurrency = Math.min(
      Math.max(1, Number(concurrency) || 1),
      remainingIndices.length
    );

    let queueCursor = 0;
    const worker = async () => {
      while (queueCursor < remainingIndices.length) {
        if (fatalError || abortSignal?.aborted) break;
        const pos = remainingIndices[queueCursor];
        queueCursor += 1;
        await processItemAt(pos);
      }
    };

    await Promise.all(
      Array.from({ length: effectiveConcurrency }, () => worker())
    );
  }

  if (fatalError) {
    throw fatalError;
  }

  const finalResults = results.filter(Boolean);
  const summary = calculateBatchSummary(finalResults);
  const processingStatus = quotaExceeded
    ? 'PARTIAL_QUOTA_EXCEEDED'
    : summary.rejected > 0 || summary.notProcessed > 0
      ? 'COMPLETED_WITH_REJECTIONS'
      : 'COMPLETED';

  return {
    agent: 'MultiImageAnalysisAgent',
    processingStatus,
    quotaExceeded,
    quotaErrorMessage,
    summary,
    items: finalResults,
  };
};

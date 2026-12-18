import env from '../../config/env.js';
import { SUPPORTED_CROPS } from '../../config/constants.js';
import AppError from '../../utils/AppError.js';
import { AI_META_SYMBOL, MIN_ATTEMPT_BUDGET_MS } from './geminiService.js';
import { runCropValidationAgent } from './agents/cropValidationAgent.js';
import { runContextualChatAgent } from './agents/contextualChatAgent.js';
import { runDiseaseDetectionAgent } from './agents/diseaseDetectionAgent.js';
import { runMultiImageAgent } from './agents/multiImageAgent.js';
import { runPlantIdentificationAgent } from './agents/plantIdentificationAgent.js';
import { runWeatherIntelligenceAgent } from './agents/weatherAgent.js';
import { normalizeLanguage } from './languageUtils.js';

export const AI_TASKS = {
  CROP_VALIDATION: 'CROP_VALIDATION',
  DISEASE_DETECTION: 'DISEASE_DETECTION',
  PLANT_IDENTIFICATION: 'PLANT_IDENTIFICATION',
  MULTI_IMAGE_ANALYSIS: 'MULTI_IMAGE_ANALYSIS',
  WEATHER_INTELLIGENCE: 'WEATHER_INTELLIGENCE',
  CONTEXTUAL_CHAT: 'CONTEXTUAL_CHAT',
};

const isValidationAccepted = (validation) =>
  Boolean(
    validation &&
      validation.status === 'VALID' &&
      validation.isPlant &&
      validation.isSupportedCrop &&
      SUPPORTED_CROPS.includes(validation.crop)
  );

const buildWorkflowAiMeta = (geminiConfig, ...stageOutputs) => {
  const stages = stageOutputs
    .map((item) => item?.[AI_META_SYMBOL])
    .filter(Boolean);
  const fallbackStage = stages.find((s) => s.fallbackUsed) || null;
  const switchedStage = stages.find((s) => s.switchedFromPrimary) || null;
  const lastStage = stages[stages.length - 1] || null;
  return {
    keySource:
      switchedStage?.keySource ||
      lastStage?.keySource ||
      geminiConfig?.keySource ||
      'PRIMARY_ENV',
    switchedFromPrimary: Boolean(switchedStage?.switchedFromPrimary),
    primaryFailureReason: switchedStage?.primaryFailureReason || null,
    switchReason:
      switchedStage?.switchReason ||
      fallbackStage?.switchReason ||
      lastStage?.switchReason ||
      null,
    requestedModel: lastStage?.requestedModel || geminiConfig?.model || null,
    modelUsed: fallbackStage?.modelUsed || lastStage?.modelUsed || geminiConfig?.model || null,
    fallbackUsed: Boolean(fallbackStage),
    stages: stages.map((s) => ({
      stage: s.stage,
      keySource: s.keySource,
      modelUsed: s.modelUsed,
      fallbackUsed: Boolean(s.fallbackUsed),
      attempts: s.attempts,
      durationMs: s.durationMs,
    })),
  };
};

/**
 * Central AI Orchestrator:
 * Routes requests to specialized agents, enforces crop validation before any downstream analysis,
 * and returns normalized structured responses.
 */
export const orchestrateAIWorkflow = async (taskType, payload, deps = {}) => {
  const {
    imageBuffer,
    mimeType,
    items,
    geminiConfig,
    timeoutMs,
    deadlineAt: explicitDeadlineAt = null,
    abortSignal,
    language: rawLanguage,
  } = payload || {};
  const language = normalizeLanguage(rawLanguage);
  const validateCrop = deps.validateCropAgent || runCropValidationAgent;
  const detectDisease = deps.detectDiseaseAgent || runDiseaseDetectionAgent;
  const identifyPlant = deps.identifyPlantAgent || runPlantIdentificationAgent;
  const analyzeWeather = deps.weatherIntelligenceAgent || runWeatherIntelligenceAgent;
  const stageBudgetMs =
    typeof timeoutMs === 'number' && timeoutMs > 0
      ? timeoutMs
      : env.geminiTimeoutMs || 45000;

  if (taskType === AI_TASKS.CROP_VALIDATION) {
    if (!imageBuffer || !mimeType) {
      throw new AppError(
        'Valid image buffer and MIME type are required for AI orchestration.',
        400,
        'INVALID_ORCHESTRATOR_INPUT'
      );
    }
    const stageDeadlineAt =
      typeof explicitDeadlineAt === 'number' && explicitDeadlineAt > 0
        ? Math.min(explicitDeadlineAt, Date.now() + stageBudgetMs)
        : Date.now() + stageBudgetMs;
    return validateCrop({
      imageBuffer,
      mimeType,
      language,
      geminiConfig,
      timeoutMs: Math.max(50, stageDeadlineAt - Date.now()),
      deadlineAt: stageDeadlineAt,
      abortSignal,
    });
  }

  if (taskType === AI_TASKS.DISEASE_DETECTION) {
    if (!imageBuffer || !mimeType) {
      throw new AppError(
        'Valid image buffer and MIME type are required for disease detection.',
        400,
        'INVALID_ORCHESTRATOR_INPUT'
      );
    }

    const defaultWorkflowBudget = env.geminiWorkflowTimeoutMs || Math.min(90000, stageBudgetMs * 2);
    const workflowDeadlineAt =
      typeof explicitDeadlineAt === 'number' && explicitDeadlineAt > 0
        ? explicitDeadlineAt
        : Date.now() + Math.max(stageBudgetMs, Math.min(defaultWorkflowBudget, stageBudgetMs * 2));
    const step1BudgetMs = Math.min(stageBudgetMs, Math.max(50, workflowDeadlineAt - Date.now()));
    const step1DeadlineAt = Math.min(workflowDeadlineAt, Date.now() + step1BudgetMs);

    // Step 1: Always validate crop eligibility and image clarity first
    const validation = await validateCrop({
      imageBuffer,
      mimeType,
      language,
      geminiConfig,
      timeoutMs: step1BudgetMs,
      deadlineAt: step1DeadlineAt,
      abortSignal,
    });

    if (!isValidationAccepted(validation)) {
      return {
        validation,
        diseaseAnalysis: null,
        executedDiseaseAgent: false,
        aiMeta: buildWorkflowAiMeta(geminiConfig, validation),
      };
    }

    if (abortSignal?.aborted) {
      throw new AppError(
        'Client disconnected before Disease Detection Agent started.',
        499,
        'REQUEST_ABORTED'
      );
    }

    const remainingWorkflowMs = workflowDeadlineAt - Date.now();
    const minStep2ThresholdMs = Math.min(
      MIN_ATTEMPT_BUDGET_MS,
      Math.max(50, Math.floor(stageBudgetMs * 0.2))
    );
    if (remainingWorkflowMs < minStep2ThresholdMs) {
      throw new AppError(
        'AI workflow deadline exceeded before disease analysis stage could start. Please retry.',
        504,
        'AI_TIMEOUT',
        { errorCategory: 'TIMEOUT' }
      );
    }

    const step2BudgetMs = Math.min(stageBudgetMs, remainingWorkflowMs);
    const step2DeadlineAt = Math.min(workflowDeadlineAt, Date.now() + step2BudgetMs);

    // Step 2: Execute Disease Detection Agent only for validated supported crops
    const diseaseAnalysis = await detectDisease({
      imageBuffer,
      mimeType,
      crop: validation.crop,
      language,
      geminiConfig,
      timeoutMs: step2BudgetMs,
      deadlineAt: step2DeadlineAt,
      abortSignal,
    });

    return {
      validation,
      diseaseAnalysis,
      executedDiseaseAgent: true,
      aiMeta: buildWorkflowAiMeta(geminiConfig, validation, diseaseAnalysis),
    };
  }

  if (taskType === AI_TASKS.PLANT_IDENTIFICATION) {
    if (!imageBuffer || !mimeType) {
      throw new AppError(
        'Valid image buffer and MIME type are required for plant identification.',
        400,
        'INVALID_ORCHESTRATOR_INPUT'
      );
    }

    const defaultWorkflowBudget = env.geminiWorkflowTimeoutMs || Math.min(90000, stageBudgetMs * 2);
    const workflowDeadlineAt =
      typeof explicitDeadlineAt === 'number' && explicitDeadlineAt > 0
        ? explicitDeadlineAt
        : Date.now() + Math.max(stageBudgetMs, Math.min(defaultWorkflowBudget, stageBudgetMs * 2));
    const step1BudgetMs = Math.min(stageBudgetMs, Math.max(50, workflowDeadlineAt - Date.now()));
    const step1DeadlineAt = Math.min(workflowDeadlineAt, Date.now() + step1BudgetMs);

    // Step 1: Always validate crop eligibility and image clarity first
    const validation = await validateCrop({
      imageBuffer,
      mimeType,
      language,
      geminiConfig,
      timeoutMs: step1BudgetMs,
      deadlineAt: step1DeadlineAt,
      abortSignal,
    });

    if (!isValidationAccepted(validation)) {
      return {
        validation,
        plantIdentification: null,
        executedPlantAgent: false,
        aiMeta: buildWorkflowAiMeta(geminiConfig, validation),
      };
    }

    if (abortSignal?.aborted) {
      throw new AppError(
        'Client disconnected before Plant Identification Agent started.',
        499,
        'REQUEST_ABORTED'
      );
    }

    const remainingWorkflowMs = workflowDeadlineAt - Date.now();
    const minStep2ThresholdMs = Math.min(
      MIN_ATTEMPT_BUDGET_MS,
      Math.max(50, Math.floor(stageBudgetMs * 0.2))
    );
    if (remainingWorkflowMs < minStep2ThresholdMs) {
      throw new AppError(
        'AI workflow deadline exceeded before plant identification stage could start. Please retry.',
        504,
        'AI_TIMEOUT',
        { errorCategory: 'TIMEOUT' }
      );
    }

    const step2BudgetMs = Math.min(stageBudgetMs, remainingWorkflowMs);
    const step2DeadlineAt = Math.min(workflowDeadlineAt, Date.now() + step2BudgetMs);

    // Step 2: Execute Plant Identification Agent only for validated supported crops
    const plantIdentification = await identifyPlant({
      imageBuffer,
      mimeType,
      crop: validation.crop,
      language,
      geminiConfig,
      timeoutMs: step2BudgetMs,
      deadlineAt: step2DeadlineAt,
      abortSignal,
    });

    return {
      validation,
      plantIdentification,
      executedPlantAgent: true,
      aiMeta: buildWorkflowAiMeta(geminiConfig, validation, plantIdentification),
    };
  }

  if (taskType === AI_TASKS.MULTI_IMAGE_ANALYSIS) {
    const batchBudgetMs =
      typeof timeoutMs === 'number' && timeoutMs > 0
        ? timeoutMs
        : env.geminiBatchTimeoutMs || 135000;
    const perStageDefaultMs = env.geminiTimeoutMs || 45000;

    return runMultiImageAgent({
      items,
      language,
      abortSignal,
      batchTimeoutMs: batchBudgetMs,
      runSingleImageAnalysis: ({ remainingBatchMs, batchDeadlineAt, ...singlePayload }) => {
        const effectiveRemainingMs =
          typeof remainingBatchMs === 'number' && remainingBatchMs > 0
            ? remainingBatchMs
            : batchBudgetMs;
        const cappedItemMs = Math.min(perStageDefaultMs * 2, effectiveRemainingMs);
        const itemDeadlineAt =
          typeof batchDeadlineAt === 'number' && batchDeadlineAt > 0
            ? Math.min(batchDeadlineAt, Date.now() + cappedItemMs)
            : Date.now() + cappedItemMs;
        const cappedStageTimeout = Math.min(
          perStageDefaultMs,
          Math.max(50, itemDeadlineAt - Date.now())
        );

        return orchestrateAIWorkflow(
          AI_TASKS.DISEASE_DETECTION,
          {
            ...singlePayload,
            language,
            geminiConfig,
            timeoutMs: cappedStageTimeout,
            deadlineAt: itemDeadlineAt,
            abortSignal,
          },
          deps
        );
      },
    });
  }

  if (taskType === AI_TASKS.WEATHER_INTELLIGENCE) {
    return analyzeWeather({ ...payload, language });
  }

  if (taskType === AI_TASKS.CONTEXTUAL_CHAT) {
    const chatAgent = deps.contextualChatAgent || runContextualChatAgent;
    const chatDeadlineAt =
      typeof explicitDeadlineAt === 'number' && explicitDeadlineAt > 0
        ? Math.min(explicitDeadlineAt, Date.now() + stageBudgetMs)
        : Date.now() + stageBudgetMs;
    return chatAgent({
      ...payload,
      language,
      geminiConfig,
      timeoutMs: Math.max(50, chatDeadlineAt - Date.now()),
      deadlineAt: chatDeadlineAt,
      abortSignal,
    });
  }

  throw new AppError(
    `AI workflow "${taskType}" is not implemented in this phase.`,
    501,
    'WORKFLOW_NOT_IMPLEMENTED'
  );
};

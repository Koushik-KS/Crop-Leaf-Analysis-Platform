import { SUPPORTED_CROPS } from '../../../config/constants.js';
import AppError from '../../../utils/AppError.js';
import { AI_META_SYMBOL, generateStructuredVisionJSON } from '../geminiService.js';
import { normalizeLanguage } from '../languageUtils.js';
import {
  buildDiseaseDetectionSystemInstruction,
  buildDiseaseDetectionUserPrompt,
} from '../prompts/diseaseDetectionPrompt.js';
import {
  DISEASE_DETECTION_GEMINI_SCHEMA,
  validateDiseaseDetectionResponse,
} from '../schemas/diseaseDetectionSchema.js';

/**
 * Disease Detection Agent:
 * Analyzes a crop image that has already passed CropValidationAgent with status VALID.
 */
export const runDiseaseDetectionAgent = async ({
  imageBuffer,
  mimeType,
  crop,
  language = 'en',
  geminiConfig = {},
  timeoutMs,
  deadlineAt = null,
  abortSignal,
}) => {
  if (!SUPPORTED_CROPS.includes(crop)) {
    throw new AppError(
      'Disease Detection Agent requires a validated supported crop from Crop Validation Agent.',
      400,
      'CROP_VALIDATION_REQUIRED'
    );
  }

  const normalizedLang = normalizeLanguage(language);
  const rawResult = await generateStructuredVisionJSON({
    imageBuffer,
    mimeType,
    systemInstruction: buildDiseaseDetectionSystemInstruction(crop, normalizedLang),
    userPrompt: buildDiseaseDetectionUserPrompt(crop, normalizedLang),
    responseSchema: DISEASE_DETECTION_GEMINI_SCHEMA,
    temperature: 0.15,
    apiKey: geminiConfig.apiKey,
    model: geminiConfig.model,
    fallbackModel: geminiConfig.fallbackModel,
    keySource: geminiConfig.keySource,
    keyPool: geminiConfig.keyPool,
    autoModelSelection: geminiConfig.autoModelSelection !== false,
    userId: geminiConfig.userId || null,
    timeoutMs,
    deadlineAt,
    stageName: 'Disease Detection',
    abortSignal,
  });

  const validated = validateDiseaseDetectionResponse(rawResult, crop, normalizedLang);
  if (rawResult?.[AI_META_SYMBOL]) {
    Object.defineProperty(validated, AI_META_SYMBOL, {
      value: rawResult[AI_META_SYMBOL],
      enumerable: false,
      configurable: true,
    });
  }
  return validated;
};

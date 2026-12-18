import { SUPPORTED_CROPS } from '../../../config/constants.js';
import AppError from '../../../utils/AppError.js';
import { AI_META_SYMBOL, generateStructuredVisionJSON } from '../geminiService.js';
import { normalizeLanguage } from '../languageUtils.js';
import {
  buildPlantIdentificationSystemInstruction,
  buildPlantIdentificationUserPrompt,
} from '../prompts/plantIdentificationPrompt.js';
import {
  PLANT_IDENTIFICATION_GEMINI_SCHEMA,
  validatePlantIdentificationResponse,
} from '../schemas/plantIdentificationSchema.js';

/**
 * Plant Identification Agent:
 * Identifies botanical details for a crop image already verified as VALID by CropValidationAgent.
 */
export const runPlantIdentificationAgent = async ({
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
      'Plant identification cannot run for an unsupported crop.',
      400,
      'UNSUPPORTED_CROP'
    );
  }

  const normalizedLang = normalizeLanguage(language);
  const rawResult = await generateStructuredVisionJSON({
    imageBuffer,
    mimeType,
    systemInstruction: buildPlantIdentificationSystemInstruction(crop, normalizedLang),
    userPrompt: buildPlantIdentificationUserPrompt(crop, normalizedLang),
    responseSchema: PLANT_IDENTIFICATION_GEMINI_SCHEMA,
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
    stageName: 'Plant Identification',
    abortSignal,
  });

  const validated = validatePlantIdentificationResponse(rawResult, crop, normalizedLang);
  if (rawResult?.[AI_META_SYMBOL]) {
    Object.defineProperty(validated, AI_META_SYMBOL, {
      value: rawResult[AI_META_SYMBOL],
      enumerable: false,
      configurable: true,
    });
  }
  return validated;
};

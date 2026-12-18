import { AI_META_SYMBOL, generateStructuredVisionJSON } from '../geminiService.js';
import { normalizeLanguage } from '../languageUtils.js';
import {
  buildCropValidationSystemInstruction,
  buildCropValidationUserPrompt,
} from '../prompts/cropValidationPrompt.js';
import {
  CROP_VALIDATION_GEMINI_SCHEMA,
  validateCropValidationResponse,
} from '../schemas/cropValidationSchema.js';

/**
 * Crop Validation Agent:
 * Determines if an image depicts a clear, identifiable plant from the 5 supported crops.
 */
export const runCropValidationAgent = async ({
  imageBuffer,
  mimeType,
  language = 'en',
  geminiConfig = {},
  timeoutMs,
  deadlineAt = null,
  abortSignal,
}) => {
  const normalizedLang = normalizeLanguage(language);
  const rawResult = await generateStructuredVisionJSON({
    imageBuffer,
    mimeType,
    systemInstruction: buildCropValidationSystemInstruction(normalizedLang),
    userPrompt: buildCropValidationUserPrompt(normalizedLang),
    responseSchema: CROP_VALIDATION_GEMINI_SCHEMA,
    temperature: 0.1,
    apiKey: geminiConfig.apiKey,
    model: geminiConfig.model,
    fallbackModel: geminiConfig.fallbackModel,
    keySource: geminiConfig.keySource,
    keyPool: geminiConfig.keyPool,
    autoModelSelection: geminiConfig.autoModelSelection !== false,
    userId: geminiConfig.userId || null,
    timeoutMs,
    deadlineAt,
    stageName: 'Crop Validation',
    abortSignal,
  });

  const validated = validateCropValidationResponse(rawResult, normalizedLang);
  if (rawResult?.[AI_META_SYMBOL]) {
    Object.defineProperty(validated, AI_META_SYMBOL, {
      value: rawResult[AI_META_SYMBOL],
      enumerable: false,
      configurable: true,
    });
  }
  return validated;
};

import { generateStructuredVisionJSON } from '../geminiService.js';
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
    timeoutMs,
    stageName: 'Crop Validation',
    abortSignal,
  });

  return validateCropValidationResponse(rawResult, normalizedLang);
};

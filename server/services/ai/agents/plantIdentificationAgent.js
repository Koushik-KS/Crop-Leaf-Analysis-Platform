import { generateStructuredVisionJSON } from '../geminiService.js';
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
  abortSignal,
}) => {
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
    timeoutMs,
    stageName: 'Plant Identification',
    abortSignal,
  });

  return validatePlantIdentificationResponse(rawResult, crop, normalizedLang);
};

import { generateStructuredVisionJSON } from '../geminiService.js';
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
  abortSignal,
}) => {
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
    timeoutMs,
    stageName: 'Disease Detection',
    abortSignal,
  });

  return validateDiseaseDetectionResponse(rawResult, crop, normalizedLang);
};

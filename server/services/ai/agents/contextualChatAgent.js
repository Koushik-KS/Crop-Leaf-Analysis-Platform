import mongoose from 'mongoose';
import DiseaseAnalysis from '../../../models/DiseaseAnalysis.js';
import PlantIdentification from '../../../models/PlantIdentification.js';
import AppError from '../../../utils/AppError.js';
import { generateContextualChatReply } from '../geminiService.js';
import { normalizeLanguage } from '../languageUtils.js';
import { buildContextualChatSystemInstruction } from '../prompts/chatPrompt.js';

const ALLOWED_CONTEXT_TYPES = ['disease_detection', 'plant_identification'];
const MAX_HISTORY_TURNS = 12;
const MAX_MESSAGE_LENGTH = 1500;
const MAX_ARRAY_ITEMS = 12;
const MAX_TEXT_LENGTH = 1500;

const sanitizeText = (val, maxLen = MAX_TEXT_LENGTH) => {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
};

const sanitizeStringList = (val) => {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => sanitizeText(item, 400))
    .filter(Boolean)
    .slice(0, MAX_ARRAY_ITEMS);
};

const sanitizeDiseaseContext = (raw = {}) => ({
  crop: sanitizeText(raw.crop, 80),
  status: sanitizeText(raw.status, 40),
  diseaseName: sanitizeText(raw.diseaseName, 160),
  confidence:
    typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
      ? Math.round(raw.confidence)
      : null,
  severity: sanitizeText(raw.severity, 40),
  estimatedAffectedAreaPercent:
    typeof raw.estimatedAffectedAreaPercent === 'number' &&
    Number.isFinite(raw.estimatedAffectedAreaPercent)
      ? Math.round(raw.estimatedAffectedAreaPercent)
      : null,
  visualEvidence: sanitizeStringList(raw.visualEvidence),
  symptoms: sanitizeStringList(raw.symptoms),
  diseaseExplanation: sanitizeText(raw.diseaseExplanation),
  possibleCauses: sanitizeStringList(raw.possibleCauses),
  managementRecommendations: sanitizeStringList(raw.managementRecommendations),
  treatmentGuidance: sanitizeStringList(raw.treatmentGuidance),
  preventiveMeasures: sanitizeStringList(raw.preventiveMeasures),
  summary: sanitizeText(raw.summary),
});

const sanitizePlantContext = (raw = {}) => ({
  crop: sanitizeText(raw.crop, 80),
  status: sanitizeText(raw.status, 40),
  commonName: sanitizeText(raw.commonName, 160),
  scientificName: sanitizeText(raw.scientificName, 160),
  confidence:
    typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
      ? Math.round(raw.confidence)
      : null,
  plantDescription: sanitizeText(raw.plantDescription),
  visualCharacteristics: sanitizeStringList(raw.visualCharacteristics),
  keyTraits: sanitizeStringList(raw.keyTraits),
  suitableGrowingInfo: sanitizeText(raw.suitableGrowingInfo, 600),
  agriculturalImportance: sanitizeText(raw.agriculturalImportance),
  commonUses: sanitizeStringList(raw.commonUses),
  usefulCropInfo: sanitizeStringList(raw.usefulCropInfo),
});

const sanitizeConversationHistory = (history) => {
  if (!Array.isArray(history)) return [];
  const valid = [];
  for (const turn of history.slice(-MAX_HISTORY_TURNS)) {
    if (!turn || typeof turn !== 'object') continue;
    const text = sanitizeText(turn.content, MAX_MESSAGE_LENGTH);
    if (!text) continue;
    const rawRole = String(turn.role || '').toLowerCase();
    const role = rawRole === 'assistant' || rawRole === 'model' ? 'model' : 'user';
    valid.push({ role, text });
  }
  return valid;
};

/**
 * Context-Aware AI Chat Agent:
 * Resolves exact analysis context from owned MongoDB records (when recordId is supplied)
 * or sanitized analysis payloads, and generates grounded English/Kannada responses.
 */
export const runContextualChatAgent = async ({
  userId,
  contextType,
  recordId,
  analysisContext,
  weatherSummary,
  message,
  messages,
  language = 'en',
  geminiConfig = {},
  timeoutMs,
  deadlineAt = null,
  abortSignal,
  chatGenerator = generateContextualChatReply,
}) => {
  if (!ALLOWED_CONTEXT_TYPES.includes(contextType)) {
    throw new AppError(
      'contextType must be "disease_detection" or "plant_identification".',
      400,
      'INVALID_CHAT_CONTEXT'
    );
  }

  const cleanedMessage = sanitizeText(message, MAX_MESSAGE_LENGTH);
  if (!cleanedMessage) {
    throw new AppError(
      'A non-empty chat question message is required.',
      400,
      'CHAT_MESSAGE_REQUIRED'
    );
  }

  const normalizedLang = normalizeLanguage(language);
  let resolvedRecordId = null;
  let resolvedContextData = null;

  if (recordId !== undefined && recordId !== null && String(recordId).trim() !== '') {
    const cleanedId = String(recordId).trim();
    if (!mongoose.Types.ObjectId.isValid(cleanedId)) {
      throw new AppError('Invalid analysis record ID.', 400, 'INVALID_ID');
    }

    if (contextType === 'disease_detection') {
      const record = await DiseaseAnalysis.findOne({
        _id: cleanedId,
        user: userId,
      }).lean();

      if (!record) {
        throw new AppError(
          'Referenced disease detection record was not found.',
          404,
          'RECORD_NOT_FOUND'
        );
      }

      resolvedRecordId = record._id.toString();
      resolvedContextData = sanitizeDiseaseContext({
        ...(record.aiResult?.diseaseAnalysis || {}),
        crop: record.crop,
        status: record.status,
        diseaseName: record.diseaseName,
        confidence: record.confidence,
        severity: record.severity,
        estimatedAffectedAreaPercent: record.estimatedAffectedAreaPercent,
      });
    } else {
      const record = await PlantIdentification.findOne({
        _id: cleanedId,
        user: userId,
      }).lean();

      if (!record) {
        throw new AppError(
          'Referenced plant identification record was not found.',
          404,
          'RECORD_NOT_FOUND'
        );
      }

      resolvedRecordId = record._id.toString();
      resolvedContextData = sanitizePlantContext({
        ...(record.aiResult?.plantIdentification || {}),
        crop: record.crop,
        status: record.status,
        commonName: record.commonName,
        scientificName: record.scientificName,
        confidence: record.confidence,
      });
    }
  } else if (analysisContext && typeof analysisContext === 'object' && !Array.isArray(analysisContext)) {
    resolvedContextData =
      contextType === 'disease_detection'
        ? sanitizeDiseaseContext(analysisContext)
        : sanitizePlantContext(analysisContext);
  }

  if (
    !resolvedContextData ||
    (!resolvedContextData.crop && !resolvedContextData.summary && !resolvedContextData.plantDescription)
  ) {
    throw new AppError(
      'Valid analysis context or recordId is required to start context-aware chat.',
      400,
      'CHAT_CONTEXT_REQUIRED'
    );
  }

  const sanitizedHistory = sanitizeConversationHistory(messages);
  const systemInstruction = buildContextualChatSystemInstruction({
    contextType,
    contextData: resolvedContextData,
    weatherSummary: sanitizeText(weatherSummary, 500),
    language: normalizedLang,
  });

  const contents = [
    ...sanitizedHistory.map((turn) => ({
      role: turn.role,
      parts: [{ text: turn.text }],
    })),
    {
      role: 'user',
      parts: [{ text: cleanedMessage }],
    },
  ];

  let chatMeta = null;
  const reply = await chatGenerator({
    systemInstruction,
    contents,
    apiKey: geminiConfig.apiKey,
    model: geminiConfig.model,
    fallbackModel: geminiConfig.fallbackModel,
    keySource: geminiConfig.keySource,
    keyPool: geminiConfig.keyPool,
    autoModelSelection: geminiConfig.autoModelSelection !== false,
    userId: userId || geminiConfig.userId || null,
    timeoutMs,
    deadlineAt,
    stageName: 'Context AI Chat',
    abortSignal,
    onTelemetry: (meta) => {
      chatMeta = meta;
    },
  });

  return {
    agent: 'ContextualChatAgent',
    contextType,
    recordId: resolvedRecordId,
    crop: resolvedContextData.crop || null,
    language: normalizedLang,
    reply,
    aiMeta: chatMeta,
    generatedAt: new Date().toISOString(),
  };
};

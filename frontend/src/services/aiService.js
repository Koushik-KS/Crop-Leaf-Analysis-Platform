import api, { getStoredLanguage } from './api';

export const createClientRequestId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `kv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export const validateCropImage = async (file, clientRequestId = null) => {
  const formData = new FormData();
  formData.append('image', file);

  const response = await api.post('/ai/validate-crop', formData, {
    timeout: 55000,
    headers: clientRequestId ? { 'X-Client-Request-Id': clientRequestId } : undefined,
  });
  return response.data;
};

export const runDiseaseDetection = async (file, clientRequestId = null) => {
  const formData = new FormData();
  formData.append('image', file);

  // Two sequential Gemini stages (45s deadline each) + Cloudinary + MongoDB persistence
  const response = await api.post('/ai/disease-detection', formData, {
    timeout: 105000,
    headers: clientRequestId ? { 'X-Client-Request-Id': clientRequestId } : undefined,
  });
  return response.data;
};

export const fetchDiseaseHistory = async (limit = 20) => {
  const response = await api.get(`/ai/disease-detection?limit=${limit}`);
  return response.data;
};

export const runPlantIdentification = async (file, clientRequestId = null) => {
  const formData = new FormData();
  formData.append('image', file);

  // Two sequential Gemini stages (45s deadline each) + Cloudinary + MongoDB persistence
  const response = await api.post('/ai/plant-identification', formData, {
    timeout: 105000,
    headers: clientRequestId ? { 'X-Client-Request-Id': clientRequestId } : undefined,
  });
  return response.data;
};

export const fetchPlantIdentificationHistory = async (limit = 20) => {
  const response = await api.get(`/ai/plant-identification?limit=${limit}`);
  return response.data;
};

export const runMultiImageAnalysis = async (files, clientRequestId = null) => {
  const formData = new FormData();
  files.forEach((file) => {
    formData.append('images', file);
  });

  // Up to 5 images bounded by 135s backend batch deadline + Cloudinary uploads
  const response = await api.post('/ai/multi-image-analysis', formData, {
    timeout: 150000,
    headers: clientRequestId ? { 'X-Client-Request-Id': clientRequestId } : undefined,
  });
  return response.data;
};

export const fetchMultiImageHistory = async (limit = 20) => {
  const response = await api.get(`/ai/multi-image-analysis?limit=${limit}`);
  return response.data;
};

export const sendContextualChatMessage = async ({
  contextType,
  recordId = null,
  analysisContext = null,
  weatherSummary = null,
  message,
  messages = [],
  language,
  clientRequestId = null,
}) => {
  const response = await api.post(
    '/ai/chat',
    {
      contextType,
      recordId,
      analysisContext,
      weatherSummary,
      message,
      messages,
      language: language || getStoredLanguage(),
      ...(clientRequestId ? { clientRequestId } : {}),
    },
    {
      timeout: 60000,
      headers: clientRequestId ? { 'X-Client-Request-Id': clientRequestId } : undefined,
    }
  );
  return response.data;
};

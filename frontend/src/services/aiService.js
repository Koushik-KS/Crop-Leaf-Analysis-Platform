import api, { getStoredLanguage } from './api';

export const validateCropImage = async (file) => {
  const formData = new FormData();
  formData.append('image', file);

  const response = await api.post('/ai/validate-crop', formData, {
    timeout: 75000,
  });
  return response.data;
};

export const runDiseaseDetection = async (file) => {
  const formData = new FormData();
  formData.append('image', file);

  // Two sequential Gemini calls (60s each) + Cloudinary + MongoDB persistence
  const response = await api.post('/ai/disease-detection', formData, {
    timeout: 150000,
  });
  return response.data;
};

export const fetchDiseaseHistory = async (limit = 20) => {
  const response = await api.get(`/ai/disease-detection?limit=${limit}`);
  return response.data;
};

export const runPlantIdentification = async (file) => {
  const formData = new FormData();
  formData.append('image', file);

  // Two sequential Gemini calls (60s each) + Cloudinary + MongoDB persistence
  const response = await api.post('/ai/plant-identification', formData, {
    timeout: 150000,
  });
  return response.data;
};

export const fetchPlantIdentificationHistory = async (limit = 20) => {
  const response = await api.get(`/ai/plant-identification?limit=${limit}`);
  return response.data;
};

export const runMultiImageAnalysis = async (files) => {
  const formData = new FormData();
  files.forEach((file) => {
    formData.append('images', file);
  });

  // Up to 5 sequential images (up to 10 Gemini calls + Cloudinary uploads)
  const response = await api.post('/ai/multi-image-analysis', formData, {
    timeout: 360000,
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
    },
    {
      timeout: 65000,
    }
  );
  return response.data;
};

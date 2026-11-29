import api from './api';

export const fetchSystemSettings = async ({ refresh = false } = {}) => {
  const response = await api.get('/settings', {
    params: refresh ? { refresh: 'true' } : undefined,
    timeout: 15000,
  });
  return response.data;
};

export const updateSystemSettings = async (payload) => {
  const response = await api.put('/settings', payload, {
    timeout: 15000,
  });
  return response.data;
};

export const testActiveGeminiKey = async (payload = {}) => {
  const response = await api.post('/settings/test-key', payload, {
    timeout: 20000,
  });
  return response.data;
};

export const removeCustomGeminiKey = async () => {
  const response = await api.delete('/settings/custom-key', {
    timeout: 15000,
  });
  return response.data;
};

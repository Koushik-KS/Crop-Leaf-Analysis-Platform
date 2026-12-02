import axios from 'axios';
import { AUTH_TOKEN_STORAGE_KEY } from '../utils/constants';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

let onUnauthorizedCallback = null;

export const setOnUnauthorized = (callback) => {
  onUnauthorizedCallback = callback;
};

export const getStoredToken = () => {
  try {
    return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
};

export const getStoredLanguage = () => {
  try {
    const raw = localStorage.getItem('kv_preferred_language');
    return raw === 'kn' ? 'kn' : 'en';
  } catch {
    return 'en';
  }
};

export const setStoredToken = (token) => {
  try {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/availability errors
  }
};

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  config.headers['X-Language'] = getStoredLanguage();
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const requestUrl = error.config?.url || '';
    const isAuthCredentialEndpoint =
      requestUrl.includes('/auth/login') ||
      requestUrl.includes('/auth/register') ||
      requestUrl.includes('/auth/password');

    const errorCode = error.response?.data?.error?.code;
    const isAiProviderAuthError =
      errorCode === 'AI_AUTH_ERROR' || errorCode === 'AI_PERMISSION_DENIED';

    if (
      status === 401 &&
      !isAuthCredentialEndpoint &&
      !isAiProviderAuthError &&
      onUnauthorizedCallback
    ) {
      onUnauthorizedCallback();
    }

    const isClientTimeout =
      error.code === 'ECONNABORTED' ||
      String(error.message || '').toLowerCase().includes('timeout');

    const message =
      error.response?.data?.message ||
      (isClientTimeout
        ? 'The request timed out while waiting for the AI server response. Your uploaded image has been kept so you can retry.'
        : error.message) ||
      'Unable to reach KisanVision AI server';
    const enrichedError = new Error(message);
    enrichedError.status = error.response?.status;
    enrichedError.code =
      error.response?.data?.error?.code || (isClientTimeout ? 'CLIENT_TIMEOUT' : error.code);
    enrichedError.data = error.response?.data;
    return Promise.reject(enrichedError);
  }
);

export default api;

/**
 * Strict list of crops supported across all KisanVision AI features.
 */
export const SUPPORTED_CROPS = [
  'Coffee',
  'Black Pepper',
  'Ginger',
  'Cardamom',
  'Arecanut',
];

export const UNSUPPORTED_CROP_MESSAGE =
  'This crop is not currently supported by KisanVision AI. We can analyze only Coffee, Black Pepper, Ginger, Cardamom, and Arecanut.';

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
];

export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_BATCH_IMAGES = 5;

export const SUPPORTED_LLM_PROVIDERS = [
  {
    id: 'google-gemini',
    name: 'Google Gemini',
    description: 'Multimodal vision and structured JSON crop intelligence',
  },
];

export const SUPPORTED_GEMINI_MODELS = [
  {
    id: 'gemini-3.5-flash',
    label: 'Gemini 3.5 Flash',
    description: 'Verified primary vision and JSON analysis model',
  },
  {
    id: 'gemini-flash-latest',
    label: 'Gemini Flash Latest',
    description: 'Latest Gemini Flash release alias',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    description: 'Higher-capacity Gemini Pro reasoning model',
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    description: 'Lightweight Gemini Flash tier',
  },
];

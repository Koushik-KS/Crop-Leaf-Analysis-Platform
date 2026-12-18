import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

/**
 * Centralized server environment configuration.
 * Secrets are only read on the server and never exposed to the frontend.
 */
const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  mongodbUri: process.env.MONGODB_URI || '',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
  geminiFallbackModel: process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite',
  geminiAttemptTimeoutMs: Math.min(
    Math.max(Number(process.env.GEMINI_ATTEMPT_TIMEOUT_MS) || 14000, 3000),
    30000
  ),
  geminiTimeoutMs: Math.min(
    Math.max(Number(process.env.GEMINI_TIMEOUT_MS) || 45000, 10000),
    60000
  ),
  geminiWorkflowTimeoutMs: Math.min(
    Math.max(Number(process.env.GEMINI_WORKFLOW_TIMEOUT_MS) || 90000, 15000),
    95000
  ),
  geminiBatchTimeoutMs: Math.min(
    Math.max(Number(process.env.GEMINI_BATCH_TIMEOUT_MS) || 135000, 30000),
    180000
  ),
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY || '',
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET || '',
  weatherApiKey: process.env.WEATHER_API_KEY || '',
  settingsEncryptionKey:
    process.env.SETTINGS_ENCRYPTION_KEY || process.env.ENCRYPTION_KEY || '',
};

export default env;

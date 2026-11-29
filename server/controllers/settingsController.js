import {
  getSystemAndUserSettings,
  removeUserCustomGeminiKey,
  testActiveGeminiKey,
  updateUserLlmSettings,
} from '../services/settings/settingsService.js';
import { sendSuccess } from '../utils/apiResponse.js';

/**
 * GET /api/settings
 * Returns live infrastructure/DB/Gemini readiness and authenticated user's safe LLM settings.
 */
export const getSettings = async (req, res, next) => {
  try {
    const refreshCloudinary =
      String(req.query?.refresh || '').toLowerCase() === 'true';
    const data = await getSystemAndUserSettings(req.user.id, {
      refreshCloudinary,
    });

    return sendSuccess(res, {
      statusCode: 200,
      message: 'System and LLM settings retrieved successfully.',
      data,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PUT /api/settings
 * Updates authenticated user's LLM provider, model, and/or encrypted custom Gemini API key.
 */
export const updateSettings = async (req, res, next) => {
  try {
    const data = await updateUserLlmSettings(req.user.id, req.body || {});

    return sendSuccess(res, {
      statusCode: 200,
      message: 'System and LLM settings saved successfully.',
      data,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/settings/test-key
 * Tests newly entered key (without saving), saved personal key, or backend default key against Gemini.
 */
export const testSettingsKey = async (req, res, next) => {
  try {
    const result = await testActiveGeminiKey(req.user.id, req.body || {});

    return sendSuccess(res, {
      statusCode: 200,
      message: `Verified ${result.testedSourceLabel} on model ${result.modelTested} (${result.latencyMs} ms).`,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * DELETE /api/settings/custom-key
 * Removes only the authenticated user's custom key and reverts to server default.
 */
export const deleteCustomKey = async (req, res, next) => {
  try {
    const data = await removeUserCustomGeminiKey(req.user.id);

    return sendSuccess(res, {
      statusCode: 200,
      message: 'Personal custom Gemini API key removed. Reverted to backend default key.',
      data,
    });
  } catch (err) {
    return next(err);
  }
};

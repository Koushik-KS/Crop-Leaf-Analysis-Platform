import { Router } from 'express';
import {
  deleteCustomKey,
  getSettings,
  testSettingsKey,
  updateSettings,
} from '../controllers/settingsController.js';
import { protect } from '../middleware/authMiddleware.js';
import { settingsRateLimiter } from '../middleware/rateLimiter.js';

const router = Router();

router.use(protect, settingsRateLimiter);

router.get('/', getSettings);
router.put('/', updateSettings);
router.post('/test-key', testSettingsKey);
router.delete('/custom-key', deleteCustomKey);

export default router;

import express from 'express';
import { protect, authorize } from '../middleware/authMiddleware.js';
import {
  chatWithAssistant,
  getAssistantStatus,
} from '../controllers/aiController.js';

const router = express.Router();

// All AI assistant routes are strictly protected and read-only.
router.use(protect, authorize('ADMIN', 'DOCTOR', 'RECEPTIONIST'));

router.get('/status', getAssistantStatus);
router.post('/chat', chatWithAssistant);

export default router;

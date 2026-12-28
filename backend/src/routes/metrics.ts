import express from 'express';
import { getMetrics } from '../services/metricsService';

const router = express.Router();

router.get('/', async (req, res, next) => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(503).json({ error: 'Download metrics are disabled.' });
  }
  try {
    const metrics = await getMetrics();
    res.json(metrics);
  } catch (error) {
    next(error);
  }
});

export default router;

import express from 'express';
import { getMetrics } from '../services/metricsService';

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const metrics = await getMetrics();
    res.json(metrics);
  } catch (error) {
    next(error);
  }
});

export default router;

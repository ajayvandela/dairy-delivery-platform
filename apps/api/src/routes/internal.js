// Called every few minutes by an external cron (cron-job.org). It keeps the free-tier
// server and database awake, and brings stored data up to date with the clock:
// locks tomorrow's orders after the cutoff and closes today's stops after the lockout.
// The same work also runs lazily before reads, so nothing depends on this cron alone.
import { Router } from 'express';
import { config } from '../config.js';
import { AppError, unauthorized } from '../errors.js';
import { syncWithClock } from '../services/orders.js';

export const router = Router();

router.post('/tick', async (req, res) => {
  if (!config.TICK_SECRET) throw new AppError(503, 'not_configured', 'TICK_SECRET is not set');
  if (req.get('x-tick-secret') !== config.TICK_SECRET) throw unauthorized('Bad tick secret');
  res.json({ ok: true, ...(await syncWithClock(new Date())) });
});

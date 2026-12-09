// The Express app (no listen() here, so tests can use it directly).
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { query } from './db.js';
import { AppError } from './errors.js';
import { router as authRoutes } from './routes/auth.js';
import { router as internalRoutes } from './routes/internal.js';
import { router as catalogRoutes } from './routes/catalog.js';
import { router as consumerRoutes } from './routes/consumer.js';
import { router as paymentRoutes } from './routes/payments.js';
import { router as riderRoutes } from './routes/rider.js';
import { router as adminRoutes } from './routes/admin.js';

function corsOrigin() {
  if (config.ADMIN_ORIGIN === '*') return true;
  return config.ADMIN_ORIGIN.split(',').map((o) => o.trim());
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cors({ origin: corsOrigin() }));
  // Keep the raw body: Razorpay webhook signatures are computed over the exact bytes sent.
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf.toString('utf8'); } }));

  // Liveness check for the host (Render pings it every few seconds). It deliberately does not
  // touch the database: a bad DB password must not turn into a storm of failed logins.
  // req.now: the server clock every rule uses. Only automated tests may pin it (X-Test-Now);
  // in production the header is ignored, so no client can change the time.
  app.use((req, _res, next) => {
    const pinned = config.NODE_ENV === 'test' ? req.get('x-test-now') : null;
    req.now = pinned ? new Date(pinned) : new Date();
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // Database check, for humans and the cron job.
  app.get('/health/db', async (_req, res) => {
    await query('SELECT 1');
    res.json({ ok: true, database: 'reachable' });
  });

  app.use('/auth', authRoutes);
  app.use('/internal', internalRoutes);
  app.use('/', catalogRoutes);
  app.use('/me', consumerRoutes);
  app.use('/', paymentRoutes);
  app.use('/rider', riderRoutes);
  app.use('/admin', adminRoutes);

  app.use((_req, _res, next) => next(new AppError(404, 'not_found', 'No such endpoint')));

  // Express 5 passes errors from async handlers here automatically.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'bad_json', message: 'Request body is not valid JSON' } });
    }
    console.error(err);
    return res.status(500).json({ error: { code: 'server_error', message: 'Something went wrong. Please try again.' } });
  });

  return app;
}

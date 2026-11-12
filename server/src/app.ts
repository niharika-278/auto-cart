import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { preferencesRouter } from './routes/preferences.js';
import { paymentsRouter } from './routes/payments.js';
import { shoppingRouter } from './routes/shopping.js';

export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.clientOrigin }));
  app.use(express.json({ limit: '128kb' }));

  // Coarse limiter for all API traffic; AI-heavy routes get their own tighter
  // limits (each session start triggers AI calls + catalog credits).
  app.use(
    '/api',
    rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: 'draft-8', legacyHeaders: false }),
  );

  app.use('/api/health', healthRouter);
  app.use('/api/shopping', shoppingRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/preferences', preferencesRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

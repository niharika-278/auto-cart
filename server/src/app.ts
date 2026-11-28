import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { healthRouter } from './routes/health.js';
import { preferencesRouter } from './routes/preferences.js';
import { paymentsRouter } from './routes/payments.js';
import { shoppingRouter } from './routes/shopping.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));


const clientDistPath = path.resolve(__dirname, '../../../client/dist');

export function createApp(): express.Express {
  const app = express();

  app.disable('x-powered-by');
  // Allow https: product imagery from retailer/Channel3 CDNs on deployed (https) pages.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'img-src': ["'self'", 'data:', 'https:'],
        },
      },
    }),
  );
  app.use(cors({ origin: env.clientOrigin }));
  app.use(express.json({ limit: '128kb' }));

  app.use(
    '/api',
    rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: 'draft-8', legacyHeaders: false }),
  );

  app.use('/api/health', healthRouter);
  app.use('/api/shopping', shoppingRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/preferences', preferencesRouter);

  // Serve the production React frontend.
  app.use(express.static(clientDistPath));

  
  app.use((req, res, next) => {
    if (req.path.startsWith('/api') || (req.method !== 'GET' && req.method !== 'HEAD')) {
      return next();
    }

    res.sendFile(path.join(clientDistPath, 'index.html'), (err) => {
      if (err) next(err);
    });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
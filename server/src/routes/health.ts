import { Router } from 'express';
import { env, integrations } from '../config/env.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    ok: true,
    service: 'autocart-server',
    environment: env.nodeEnv,
    integrations: {
      channel3: integrations.channel3 ? 'configured' : 'missing',
      paypal: integrations.paypal ? 'configured' : 'missing',
      ai: integrations.ai ? 'configured' : 'missing',
    },
    time: new Date().toISOString(),
  });
});

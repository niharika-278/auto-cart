import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { AppError } from '../utils/errors.js';
import {
  approveProduct,
  cancelSession,
  getSession,
  listSessions,
  rejectSession,
  respondToSession,
  startSession,
} from '../services/shopping/agent.js';

export const shoppingRouter = Router();

// Each session start triggers AI inference + catalog credits — strict limit.
const startSessionLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});

const messageSchema = z.object({ message: z.string().min(1).max(2000) });
const approveSchema = z.object({ productId: z.string().min(1).max(64) });
const idSchema = z.string().cuid();

function parseId(value: string | string[] | undefined, name = 'id'): string {
  const raw = typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
  const result = idSchema.safeParse(raw);
  if (!result.success) {
    throw new AppError(`Invalid ${name}.`, 400, 'INVALID_ID');
  }
  return result.data;
}

/** POST /api/shopping/sessions — start a shopping task (AI-heavy: strict limit). */
shoppingRouter.post(
  '/sessions',
  startSessionLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { message } = messageSchema.parse(req.body);
      const session = await startSession(message);
      res.status(201).json({ session });
    } catch (err) {
      next(err);
    }
  },
);

shoppingRouter.get(
  '/sessions',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const sessions = await listSessions();
      res.json({ sessions });
    } catch (err) {
      next(err);
    }
  },
);

shoppingRouter.get(
  '/sessions/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const session = await getSession(parseId(req.params.id, 'session id'));
      res.json({ session });
    } catch (err) {
      next(err);
    }
  },
);

shoppingRouter.post(
  '/sessions/:id/message',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { message } = messageSchema.parse(req.body);
      const session = await respondToSession(parseId(req.params.id, 'session id'), message);
      res.json({ session });
    } catch (err) {
      next(err);
    }
  },
);

shoppingRouter.post(
  '/sessions/:id/approve',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { productId } = approveSchema.parse(req.body);
      const session = await approveProduct(parseId(req.params.id, 'session id'), productId);
      res.json({ session });
    } catch (err) {
      next(err);
    }
  },
);

shoppingRouter.post(
  '/sessions/:id/reject',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const session = await rejectSession(parseId(req.params.id, 'session id'));
      res.json({ session });
    } catch (err) {
      next(err);
    }
  },
);

shoppingRouter.post(
  '/sessions/:id/cancel',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const session = await cancelSession(parseId(req.params.id, 'session id'));
      res.json({ session });
    } catch (err) {
      next(err);
    }
  },
);

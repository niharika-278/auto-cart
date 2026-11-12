import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { getPreferences, updatePreferences } from '../services/preferences/service.js';

export const preferencesRouter = Router();

const updateSchema = z
  .object({
    preferredBrands: z.array(z.string().min(1).max(60)).max(20).optional(),
    defaultBudget: z.number().positive().max(1_000_000).nullable().optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    categories: z.array(z.string().min(1).max(60)).max(20).optional(),
    notes: z.string().max(500).nullable().optional(),
  })
  .strict();

preferencesRouter.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ preferences: await getPreferences() });
  } catch (err) {
    next(err);
  }
});

preferencesRouter.put('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const input = updateSchema.parse(req.body);
    res.json({ preferences: await updatePreferences(input) });
  } catch (err) {
    next(err);
  }
});

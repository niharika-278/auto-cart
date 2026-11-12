import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../utils/errors.js';
import { prisma } from '../db.js';
import {
  captureSessionOrder,
  createOrderForSession,
  getPaymentsConfig,
} from '../services/payments/service.js';

export const paymentsRouter = Router();

const createSchema = z.object({ sessionId: z.string().min(10).max(64) });

function firstParam(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined;
}

/** GET /api/payments/config — public client id for the documented browser SDK. */
paymentsRouter.get('/config', (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(getPaymentsConfig());
  } catch (err) {
    next(err);
  }
});

/** POST /api/payments/orders — create a Sandbox order for an approved session. */
paymentsRouter.post('/orders', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { sessionId } = createSchema.parse(req.body);
    const result = await createOrderForSession(sessionId);
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

/** POST /api/payments/orders/:orderId/capture — server-side capture. */
paymentsRouter.post(
  '/orders/:orderId/capture',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orderId = firstParam(req.params.orderId);
      if (!orderId || !/^[A-Za-z0-9-]{5,64}$/.test(orderId)) {
        throw new AppError('Invalid order id.', 400, 'INVALID_ORDER_ID');
      }
      const result = await captureSessionOrder(orderId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

/** GET /api/payments/transactions — recorded transaction history. */
paymentsRouter.get('/transactions', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const transactions = await prisma.paymentTransaction.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { session: { select: { rawRequest: true, status: true } } },
    });
    res.json({
      transactions: transactions.map((t) => ({
        id: t.id,
        sessionId: t.sessionId,
        request: t.session.rawRequest,
        sessionStatus: t.session.status,
        status: t.status,
        paypalOrderId: t.paypalOrderId,
        captureId: t.captureId,
        amount: t.amount,
        currency: t.currency,
        demoStoreItem: t.demoStoreItem,
        errorMessage: t.errorMessage,
        createdAt: t.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    next(err);
  }
});

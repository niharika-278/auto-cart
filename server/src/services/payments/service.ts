import { prisma } from '../../db.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { lookupProduct } from '../channel3/client.js';
import { captureOrder, createOrder, extractApprovalUrl, getOrder } from '../paypal/client.js';
import type { SessionState } from '../shopping/stateMachine.js';
import { assertTransition } from '../shopping/stateMachine.js';

/**
 * Payment orchestration (spec §13–§14).
 *
 * - Amounts are computed HERE from trusted backend state — never from the
 *   browser.
 * - The source price is revalidated (Channel3 lookup) before order creation;
 *   a changed price forces fresh approval instead of silently proceeding.
 * - PayPal Sandbox only. Capture is server-side. Duplicate captures are
 *   impossible (transaction status gate + unique order id).
 * - This is an explicitly disclosed DEMO transaction against the AutoCart
 *   Demo Store: paying does NOT place an order with the external retailer.
 */

async function transitionSession(sessionId: string, from: SessionState, to: SessionState): Promise<void> {
  const session = await prisma.shoppingSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { status: true },
  });
  if (session.status !== from) {
    throw new AppError(
      `Session is in an unexpected state (${session.status}).`,
      409,
      'INVALID_SESSION_STATE',
    );
  }
  assertTransition(from, to);
  await prisma.shoppingSession.update({ where: { id: sessionId }, data: { status: to } });
}

export interface CreateOrderResult {
  paypalOrderId: string;
  amount: number;
  currency: string;
  demoStoreItem: string;
  /** Set when the source price could not be freshly verified. */
  priceVerification: 'verified' | 'stale' | 'unavailable';
  /** PayPal's documented approval link (redirect fallback when popups are blocked). */
  approveUrl: string | null;
}

export async function createOrderForSession(sessionId: string): Promise<CreateOrderResult> {
  let session = await prisma.shoppingSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: { approval: true, payment: true, products: true },
  });

  // Idempotent resume (spec §14: prevent duplicate order creation): a session
  // already holding a live CREATED order gets that same order returned —
  // never a second PayPal order. The stored order is verified against PayPal
  // first: if it no longer exists there (e.g. it was created under different
  // credentials, or PayPal purged it), the session recovers and a fresh order
  // is created instead of dead-locking on an unpayable reference.
  if (
    session.status === 'PAYMENT_INITIATED' &&
    session.payment?.status === 'CREATED' &&
    session.payment.paypalOrderId
  ) {
    const existingId = session.payment.paypalOrderId;
    try {
      const order = await getOrder(existingId);
      return {
        paypalOrderId: existingId,
        amount: session.payment.amount,
        currency: session.payment.currency,
        demoStoreItem: session.payment.demoStoreItem ?? 'AutoCart Demo Store item',
        priceVerification: 'stale',
        approveUrl: extractApprovalUrl(order),
      };
    } catch {
      // Dead order reference — recover honestly and fall through to a fresh create.
      await prisma.paymentTransaction.update({
        where: { id: session.payment.id },
        data: {
          status: 'FAILED',
          errorMessage: 'Stored PayPal order no longer exists at PayPal — recovering with a fresh order.',
        },
      });
      await transitionSession(sessionId, 'PAYMENT_INITIATED', 'PAYMENT_FAILED');
      await transitionSession(sessionId, 'PAYMENT_FAILED', 'AWAITING_USER_APPROVAL');
      session = await prisma.shoppingSession.findUniqueOrThrow({
        where: { id: sessionId },
        include: { approval: true, payment: true, products: true },
      });
    }
  }

  if (session.status !== 'AWAITING_USER_APPROVAL') {
    throw new AppError(
      'Payment can only be initiated for a session awaiting user approval.',
      409,
      'INVALID_SESSION_STATE',
    );
  }
  const approval = session.approval;
  if (!approval || approval.decision !== 'APPROVED') {
    throw new AppError('No approved purchase found for this session.', 409, 'NO_APPROVAL');
  }
  if (session.payment && session.payment.status !== 'FAILED' && session.payment.status !== 'CANCELLED') {
    throw new AppError('A payment already exists for this session.', 409, 'PAYMENT_EXISTS');
  }

  const product = session.products.find((p) => p.id === approval.productId);
  if (!product || product.price == null || product.currency == null) {
    throw new AppError('The approved product no longer has a verifiable price.', 422, 'PRICE_UNVERIFIABLE');
  }

  // Hard budget gate, again, independently (spec §13).
  const intent = session.intentJson ? (JSON.parse(session.intentJson) as { budget?: { amount: number | null; currency: string } }) : null;
  if (intent?.budget?.amount != null && product.price > intent.budget.amount) {
    throw new AppError(
      `The price (${product.price} ${product.currency}) exceeds the ${intent.budget.amount} ${intent.budget.currency} budget.`,
      422,
      'BUDGET_EXCEEDED',
    );
  }

  // Price revalidation before order creation (spec §13). A stale-but-recent
  // catalog snapshot (≤1h) counts as verified; failures are disclosed.
  let priceVerification: CreateOrderResult['priceVerification'] = 'unavailable';
  if (product.productUrl) {
    try {
      const { product: fresh } = await lookupProduct({
        url: product.productUrl,
        max_staleness_hours: 1,
      });
      const bestOffer = [...(fresh.offers ?? [])].sort(
        (a, b) => (a.price?.price ?? Infinity) - (b.price?.price ?? Infinity),
      )[0];
      const freshOffer = bestOffer?.availability === 'InStock' ? bestOffer : undefined;
      if (freshOffer && freshOffer.price.currency === product.currency) {
        if (Math.abs(freshOffer.price.price - product.price) > 0.005) {
          // Update the stored snapshot, bounce back for fresh approval.
          const raw = product.rawJson ? (JSON.parse(product.rawJson) as { price?: number | null }) : {};
          await prisma.sessionProduct.update({
            where: { id: product.id },
            data: {
              price: freshOffer.price.price,
              rawJson: JSON.stringify({ ...raw, price: freshOffer.price.price }),
            },
          });
          await transitionSession(sessionId, 'AWAITING_USER_APPROVAL', 'RECOMMENDATION_READY');
          throw new AppError(
            `The retailer price changed to ${freshOffer.price.price} ${freshOffer.price.currency} — please review and approve the new amount.`,
            409,
            'PRICE_CHANGED',
            { newPrice: freshOffer.price.price, currency: freshOffer.price.currency },
          );
        }
        priceVerification = 'verified';
      } else {
        priceVerification = 'stale';
      }
    } catch (err) {
      if (err instanceof AppError && err.code === 'PRICE_CHANGED') throw err;
      priceVerification = 'unavailable';
    }
  }

  const demoStoreItem = product.title;
  const order = await createOrder({
    amount: product.price,
    currency: product.currency,
    description: `AutoCart Demo Store — ${demoStoreItem}`,
    customId: sessionId,
    referenceId: 'autocart-demo',
    // Documented redirect-approval flow (same-tab fallback when popups blocked).
    returnUrl: `${env.clientOrigin}/shop/${sessionId}?paypal=return`,
    cancelUrl: `${env.clientOrigin}/shop/${sessionId}?paypal=cancel`,
  });
  const approveUrl = extractApprovalUrl(order);

  await transitionSession(sessionId, 'AWAITING_USER_APPROVAL', 'PAYMENT_INITIATED');

  if (session.payment) {
    await prisma.paymentTransaction.update({
      where: { id: session.payment.id },
      data: {
        paypalOrderId: order.id,
        status: 'CREATED',
        amount: product.price,
        currency: product.currency,
        demoStoreItem,
        errorMessage: null,
        approvalId: approval.id,
        rawJson: JSON.stringify(order),
      },
    });
  } else {
    await prisma.paymentTransaction.create({
      data: {
        sessionId,
        approvalId: approval.id,
        paypalOrderId: order.id,
        status: 'CREATED',
        amount: product.price,
        currency: product.currency,
        demoStoreItem,
        rawJson: JSON.stringify(order),
      },
    });
  }

  return {
    paypalOrderId: order.id,
    amount: product.price,
    currency: product.currency,
    demoStoreItem,
    priceVerification,
    approveUrl,
  };
}

export interface CaptureResult {
  status: 'COMPLETED' | 'FAILED';
  captureId: string | null;
  amount: number;
  currency: string;
  message: string;
}

export async function captureSessionOrder(paypalOrderId: string): Promise<CaptureResult> {
  const tx = await prisma.paymentTransaction.findUnique({
    where: { paypalOrderId },
    include: { session: true },
  });
  if (!tx) {
    throw new AppError('Unknown payment order.', 404, 'ORDER_NOT_FOUND');
  }
  if (tx.status === 'COMPLETED') {
    throw new AppError('This payment was already captured.', 409, 'ALREADY_CAPTURED');
  }
  if (tx.status !== 'CREATED') {
    throw new AppError(
      `Payment cannot be captured from state ${tx.status}.`,
      409,
      'INVALID_PAYMENT_STATE',
    );
  }
  const sessionId = tx.sessionId;

  // Atomic claim: exactly one concurrent request may move CREATED → PROCESSING.
  // A second attempt (double-click, page refresh during capture) sees count 0
  // and either reports the already-completed payment or fails honestly —
  // it can never capture twice.
  const claim = await prisma.paymentTransaction.updateMany({
    where: { id: tx.id, status: 'CREATED' },
    data: { status: 'PROCESSING' },
  });
  if (claim.count === 0) {
    const fresh = await prisma.paymentTransaction.findUniqueOrThrow({
      where: { id: tx.id },
    });
    if (fresh.status === 'COMPLETED') {
      return {
        status: 'COMPLETED',
        captureId: fresh.captureId,
        amount: fresh.amount,
        currency: fresh.currency,
        message: 'Payment was already completed and verified.',
      };
    }
    throw new AppError(
      `Payment cannot be captured from state ${fresh.status}.`,
      409,
      'INVALID_PAYMENT_STATE',
    );
  }

  await transitionSession(sessionId, 'PAYMENT_INITIATED', 'PAYMENT_PROCESSING');

  try {
    const { order } = await captureOrder(paypalOrderId);
    const capture = order.purchase_units?.[0]?.payments?.captures?.[0];

    if (order.status !== 'COMPLETED' || !capture || capture.status !== 'COMPLETED') {
      throw new AppError(
        `Payment was not completed (PayPal status: ${order.status}).`,
        402,
        'PAYMENT_NOT_COMPLETED',
      );
    }

    const captureAmount = capture.amount ? Number(capture.amount.value) : tx.amount;
    if (Math.abs(captureAmount - tx.amount) > 0.005 || (capture.amount && capture.amount.currency_code !== tx.currency)) {
      // Never record a success whose amount differs from the approved one.
      throw new AppError(
        'Captured amount does not match the approved amount. Payment recorded as failed.',
        422,
        'AMOUNT_MISMATCH',
      );
    }

    await prisma.paymentTransaction.update({
      where: { id: tx.id },
      data: {
        status: 'COMPLETED',
        captureId: capture.id,
        rawJson: JSON.stringify(order),
        errorMessage: null,
      },
    });
    await transitionSession(sessionId, 'PAYMENT_PROCESSING', 'PAYMENT_CONFIRMED');

    return {
      status: 'COMPLETED',
      captureId: capture.id,
      amount: tx.amount,
      currency: tx.currency,
      message: 'Payment completed and verified.',
    };
  } catch (err) {
    const message =
      err instanceof AppError
        ? err.message
        : 'The payment could not be completed. No charge has been made.';
    await prisma.paymentTransaction.update({
      where: { id: tx.id },
      data: { status: 'FAILED', errorMessage: message },
    });
    // Allow the user to retry: PAYMENT_FAILED → AWAITING_USER_APPROVAL.
    const session = await prisma.shoppingSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { status: true },
    });
    if (session.status === 'PAYMENT_PROCESSING') {
      await transitionSession(sessionId, 'PAYMENT_PROCESSING', 'PAYMENT_FAILED');
      await transitionSession(sessionId, 'PAYMENT_FAILED', 'AWAITING_USER_APPROVAL');
    }
    throw err instanceof AppError ? err : new AppError(message, 502, 'PAYMENT_FAILED');
  }
}

/** Public config for the documented browser SDK (client id only — never secret). */
export function getPaymentsConfig() {
  if (!env.paypalClientId) {
    throw new AppError('Payments are not configured.', 503, 'PAYPAL_NOT_CONFIGURED');
  }
  return { clientId: env.paypalClientId, environment: 'sandbox' as const };
}

import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';

/**
 * PayPal Orders API v2 client — SANDBOX ONLY (spec §14: never live).
 * Server-side order creation and capture; the client secret never leaves
 * the backend. Verified against the official PayPal Developer documentation:
 *   https://developer.paypal.com/api/rest/integration/orders-api
 */

const BASE_URL = 'https://api-m.sandbox.paypal.com';
const REQUEST_TIMEOUT_MS = 20_000;

interface TokenCache {
  token: string;
  expiresAt: number;
}

let tokenCache: TokenCache | null = null;

function requireCredentials(): { id: string; secret: string } {
  if (!env.paypalClientId || !env.paypalClientSecret) {
    throw new AppError(
      'Payments are not configured (missing PayPal sandbox credentials).',
      503,
      'PAYPAL_NOT_CONFIGURED',
    );
  }
  return { id: env.paypalClientId, secret: env.paypalClientSecret };
}

async function getAccessToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt) {
    return tokenCache.token;
  }
  const { id, secret } = requireCredentials();
  const basic = Buffer.from(`${id}:${secret}`).toString('base64');

  const res = await fetch(`${BASE_URL}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new AppError(
      'Payment service authentication failed.',
      502,
      'PAYPAL_AUTH_FAILED',
    );
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token || !data.expires_in) {
    throw new AppError('Payment service returned an unexpected response.', 502, 'PAYPAL_UNEXPECTED');
  }
  // Refresh 60s before actual expiry.
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return tokenCache.token;
}

export interface PayPalOrderLink {
  rel: string;
  href: string;
}

export interface PayPalOrder {
  id: string;
  status: string;
  links?: PayPalOrderLink[];
}

export interface PayPalCapture {
  id: string;
  status: string;
  purchase_units?: Array<{
    payments?: {
      captures?: Array<{
        id: string;
        status: string;
        amount?: { value: string; currency_code: string };
      }>;
    };
  }>;
}

async function paypalFetch<T>(path: string, init: RequestInit): Promise<T> {
  const token = await getAccessToken();
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new AppError('The payment service timed out. Please try again.', 504, 'PAYPAL_TIMEOUT');
    }
    throw new AppError(
      'Could not reach the payment service. Please try again.',
      502,
      'PAYPAL_UNREACHABLE',
    );
  }

  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;

  if (!res.ok) {
    const detail =
      typeof data === 'object' && data !== null && 'details' in data
        ? JSON.stringify((data as { details: unknown }).details).slice(0, 300)
        : '';
    if (res.status === 401) {
      tokenCache = null; // force token refresh on next attempt
      throw new AppError('Payment service rejected the request.', 502, 'PAYPAL_AUTH_FAILED');
    }
    if (res.status === 422) {
      throw new AppError(
        `The payment service rejected the order. ${detail}`,
        422,
        'PAYPAL_ORDER_REJECTED',
      );
    }
    if (res.status === 429) {
      throw new AppError(
        'The payment service is rate limiting requests. Please retry shortly.',
        429,
        'PAYPAL_RATE_LIMITED',
      );
    }
    throw new AppError(
      `Payment service request failed (HTTP ${res.status}). ${detail}`.trim(),
      502,
      'PAYPAL_REQUEST_FAILED',
    );
  }
  return data as T;
}

export interface CreateOrderInput {
  /** Charge amount — computed server-side only, never from the browser. */
  amount: number;
  currency: string;
  /** e.g. "AutoCart Demo Store — <product title>" */
  description: string;
  customId: string;
  referenceId: string;
  /** Documented redirect-approval flow: same-tab fallback when popups are blocked. */
  returnUrl: string;
  cancelUrl: string;
}

export async function createOrder(input: CreateOrderInput): Promise<PayPalOrder> {
  const value = input.amount.toFixed(2);
  return paypalFetch<PayPalOrder>('/v2/checkout/orders', {
    method: 'POST',
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: input.referenceId,
          custom_id: input.customId,
          description: input.description.slice(0, 127),
          amount: { currency_code: input.currency, value },
        },
      ],
      application_context: {
        brand_name: 'AutoCart Demo Store',
        shipping_preference: 'NO_SHIPPING',
        user_action: 'PAY_NOW',
        return_url: input.returnUrl,
        cancel_url: input.cancelUrl,
      },
    }),
  });
}

/** The documented HATEOAS approval link (rel="approve") — used by the redirect flow. */
export function extractApprovalUrl(order: { links?: PayPalOrder['links'] }): string | null {
  return order.links?.find((l) => l.rel === 'approve')?.href ?? null;
}

/** Documented "show order details" endpoint — recovers links for stored orders. */
export async function getOrder(orderId: string): Promise<PayPalOrder> {
  return paypalFetch<PayPalOrder>(`/v2/checkout/orders/${encodeURIComponent(orderId)}`, {
    method: 'GET',
  });
}

export async function captureOrder(
  orderId: string,
): Promise<{ order: PayPalOrder & { purchase_units?: PayPalCapture['purchase_units'] } }> {
  const order = await paypalFetch<PayPalOrder & { purchase_units?: PayPalCapture['purchase_units'] }>(
    `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
    { method: 'POST' },
  );
  return { order };
}

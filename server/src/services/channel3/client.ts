import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import type {
  C3LookupRequest,
  C3LookupResponse,
  C3SearchRequest,
  C3SearchResponse,
} from './types.js';

const BASE_URL = 'https://api.trychannel3.com';
const TIMEOUT_MS = 20_000;

/**
 * Thin Channel3 client. Auth key stays server-side only.
 * Error codes are mapped to safe, user-understandable messages — raw
 * provider errors are never surfaced to the client.
 */
async function request<T>(path: string, body: unknown): Promise<T> {
  if (!env.channel3ApiKey) {
    throw new AppError(
      'Product discovery is not configured (missing Channel3 API key).',
      503,
      'CHANNEL3_NOT_CONFIGURED',
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'x-api-key': env.channel3ApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw new AppError(
      'Could not reach the product catalog. Please check your connection and try again.',
      502,
      'CHANNEL3_UNREACHABLE',
    );
  } finally {
    clearTimeout(timer);
  }

  if (res.ok) {
    const data = (await res.json()) as T;
    // Guard against unexpected response shapes (docs §error handling).
    if (data === null || typeof data !== 'object') {
      throw new AppError(
        'The product catalog returned an unexpected response.',
        502,
        'CHANNEL3_UNEXPECTED_RESPONSE',
      );
    }
    return data;
  }

  if (res.status === 401) {
    throw new AppError(
      'The product catalog rejected the configured API key.',
      502,
      'CHANNEL3_AUTH_FAILED',
    );
  }
  if (res.status === 402) {
    throw new AppError(
      'Product catalog credits are exhausted for this month.',
      502,
      'CHANNEL3_CREDITS_EXHAUSTED',
    );
  }
  if (res.status === 404) {
    throw new AppError('Product not found in the catalog.', 404, 'CHANNEL3_NOT_FOUND');
  }
  if (res.status === 429) {
    throw new AppError(
      'The product catalog is rate limiting requests. Please try again in a moment.',
      429,
      'CHANNEL3_RATE_LIMITED',
    );
  }
  throw new AppError(
    `The product catalog request failed (HTTP ${res.status}).`,
    502,
    'CHANNEL3_REQUEST_FAILED',
  );
}

export function searchProducts(req: C3SearchRequest): Promise<C3SearchResponse> {
  return request<C3SearchResponse>('/v1/search', { limit: 20, ...req });
}

export function lookupProduct(req: C3LookupRequest): Promise<C3LookupResponse> {
  return request<C3LookupResponse>('/v1/lookup', { max_staleness_hours: 3, ...req });
}

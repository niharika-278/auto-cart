import type {
  ApiErrorBody,
  CaptureResult,
  CreateOrderResult,
  PreferencesDto,
  SessionDto,
  TransactionDto,
} from '../types/api'

/**
 * Typed API client. All requests go to our backend (never directly to
 * Channel3 or PayPal) via the Vite dev proxy.
 */

export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly details?: unknown

  constructor(message: string, code: string, status: number, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.details = details
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...init,
    })
  } catch {
    throw new ApiError('Could not reach the AutoCart server.', 'NETWORK', 0)
  }

  const body = (await res.json().catch(() => null)) as (T & ApiErrorBody) | null

  if (!res.ok) {
    const err = body?.error
    throw new ApiError(
      err?.message ?? `Request failed (HTTP ${res.status}).`,
      err?.code ?? 'UNKNOWN',
      res.status,
      err?.details,
    )
  }
  return body as T
}

export const api = {
  health: () =>
    request<{ ok: boolean; integrations: { channel3: string; paypal: string; ai: string } }>(
      '/api/health',
    ),

  startSession: (message: string) =>
    request<{ session: SessionDto }>('/api/shopping/sessions', {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  getSession: (id: string) =>
    request<{ session: SessionDto }>(`/api/shopping/sessions/${id}`),

  respondToSession: (id: string, message: string) =>
    request<{ session: SessionDto }>(`/api/shopping/sessions/${id}/message`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),

  approveProduct: (id: string, productId: string) =>
    request<{ session: SessionDto }>(`/api/shopping/sessions/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ productId }),
    }),

  rejectSession: (id: string) =>
    request<{ session: SessionDto }>(`/api/shopping/sessions/${id}/reject`, { method: 'POST' }),

  cancelSession: (id: string) =>
    request<{ session: SessionDto }>(`/api/shopping/sessions/${id}/cancel`, { method: 'POST' }),

  listSessions: () => request<{ sessions: SessionDto[] }>('/api/shopping/sessions'),

  paymentsConfig: () =>
    request<{ clientId: string; environment: 'sandbox' }>('/api/payments/config'),

  createPaymentOrder: (sessionId: string) =>
    request<CreateOrderResult>('/api/payments/orders', {
      method: 'POST',
      body: JSON.stringify({ sessionId }),
    }),

  capturePaymentOrder: (paypalOrderId: string) =>
    request<CaptureResult>(`/api/payments/orders/${encodeURIComponent(paypalOrderId)}/capture`, {
      method: 'POST',
    }),

  listTransactions: () =>
    request<{ transactions: TransactionDto[] }>('/api/payments/transactions'),

  getPreferences: () => request<{ preferences: PreferencesDto }>('/api/preferences'),

  updatePreferences: (input: Partial<PreferencesDto>) =>
    request<{ preferences: PreferencesDto }>('/api/preferences', {
      method: 'PUT',
      body: JSON.stringify(input),
    }),
}

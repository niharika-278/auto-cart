import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PayPalButtons, PayPalScriptProvider } from '@paypal/react-paypal-js'
import { CheckCircle2, ExternalLink, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { api, ApiError } from '../../services/api'
import type { ProductDto, SessionDto } from '../../types/api'
import { Badge, Button, ErrorState, formatPrice } from '../ui/primitives'

/**
 * Purchase approval + PayPal Sandbox checkout (spec §13–§14).
 * The user explicitly approves; the order amount comes from the backend;
 * a restrained SANDBOX badge keeps the environment distinction visible
 * without cluttering the checkout experience.
 */

/** Small, restrained environment marker. */
function SandboxTag({ label }: { label: string }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full border border-line-strong px-2 py-0.5 text-[10px] font-semibold tracking-widest text-ink-muted">
      {label}
    </span>
  )
}

export function ApprovalPanel({ session }: { session: SessionDto }) {
  const qc = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [orderReady, setOrderReady] = useState(false)
  const [approveUrl, setApproveUrl] = useState<string | null>(null)

  const { data: config, isLoading: configLoading } = useQuery({
    queryKey: ['payments-config'],
    queryFn: api.paymentsConfig,
  })

  const product: ProductDto | undefined = session.products.find(
    (p) => p.id === session.approval?.productId,
  )
  if (!session.approval || !product) return null

  const refresh = () => qc.invalidateQueries({ queryKey: ['session', session.id] })

  // Always routes through the backend's idempotent order endpoint: a session
  // with a live CREATED order gets that same order back — never a duplicate.
  const initiatePayment = async (): Promise<string> => {
    setError(null)
    setCreating(true)
    try {
      const result = await api.createPaymentOrder(session.id)
      setApproveUrl(result.approveUrl)
      await refresh()
      setOrderReady(true)
      return result.paypalOrderId
    } catch (err) {
      const message =
        err instanceof ApiError && err.code === 'PRICE_CHANGED'
          ? err.message
          : err instanceof ApiError
            ? err.message
            : 'Could not start the payment. Please try again.'
      setError(message)
      await refresh()
      throw err
    } finally {
      setCreating(false)
    }
  }

  const continueInTab = () => {
    const url = approveUrl ?? session.payment?.approveUrl ?? null
    if (url) window.location.href = url
  }

  const capturePayment = async (paypalOrderId: string) => {
    setError(null)
    try {
      const result = await api.capturePaymentOrder(paypalOrderId)
      if (result.status !== 'COMPLETED') {
        throw new Error(result.message)
      }
      await refresh()
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'The payment could not be completed. No charge has been made.',
      )
      await refresh()
    }
  }

  if (session.status === 'PAYMENT_CONFIRMED') {
    return <Receipt session={session} />
  }

  const paymentActive = ['PAYMENT_INITIATED', 'PAYMENT_PROCESSING'].includes(session.status)

  return (
    <section className="rounded-card border border-accent/30 bg-surface p-6 shadow-lift" aria-label="Purchase approval">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-accent-strong" aria-hidden />
        <h2 className="font-serif text-xl font-medium">Authorize your purchase</h2>
        <SandboxTag label="SANDBOX" />
      </div>

      <div className="mt-4 flex gap-4">
        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-control border border-line bg-sunken">
          {product.imageUrl ? (
            <img
              src={product.imageUrl}
              alt=""
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
              onError={(e) => {
                ;(e.target as HTMLImageElement).style.display = 'none'
              }}
            />
          ) : null}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{product.title}</h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            {product.brand ?? 'Brand not specified'} · sold via {product.merchant ?? 'retailer'} ·{' '}
            <a
              href={product.productUrl ?? '#'}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-0.5 text-accent-strong hover:underline"
            >
              source listing <ExternalLink className="h-3 w-3" />
            </a>
          </p>
          <p className="mt-1.5 text-lg font-semibold tabular-nums">
            {formatPrice(session.approval.priceAtApproval, session.approval.currency)}
            <span className="ml-2 text-xs font-normal text-ink-muted">total · {session.approval.currency}</span>
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">Shipping & taxes: not specified by the source listing.</p>
        </div>
      </div>

      {session.recommendation && (
        <p className="mt-4 text-[13px] leading-relaxed text-ink-soft">
          <span className="font-medium text-ink">Why AutoCart selected this: </span>
          {session.recommendation.explanation.reasoning.slice(0, 260)}
          {session.recommendation.explanation.reasoning.length > 260 ? '…' : ''}
        </p>
      )}

      {error && (
        <div className="mt-4">
          <ErrorState message={error} hint="Your approval stays in place — you can retry safely." />
        </div>
      )}

      {paymentActive || orderReady ? (
        <div className="mt-5">
          {configLoading && <p className="text-sm text-ink-muted">Loading payment options…</p>}
          {config && (
            <PayPalScriptProvider
              options={{
                clientId: config.clientId,
                currency: 'USD',
                intent: 'capture',
                components: 'buttons',
              }}
            >
              <PayPalButtons
                style={{ layout: 'vertical', shape: 'rect', color: 'gold' }}
                createOrder={async () => initiatePayment()}
                onApprove={async (data) => {
                  await capturePayment(data.orderID)
                }}
                onCancel={() => {
                  setError('Payment cancelled — you were not charged.')
                  void refresh()
                }}
                onError={() => {
                  setError(
                    'PayPal\u2019s checkout popup could not open. Use \u201CContinue to PayPal in this tab\u201D below \u2014 your approval stays in place.',
                  )
                  void refresh()
                }}
              />
            </PayPalScriptProvider>
          )}
          {(approveUrl ?? session.payment?.approveUrl) && (
            <button
              type="button"
              onClick={continueInTab}
              className="mt-3 w-full rounded-control border border-accent/30 bg-accent-faint px-4 py-2.5 text-sm font-medium text-accent-strong transition hover:bg-accent-soft"
            >
              Continue to PayPal in this tab →
            </button>
          )}
        </div>
      ) : (
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <Button onClick={() => void initiatePayment()} disabled={creating}>
            {creating ? 'Preparing…' : 'Approve & Pay with PayPal'}
          </Button>
          <Button variant="secondary" onClick={() => void api.cancelSession(session.id).then(refresh)}>
            Cancel Purchase
          </Button>
        </div>
      )}
    </section>
  )
}

export function Receipt({ session }: { session: SessionDto }) {
  const payment = session.payment
  if (!payment) return null
  const product = session.products.find((p) => p.id === session.approval?.productId)

  return (
    <section className="rounded-card border border-success/30 bg-surface p-6 shadow-lift" aria-label="Payment confirmation">
      <div className="flex items-center gap-2.5">
        <CheckCircle2 className="h-6 w-6 text-success" aria-hidden />
        <h2 className="font-serif text-2xl font-medium">Payment completed</h2>
        <Badge tone="success">Verified by PayPal</Badge>
      </div>

      <dl className="mt-5 space-y-2 text-sm">
        {[
          ['Item (AutoCart Demo Store)', product?.title ?? payment.demoStoreItem ?? '—'],
          ['Amount paid', `${formatPrice(payment.amount, payment.currency)}`],
          ['PayPal order ID', payment.paypalOrderId ?? '—'],
          ['PayPal capture ID', payment.captureId ?? '—'],
        ].map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-6 border-b border-line/60 pb-2">
            <dt className="shrink-0 text-ink-muted">{k}</dt>
            <dd className="text-right font-medium tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-4 text-xs text-ink-faint">Sandbox transaction · Demo payment.</p>
    </section>
  )
}

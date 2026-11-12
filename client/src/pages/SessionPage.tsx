import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CircleAlert, Scale } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api, ApiError } from '../services/api'
import type { ProductDto, SessionDto } from '../types/api'
import { ActivityTimeline } from '../components/shopping/ActivityTimeline'
import { ProductCard } from '../components/products/ProductCard'
import { CompareTable } from '../components/comparison/CompareTable'
import { ApprovalPanel } from '../components/checkout/ApprovalPanel'
import { Badge, Button, Card, EmptyState, ErrorState, Spinner, formatPrice } from '../components/ui/primitives'

const ACTIVE_STATES = new Set([
  'REQUEST_RECEIVED',
  'INTENT_PARSING',
  'PRODUCT_DISCOVERY',
  'PRODUCT_EVALUATION',
  'PRODUCT_COMPARISON',
  'PAYMENT_PROCESSING',
])

function IntentSummary({ session }: { session: SessionDto }) {
  const intent = session.intent
  if (!intent) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      <Badge tone="accent">{intent.category}</Badge>
      {intent.budget.amount != null && (
        <Badge>budget ≤ {formatPrice(intent.budget.amount, intent.budget.currency)}</Badge>
      )}
      {intent.useCase && <Badge>for {intent.useCase}</Badge>}
      {intent.mandatoryRequirements.map((r) => (
        <Badge key={r} tone="success">
          must: {r}
        </Badge>
      ))}
      {intent.preferences.map((r) => (
        <Badge key={r}>prefers: {r}</Badge>
      ))}
    </div>
  )
}

function ClarificationBox({ session }: { session: SessionDto }) {
  const qc = useQueryClient()
  const [answer, setAnswer] = useState('')
  const mutation = useMutation({
    mutationFn: (message: string) => api.respondToSession(session.id, message),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['session', session.id] }),
  })
  const question =
    session.messages.filter((m) => m.kind === 'clarification').slice(-1)[0]?.content ??
    session.intent?.clarificationQuestion ??
    'Could you add a little more detail?'

  return (
    <Card className="p-6">
      <h2 className="text-[15px] font-semibold">A quick question before AutoCart searches</h2>
      <p className="mt-2 text-sm text-ink-soft">{question}</p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (answer.trim()) mutation.mutate(answer.trim())
        }}
      >
        <input
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder="Your answer…"
          className="flex-1 rounded-control border border-line-strong bg-surface px-3.5 py-2 text-sm outline-none transition focus:border-accent"
        />
        <Button type="submit" disabled={mutation.isPending || !answer.trim()}>
          {mutation.isPending ? <Spinner /> : 'Continue'}
        </Button>
      </form>
    </Card>
  )
}

export function SessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const qc = useQueryClient()
  const [compareIds, setCompareIds] = useState<string[]>([])

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => api.getSession(sessionId!),
    enabled: Boolean(sessionId),
    refetchInterval: (q) => (q.state.data?.session.status === 'PAYMENT_PROCESSING' ? 2000 : false),
  })

  // NOTE: every hook must run before the conditional returns below —
  // React hooks order must be stable across renders.
  const approve = useMutation({
    mutationFn: (productId: string) => api.approveProduct(sessionId!, productId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['session', sessionId] }),
  })

  // PayPal redirect flow (documented return_url / cancel_url).
  // The ?paypal=return parameter is NOT treated as proof of approval — the
  // server-side capture decides; PayPal rejects unapproved orders.
  const [searchParams, setSearchParams] = useSearchParams()
  const paypalReturnHandled = useRef(false)
  const [paypalNotice, setPaypalNotice] = useState<string | null>(null)

  useEffect(() => {
    const flow = searchParams.get('paypal')
    const session = data?.session
    if (!flow || !session) return

    if (flow === 'return' && !paypalReturnHandled.current) {
      paypalReturnHandled.current = true
      if (session.status === 'PAYMENT_INITIATED' && session.payment?.paypalOrderId) {
        api
          .capturePaymentOrder(session.payment.paypalOrderId)
          .catch((err) =>
            setPaypalNotice(
              err instanceof ApiError
                ? err.message
                : 'The payment could not be completed. No charge has been made.',
            ),
          )
          .finally(() => qc.invalidateQueries({ queryKey: ['session', session.id] }))
      }
    } else if (flow === 'cancel') {
      setPaypalNotice('PayPal approval was cancelled — you were not charged. You can retry below.')
    }
    setSearchParams({}, { replace: true })
  }, [searchParams, data, qc, setSearchParams])

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6">
        <div className="flex items-center gap-3 text-ink-muted">
          <Spinner /> Loading your shopping task…
        </div>
      </div>
    )
  }

  if (isError || !data) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
        <ErrorState message="Could not load this shopping task." hint={error instanceof ApiError ? error.message : undefined} />
      </div>
    )
  }

  const session: SessionDto = data.session
  const closed = ['CANCELLED', 'REJECTED'].includes(session.status)

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 3 ? prev : [...prev, id],
    )
  }

  const chooseProduct = (productId: string) => {
    void approve.mutateAsync(productId).catch(() => undefined)
  }

  const chooseError = approve.error instanceof ApiError ? approve.error.message : null

  const compareProducts: ProductDto[] = compareIds
    .map((id) => session.products.find((p) => p.id === id))
    .filter((p): p is ProductDto => Boolean(p))

  const sortedProducts = [...session.products].sort((a, b) => {
    const ea = a.evaluation
    const eb = b.evaluation
    if (ea?.eligible !== eb?.eligible) return ea?.eligible ? -1 : 1
    return (eb?.score ?? -1) - (ea?.score ?? -1)
  })

  const recommended = session.recommendation
    ? session.products.find((p) => p.id === session.recommendation!.productId)
    : undefined

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
      <Link to="/shop" className="inline-flex items-center gap-1.5 text-sm text-ink-muted transition hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> New shopping task
      </Link>

      <header className="mt-4">
        <h1 className="font-serif text-2xl font-medium leading-snug tracking-tight text-pretty sm:text-3xl">
          {session.rawRequest}
        </h1>
        <div className="mt-3">
          <IntentSummary session={session} />
        </div>
      </header>

      {(ACTIVE_STATES.has(session.status) || session.status === 'NEEDS_CLARIFICATION') && (
        <div className="mt-8 space-y-6">
          {session.status === 'NEEDS_CLARIFICATION' ? (
            <ClarificationBox session={session} />
          ) : (
            <Card className="p-6">
              <div className="flex items-center gap-2.5">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-40" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accent" />
                </span>
                <h2 className="text-[15px] font-semibold">AutoCart is working</h2>
              </div>
              <div className="mt-4">
                <ActivityTimeline activity={session.activity} />
              </div>
            </Card>
          )}
        </div>
      )}

      {closed && (
        <div className="mt-8">
          <EmptyState
            title={session.status === 'CANCELLED' ? 'Task cancelled' : 'Purchase rejected'}
            body="This shopping task is closed. Nothing was charged — start a new task any time."
            action={
              <Link to="/shop">
                <Button>Start a new task</Button>
              </Link>
            }
          />
        </div>
      )}

      {session.status === 'PAYMENT_CONFIRMED' && (
        <div className="mt-8">
          <ApprovalPanel session={session} />
        </div>
      )}

      {['RECOMMENDATION_READY', 'AWAITING_USER_APPROVAL', 'PAYMENT_INITIATED', 'PAYMENT_FAILED'].includes(
        session.status,
      ) && (
        <div className="mt-8 space-y-6">
          {paypalNotice && (
            <div className="flex items-start gap-2 rounded-card border border-warning/30 bg-warning-soft p-4 text-sm text-warning">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>{paypalNotice}</span>
            </div>
          )}
          {session.status === 'AWAITING_USER_APPROVAL' || session.status === 'PAYMENT_INITIATED' || session.status === 'PAYMENT_FAILED' ? (
            <ApprovalPanel session={session} />
          ) : (
            session.recommendation &&
            recommended && (
              <section className="rounded-card border border-accent/30 bg-accent-faint p-6" aria-label="Recommendation">
                <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-accent-strong">
                  {session.recommendation.userSelected ? 'Your selection' : 'AutoCart recommends'}
                </h2>
                <h3 className="mt-2 font-serif text-2xl font-medium leading-snug">{recommended.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  {session.recommendation.explanation.reasoning}
                </p>
                {session.recommendation.explanation.caveats.length > 0 && (
                  <ul className="mt-3 list-disc space-y-1 pl-4 text-[13px] text-warning">
                    {session.recommendation.explanation.caveats.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                )}
                <div className="mt-4">
                  <Button onClick={() => chooseProduct(recommended.id)} disabled={approve.isPending}>
                    {approve.isPending ? <Spinner /> : 'Review & Approve Purchase'}
                  </Button>
                </div>
              </section>
            )
          )}

          {session.products.length === 0 && (
            <EmptyState
              title="No products found"
              body="The catalog returned nothing for this request. Try broadening the search."
            />
          )}

          {compareProducts.length >= 2 && (
            <CompareTable products={compareProducts} recommendedId={session.recommendation?.productId ?? null} onSelect={chooseProduct} />
          )}

          <section aria-label="Evaluated products">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
              <Scale className="h-4 w-4" aria-hidden /> Evaluated products ({session.products.length})
            </h2>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {sortedProducts.slice(0, 12).map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  isRecommended={p.id === session.recommendation?.productId}
                  selected={compareIds.includes(p.id)}
                  onToggleCompare={toggleCompare}
                  onSelect={chooseProduct}
                />
              ))}
            </div>
          </section>

          {chooseError && <ErrorState message={chooseError} />}
        </div>
      )}

      {session.messages.some((m) => m.kind === 'error') && ACTIVE_STATES.has(session.status) && (
        <div className="mt-6 flex items-start gap-2 rounded-card border border-warning/30 bg-warning-soft p-4 text-sm text-warning">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            {session.messages.filter((m) => m.kind === 'error').slice(-1)[0]?.content}
          </span>
        </div>
      )}
    </div>
  )
}

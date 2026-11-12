import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api } from '../services/api'
import { Badge, Button, Card, EmptyState, Spinner, formatPrice } from '../components/ui/primitives'
import type { TransactionDto } from '../types/api'

function statusBadge(status: string) {
  const map: Record<string, { tone: 'success' | 'warning' | 'danger' | 'neutral'; label: string }> = {
    COMPLETED: { tone: 'success', label: 'Completed (Sandbox)' },
    CREATED: { tone: 'warning', label: 'Prepared — not approved' },
    PROCESSING: { tone: 'warning', label: 'Processing' },
    FAILED: { tone: 'danger', label: 'Failed' },
    CANCELLED: { tone: 'neutral', label: 'Cancelled' },
  }
  const entry = map[status] ?? { tone: 'neutral' as const, label: status }
  return <Badge tone={entry.tone}>{entry.label}</Badge>
}

function sessionBadge(status: string) {
  const map: Record<string, 'accent' | 'success' | 'neutral' | 'warning' | 'danger'> = {
    PAYMENT_CONFIRMED: 'success',
    RECOMMENDATION_READY: 'accent',
    AWAITING_USER_APPROVAL: 'accent',
    CANCELLED: 'neutral',
    REJECTED: 'danger',
    PAYMENT_FAILED: 'danger',
  }
  return <Badge tone={map[status] ?? 'neutral'}>{status.replaceAll('_', ' ').toLowerCase()}</Badge>
}

export function HistoryPage() {
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.listSessions })
  const transactions = useQuery({ queryKey: ['transactions'], queryFn: api.listTransactions })

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <h1 className="font-serif text-3xl font-medium tracking-tight">History</h1>
      <p className="mt-2 text-ink-soft">Every shopping task and its exact transaction state — nothing is dressed up as a purchase unless PayPal verified it.</p>

      <section className="mt-8" aria-label="Transactions">
        <h2 className="text-sm font-semibold text-ink-soft">PayPal Sandbox transactions</h2>
        {transactions.isLoading && (
          <p className="mt-3 flex items-center gap-2 text-sm text-ink-muted">
            <Spinner /> Loading…
          </p>
        )}
        {transactions.data && transactions.data.transactions.length === 0 && (
          <div className="mt-3">
            <EmptyState title="No transactions yet" body="Completed, failed and cancelled payments appear here with their PayPal references." />
          </div>
        )}
        <div className="mt-3 space-y-3">
          {transactions.data?.transactions.map((t: TransactionDto) => (
            <Card key={t.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{t.demoStoreItem ?? t.request}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {new Date(t.createdAt).toLocaleString()} · order {t.paypalOrderId ?? '—'}
                    {t.captureId ? ` · capture ${t.captureId}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold tabular-nums">{formatPrice(t.amount, t.currency)}</span>
                  {statusBadge(t.status)}
                </div>
              </div>
              {t.errorMessage && <p className="mt-2 text-xs text-danger">{t.errorMessage}</p>}
              <p className="mt-2 text-xs text-ink-faint">Requested: “{t.request}”</p>
            </Card>
          ))}
        </div>
      </section>

      <section className="mt-10" aria-label="Shopping sessions">
        <h2 className="text-sm font-semibold text-ink-soft">Shopping tasks</h2>
        {sessions.isLoading && (
          <p className="mt-3 flex items-center gap-2 text-sm text-ink-muted">
            <Spinner /> Loading…
          </p>
        )}
        <div className="mt-3 space-y-3">
          {sessions.data?.sessions.map((s) => (
            <Card key={s.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 flex-1 truncate text-sm font-medium">{s.rawRequest}</p>
                <div className="flex items-center gap-2">
                  {sessionBadge(s.status)}
                  <Link to={`/shop/${s.id}`}>
                    <Button variant="ghost">Open</Button>
                  </Link>
                </div>
              </div>
              <p className="mt-1 text-xs text-ink-faint">
                {s.products.length} products evaluated · {new Date(s.createdAt).toLocaleString()}
              </p>
            </Card>
          ))}
        </div>
      </section>
    </div>
  )
}

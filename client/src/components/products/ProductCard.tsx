import { motion } from 'framer-motion'
import { useState } from 'react'
import { ChevronDown, ChevronUp, ExternalLink, ShieldCheck, ShieldQuestion, ShieldX } from 'lucide-react'
import type { ProductDto } from '../../types/api'
import { Badge, Button, ScoreBadge, cn, formatPrice } from '../ui/primitives'

function outcomeIcon(outcome: string) {
  if (outcome === 'satisfied') return <ShieldCheck className="h-3.5 w-3.5 text-success" aria-label="satisfied" />
  if (outcome === 'contradicted') return <ShieldX className="h-3.5 w-3.5 text-danger" aria-label="conflicts" />
  return <ShieldQuestion className="h-3.5 w-3.5 text-warning" aria-label="not established" />
}

export function ProductCard({
  product,
  isRecommended,
  selected,
  onToggleCompare,
  onSelect,
}: {
  product: ProductDto
  isRecommended?: boolean
  selected?: boolean
  onToggleCompare?: (id: string) => void
  onSelect?: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const evaluation = product.evaluation
  const assessment = evaluation?.assessment

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className={cn(
        'flex flex-col rounded-card border bg-surface shadow-card transition-shadow hover:shadow-lift',
        isRecommended ? 'border-accent/40 ring-1 ring-accent/20' : 'border-line',
        selected && 'ring-2 ring-accent/40',
      )}
    >
      <div className="flex gap-4 p-4">
        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-control border border-line bg-sunken">
          {product.imageUrl ? (
            <img
              src={product.imageUrl}
              alt={product.title}
              className="h-full w-full object-cover"
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={(e) => {
                ;(e.target as HTMLImageElement).style.display = 'none'
              }}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-ink-faint">No image</div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-sm font-semibold leading-snug">
              {product.title}
              {isRecommended && (
                <Badge tone="accent" className="ml-2 align-middle">
                  Recommended
                </Badge>
              )}
            </h3>
            <div className="shrink-0 text-right">
              <ScoreBadge score={evaluation?.score ?? null} eligible={Boolean(evaluation?.eligible)} />
            </div>
          </div>

          <p className="mt-0.5 text-xs text-ink-muted">
            {product.brand ?? 'Brand not specified'} · {product.merchant ?? 'Merchant not specified'}
          </p>

          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-[15px] font-semibold tabular-nums">
              {formatPrice(product.price, product.currency)}
            </span>
            {product.compareAtPrice != null && product.compareAtPrice > (product.price ?? 0) && (
              <span className="text-xs text-ink-faint line-through tabular-nums">
                {formatPrice(product.compareAtPrice, product.currency)}
              </span>
            )}
            {product.availability !== 'InStock' && (
              <Badge tone="warning">{product.availability === 'OutOfStock' ? 'Out of stock' : 'Availability unknown'}</Badge>
            )}
          </div>

          {evaluation && evaluation.requirementOutcomes.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
              {evaluation.requirementOutcomes.map((r) => (
                <span key={r.requirement} className="inline-flex items-center gap-1 text-xs text-ink-soft">
                  {outcomeIcon(r.outcome)}
                  {r.requirement}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {assessment && (
        <p className="border-t border-line/70 px-4 py-3 text-[13px] leading-relaxed text-ink-soft">
          <span className="font-medium text-ink">AI assessment — </span>
          {assessment.summary}
        </p>
      )}

      <div className="mt-auto flex items-center justify-between border-t border-line/70 px-4 py-2.5">
        <div className="flex gap-1">
          {open ? (
            <Button variant="ghost" onClick={() => setOpen(false)} aria-expanded>
              <ChevronUp className="h-4 w-4" /> Less
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => setOpen(true)} aria-expanded={false}>
              <ChevronDown className="h-4 w-4" /> Details
            </Button>
          )}
          {onSelect && (
            <Button
              variant={isRecommended ? 'primary' : 'secondary'}
              onClick={() => onSelect(product.id)}
              disabled={!evaluation?.eligible}
              title={evaluation?.eligible ? undefined : 'Does not satisfy all mandatory requirements'}
            >
              Choose
            </Button>
          )}
        </div>
        {onToggleCompare && (
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-soft">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-[var(--color-accent)]"
              checked={Boolean(selected)}
              onChange={() => onToggleCompare(product.id)}
            />
            Compare
          </label>
        )}
      </div>

      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="overflow-hidden border-t border-line/70"
        >
          <div className="space-y-4 p-4 text-[13px]">
            {evaluation?.breakdown && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">MatchScore breakdown</h4>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-4">
                  {(
                    [
                      ['Use case', evaluation.breakdown.useCaseRelevance, '30%'],
                      ['Specs', evaluation.breakdown.specificationMatch, '30%'],
                      ['Budget value', evaluation.breakdown.budgetValue, '25%'],
                      ['Preferences', evaluation.breakdown.preferenceMatch, '15%'],
                    ] as const
                  ).map(([label, value, weight]) => (
                    <div key={label}>
                      <dt className="text-xs text-ink-muted">
                        {label} <span className="text-ink-faint">({weight})</span>
                      </dt>
                      <dd className="text-sm font-medium tabular-nums">{Math.round(value * 100)}%</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {assessment && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-success">Strengths</h4>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-soft">
                    {assessment.strengths.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-warning">Shortfalls</h4>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-soft">
                    {assessment.shortfalls.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </div>
                {assessment.compromises.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Compromises</h4>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-soft">
                      {assessment.compromises.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {assessment.unknowns.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
                      Not established by the listing
                    </h4>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-soft">
                      {assessment.unknowns.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {product.keyFeatures.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Listing highlights</h4>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-ink-soft">
                  {product.keyFeatures.slice(0, 5).map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            )}

            {product.offers.length > 1 && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
                  All merchant offers ({product.offers.length})
                </h4>
                <ul className="mt-1.5 space-y-1">
                  {product.offers.slice(0, 5).map((o) => (
                    <li key={o.url} className="flex items-center justify-between gap-3 text-ink-soft">
                      <span>{o.domain}</span>
                      <span className="tabular-nums">
                        {formatPrice(o.price, o.currency)} · {o.availability === 'InStock' ? 'In stock' : 'Out of stock'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {product.productUrl && (
              <a
                href={product.productUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 text-accent-strong hover:underline"
              >
                View at {product.merchant ?? 'retailer'} <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </motion.div>
      )}
    </motion.article>
  )
}

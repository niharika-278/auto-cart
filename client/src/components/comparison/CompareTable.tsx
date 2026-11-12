import { useState } from 'react'
import { ArrowRight, Scale } from 'lucide-react'
import type { ProductDto } from '../../types/api'
import { Badge, Button, cn, formatPrice } from '../ui/primitives'

/** Side-by-side comparison of shortlisted products (spec §11). */
export function CompareTable({
  products,
  recommendedId,
  onSelect,
}: {
  products: ProductDto[]
  recommendedId?: string | null
  onSelect: (id: string) => void
}) {
  const [dismissed, setDismissed] = useState(false)
  if (products.length < 2 || dismissed) return null

  const rows: Array<{ label: string; render: (p: ProductDto) => React.ReactNode }> = [
    { label: 'Price', render: (p) => formatPrice(p.price, p.currency) },
    { label: 'Brand', render: (p) => p.brand ?? 'Not specified' },
    { label: 'Merchant', render: (p) => p.merchant ?? 'Not specified' },
    {
      label: 'Availability',
      render: (p) => (p.availability === 'InStock' ? 'In stock' : p.availability === 'OutOfStock' ? 'Out of stock' : 'Unknown'),
    },
    {
      label: 'MatchScore',
      render: (p) => (p.evaluation?.eligible ? (p.evaluation.score ?? 0).toFixed(1) : 'Not qualifying'),
    },
    {
      label: 'Mandatory requirements',
      render: (p) => (
        <div className="space-y-1">
          {p.evaluation?.requirementOutcomes.map((r) => (
            <div key={r.requirement} className="text-xs">
              <Badge
                tone={r.outcome === 'satisfied' ? 'success' : r.outcome === 'contradicted' ? 'danger' : 'warning'}
              >
                {r.requirement}
              </Badge>
            </div>
          )) ?? '—'}
        </div>
      ),
    },
    {
      label: 'Key difference',
      render: (p) => p.evaluation?.assessment?.summary ?? p.keyFeatures[0] ?? '—',
    },
  ]

  return (
    <section className="rounded-card border border-line bg-surface shadow-card" aria-label="Product comparison">
      <div className="flex items-center justify-between border-b border-line/70 px-5 py-3.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Scale className="h-4 w-4 text-accent" aria-hidden /> Side-by-side comparison
        </h2>
        <Button variant="ghost" onClick={() => setDismissed(true)}>
          Hide
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-line/70">
              <th className="w-36 px-5 py-2.5 text-xs font-medium text-ink-faint">Dimension</th>
              {products.map((p) => (
                <th key={p.id} className="px-4 py-2.5 font-semibold">
                  <span className="line-clamp-2">{p.title}</span>
                  {p.id === recommendedId && (
                    <Badge tone="accent" className="mt-1">
                      Recommended
                    </Badge>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-b border-line/50 last:border-0">
                <td className="px-5 py-2.5 align-top text-xs font-medium text-ink-muted">{row.label}</td>
                {products.map((p) => (
                  <td
                    key={p.id}
                    className={cn('px-4 py-2.5 align-top', p.id === recommendedId && 'bg-accent-faint/50')}
                  >
                    {row.render(p)}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <td className="px-5 py-3" />
              {products.map((p) => (
                <td key={p.id} className="px-4 py-3">
                  <Button variant={p.id === recommendedId ? 'primary' : 'secondary'} onClick={() => onSelect(p.id)} disabled={!p.evaluation?.eligible}>
                    Choose <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="border-t border-line/70 px-5 py-2.5 text-xs text-ink-muted">
        The AI recommendation never removes your choice — pick any qualifying product.
      </p>
    </section>
  )
}

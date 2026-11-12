import { clsx, type ClassValue } from 'clsx'
import type { ReactNode } from 'react'

/** Small UI primitives shared across the app. */

export function cn(...inputs: ClassValue[]): string {
  return clsx(inputs)
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

const buttonStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-cta text-white shadow-card hover:bg-cta-strong hover:shadow-lift disabled:hover:bg-cta',
  secondary:
    'border border-line-strong bg-surface text-ink hover:bg-sunken disabled:hover:bg-surface',
  ghost: 'text-ink-soft hover:text-ink hover:bg-sunken',
  danger:
    'border border-danger/30 bg-danger-soft text-danger hover:bg-cta hover:text-white disabled:hover:bg-danger-soft disabled:hover:text-danger',
}

export function Button({
  variant = 'primary',
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-control px-4 py-2 text-sm font-medium transition-all duration-150',
        'disabled:cursor-not-allowed disabled:opacity-50',
        buttonStyles[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  )
}

type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger'

const badgeTones: Record<BadgeTone, string> = {
  neutral: 'bg-sunken text-ink-soft border-line',
  accent: 'bg-accent-faint text-accent-strong border-accent/30',
  success: 'bg-success-soft text-success border-success/25',
  warning: 'bg-warning-soft text-warning border-warning/25',
  danger: 'bg-danger-soft text-danger border-danger/25',
}

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: BadgeTone
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Card({
  className,
  children,
}: {
  className?: string
  children: ReactNode
}) {
  return (
    <div className={cn('rounded-card border border-line bg-surface shadow-card', className)}>
      {children}
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn(
        'inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent',
        className,
      )}
    />
  )
}

export function ErrorState({ message, hint }: { message: string; hint?: string }) {
  return (
    <div className="rounded-card border border-danger/20 bg-danger-soft p-5">
      <p className="text-sm font-medium text-danger">{message}</p>
      {hint && <p className="mt-1 text-sm text-danger/80">{hint}</p>}
    </div>
  )
}

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string
  body: string
  action?: ReactNode
}) {
  return (
    <div className="rounded-card border border-dashed border-line-strong bg-surface/50 p-10 text-center">
      <h3 className="text-[15px] font-semibold">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-muted">{body}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  )
}

/** Deterministic MatchScore display — tabular numerals; sage when strong. */
export function ScoreBadge({ score, eligible }: { score: number | null; eligible: boolean }) {
  if (!eligible || score == null) {
    return <Badge tone="warning">Not qualifying</Badge>
  }
  const tone = score >= 70 ? 'success' : score >= 45 ? 'accent' : 'neutral'
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className="text-lg font-semibold tabular-nums text-ink">{score.toFixed(1)}</span>
      <Badge tone={tone}>Match</Badge>
    </span>
  )
}

export function formatPrice(amount: number | null | undefined, currency: string | null): string {
  if (amount == null) return 'Not specified'
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency ?? 'USD' }).format(amount)
  } catch {
    return `${amount} ${currency ?? ''}`.trim()
  }
}

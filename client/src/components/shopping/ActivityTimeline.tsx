import { motion } from 'framer-motion'
import { Check, Loader2, X } from 'lucide-react'
import type { ActivityEntry } from '../../types/api'
import { cn } from '../ui/primitives'

/**
 * Agent activity timeline. Rendered entries come from the server's persisted
 * activity log (real operations). While the pipeline is running, the caller
 * supplies `pendingStage` labels matching the actual in-flight stage.
 */
export function ActivityTimeline({
  activity,
  pendingStage,
}: {
  activity: ActivityEntry[]
  pendingStage?: string | null
}) {
  const entries = [
    ...activity.map((a) => ({ key: a.at + a.label, label: a.label, state: a.status as 'done' | 'failed' })),
    ...(pendingStage ? [{ key: 'pending', label: pendingStage, state: 'pending' as const }] : []),
  ]

  if (entries.length === 0) return null

  return (
    <ol className="space-y-2.5" aria-label="Agent activity">
      {entries.map((e, i) => (
        <motion.li
          key={e.key}
          initial={i === entries.length - 1 ? { opacity: 0, y: 6 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="flex items-start gap-3 text-sm"
        >
          <span
            className={cn(
              'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
              e.state === 'done' && 'border-success/30 bg-success-soft text-success',
              e.state === 'failed' && 'border-danger/30 bg-danger-soft text-danger',
              e.state === 'pending' && 'border-accent/30 bg-accent-faint text-accent',
            )}
          >
            {e.state === 'done' && <Check className="h-3 w-3" aria-hidden />}
            {e.state === 'failed' && <X className="h-3 w-3" aria-hidden />}
            {e.state === 'pending' && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
          </span>
          <span className={cn(e.state === 'pending' ? 'text-accent-strong' : 'text-ink-soft')}>
            {e.label}
          </span>
        </motion.li>
      ))}
    </ol>
  )
}

/** Canonical pipeline stages shown while the synchronous request runs. */
export const PIPELINE_STAGES = [
  'Understanding your requirements…',
  'Searching the product catalog (Channel3)…',
  'Evaluating products against your requirements…',
  'Comparing the strongest candidates…',
  'Preparing your recommendation…',
] as const

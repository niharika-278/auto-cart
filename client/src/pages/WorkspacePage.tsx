import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowRight, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, ApiError } from '../services/api'
import { ActivityTimeline, PIPELINE_STAGES } from '../components/shopping/ActivityTimeline'
import { Button, Card, ErrorState, Spinner } from '../components/ui/primitives'

const EXAMPLES = [
  'Find me a wireless mechanical keyboard under $100 for programming. Hot-swappable switches are mandatory. I prefer a compact layout.',
  'I need comfortable running shoes under $120 with good cushioning for daily training.',
  'Looking for over-ear noise cancelling headphones under $250 for work calls.',
]

export function WorkspacePage() {
  const navigate = useNavigate()
  const [message, setMessage] = useState('')
  const [stageIndex, setStageIndex] = useState(0)

  const { data: health } = useQuery({ queryKey: ['health'], queryFn: api.health })
  const aiReady = health?.integrations.ai === 'configured'

  const mutation = useMutation({
    mutationFn: () => api.startSession(message.trim()),
    onSuccess: (data) => navigate(`/shop/${data.session.id}`),
  })

  // Cycle through the real pipeline stages while the request is in flight.
  useEffect(() => {
    if (!mutation.isPending) {
      setStageIndex(0)
      return
    }
    const timer = setInterval(() => {
      setStageIndex((i) => Math.min(i + 1, PIPELINE_STAGES.length - 1))
    }, 6000)
    return () => clearInterval(timer)
  }, [mutation.isPending])

  const submit = () => {
    if (message.trim().length > 0 && aiReady) mutation.mutate()
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="font-serif text-3xl font-medium tracking-tight">What are you shopping for?</h1>
      <p className="mt-2 text-ink-soft">
        Describe your purchase in plain language — requirements, budget, preferences. The agent does
        the rest; you authorize the payment.
      </p>

      <Card className="mt-6 p-5">
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit()
          }}
          rows={4}
          placeholder="e.g. Find me a wireless mechanical keyboard under $100 for programming. Hot-swappable switches are mandatory. I prefer a compact layout."
          className="w-full resize-none rounded-control border border-line-strong bg-surface px-4 py-3 text-sm leading-relaxed outline-none transition focus:border-accent"
          aria-label="Shopping request"
        />
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-ink-faint">⌘/Ctrl + Enter to submit</p>
          <Button onClick={submit} disabled={mutation.isPending || !message.trim() || !aiReady}>
            {mutation.isPending ? (
              <>
                <Spinner /> Working…
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" aria-hidden /> Start agent
              </>
            )}
          </Button>
        </div>
      </Card>

      {!aiReady && health && (
        <div className="mt-4">
          <ErrorState
            message="The AI agent is temporarily unavailable."
            hint="The NVIDIA NIM inference endpoint is not responding yet. This banner clears automatically once it is back — product discovery and payments remain configured."
          />
        </div>
      )}

      {mutation.isPending && (
        <Card className="mt-6 p-6">
          <ActivityTimeline
            activity={PIPELINE_STAGES.slice(0, stageIndex).map((label, i) => ({
              label,
              status: 'done',
              at: new Date(Date.now() - (PIPELINE_STAGES.length - i) * 6000).toISOString(),
            }))}
            pendingStage={PIPELINE_STAGES[stageIndex]}
          />
        </Card>
      )}

      {mutation.isError && (
        <div className="mt-4">
          <ErrorState
            message={mutation.error instanceof ApiError ? mutation.error.message : 'The agent could not start this task.'}
            hint="Nothing was charged. You can adjust the request and try again."
          />
        </div>
      )}

      <div className="mt-8">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Try an example</h2>
        <div className="mt-3 space-y-2">
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              disabled={mutation.isPending}
              onClick={() => setMessage(ex)}
              className="group flex w-full items-center justify-between gap-3 rounded-control border border-line bg-surface px-4 py-3 text-left text-[13px] text-ink-soft transition hover:border-accent/40 hover:text-ink disabled:opacity-50"
            >
              <span>{ex}</span>
              <ArrowRight className="h-4 w-4 shrink-0 text-ink-faint transition group-hover:text-accent" aria-hidden />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

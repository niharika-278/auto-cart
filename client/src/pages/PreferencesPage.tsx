import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from '../services/api'
import { Button, Card, ErrorState, Spinner } from '../components/ui/primitives'

/**
 * Preferences (spec §16): they inform future ranking but never override
 * explicit instructions in the current request — enforced server-side.
 */
export function PreferencesPage() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({ queryKey: ['preferences'], queryFn: api.getPreferences })

  const [brands, setBrands] = useState('')
  const [budget, setBudget] = useState('')
  const [currency, setCurrency] = useState('USD')
  const [categories, setCategories] = useState('')

  useEffect(() => {
    if (data?.preferences) {
      setBrands(data.preferences.preferredBrands.join(', '))
      setBudget(data.preferences.defaultBudget?.toString() ?? '')
      setCurrency(data.preferences.currency)
      setCategories(data.preferences.categories.join(', '))
    }
  }, [data])

  const mutation = useMutation({
    mutationFn: () =>
      api.updatePreferences({
        preferredBrands: brands.split(',').map((s) => s.trim()).filter(Boolean),
        defaultBudget: budget.trim() ? Number(budget) : null,
        currency,
        categories: categories.split(',').map((s) => s.trim()).filter(Boolean),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['preferences'] }),
  })

  if (isLoading) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
        <p className="flex items-center gap-2 text-sm text-ink-muted">
          <Spinner /> Loading preferences…
        </p>
      </div>
    )
  }

  const inputClass =
    'w-full rounded-control border border-line-strong bg-surface px-3.5 py-2 text-sm outline-none transition focus:border-accent'

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10 sm:px-6">
      <h1 className="font-serif text-3xl font-medium tracking-tight">Preferences</h1>
      <p className="mt-2 text-sm text-ink-soft">
        These gently inform the agent's defaults. Anything you state explicitly in a shopping
        request always overrides what is saved here.
      </p>

      <Card className="mt-6 space-y-5 p-6">
        <div>
          <label htmlFor="brands" className="text-sm font-medium">
            Preferred brands
          </label>
          <input
            id="brands"
            className={`mt-1.5 ${inputClass}`}
            value={brands}
            onChange={(e) => setBrands(e.target.value)}
            placeholder="Keychron, NuPhy, Logitech"
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
          <div>
            <label htmlFor="budget" className="text-sm font-medium">
              Default budget
            </label>
            <input
              id="budget"
              type="number"
              min="1"
              className={`mt-1.5 ${inputClass}`}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="100"
            />
          </div>
          <div>
            <label htmlFor="currency" className="text-sm font-medium">
              Currency
            </label>
            <select
              id="currency"
              className={`mt-1.5 ${inputClass}`}
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {['USD', 'EUR', 'GBP', 'CAD', 'AUD'].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="categories" className="text-sm font-medium">
            Categories you shop often
          </label>
          <input
            id="categories"
            className={`mt-1.5 ${inputClass}`}
            value={categories}
            onChange={(e) => setCategories(e.target.value)}
            placeholder="keyboards, headphones, shoes"
          />
        </div>

        {mutation.isError && (
          <ErrorState message="Could not save preferences. Please try again." />
        )}
        {mutation.isSuccess && (
          <p className="rounded-control bg-success-soft px-3.5 py-2 text-sm text-success">Saved.</p>
        )}

        <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
          {mutation.isPending ? <Spinner /> : 'Save preferences'}
        </Button>
      </Card>
    </div>
  )
}

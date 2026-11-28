import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'

const steps = [
  { n: '01', title: 'Tell us what you need.', body: 'Describe your purchase in plain language — budget, must-haves, preferences.' },
  { n: '02', title: 'AutoCart researches the market.', body: 'Live products from the Channel3 catalog, checked against every requirement.' },
  { n: '03', title: 'Review the recommendation.', body: 'A transparent match score, honest trade-offs, and what remains unknown.' },
  { n: '04', title: 'Approve your purchase.', body: 'You authorize the payment — never the AI. Processed via PayPal Sandbox.' },
]

export function LandingPage() {
  return (
    <div>
      {/* Hero — dusk vending machines backdrop under a soft off-white veil */}
      <section className="relative w-full bg-cover bg-center bg-[url('/hero-vending.png')]">
        <div className="absolute inset-0 bg-[#f6f1e3]/80" aria-hidden />
        <div className="relative mx-auto w-full max-w-6xl px-4 pb-24 pt-20 text-center sm:px-6 sm:pb-32 sm:pt-28">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent-strong">
            AI-native commerce
          </p>
          <h1 className="mx-auto mt-5 max-w-3xl text-balance font-serif text-5xl font-medium leading-[1.08] tracking-tight sm:text-6xl">
            Shopping should feel effortless.
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-pretty text-lg leading-relaxed text-ink-soft">
            Tell AutoCart what you need. Your personal AI shopping agent researches, compares and
            finds the right product — while you stay in control of every payment.
          </p>
          <div className="mt-9 flex items-center justify-center gap-5">
            <Link
              to="/shop"
              className="inline-flex items-center gap-2 rounded-control bg-cta px-6 py-3 text-sm font-semibold text-white shadow-card transition hover:bg-cta-strong hover:shadow-lift"
            >
              Start Shopping
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
            <a
              href="#how-it-works"
              className="text-sm font-medium text-ink-soft underline decoration-line-strong underline-offset-4 transition hover:text-ink"
            >
              See how it works
            </a>
          </div>
        </div>
      </section>

      {/* Feature band — large sage section against the off-white page */}
      <section id="how-it-works" className="w-full bg-accent">
        <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className="max-w-md text-balance font-serif text-3xl font-medium leading-tight text-ink sm:text-4xl">
              A shopping agent that earns your trust.
            </h2>
            <p className="max-w-sm text-sm leading-relaxed text-ink/80">
              Every requirement is checked, every score is explained, and nothing is purchased
              without your explicit approval.
            </p>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s) => (
              <div
                key={s.n}
                className="rounded-card bg-canvas p-6 shadow-card transition-shadow hover:shadow-lift"
              >
                <span className="font-serif text-2xl font-medium text-accent-strong">{s.n}</span>
                <h3 className="mt-3 text-[15px] font-semibold text-ink">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Quiet closing strip */}
      <section className="mx-auto w-full max-w-6xl px-4 py-14 text-center sm:px-6">
        <p className="font-serif text-2xl font-medium italic text-ink-soft">
          “AI makes the decision. You control the money.”
        </p>
        <Link
          to="/shop"
          className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-cta underline decoration-cta/30 underline-offset-4 transition hover:decoration-cta"
        >
          Start your first task <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </section>
    </div>
  )
}

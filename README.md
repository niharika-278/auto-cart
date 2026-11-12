# AutoCart

**Your intent. Its intelligence. Your approval.**

AutoCart is an AI-native shopping agent. Describe what you want in plain language — AutoCart
understands your requirements, searches a live product catalog of 100M+ items across 25,000+
retailers, evaluates every candidate against your mandatory requirements and budget, explains its
recommendation transparently, and asks for your explicit approval before any payment. The AI does
the shopping work; **you** control the money.

> AI makes the decision. The user controls the money.

---

## Why AutoCart exists

Traditional online shopping makes *you* do all the work: search across sites, filter, compare
specifications, compute trade-offs, and check out. AutoCart inverts that:

| Traditional e-commerce | AutoCart |
| --- | --- |
| You search and compare | You state your intent once |
| Filters approximate what you meant | Requirements are parsed into hard constraints vs. preferences |
| Rankings are opaque | Every score is deterministic, with its full breakdown shown |
| Checkout happens by default | Checkout happens only after explicit human approval |

The agent never spends money autonomously. It cannot increase an approved amount, swap the
approved product, or bypass the approval state — those rules live in deterministic backend code,
not in the model.

## Core features

- **Natural-language shopping requests** — e.g. *"Find me a wireless mechanical keyboard under
  $100 for programming. Hot-swappable switches are mandatory. I prefer a compact layout."*
- **Structured intent extraction** — category, use case, hard budget, mandatory requirements,
  preferences and trade-offs are extracted by the AI, then normalized and enforced by deterministic
  code. Attributes inside the requested noun phrase ("wireless", "mechanical") are treated as
  mandatory even if the model files them loosely.
- **Real product discovery** — live search against the Channel3 catalog with price filtering and
  per-offer merchant data.
- **Transparent evaluation** — a deterministic MatchScore (use-case 30% · specs 30% · budget/value
  25% · preferences 15%) with the full breakdown, per-requirement checkmarks
  (satisfied / not-established / contradicted), and honest "not established by the listing" reporting.
  An AI-assisted verification pass can upgrade unverified requirements **only** with a verbatim
  evidence quote that the backend re-checks against the listing text.
- **Grounded AI assessments** — strengths, shortfalls, compromises and unknowns per shortlisted
  product; claims must come from the listing data.
- **Side-by-side comparison** with the agent's pick highlighted, and your choice never overridden.
- **Human-in-the-loop approval** — a dedicated authorization screen with product, merchant, source
  listing, exact amount and currency.
- **PayPal Sandbox checkout** — server-side order creation, popup *and* same-tab redirect approval
  flows, server-side capture, amount/currency verification before recording success.
- **Shopping history** — sessions and transactions with honest states (completed / failed /
  cancelled / prepared-but-not-approved).
- **Preferences** — saved brands/budget/categories inform defaults; the current request always wins.

## Architecture

```
┌────────────────────────── client (React 19 + Vite + TS + Tailwind 4) ─────────┐
│  Landing · Workspace · Session (activity timeline, products, comparison,      │
│  approval, PayPal buttons, receipt) · History · Preferences                    │
└───────────────────────────────────┬───────────────────────────────────────────┘
                                    │ /api (JSON, Vite dev proxy)
┌───────────────────────────────────▼───────────────────────────────────────────┐
│                        server (Express 5 + TypeScript)                         │
│                                                                                │
│  routes ──► shopping agent ── state machine (15 states, backend-controlled)   │
│                 │             ├── deterministic scoring & eligibility gate    │
│                 │             ├── requirement matcher (+ AI evidence check)    │
│                 │             └── budget & approval validation (hard gates)   │
│                 ├── AI service ─ NVIDIA NIM · nemotron-3.5-lightning-30b-a3b  │
│                 │     intent extraction · requirement verification ·           │
│                 │     assessments · recommendation narration                   │
│                 ├── Channel3 service ─ POST /v1/search · /v1/lookup           │
│                 └── PayPal service ─ Orders API v2 (sandbox only)             │
│                                     server-side create · capture · verify     │
│  Prisma + SQLite (sessions, messages, products, approvals, transactions,       │
│  preferences — schema is portable to PostgreSQL)                               │
└────────────────────────────────────────────────────────────────────────────────┘
```

### Division of responsibility

| Layer | Decides |
| --- | --- |
| AI model | Structures intent, verifies requirements (with evidence quotes), writes grounded explanations |
| Deterministic backend | Requirement outcomes, eligibility, MatchScore, budget enforcement, state transitions, approval validity, order amounts, capture verification |
| Human | Approves or rejects the exact product + amount |
| PayPal | Payment authorization and capture confirmation |

The model never sees credentials, never authorizes payments, and never modifies amounts.

## Technology stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, Vite, TypeScript, Tailwind CSS 4, Framer Motion, TanStack Query, Lucide |
| Payments UI | `@paypal/react-paypal-js` (official SDK wrapper) |
| Backend | Node.js, Express 5, TypeScript, Zod, Helmet, express-rate-limit |
| Database | Prisma ORM + SQLite (portable schema; PostgreSQL-ready) |
| AI | NVIDIA NIM (OpenAI-compatible) · `nvidia/nemotron-3.5-lightning-30b-a3b` |
| Product data | Channel3 API v1 |

## Integrations

### Channel3 — product discovery (real, working)

- `POST https://api.trychannel3.com/v1/search` (auth: `x-api-key` header) with `query`,
  `limit`, `filters` (price max, availability, conditions) and `config.currency`.
- `POST /v1/lookup` for fresh per-URL price verification before order creation.
- Products are normalized into an internal representation; missing data is surfaced as
  "Not specified" — never invented. Search results are cached in the session's database rows to
  conserve credits (1 search = 1 credit; free tier = 1,000 credits/month).
- **Limitation:** Channel3 merchant checkout is *not yet publicly available*. See
  [What is real vs. simulated](#what-is-real-vs-simulated).

### NVIDIA NIM — runtime AI (real, working)

- OpenAI-compatible `POST https://integrate.api.nvidia.com/v1/chat/completions`.
- Model: `nvidia/nemotron-3.5-lightning-30b-a3b` — selected via a 4-model bakeoff
  (see `server/scripts/model-probe.ts` and `model-suitability.ts`): fastest viable model, 12/12
  suitability checks, schema-valid JSON, tool-calling supported.
- Reasoning mode is controlled per the official model docs via
  `chat_template_kwargs: { enable_thinking }` (default off — structured extraction doesn't need
  it; set `AI_ENABLE_THINKING=true` for deeper analysis at much higher latency).
- Every structured output is Zod-validated with one corrective retry; malformed responses fail
  gracefully with honest error states.

### PayPal — payments (real Sandbox integration)

- Orders API v2, **sandbox only** (`https://api-m.sandbox.paypal.com`): server-side
  `POST /v2/checkout/orders` and server-side `POST /…/capture`.
- Two documented approval flows: the standard JS-SDK popup and a same-tab redirect
  (`application_context.return_url/cancel_url` + HATEOAS `rel=approve` link) that works even in
  popup-blocking browsers.
- Safeguards: amounts computed server-side only; price re-verified via Channel3 before order
  creation (a changed price forces fresh approval); idempotent order resume (a live order is
  returned, never duplicated — dead references self-heal via the documented GET endpoint);
  atomic capture claim (double-capture structurally impossible); captured amount/currency must
  match the approved amount or the transaction is recorded as failed; `?paypal=return` query
  parameters are never trusted as proof of approval — only PayPal's capture response counts.
- **Limitation:** Sandbox only; no live payment path exists in the codebase.

## Getting started

### Prerequisites

- Node.js 20+ and npm
- API keys: **Channel3** ([developer signup](https://trychannel3.com/sign-up/developer)),
  **NVIDIA** ([build.nvidia.com](https://build.nvidia.com)),
  **PayPal Sandbox** ([developer dashboard](https://developer.paypal.com) → app with Sandbox credentials)

### Setup

```bash
# 1. Install
npm install
npm install --prefix server
npm install --prefix client

# 2. Configure
cp .env.example .env      # then edit .env with your own credentials (see below)

# 3. Database
npm --prefix server run db:push

# 4. Run (two terminals)
npm run dev:server        # backend on http://localhost:4000
npm run dev:client        # frontend on http://localhost:5173
```

### Environment variables (`.env`)

| Variable | Required | Purpose |
| --- | --- | --- |
| `channel3-api` *(or `CHANNEL3_API_KEY`)* | yes | Product search / lookup |
| `paypal-client-id` / `paypal-secret-key` *(or `PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET`)* | yes | PayPal **Sandbox** credentials (REST app) |
| `NVIDIA_API_KEY` | yes | AI inference via NVIDIA NIM |
| `PORT` | no | Backend port (default `4000`) |
| `CLIENT_ORIGIN` | no | CORS origin for the frontend (default `http://localhost:5173`) |
| `DATABASE_URL` | no | Reserved for a PostgreSQL swap (SQLite default needs none) |
| `AI_MODEL`, `AI_BASE_URL`, `AI_MAX_TOKENS`, `AI_ENABLE_THINKING` | no | AI tuning overrides |

Legacy lowercase key names are accepted so an existing `.env` never needs rewriting. Secrets are
read server-side only and are never exposed to the frontend (the PayPal **client secret** stays
backend-only; the browser SDK receives only the public client ID via `GET /api/payments/config`).

## Demo workflow (reproduced end-to-end)

1. Open `http://localhost:5173`, go to **Workspace**.
2. Enter the demo request:
   *"Find me a wireless mechanical keyboard under $100 for programming. Hot-swappable switches are
   mandatory. I prefer a compact layout."*
3. Watch the activity timeline — intent extraction, Channel3 search, evaluation, comparison.
4. Review the recommendation with its MatchScore breakdown, requirement indicators and grounded
   assessments; compare alternatives side by side if you like.
5. Click **Review & Approve Purchase** → then **Approve & Pay with PayPal**.
6. Approve in the PayPal popup (or "Continue to PayPal in this tab") using a **Sandbox personal
   buyer account**, complete the purchase.
7. AutoCart captures server-side and shows the verified receipt with the PayPal order and capture
   IDs.

A full run of this scenario was verified end-to-end with a real Sandbox capture
(order `7UY43670WY901884N`, capture `5AT82471UN298034V`, $69.99 USD, status `COMPLETED`).

Useful scripts (`server/scripts/`):

```bash
npx tsx scripts/ai-smoke.ts          # AI inference + intent semantic checks
npx tsx scripts/c3-smoke.ts          # live Channel3 search (uses 1 credit)
npx tsx scripts/model-probe.ts       # 4-model inference bakeoff
npx tsx scripts/model-suitability.ts # full AI suitability suite for one model
```

## What is real vs. simulated

**Real:** Channel3 search and lookup (live catalog data), AI intent extraction / verification /
explanations (live NVIDIA NIM inference), deterministic scoring and gating, PayPal Sandbox order
creation + buyer approval + server-side capture and verification.

**Simulated / disclosed:** the final transaction pays the **AutoCart Demo Store** — a
demonstration item derived from the recommended product — because **Channel3 merchant checkout is
not yet publicly available**. Paying in AutoCart does **not** place an order with the external
retailer, and no real product is shipped. This is shown once, restrained, via a small `SANDBOX`
marker and a single "Sandbox transaction · Demo payment" line on the receipt.

## Known limitations

- **No live payments.** PayPal integration is Sandbox-only by design; there is no code path to
  production credentials.
- **No external retailer checkout.** Depends on Channel3's merchant checkout becoming public.
- **Single-tenant demo.** One implicit user; preferences are stored under a fixed id. No
  authentication (intentional — the spec keeps the demo friction-free).
- **SQLite for local dev.** The Prisma schema is portable, but no PostgreSQL migration is shipped.
- **Requirement matching scope.** The deterministic matcher covers common shopping attributes with
  a synonym dictionary; exotic requirements fall back to "not established" (honest) and to AI
  evidence-checked verification for the shortlist.
- **Currency integrity over conversion.** Orders always use the listing's currency; a mismatched
  buyer wallet relies on PayPal's own conversion UX.
- **AI latency variance.** NVIDIA NIM free-tier latency varies; `AI_ENABLE_THINKING=true`
  increases it further.

## Security notes

- All secrets live in `.env` (gitignored) and are read server-side only.
- CORS restricted to `CLIENT_ORIGIN`; Helmet headers; JSON body limits; global + per-route rate
  limiting (session creation is capped hardest — it triggers AI calls and catalog credits).
- Every request body is Zod-validated; error responses use a consistent safe envelope that never
  leaks provider errors or stack traces.
- Payment state transitions are backend-controlled; duplicate captures are impossible by
  construction; browser-supplied amounts are never trusted.

## License

Released under the [MIT License](LICENSE).

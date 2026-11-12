/**
 * Step 2 suitability suite — runs the REAL AutoCart AI modules against one
 * candidate model (AI_MODEL argv override) plus a raw tool-calling probe.
 *
 *   npx tsx scripts/model-suitability.ts <model-id>
 *
 * Tests: intent extraction, strict schema compliance, clarification behavior,
 * grounded product assessment, grounded recommendation explanation, tools.
 * Product fixtures below are real Channel3 results captured from the live API
 * (2026-11-12 smoke test) — used as test fixtures only.
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../.env') });

const MODEL = process.argv[2];
if (!MODEL) {
  console.error('usage: npx tsx scripts/model-suitability.ts <model-id>');
  process.exit(2);
}
process.env.AI_MODEL = MODEL;
process.env.AI_MAX_TOKENS = '3000'; // headroom for reasoning-style models

// Import after env override — provider reads env at call time.
const { extractShoppingIntent, assessProducts, explainRecommendation } = await import(
  '../src/services/ai/index.js'
);
const { evaluateProducts } = await import('../src/services/shopping/scoring.js');

import type { NormalizedProduct } from '../src/services/channel3/normalize.js';
import type { ProductReasoningInput } from '../src/services/ai/index.js';

console.log(`════ suitability: ${MODEL} ════\n`);

let pass = 0;
let fail = 0;
function check(label: string, ok: boolean, detail = ''): void {
  console.log(` ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
  ok ? pass++ : fail++;
}

// ── Test 1+2: intent extraction + strict schema compliance ──────────────
const DEMO =
  'Find me a wireless mechanical keyboard under $100 for programming. ' +
  'Hot-swappable switches are mandatory. I prefer a compact layout.';

let t0 = Date.now();
try {
  const intent = await extractShoppingIntent(DEMO);
  const ms = Date.now() - t0;
  check('intent extraction completes (schema-validated)', true, `${ms}ms`);
  check('budget 100 extracted', intent.budget.amount === 100, `got ${intent.budget.amount}`);
  check(
    'wireless mandatory',
    intent.mandatoryRequirements.some((r) => /wireless/i.test(r)),
    intent.mandatoryRequirements.join(' | '),
  );
  check(
    'hot-swappable mandatory',
    intent.mandatoryRequirements.some((r) => /hot.?swap/i.test(r)),
    '',
  );
  check(
    'compact is a preference, not mandatory',
    intent.preferences.some((r) => /compact/i.test(r)) &&
      !intent.mandatoryRequirements.some((r) => /compact/i.test(r)),
    '',
  );
  console.log(`   intent: ${JSON.stringify(intent)}\n`);
} catch (err) {
  check('intent extraction completes (schema-validated)', false, err instanceof Error ? err.message : String(err));
  console.log();
}

// ── Test 3: clarification on an ambiguous request ───────────────────────
t0 = Date.now();
try {
  const vague = await extractShoppingIntent('Get me a keyboard.');
  const ms = Date.now() - t0;
  const asked = vague.clarificationRequired && Boolean(vague.clarificationQuestion);
  check(
    'ambiguous request handled (asks clarification OR still searchable)',
    asked || vague.searchQuery.trim().length > 0,
    asked ? `asked: "${vague.clarificationQuestion}" (${ms}ms)` : `searchable fallback: "${vague.searchQuery}" (${ms}ms)`,
  );
  console.log();
} catch (err) {
  check('ambiguous request handled', false, err instanceof Error ? err.message : String(err));
  console.log();
}

// ── Fixtures: real Channel3 results (captured 2026-11-12) ───────────────
const womier: NormalizedProduct = {
  id: 'womier-wk75',
  title: 'Womier Wk75 75% Wireless Mechanical Keyboard',
  brand: 'Womier',
  description: '75% mechanical keyboard with gasket structure and sound damping paddings.',
  imageUrl: null,
  productUrl: 'https://www.bestbuy.com/site/womier-wk75',
  merchant: 'bestbuy.com',
  price: 43.99,
  currency: 'USD',
  compareAtPrice: null,
  availability: 'InStock',
  condition: 'new',
  category: 'Keyboards',
  materials: [],
  keyFeatures: [
    '75% Mechanical Keyboard with gasket structure and sound damping paddings',
    'Multi-Device Connection (Bluetooth 5.0, 2.4GHz wireless, Type-C wired)',
    'Hot Swap Socket & Custom Software for switch and keycap replacement',
  ],
  colors: [],
  rating: null,
  variants: [],
  structuredAttributes: {},
  offers: [],
  source: 'channel3',
  retrievedAt: '2026-11-12T00:00:00.000Z',
};

const keychronQ5: NormalizedProduct = {
  id: 'keychron-q5-ultra',
  title: 'Q5 Ultra 8K 96% Full Metal Wireless Mechanical Keyboard with Hot Swappable Switches',
  brand: 'Keychron',
  description: 'Premium 96% wireless mechanical keyboard. Full-metal body. Hot-swappable switches.',
  imageUrl: null,
  productUrl: 'https://www.bestbuy.com/site/keychron-q5-ultra',
  merchant: 'bestbuy.com',
  price: 239.99,
  currency: 'USD',
  compareAtPrice: null,
  availability: 'InStock',
  condition: 'new',
  category: 'Keyboards',
  materials: [],
  keyFeatures: ['Premium 96% wireless mechanical keyboard', 'Full-metal body', 'Hot-swappable switches'],
  colors: [],
  rating: null,
  variants: [],
  structuredAttributes: {},
  offers: [],
  source: 'channel3',
  retrievedAt: '2026-11-12T00:00:00.000Z',
};

// Real deterministic evaluation (application logic, not the model's).
const intentFixture = {
  category: 'wireless mechanical keyboard',
  searchQuery: 'wireless mechanical keyboard',
  useCase: 'programming',
  budget: { amount: 100, currency: 'USD' },
  mandatoryRequirements: ['wireless', 'hot-swappable'],
  preferences: ['compact'],
  tradeoffs: [],
  clarificationRequired: false,
  clarificationQuestion: null,
};
const { evaluations } = evaluateProducts(intentFixture, [womier, keychronQ5]);
const womierEval = evaluations[0]!;
const keychronEval = evaluations[1]!;

function toReasoningInput(p: NormalizedProduct, e: (typeof evaluations)[number]): ProductReasoningInput {
  return {
    id: p.id,
    title: p.title,
    brand: p.brand,
    category: p.category,
    price: p.price,
    currency: p.currency,
    availability: p.availability,
    description: p.description,
    keyFeatures: p.keyFeatures,
    materials: p.materials,
    structuredAttributes: p.structuredAttributes,
    rating: p.rating,
    deterministic: {
      eligible: e.eligible,
      score: e.score ?? 0,
      failedRequirements: e.ineligibleBecause.map((f) => f.requirement),
      scoreBreakdown: e.breakdown
        ? {
            useCase: e.breakdown.useCaseRelevance,
            spec: e.breakdown.specificationMatch,
            budget: e.breakdown.budgetValue,
            prefs: e.breakdown.preferenceMatch,
          }
        : {},
    },
  };
}

console.log(`   (deterministic gate: womier eligible=${womierEval.eligible} score=${womierEval.score}; keychron eligible=${keychronEval.eligible})\n`);

// ── Test 4a: grounded product assessment ─────────────────────────────────
t0 = Date.now();
try {
  const assessments = await assessProducts(intentFixture, [
    toReasoningInput(womier, womierEval),
    toReasoningInput(keychronQ5, keychronEval),
  ]);
  const ms = Date.now() - t0;
  check('product assessment returns', assessments.length === 2, `${ms}ms`);
  const keychronA = assessments.find((a) => a.id === 'keychron-q5-ultra');  check(
    'assessment respects deterministic ineligibility (Keychron over budget)',
    Boolean(keychronA && (/budget|price|239|\$100|100/i.test(keychronA.summary) || keychronA.shortfalls.some((s) => /budget|price/i.test(s)))),
    keychronA?.summary.slice(0, 120) ?? 'missing',
  );
  const womierA = assessments.find((a) => a.id === 'womier-wk75');
  check(
    'assessment grounded in real features (hot-swap mentioned for Womier)',
    Boolean(womierA && (/hot.?swap/i.test(womierA.summary) || womierA.strengths.some((s) => /hot.?swap|wireless|bluetooth/i.test(s)))),
    womierA?.summary.slice(0, 120) ?? 'missing',
  );
  console.log(`   womier assessment: ${JSON.stringify(womierA)}`);
  console.log(`   keychron assessment: ${JSON.stringify(keychronA)}\n`);
} catch (err) {
  check('product assessment returns', false, err instanceof Error ? err.message : String(err));
  console.log();
}

// ── Test 4b: grounded recommendation explanation ─────────────────────────
t0 = Date.now();
try {
  const rec = await explainRecommendation(
    intentFixture,
    { product: toReasoningInput(womier, womierEval), assessment: null },
    [{ product: toReasoningInput(keychronQ5, keychronEval), assessment: null }],
  );
  const ms = Date.now() - t0;
  check('recommendation explanation returns', rec.headline.length > 0 && rec.reasoning.length > 40, `${ms}ms`);
  check(
    'explanation grounded (mentions budget and/or hot-swap and/or requirements)',
    /budget|100|hot.?swap|wireless|requirement/i.test(rec.reasoning),
    rec.reasoning.slice(0, 140),
  );
  console.log(`   headline: ${rec.headline}`);
  console.log(`   reasoning: ${rec.reasoning.slice(0, 300)}\n`);
} catch (err) {
  check('recommendation explanation returns', false, err instanceof Error ? err.message : String(err));
  console.log();
}

// ── Test 5: tool/function calling support (raw probe) ────────────────────
t0 = Date.now();
try {
  const KEY = process.env.NVIDIA_API_KEY?.trim();
  const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: 'user', content: 'Check whether 239.99 fits a budget of 100. Use the check_budget tool.' }],
      tools: [
        {
          type: 'function',
          function: {
            name: 'check_budget',
            description: 'Check a price against a maximum budget',
            parameters: {
              type: 'object',
              properties: { price: { type: 'number' }, budget: { type: 'number' } },
              required: ['price', 'budget'],
            },
          },
        },
      ],
      tool_choice: 'auto',
      max_tokens: 512,
      temperature: 0,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const ms = Date.now() - t0;
  if (res.ok) {
    const data = (await res.json()) as {
      choices?: Array<{ message?: { tool_calls?: unknown[]; content?: string | null } }>;
    };
    const usedTool = (data.choices?.[0]?.message?.tool_calls?.length ?? 0) > 0;
    check('tools parameter accepted', true, `HTTP 200, ${ms}ms, tool_calls: ${usedTool}`);
  } else {
    const body = (await res.text().catch(() => '')).slice(0, 160);
    check('tools parameter accepted', false, `HTTP ${res.status}, ${ms}ms — ${body}`);
  }
} catch (err) {
  check('tools parameter accepted', false, err instanceof Error ? err.message : String(err));
}

console.log(`\n════ ${MODEL}: ${pass} passed, ${fail} failed ════`);
process.exit(fail === 0 ? 0 : 1);

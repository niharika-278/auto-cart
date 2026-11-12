/**
 * Debug: run ONE single-product assessment with full error visibility, and
 * time tiny calls with/without reasoning_effort=low.
 *   npx tsx scripts/assess-debug.ts
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../.env') });

process.env.AI_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
process.env.AI_MAX_TOKENS = '3000';

const { assessOneProductStrict } = await import('../src/services/ai/index.js');
const { chatCompletion } = await import('../src/services/ai/client.js');

const product = {
  id: 'womier-wk75',
  title: 'Womier Wk75 75% Wireless Mechanical Keyboard',
  brand: 'Womier',
  category: 'Keyboards',
  price: 43.99,
  currency: 'USD',
  availability: 'InStock',
  description: '75% mechanical keyboard with gasket structure and sound damping paddings.',
  keyFeatures: [
    '75% Mechanical Keyboard with gasket structure and sound damping paddings',
    'Multi-Device Connection (Bluetooth 5.0, 2.4GHz wireless, Type-C wired)',
    'Hot Swap Socket & Custom Software for switch and keycap replacement',
  ],
  materials: [],
  structuredAttributes: {},
  rating: null,
  deterministic: {
    eligible: true,
    score: 45.5,
    failedRequirements: [],
    scoreBreakdown: { useCase: 0.35, spec: 1, budget: 1, prefs: 1 },
  },
};

const intent = {
  category: 'wireless mechanical keyboard',
  searchQuery: 'wireless mechanical keyboard',
  useCase: 'programming',
  budget: { amount: 100, currency: 'USD' },
  mandatoryRequirements: ['wireless', 'mechanical', 'hot-swappable switches'],
  preferences: ['compact layout'],
  tradeoffs: [],
  clarificationRequired: false,
  clarificationQuestion: null,
};

console.log('── single assessment, errors surfaced ──');
const t0 = Date.now();
try {
  const a = await assessOneProductStrict(intent, product);
  console.log(`OK in ${Date.now() - t0}ms:`, JSON.stringify(a, null, 2));
} catch (err) {
  console.log(`FAILED after ${Date.now() - t0}ms:`, err instanceof Error ? err.message : err);
}

console.log('\n── latency: reasoning_effort comparison (tiny call) ──');
for (const effort of [undefined, 'low']) {
  const prev = process.env.AI_REASONING_EFFORT;
  if (effort) process.env.AI_REASONING_EFFORT = effort;
  else delete process.env.AI_REASONING_EFFORT;
  const t = Date.now();
  try {
    const out = await chatCompletion(
      [
        { role: 'system', content: 'Return only JSON.' },
        { role: 'user', content: 'Return {"ok": true}' },
      ],
      { temperature: 0 },
    );
    console.log(`effort=${effort ?? 'unset'}: ${Date.now() - t}ms → ${out.slice(0, 60)}`);
  } catch (err) {
    console.log(`effort=${effort ?? 'unset'}: FAILED ${Date.now() - t}ms — ${err instanceof Error ? err.message : err}`);
  }
  if (prev) process.env.AI_REASONING_EFFORT = prev;
}

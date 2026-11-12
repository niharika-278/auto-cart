/**
 * NVIDIA NIM inference smoke test — verifies the configured model is actually
 * reachable and produces valid structured output.
 *
 *   npx tsx scripts/ai-smoke.ts
 *
 * Prints non-secret diagnostics only (provider, model, parsed intent).
 * Exits 0 on success; non-zero on failure.
 */
import { extractShoppingIntent, getAiProvider, isAiConfigured } from '../src/services/ai/index.js';

const provider = getAiProvider();
console.log(`provider: ${provider.id}`);
console.log(`base URL: ${provider.baseUrl}`);
console.log(`model:    ${provider.model}`);
console.log(`key:      ${isAiConfigured() ? 'present (hidden)' : 'MISSING — set NVIDIA_API_KEY'}`);

if (!isAiConfigured()) {
  console.error('\nRESULT: FAIL — AI not configured.');
  process.exit(2);
}

const DEMO_REQUEST =
  'Find me a wireless mechanical keyboard under $100 for programming. ' +
  'Hot-swappable switches are mandatory. I prefer a compact layout.';

const started = Date.now();
try {
  const intent = await extractShoppingIntent(DEMO_REQUEST);
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`\ninference OK in ${elapsed}s — extracted intent:`);
  console.log(JSON.stringify(intent, null, 2));

  const checks = [
    ['budget extracted as 100', intent.budget.amount === 100],
    ['wireless flagged mandatory', intent.mandatoryRequirements.some((r) => /wireless/i.test(r))],
    [
      'hot-swappable flagged mandatory',
      intent.mandatoryRequirements.some((r) => /hot.?swap/i.test(r)),
    ],
    ['compact layout is a preference (not mandatory)', intent.preferences.some((r) => /compact/i.test(r))],
    ['searchQuery present', intent.searchQuery.trim().length > 0],
    ['no clarification demanded for a clear request', !intent.clarificationRequired],
  ];

  console.log('\nsemantic checks:');
  let failed = 0;
  for (const [label, ok] of checks) {
    console.log(` ${ok ? 'PASS' : 'FAIL'}  ${label}`);
    if (!ok) failed += 1;
  }

  console.log(failed === 0 ? '\nRESULT: PASS' : `\nRESULT: FAIL (${failed} check(s) failed)`);
  process.exit(failed === 0 ? 0 : 1);
} catch (err) {
  console.error('\ninference failed:', err instanceof Error ? err.message : err);
  console.error('RESULT: FAIL');
  process.exit(1);
}

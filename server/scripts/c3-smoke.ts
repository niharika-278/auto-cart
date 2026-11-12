/**
 * Channel3 smoke test — run with:  npx tsx scripts/c3-smoke.ts ["query"]
 * Uses the real API (consumes 1 search credit per run).
 */
import { searchProducts } from '../src/services/channel3/client.js';
import { normalizeProduct } from '../src/services/channel3/normalize.js';

const query = process.argv[2] ?? 'wireless mechanical keyboard';

const res = await searchProducts({ query, limit: 5 });
console.log(`query: "${query}" — ${res.products.length} products, more pages: ${Boolean(res.next_page_token)}`);

for (const p of res.products) {
  const n = normalizeProduct(p);
  console.log(
    `- ${n.title} | ${n.brand ?? '—'} | ${n.price ?? '?'} ${n.currency ?? ''} | ${n.merchant ?? '—'} | ${n.availability} | features: ${n.keyFeatures.slice(0, 3).join('; ') || 'none listed'}`,
  );
}

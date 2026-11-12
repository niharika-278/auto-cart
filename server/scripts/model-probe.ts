/**
 * Step 1 model probe — tests each candidate NVIDIA model with ONE minimal,
 * authenticated, non-streaming chat completion (30s timeout).
 *
 *   npx tsx scripts/model-probe.ts
 *
 * Records HTTP status, latency, content and errors. Prints no credentials.
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../.env') });

const KEY = process.env.NVIDIA_API_KEY?.trim();
const BASE = (process.env.AI_BASE_URL?.trim() || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');

const MODELS = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'deepseek-ai/deepseek-v4.1-flash',
  'nvidia/nemotron-3.5-super-vl-120b-a12b',
  'nvidia/nemotron-3-ultra-550b-a55b',
];

const PROMPT =
  'Extract the shopping requirements from this request: Find a wireless mechanical keyboard ' +
  'under $100. Hot-swappable switches are mandatory. Compact layout is preferred. ' +
  'Return JSON with budget, mandatory_requirements and preferences.';

interface Result {
  model: string;
  status: number;
  latencyMs: number;
  content: string | null;
  error: string | null;
  jsonValid: boolean;
  parsed: unknown;
}

function tryParseJson(content: string): { jsonValid: boolean; parsed: unknown } {
  const start = content.indexOf('{');
  const end = content.lastIndexOf('}');
  if (start === -1 || end <= start) return { jsonValid: false, parsed: null };
  try {
    return { jsonValid: true, parsed: JSON.parse(content.slice(start, end + 1)) };
  } catch {
    return { jsonValid: false, parsed: null };
  }
}

async function probe(model: string): Promise<Result> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  const started = Date.now();
  try {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You return only valid JSON, no prose.' },
          { role: 'user', content: PROMPT },
        ],
        temperature: 0,
        max_tokens: 512,
        stream: false,
      }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { model, status: res.status, latencyMs, content: null, error: body.slice(0, 400), jsonValid: false, parsed: null };
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string | null } }> };
    const content = data.choices?.[0]?.message?.content ?? null;
    if (typeof content !== 'string' || content.trim() === '') {
      return { model, status: res.status, latencyMs, content: null, error: 'empty content', jsonValid: false, parsed: null };
    }
    const { jsonValid, parsed } = tryParseJson(content);
    return { model, status: res.status, latencyMs, content, error: null, jsonValid, parsed };
  } catch (err) {
    const latencyMs = Date.now() - started;
    const msg = controller.signal.aborted
      ? 'TIMEOUT (aborted at 30s)'
      : err instanceof Error
        ? err.message
        : String(err);
    return { model, status: 0, latencyMs, content: null, error: msg, jsonValid: false, parsed: null };
  } finally {
    clearTimeout(timer);
  }
}

if (!KEY || KEY.startsWith('your_')) {
  console.error('NVIDIA_API_KEY not set — cannot probe.');
  process.exit(2);
}

console.log(`probe target: ${BASE}`);
console.log(`testing ${MODELS.length} models sequentially (30s timeout each)\n`);

const results: Result[] = [];
for (const model of MODELS) {
  process.stdout.write(`→ ${model} ... `);
  const r = await probe(model);
  results.push(r);
  const tag = r.error
    ? `FAIL (HTTP ${r.status}, ${r.latencyMs}ms): ${r.error.slice(0, 160)}`
    : `HTTP ${r.status}, ${r.latencyMs}ms, ${r.jsonValid ? 'valid JSON' : 'INVALID JSON'}`;
  console.log(tag);
}

console.log('\n══════ SUMMARY ══════');
for (const r of results) {
  const outcome = r.error ? `❌ ${r.error.slice(0, 80)}` : r.jsonValid ? '✅ valid JSON' : '⚠️ responded, invalid JSON';
  console.log(`${r.model.padEnd(44)} ${String(r.status).padStart(3)}  ${(r.latencyMs + 'ms').padStart(8)}  ${outcome}`);
}

console.log('\n══════ RESPONSES ══════');
for (const r of results) {
  console.log(`\n── ${r.model}`);
  if (r.error) {
    console.log(`   error: ${r.error}`);
  } else {
    console.log(r.jsonValid ? JSON.stringify(r.parsed, null, 2) : (r.content ?? '').slice(0, 600));
  }
}

/**
 * Diagnostic probe for models that failed Step 1:
 *  - lightning: capture the RAW response body (find where content lives)
 *  - deepseek: one streaming retry (30s) — some NIM reasoning models only stream
 * Prints no credentials.
 */
import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../.env') });

const KEY = process.env.NVIDIA_API_KEY?.trim()!;
const BASE = 'https://integrate.api.nvidia.com/v1';
const PROMPT =
  'Extract the shopping requirements from this request: Find a wireless mechanical keyboard ' +
  'under $100. Hot-swappable switches are mandatory. Compact layout is preferred. ' +
  'Return JSON with budget, mandatory_requirements and preferences.';

async function rawBody(model: string): Promise<void> {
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
        max_tokens: 1024,
        stream: false,
      }),
      signal: controller.signal,
    });
    const latency = Date.now() - started;
    const text = await res.text();
    console.log(`── ${model} (non-streaming, max_tokens 1024): HTTP ${res.status}, ${latency}ms`);
    console.log(text.slice(0, 900));
  } catch (err) {
    console.log(`── ${model}: FAILED after ${Date.now() - started}ms — ${err instanceof Error ? err.message : err}`);
  } finally {
    clearTimeout(timer);
  }
}

async function streamingRetry(model: string): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  const started = Date.now();
  try {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: PROMPT }],
        temperature: 0,
        max_tokens: 512,
        stream: true,
      }),
      signal: controller.signal,
    });
    console.log(`── ${model} (STREAMING): HTTP ${res.status} after ${Date.now() - started}ms`);
    if (!res.ok || !res.body) {
      console.log(`   body: ${(await res.text().catch(() => '')).slice(0, 300)}`);
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let collected = '';
    let events = 0;
    let firstChunkMs: number | null = null;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (firstChunkMs === null) firstChunkMs = Date.now() - started;
      events += 1;
      collected += decoder.decode(value, { stream: true });
      if (collected.length > 20_000) break; // safety
    }
    console.log(`   events: ${events}, first chunk at ${firstChunkMs}ms, total ${Date.now() - started}ms`);
    // Extract content deltas from SSE lines
    const contents: string[] = [];
    for (const line of collected.split('\n')) {
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string; reasoning_content?: string } }> };
        const c = j.choices?.[0]?.delta?.content;
        if (typeof c === 'string' && c) contents.push(c);
      } catch {
        /* skip malformed keepalive lines */
      }
    }
    const full = contents.join('');
    console.log(`   assembled content (${full.length} chars): ${full.slice(0, 500) || '(EMPTY)'}`);
  } catch (err) {
    console.log(`── ${model} (STREAMING): FAILED after ${Date.now() - started}ms — ${err instanceof Error ? err.message : err}`);
  } finally {
    clearTimeout(timer);
  }
}

console.log('════ diagnostic: lightning raw body ════');
await rawBody('nvidia/nemotron-3.5-lightning-30b-a3b');
console.log('\n════ diagnostic: deepseek streaming retry ════');
await streamingRetry('deepseek-ai/deepseek-v4.1-flash');
console.log('\n════ diagnostic: lightning streaming retry ════');
await streamingRetry('nvidia/nemotron-3.5-lightning-30b-a3b');

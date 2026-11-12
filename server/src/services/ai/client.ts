import type { ZodType } from 'zod';
import { AppError } from '../../utils/errors.js';
import { getAiProvider } from './provider.js';

/**
 * Minimal OpenAI-compatible chat-completions client for NVIDIA NIM.
 * The NVIDIA_API_KEY lives only in the backend env and is never exposed.
 */

const TIMEOUT_MS = 120_000;
const MAX_REPAIR_ATTEMPTS = 2; // initial attempt + one corrective retry

/**
 * Env-overridable completion budget — generous so that enabling thinking
 * (AI_ENABLE_THINKING=true) still leaves room for the final JSON answer;
 * with thinking enabled, the reasoning stream consumes tokens first.
 */
function defaultMaxTokens(): number {
  const n = Number(process.env.AI_MAX_TOKENS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 3000;
}

/**
 * Thinking-mode control per the official model docs (build.nvidia.com —
 * nemotron-3.5-lightning-30b-a3b): `chat_template_kwargs: {enable_thinking}`.
 * Defaults to false: AutoCart's JSON tasks are structured extraction where
 * non-thinking mode is ~10-50x faster and schema-validated anyway. Set
 * AI_ENABLE_THINKING=true for deeper reasoning at much higher latency.
 */
function enableThinking(): boolean {
  return process.env.AI_ENABLE_THINKING?.trim().toLowerCase() === 'true';
}

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
}

function safeErrorMessage(err: unknown): string {
  if (err instanceof AppError) return err.message;
  return 'The AI service could not be reached. Please try again.';
}

/** Low-level chat completion. Returns the assistant message content. */
export async function chatCompletion(
  messages: ChatTurn[],
  opts: { temperature?: number; maxTokens?: number } = {},
): Promise<string> {
  const provider = getAiProvider();
  if (!provider.apiKey) {
    throw new AppError(
      'The AI service is not configured. Add NVIDIA_API_KEY to the server environment.',
      503,
      'AI_NOT_CONFIGURED',
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: provider.model,
        messages,
        temperature: opts.temperature ?? 0.3,
        top_p: 0.9,
        max_tokens: opts.maxTokens ?? defaultMaxTokens(),
        chat_template_kwargs: { enable_thinking: enableThinking() },
        stream: false,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted) {
      throw new AppError(
        'The AI service took too long to respond. Please try again.',
        504,
        'AI_TIMEOUT',
      );
    }
    throw new AppError(safeErrorMessage(err), 502, 'AI_UNREACHABLE');
  } finally {
    clearTimeout(timer);
  }

  if (res.ok) {
    const data = (await res.json().catch(() => null)) as ChatCompletionResponse | null;
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.trim() === '') {
      throw new AppError(
        'The AI service returned an empty response. Please try again.',
        502,
        'AI_EMPTY_RESPONSE',
      );
    }
    return content;
  }

  if (res.status === 401 || res.status === 403) {
    throw new AppError(
      'The AI service rejected the configured credentials.',
      502,
      'AI_AUTH_FAILED',
    );
  }
  if (res.status === 404) {
    throw new AppError(
      'The configured AI model is not available on this endpoint.',
      502,
      'AI_MODEL_UNAVAILABLE',
    );
  }
  if (res.status === 429) {
    throw new AppError(
      'The AI service is rate limiting requests. Please try again in a moment.',
      429,
      'AI_RATE_LIMITED',
    );
  }
  throw new AppError(
    `The AI service request failed (HTTP ${res.status}).`,
    502,
    'AI_REQUEST_FAILED',
  );
}

/** Tolerant JSON extraction: strips code fences, captures the outermost object. */
export function extractJsonObject(content: string): unknown {
  const unfenced = content.replace(/```(?:json)?/gi, '').trim();
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new AppError(
      'The AI response was not valid JSON.',
      502,
      'AI_MALFORMED_RESPONSE',
    );
  }
  try {
    return JSON.parse(unfenced.slice(start, end + 1));
  } catch {
    throw new AppError(
      'The AI response was not valid JSON.',
      502,
      'AI_MALFORMED_RESPONSE',
    );
  }
}

/**
 * Chat completion that must yield schema-valid JSON.
 * One corrective retry is attempted before giving up (spec §17: handle
 * malformed LLM responses gracefully).
 */
export async function chatJson<T>(
  systemPrompt: string,
  userPrompt: string,
  schema: ZodType<T>,
  opts: { temperature?: number; maxTokens?: number } = {},
): Promise<T> {
  const messages: ChatTurn[] = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  let lastIssue = '';
  for (let attempt = 0; attempt < MAX_REPAIR_ATTEMPTS; attempt += 1) {
    const content = await chatCompletion(messages, opts);
    const raw = extractJsonObject(content);
    const parsed = schema.safeParse(raw);
    if (parsed.success) return parsed.data;

    lastIssue = parsed.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
    messages.push({ role: 'assistant', content });
    messages.push({
      role: 'user',
      content:
        `Your previous JSON was rejected by validation (${lastIssue}). ` +
        'Return ONLY the corrected JSON object — no prose, no markdown fences.',
    });
  }

  throw new AppError(
    'The AI returned a response that failed validation. Please try again.',
    502,
    'AI_MALFORMED_RESPONSE',
  );
}

import { env } from '../../config/env.js';

/**
 * Modular AI provider configuration.
 *
 * Runtime provider: NVIDIA NIM (OpenAI-compatible) serving
 * nvidia/nemotron-3.5-lightning-30b-a3b — selected via a 4-model bakeoff
 * (see scripts/model-probe.ts / model-suitability.ts): fastest viable model,
 * 12/12 suitability checks, schema-valid JSON, tool-calling supported.
 * Reasoning ("thinking") mode is toggled per the official model docs via
 * chat_template_kwargs.enable_thinking (default off — see client.ts).
 *
 * Base URL and model are env-overridable for testing, but the verified
 * defaults below are what AutoCart ships with.
 */
export interface AiProviderConfig {
  id: 'nvidia-nim';
  baseUrl: string;
  model: string;
  /** Server-side only — never sent to the frontend. */
  apiKey: string | undefined;
}

const DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

export function getAiProvider(): AiProviderConfig {
  return {
    id: 'nvidia-nim',
    baseUrl: (process.env.AI_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    model: process.env.AI_MODEL?.trim() || DEFAULT_MODEL,
    apiKey: env.nvidiaApiKey,
  };
}

export function isAiConfigured(): boolean {
  return Boolean(getAiProvider().apiKey);
}

import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// server/src/config → project root is three levels up
dotenv.config({ path: path.resolve(here, '../../../.env') });
dotenv.config({ path: path.resolve(here, '../../../server/.env') });

/** Read a non-empty env var, filtering out ".env.example"-style placeholders. */
function read(name: string): string | undefined {
  const v = process.env[name];
  if (!v || v.trim() === '' || v.trim().startsWith('your_')) return undefined;
  return v.trim();
}

/**
 * Canonical env access. Also accepts the credential key names that already
 * exist in this workspace's .env, so the user's file never needs rewriting.
 *
 * NOTE: Z.ai / GLM subscription tokens are intentionally NOT read here —
 * the runtime AI provider is NVIDIA NIM exclusively. Z.ai credentials must
 * never be used as application API credentials.
 */
export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  clientOrigin: (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173').replace(/\/+$/, ''),
  databaseUrl: process.env.DATABASE_URL ?? 'file:./dev.db',

  channel3ApiKey: read('CHANNEL3_API_KEY') ?? read('channel3-api'),
  paypalClientId: read('PAYPAL_CLIENT_ID') ?? read('paypal-client-id'),
  paypalClientSecret: read('PAYPAL_CLIENT_SECRET') ?? read('paypal-secret-key'),
  nvidiaApiKey: read('NVIDIA_API_KEY'),
} as const;

/** Which third-party integrations have credentials present (not whether they work). */
export const integrations = {
  channel3: Boolean(env.channel3ApiKey),
  paypal: Boolean(env.paypalClientId && env.paypalClientSecret),
  ai: Boolean(env.nvidiaApiKey),
} as const;

import type { NormalizedProduct } from '../channel3/normalize.js';

/**
 * Deterministic requirement matching (spec §7, §9).
 *
 * Mandatory requirements are hard constraints checked in application code —
 * never by the LLM alone. Outcomes are three-valued so missing data is
 * reported honestly instead of pretending the information is known:
 *
 *   satisfied       — a requirement term (or synonym) appears in the listing
 *   contradicted    — listing text explicitly conflicts with the requirement
 *   not_established — the listing data does not establish the characteristic
 */

export type RequirementOutcome = 'satisfied' | 'contradicted' | 'not_established';

export interface RequirementCheck {
  requirement: string;
  outcome: RequirementOutcome;
  /** The matched term, when satisfied. */
  evidence: string | null;
}

/** Synonym groups for common tech-shopping requirement domains. */
const SYNONYMS: Record<string, string[]> = {
  wireless: ['wireless', 'bluetooth', '2.4ghz', '2.4 ghz', 'tri-mode', 'tri mode', 'wlan', 'rf'],
  wired: ['wired', 'usb-c', 'usb', 'cable'],
  'hot-swappable': ['hot-swappable', 'hot swappable', 'hot-swap', 'hot swap', 'hotswap', 'swappable sockets', 'swappable switches', 'replaceable switches'],
  swappable: ['hot-swappable', 'hot swappable', 'hot-swap', 'hot swap', 'hotswap', 'swappable'],
  mechanical: ['mechanical'],
  compact: ['compact', '60%', '65%', '68%', '75%', 'tkl', 'tenkeyless', 'mini', 'small footprint', '75 percent', '65 percent'],
  rgb: ['rgb', 'backlight', 'backlit', 'per-key lighting', 'raiinbow', 'lighting modes'],
  backlight: ['backlight', 'backlit', 'rgb'],
  silent: ['silent', 'quiet', 'dampened', 'low noise'],
  rechargeable: ['rechargeable', 'usb-c charging', 'type-c charging'],
  'noise-cancelling': ['noise cancelling', 'noise-cancelling', 'anc', 'active noise'],
  bluetooth: ['bluetooth', 'bt 5', 'bt5'],
  ergonomic: ['ergonomic', 'split', 'tenting'],
  portable: ['portable', 'lightweight', 'travel'],
  fast: ['fast', 'high polling', '8000hz', 'low latency'],
  waterproof: ['waterproof', 'water resistant', 'ip67', 'ip65', 'ipx7'],
};

/** Phrases that explicitly contradict the given requirement domain. */
const CONTRACTIONS: Record<string, string[]> = {
  wireless: ['wired only', 'wired-only', 'not wireless'],
  mechanical: ['membrane'],
  compact: ['full-size', 'full size', '104-key', '104 key'],
  waterproof: ['not waterproof'],
};

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'with', 'for', 'of', 'to', 'in', 'on', 'is', 'are',
  'must', 'be', 'should', 'has', 'have', 'it', 'its', 'that', 'this', 'my', 'me', 'i',
]);

function productText(product: NormalizedProduct): string {
  const attrText = Object.values(product.structuredAttributes).flat().join(' ');
  return [
    product.title,
    product.brand ?? '',
    product.category ?? '',
    product.description ?? '',
    product.keyFeatures.join(' · '),
    product.materials.join(' · '),
    attrText,
    product.variants.map((v) => `${v.name} ${v.values.join(' ')}`).join(' '),
  ]
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function requirementTokens(requirement: string): string[] {
  return requirement
    .toLowerCase()
    .replace(/[^a-z0-9%\- ]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Check one requirement against one product, deterministically. */
export function checkRequirement(requirement: string, product: NormalizedProduct): RequirementCheck {
  const text = productText(product);
  const req = requirement.toLowerCase().trim();

  // 1. Direct or synonym phrase match → satisfied.
  const candidates = [req, ...(SYNONYMS[req] ?? SYNONYMS[req.replace(/s$/, '')] ?? [])];
  for (const phrase of candidates) {
    if (text.includes(phrase)) {
      return { requirement, outcome: 'satisfied', evidence: phrase };
    }
  }

  // 2. Explicit contradiction phrases → contradicted.
  for (const contra of CONTRACTIONS[req] ?? []) {
    if (text.includes(contra)) {
      return { requirement, outcome: 'contradicted', evidence: contra };
    }
  }

  // 3. Token-level match: every meaningful token (or its synonyms) present.
  const tokens = requirementTokens(req);
  if (tokens.length > 0) {
    const allPresent = tokens.every((token) => {
      const syns = SYNONYMS[token] ?? [token];
      return syns.some((s) => text.includes(s));
    });
    if (allPresent) {
      return { requirement, outcome: 'satisfied', evidence: tokens.join(' ') };
    }
  }

  return { requirement, outcome: 'not_established', evidence: null };
}

/** Check all mandatory requirements; returns per-requirement outcomes. */
export function checkMandatoryRequirements(
  requirements: string[],
  product: NormalizedProduct,
): RequirementCheck[] {
  return requirements.map((r) => checkRequirement(r, product));
}

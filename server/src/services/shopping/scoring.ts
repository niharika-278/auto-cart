import type { NormalizedProduct } from '../channel3/normalize.js';
import type { ShoppingIntent } from '../ai/index.js';
import { checkMandatoryRequirements, type RequirementCheck } from './requirementMatcher.js';

/**
 * Transparent, deterministic MatchScore (spec §9).
 *
 * The LLM may interpret listings and write explanations, but scoring happens
 * HERE, in application code. Weights follow the spec's model:
 *
 *   use-case relevance        30%
 *   specification match       30%
 *   budget / value            25%
 *   user preference match     15%
 *
 * Missing data contributes a neutral 0.5 rather than pretending knowledge,
 * and every component is reported for full transparency in the UI.
 */

export interface ScoreBreakdown {
  useCaseRelevance: number;
  specificationMatch: number;
  budgetValue: number;
  preferenceMatch: number;
}

export interface ProductEvaluation {
  productId: string;
  eligible: boolean;
  /** Why not eligible: which mandatory requirements failed or are unverified. */
  ineligibleBecause: Array<{ requirement: string; outcome: RequirementCheck['outcome'] }>;
  requirementOutcomes: RequirementCheck[];
  score: number | null; // null for ineligible products
  breakdown: ScoreBreakdown | null;
  /** Preference terms found / not found — shown in the UI. */
  preferenceHits: string[];
  preferenceMisses: string[];
  /** Attributes the listing data does not establish. */
  missingInformation: string[];
}

export interface EvaluationResult {
  evaluations: ProductEvaluation[];
  eligibleCount: number;
}

const NEUTRAL = 0.5;

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/** All searchable text of the product, normalized (matcher-compatible). */
function keywordText(product: NormalizedProduct): string {
  const attrs = Object.entries(product.structuredAttributes)
    .map(([k, v]) => `${k} ${v.join(' ')}`)
    .join(' ');
  return [
    product.title,
    product.brand ?? '',
    product.category ?? '',
    product.description ?? '',
    product.keyFeatures.join(' · '),
    product.materials.join(' · '),
    attrs,
  ]
    .join(' ')
    .toLowerCase();
}

function keywordPresent(keyword: string, text: string): boolean {
  const k = keyword.toLowerCase().trim();
  if (k.length === 0) return false;
  if (text.includes(k)) return true;
  // Token fallback: all tokens ≥3 chars present.
  const tokens = k.split(/\s+/).filter((t) => t.length >= 3);
  return tokens.length > 0 && tokens.every((t) => text.includes(t));
}

/** Use-case relevance: does the listing read like it serves the stated use? */
function scoreUseCase(intent: ShoppingIntent, product: NormalizedProduct): number {
  if (!intent.useCase) return NEUTRAL;
  const text = keywordText(product);
  const useTokens = intent.useCase
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);
  if (useTokens.length === 0) return NEUTRAL;
  const hits = useTokens.filter((t) => text.includes(t)).length;
  return clamp01(0.35 + 0.65 * (hits / useTokens.length));
}

/**
 * Specification match: preference-derived spec keywords. With no preferences
 * stated, neutral — nothing was asked for beyond mandatory requirements.
 */
function scoreSpecification(intent: ShoppingIntent, product: NormalizedProduct): number {
  const prefs = [...intent.preferences, ...intent.mandatoryRequirements];
  if (prefs.length === 0) return NEUTRAL;
  const text = keywordText(product);
  const hits = prefs.filter((p) => keywordPresent(p, text)).length;
  return clamp01(hits / prefs.length);
}

/** Budget/value: cheaper relative to budget scores higher; ≤80% is ideal. */
function scoreBudgetValue(intent: ShoppingIntent, product: NormalizedProduct): number {
  if (intent.budget.amount == null || product.price == null) return NEUTRAL;
  if (product.currency && intent.budget.currency !== product.currency) return NEUTRAL;
  const ratio = product.price / intent.budget.amount;
  if (ratio > 1) return 0; // ineligible anyway (hard gate elsewhere)
  return clamp01(1 - (ratio - 0.8) / 0.2 * 0.5); // 1.0 at ≤80%, 0.5 at budget
}

function scorePreferenceMatch(
  intent: ShoppingIntent,
  product: NormalizedProduct,
  hits: string[],
  misses: string[],
): number {
  if (intent.preferences.length === 0) return NEUTRAL;
  const text = keywordText(product);
  for (const p of intent.preferences) {
    (keywordPresent(p, text) ? hits : misses).push(p);
  }
  return clamp01(hits.length / intent.preferences.length);
}

/** Missing-information report for the UI (spec: never invent attributes). */
function collectMissingInformation(
  intent: ShoppingIntent,
  product: NormalizedProduct,
  requirementOutcomes: RequirementCheck[],
): string[] {
  const missing: string[] = [];
  for (const r of requirementOutcomes) {
    if (r.outcome === 'not_established') missing.push(r.requirement);
  }
  for (const p of intent.preferences) {
    const text = keywordText(product);
    if (!keywordPresent(p, text)) missing.push(p);
  }
  if (product.price == null) missing.push('price');
  if (product.availability === 'Unknown') missing.push('availability');
  if (product.rating == null) missing.push('ratings');
  return [...new Set(missing)];
}

/**
 * Evaluate a batch of products against the intent.
 * `aiVerdicts` optionally supplies AI-assisted requirement verdicts for
 * requirements the deterministic matcher could not establish. An AI verdict
 * of "satisfied" is only accepted with an evidence quote that verifiably
 * appears in the listing text (checked here, deterministically).
 */
export function evaluateProducts(
  intent: ShoppingIntent,
  products: NormalizedProduct[],
  aiVerdicts: Array<{
    productId: string;
    requirement: string;
    outcome: RequirementCheck['outcome'];
    evidence: string | null;
  }> = [],
): EvaluationResult {
  const verdictByProduct = new Map<string, Map<string, (typeof aiVerdicts)[number]>>();
  for (const v of aiVerdicts) {
    if (!verdictByProduct.has(v.productId)) verdictByProduct.set(v.productId, new Map());
    verdictByProduct.get(v.productId)!.set(v.requirement.toLowerCase(), v);
  }

  const evaluations: ProductEvaluation[] = products.map((product) => {
    let outcomes = checkMandatoryRequirements(intent.mandatoryRequirements, product);

    // AI-assisted refinement, only for unverified requirements, evidence-checked.
    const aiForProduct = verdictByProduct.get(product.id);
    if (aiForProduct) {
      outcomes = outcomes.map((o) => {
        if (o.outcome !== 'not_established') return o;
        const ai = aiForProduct.get(o.requirement.toLowerCase());
        if (!ai || ai.outcome === 'contradicted') return o;
        if (ai.outcome === 'satisfied' && ai.evidence) {
          const evidenceOk = keywordText(product).includes(ai.evidence.toLowerCase().replace(/\s+/g, ' '));
          if (evidenceOk) {
            return { requirement: o.requirement, outcome: 'satisfied' as const, evidence: ai.evidence };
          }
        }
        return o;
      });
    }

    const ineligibleBecause = outcomes
      .filter((o) => o.outcome !== 'satisfied')
      .map((o) => ({ requirement: o.requirement, outcome: o.outcome }));

    // A mandatory requirement is a hard gate. Budget is a hard gate too — if
    // the price is unknown we cannot verify the constraint, so the product
    // stays ineligible (reported honestly as unverifiable).
    const requirementsMet = outcomes.every((o) => o.outcome === 'satisfied');
    const withinBudget =
      intent.budget.amount == null ||
      (product.price != null && product.price <= intent.budget.amount);
    const eligible = requirementsMet && withinBudget;

    // Currency guard: never compare/mix across currencies (spec §10).
    const currencyMismatch =
      intent.budget.currency != null &&
      product.currency != null &&
      product.currency !== intent.budget.currency;

    const isEligible = eligible && !currencyMismatch;

    const preferenceHits: string[] = [];
    const preferenceMisses: string[] = [];

    let score: number | null = null;
    let breakdown: ScoreBreakdown | null = null;

    if (isEligible) {
      breakdown = {
        useCaseRelevance: scoreUseCase(intent, product),
        specificationMatch: scoreSpecification(intent, product),
        budgetValue: scoreBudgetValue(intent, product),
        preferenceMatch: scorePreferenceMatch(intent, product, preferenceHits, preferenceMisses),
      };
      score =
        100 *
        (0.3 * breakdown.useCaseRelevance +
          0.3 * breakdown.specificationMatch +
          0.25 * breakdown.budgetValue +
          0.15 * breakdown.preferenceMatch);
      score = Math.round(score * 10) / 10;
    }

    return {
      productId: product.id,
      eligible: isEligible,
      ineligibleBecause: currencyMismatch
        ? [...ineligibleBecause, { requirement: `currency (${product.currency} ≠ ${intent.budget.currency})`, outcome: 'contradicted' as const }]
        : ineligibleBecause,
      requirementOutcomes: outcomes,
      score,
      breakdown,
      preferenceHits,
      preferenceMisses,
      missingInformation: collectMissingInformation(intent, product, outcomes),
    };
  });

  const eligibleCount = evaluations.filter((e) => e.eligible).length;
  return { evaluations, eligibleCount };
}

import { z } from 'zod';
import { chatJson } from './client.js';
import {
  productAssessmentSchema,
  recommendationExplanationSchema,
  type ProductAssessment,
  type ProductReasoningInput,
  type RecommendationExplanation,
  type ShoppingIntent,
} from './schemas.js';

const requirementVerdictSchema = z.object({
  verdicts: z
    .array(
      z.object({
        id: z.string().min(1),
        requirement: z.string().min(1),
        verdict: z.enum(['satisfied', 'not_established', 'contradicted']),
        /** Verbatim quote from the listing — required when verdict is satisfied. */
        evidence: z.string().nullable().default(null),
      }),
    )
    .max(100),
});

/**
 * Data-grounded product reasoning (spec §9, §11).
 *
 * Division of responsibility:
 * - Deterministic backend code computes eligibility and MatchScores.
 * - The model writes concise explanations that MUST be grounded in the
 *   provided listing data. It never invents attributes and never overrides
 *   deterministic verdicts.
 */

const MAX_DESCRIPTION_CHARS = 400;

function describeProduct(p: ProductReasoningInput): string {
  return JSON.stringify({
    id: p.id,
    title: p.title,
    brand: p.brand,
    category: p.category,
    price: p.price === null ? null : `${p.price} ${p.currency ?? ''}`.trim(),
    availability: p.availability,
    description: p.description ? p.description.slice(0, MAX_DESCRIPTION_CHARS) : null,
    keyFeatures: p.keyFeatures,
    materials: p.materials,
    attributes: p.structuredAttributes,
    rating: p.rating,
    deterministicEvaluation: p.deterministic,
  });
}

const SINGLE_ASSESSMENT_SYSTEM_PROMPT = `You are the evaluation-explanation module of AutoCart, an AI shopping agent.
You receive a user's shopping intent and ONE candidate product with its REAL listing data
and a DETERMINISTIC evaluation computed by AutoCart's backend (eligibility, score, failed requirements).

Write a concise assessment of this product. Respond with ONLY a JSON object:
{ "id": string, "summary": string, "strengths": string[], "shortfalls": string[], "compromises": string[], "unknowns": string[] }

Hard rules:
- Ground EVERY claim in the provided listing data. If the data does not establish a characteristic, list it under "unknowns" (e.g. "hot-swappability not specified in the listing"). NEVER invent or assume features.
- Respect the deterministicEvaluation: do not frame a failing product as fully qualifying. Report ONLY the failures listed in deterministicEvaluation.failedRequirements as failures — never invent additional ones; other unverifiable characteristics belong in "unknowns".
- "id" must be exactly the product's id from the input.
- summary: one sentence on how well this product fits THIS user's needs.
- strengths: concrete advantages relevant to the user's requirements/preferences.
- shortfalls: concrete disadvantages or missed requirements.
- compromises: what the user gives up by choosing this over a better-ranked option (empty if none).
- unknowns: characteristics the user cares about that the listing does not establish.
- No prose outside the JSON. No markdown.`;

const RECOMMENDATION_SYSTEM_PROMPT = `You are the recommendation module of AutoCart, an AI shopping agent.
The backend has deterministically selected the recommended product (top MatchScore among eligible
candidates that satisfy ALL mandatory requirements and the budget). You must explain that choice.

You receive: the user's intent, the recommended product's data and assessment, and the alternatives.

Respond with ONLY a JSON object:
{
  "headline": string,          // one line, e.g. why this wins for this user
  "reasoning": string,         // 2-4 sentences: mandatory requirements met, budget fit, spec/value balance — grounded in the data
  "caveats": string[],         // honest limitations or unknowns worth knowing before purchase (max 4)
  "alternativeNotes": [ { "id": string, "note": string } ]  // one line per alternative: when THAT product would be the better pick
}

Hard rules:
- Only use facts present in the provided data; say "not specified" when data is missing.
- Never claim features the listing does not support.
- Do not recommend a different product than the one selected — explain the selection; alternatives are covered in alternativeNotes.
- No prose outside the JSON. No markdown.`;

/**
 * Assess every product — one small parallel request per product. Reasoning
 * models think per problem; small prompts keep individual latency low while
 * Promise.all keeps wall time near a single call's.
 */
export async function assessProducts(
  intent: ShoppingIntent,
  products: ProductReasoningInput[],
): Promise<ProductAssessment[]> {
  if (products.length === 0) return [];

  const results = await Promise.allSettled(
    products.map((product) => {
      const userPrompt = [
        `User shopping intent:\n${JSON.stringify(intent)}`,
        `Candidate product:\n${describeProduct(product)}`,
      ].join('\n\n');
      return chatJson(SINGLE_ASSESSMENT_SYSTEM_PROMPT, userPrompt, productAssessmentSchema, {
        temperature: 0.3,
      });
    }),
  );

  // Keep only assessments whose id matches the requested product — never let
  // the UI render an assessment detached from real listing data. Failed
  // assessments degrade gracefully but are logged server-side for diagnosis.
  return results
    .filter((r): r is PromiseFulfilledResult<ProductAssessment> => r.status === 'fulfilled')
    .map((r) => r.value)
    .filter((a) => products.some((p) => p.id === a.id));
}

/** Diagnostics helper (used by scripts): assess one product, surfacing errors. */
export async function assessOneProductStrict(
  intent: ShoppingIntent,
  product: ProductReasoningInput,
): Promise<ProductAssessment> {
  const userPrompt = [
    `User shopping intent:\n${JSON.stringify(intent)}`,
    `Candidate product:\n${describeProduct(product)}`,
  ].join('\n\n');
  return chatJson(SINGLE_ASSESSMENT_SYSTEM_PROMPT, userPrompt, productAssessmentSchema, {
    temperature: 0.3,
  });
}

const REQUIREMENT_VERIFY_SYSTEM_PROMPT = `You are the requirement-verification module of AutoCart, an AI shopping agent.
You check whether a product's REAL listing data establishes each mandatory requirement.

For every (product, requirement) pair in the input, output a verdict. Respond with ONLY JSON:
{ "verdicts": [ { "id": string, "requirement": string, "verdict": "satisfied" | "not_established" | "contradicted", "evidence": string | null } ] }

Hard rules:
- "satisfied" is allowed ONLY when a phrase in the listing directly establishes the requirement. In that case "evidence" MUST be a verbatim quote copied from the listing data.
- If the listing does not mention the characteristic, use "not_established" with evidence null.
- If the listing explicitly conflicts with the requirement, use "contradicted".
- Never use outside knowledge about the product. Only the provided listing data counts.
- "id" and "requirement" must be copied exactly from the input.
- No prose outside the JSON. No markdown.`;

export interface RequirementVerdict {
  productId: string;
  requirement: string;
  outcome: 'satisfied' | 'not_established' | 'contradicted';
  evidence: string | null;
}

/**
 * AI-assisted requirement verification for products whose listings the
 * deterministic matcher could not resolve. Every "satisfied" verdict is only
 * ACCEPTED by the caller if its evidence quote verifiably appears in the
 * listing text — the model cannot fabricate its way past the gate.
 */
export async function verifyRequirements(
  intent: ShoppingIntent,
  products: ProductReasoningInput[],
  requirements: string[],
): Promise<RequirementVerdict[]> {
  if (products.length === 0 || requirements.length === 0) return [];

  const items = products.flatMap((p) =>
    requirements.map((requirement) => ({ id: p.id, requirement })),
  );

  const userPrompt = [
    `User shopping intent:\n${JSON.stringify(intent)}`,
    `Requirements to verify: ${JSON.stringify(requirements)}`,
    `Products:\n${products.map(describeProduct).join('\n')}`,
    `Verify these ${items.length} (product, requirement) pairs.`,
  ].join('\n\n');

  const result = await chatJson(
    REQUIREMENT_VERIFY_SYSTEM_PROMPT,
    userPrompt,
    requirementVerdictSchema,
    { temperature: 0.1 },
  );

  const known = new Set(products.map((p) => p.id));
  const reqSet = new Set(requirements.map((r) => r.toLowerCase()));
  return result.verdicts
    .filter((v) => known.has(v.id) && reqSet.has(v.requirement.toLowerCase()))
    .map((v) => ({
      productId: v.id,
      requirement: v.requirement,
      outcome: v.verdict,
      evidence: v.evidence,
    }));
}

export async function explainRecommendation(
  intent: ShoppingIntent,
  recommended: { product: ProductReasoningInput; assessment: ProductAssessment | null },
  alternatives: Array<{ product: ProductReasoningInput; assessment: ProductAssessment | null }>,
): Promise<RecommendationExplanation> {
  const userPrompt = [
    `User shopping intent:\n${JSON.stringify(intent)}`,
    `Recommended product (chosen deterministically by MatchScore):\n${describeProduct(recommended.product)}`,
    recommended.assessment
      ? `Its assessment:\n${JSON.stringify(recommended.assessment)}`
      : 'Its assessment: (unavailable)',
    alternatives.length > 0
      ? `Alternatives:\n${alternatives
          .map((a) => `${describeProduct(a.product)}\nassessment: ${a.assessment ? JSON.stringify(a.assessment) : 'unavailable'}`)
          .join('\n')}`
      : 'Alternatives: (none)',
  ].join('\n\n');

  const result = await chatJson(
    RECOMMENDATION_SYSTEM_PROMPT,
    userPrompt,
    recommendationExplanationSchema,
    { temperature: 0.35 },
  );

  const known = new Set([recommended.product.id, ...alternatives.map((a) => a.product.id)]);
  return {
    ...result,
    alternativeNotes: result.alternativeNotes.filter((n) => known.has(n.id)),
  };
}

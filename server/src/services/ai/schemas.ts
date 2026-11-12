import { z } from 'zod';

/**
 * Structured outputs the AI layer must produce. Every response is validated
 * with these schemas before it is used anywhere (spec §7, §17).
 */

export const shoppingIntentSchema = z.object({
  /** What product category the user is shopping for. */
  category: z.string().min(1).max(120),
  /** Concise catalog search query (2–8 words) derived from the request. */
  searchQuery: z.string().min(1).max(120),
  /** What the user will use the product for, when stated. */
  useCase: z.string().max(200).nullable().default(null),
  /** Hard spending maximum; null when the user set no budget. */
  budget: z
    .object({
      amount: z.number().positive().nullable(),
      currency: z.string().regex(/^[A-Z]{3}$/),
    })
    .default({ amount: null, currency: 'USD' }),
  /** Non-negotiable requirements — evaluated as hard constraints. */
  mandatoryRequirements: z.array(z.string().min(1).max(120)).max(10).default([]),
  /** Desirable characteristics — influence ranking only. */
  preferences: z.array(z.string().min(1).max(120)).max(10).default([]),
  /** Areas where the user signaled willingness to compromise. */
  tradeoffs: z.array(z.string().min(1).max(120)).max(10).default([]),
  /** True only when the request is too ambiguous to search meaningfully. */
  clarificationRequired: z.boolean().default(false),
  /** One concise question, set only when clarificationRequired is true. */
  clarificationQuestion: z.string().max(300).nullable().default(null),
});

export type ShoppingIntent = z.infer<typeof shoppingIntentSchema>;

/** Qualitative, data-grounded assessment of one shortlisted product. */
export const productAssessmentSchema = z.object({
  id: z.string().min(1),
  /** One-sentence verdict grounded in the listing data. */
  summary: z.string().min(1).max(400),
  strengths: z.array(z.string().min(1).max(200)).max(6).default([]),
  shortfalls: z.array(z.string().min(1).max(200)).max(6).default([]),
  /** What choosing this product would compromise, when applicable. */
  compromises: z.array(z.string().min(1).max(200)).max(4).default([]),
  /** Attributes the listing data does not establish. */
  unknowns: z.array(z.string().min(1).max(160)).max(6).default([]),
});

export type ProductAssessment = z.infer<typeof productAssessmentSchema>;

/** Narration for the deterministically chosen recommendation. */
export const recommendationExplanationSchema = z.object({
  headline: z.string().min(1).max(200),
  reasoning: z.string().min(1).max(1200),
  /** Honest caveats the user should know before approving. */
  caveats: z.array(z.string().min(1).max(240)).max(4).default([]),
  /** One-line reason a specific alternative might suit better. */
  alternativeNotes: z
    .array(z.object({ id: z.string().min(1), note: z.string().min(1).max(240) }))
    .max(4)
    .default([]),
});

export type RecommendationExplanation = z.infer<typeof recommendationExplanationSchema>;

/** Compact product view handed to the model — only verified listing data. */
export interface ProductReasoningInput {
  id: string;
  title: string;
  brand: string | null;
  category: string | null;
  price: number | null;
  currency: string | null;
  availability: string;
  description: string | null;
  keyFeatures: string[];
  materials: string[];
  structuredAttributes: Record<string, string[]>;
  rating: { value: number; count: number } | null;
  /** Deterministic backend verdict — the model must respect, not recompute. */
  deterministic: {
    eligible: boolean;
    score: number;
    failedRequirements: string[];
    scoreBreakdown: Record<string, number>;
  };
}

import { chatJson } from './client.js';
import { shoppingIntentSchema, type ShoppingIntent } from './schemas.js';

/**
 * Shopping-intent extraction (spec §7). The model structures the request;
 * downstream deterministic code enforces budgets and mandatory constraints.
 */

const INTENT_SYSTEM_PROMPT = `You are the intent-understanding module of AutoCart, an AI shopping agent.
Extract a structured shopping intent from the user's message.

Respond with ONLY a JSON object — no prose, no markdown — with exactly this shape:
{
  "category": string,                    // the product category being shopped for
  "searchQuery": string,                 // concise product-catalog search query, 2-8 words
  "useCase": string | null,              // stated intended use, or null
  "budget": { "amount": number | null, "currency": "USD" },  // hard maximum; null if none stated
  "mandatoryRequirements": string[],     // ONLY non-negotiable constraints (words like must, need, mandatory, only, has to)
  "preferences": string[],               // desirable but negotiable characteristics
  "tradeoffs": string[],                 // areas the user is willing to compromise on
  "clarificationRequired": boolean,
  "clarificationQuestion": string | null // one concise question, only if clarificationRequired
}

Rules:
- Classify a requirement as mandatory ONLY when the user's wording makes it non-negotiable. Everything else is a preference.
- Attributes stated inside the requested product noun phrase ARE mandatory — if the user asks for a "wireless mechanical keyboard", both "wireless" and "mechanical" are mandatory: the user asked for exactly that kind of product. Put the full noun phrase in "category"/"searchQuery" AND its distinguishing attributes in "mandatoryRequirements".
- Never move a stated mandatory requirement into preferences.
- Budget is a hard maximum unless the user explicitly says otherwise. If the user says "under $100", budget.amount is 100.
- searchQuery must describe the product itself (e.g. "wireless mechanical keyboard"), never prices or brands unless the user named them.
- Ask a clarification question ONLY when the request is too ambiguous to search meaningfully at all. Do not ask questions when the request is already searchable — missing attributes simply count as unknown later.
- If clarification is not required, clarificationQuestion must be null.
- Use "USD" as currency unless the user explicitly names another currency.
- Output valid JSON only. No comments, no trailing commas.`;

export interface SavedPreferencesContext {
  preferredBrands: string[];
  defaultBudget: { amount: number | null; currency: string } | null;
  categories: string[];
}

function buildUserPrompt(message: string, prefs?: SavedPreferencesContext): string {
  const parts: string[] = [];
  if (prefs) {
    parts.push(
      'Saved preferences (background context only — the current request ALWAYS overrides them):\n' +
        JSON.stringify(prefs),
    );
  }
  parts.push(`User message:\n"""\n${message}\n"""`);
  return parts.join('\n\n');
}

/** Extract and validate a ShoppingIntent from a natural-language request. */
export async function extractShoppingIntent(
  message: string,
  prefs?: SavedPreferencesContext,
): Promise<ShoppingIntent> {
  const raw = await chatJson(INTENT_SYSTEM_PROMPT, buildUserPrompt(message, prefs), shoppingIntentSchema, {
    temperature: 0.2,
  });
  return normalizeIntent(raw);
}

/**
 * Deterministic normalization of the extracted intent (spec §7 step 5):
 * attributes inside the requested product noun phrase (e.g. "wireless" in
 * "wireless mechanical keyboard") are hard constraints even if the model
 * filed them only in the category. Prompt rules already instruct this; this
 * guarantees it regardless of model variance.
 */
const NOUN_PHRASE_REQUIREMENTS = ['wireless', 'mechanical', 'hot-swappable', 'waterproof', 'noise-cancelling'] as const;

function normalizeIntent(intent: ShoppingIntent): ShoppingIntent {
  const category = intent.category.toLowerCase();
  const mandatory = [...intent.mandatoryRequirements];
  const mandatoryText = mandatory.join(' ').toLowerCase();
  for (const attr of NOUN_PHRASE_REQUIREMENTS) {
    if (category.includes(attr) && !mandatoryText.includes(attr)) {
      mandatory.push(attr);
    }
  }
  return { ...intent, mandatoryRequirements: mandatory };
}

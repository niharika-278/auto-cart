export { getAiProvider, isAiConfigured, type AiProviderConfig } from './provider.js';
export { chatCompletion, chatJson, extractJsonObject, type ChatTurn } from './client.js';
export {
  shoppingIntentSchema,
  productAssessmentSchema,
  recommendationExplanationSchema,
  type ShoppingIntent,
  type ProductAssessment,
  type ProductReasoningInput,
  type RecommendationExplanation,
} from './schemas.js';
export { extractShoppingIntent, type SavedPreferencesContext } from './intent.js';
export {
  assessProducts,
  assessOneProductStrict,
  explainRecommendation,
  verifyRequirements,
  type RequirementVerdict,
} from './reasoning.js';

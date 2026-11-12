/** Mirror of the server's session DTO (services/shopping/dto.ts). */

export interface ShoppingIntent {
  category: string;
  searchQuery: string;
  useCase: string | null;
  budget: { amount: number | null; currency: string };
  mandatoryRequirements: string[];
  preferences: string[];
  tradeoffs: string[];
  clarificationRequired: boolean;
  clarificationQuestion: string | null;
}

export interface RequirementOutcome {
  requirement: string;
  outcome: 'satisfied' | 'contradicted' | 'not_established';
}

export interface ProductAssessment {
  id: string;
  summary: string;
  strengths: string[];
  shortfalls: string[];
  compromises: string[];
  unknowns: string[];
}

export interface ScoreBreakdown {
  useCaseRelevance: number;
  specificationMatch: number;
  budgetValue: number;
  preferenceMatch: number;
}

export interface ProductEvaluation {
  eligible: boolean;
  ineligibleBecause: Array<{ requirement: string; outcome: string }>;
  requirementOutcomes: RequirementOutcome[];
  score: number | null;
  breakdown: ScoreBreakdown | null;
  preferenceHits: string[];
  preferenceMisses: string[];
  missingInformation: string[];
  assessment?: ProductAssessment;
}

export interface ProductOffer {
  url: string;
  domain: string;
  price: number;
  compareAtPrice: number | null;
  currency: string;
  availability: string;
  condition: string | null;
}

export interface ProductDto {
  id: string;
  c3ProductId: string;
  title: string;
  brand: string | null;
  imageUrl: string | null;
  productUrl: string | null;
  merchant: string | null;
  price: number | null;
  currency: string | null;
  compareAtPrice: number | null;
  availability: string;
  category: string | null;
  keyFeatures: string[];
  offers: ProductOffer[];
  variants: Array<{ name: string; values: string[] }>;
  evaluation: ProductEvaluation | null;
}

export interface RecommendationExplanation {
  headline: string;
  reasoning: string;
  caveats: string[];
  alternativeNotes: Array<{ id: string; note: string }>;
}

export interface RecommendationDto {
  productId: string;
  explanation: RecommendationExplanation;
  userSelected: boolean;
  generatedAt: string;
}

export interface ActivityEntry {
  label: string;
  status: 'done' | 'failed';
  at: string;
}

export interface MessageDto {
  id: string;
  role: string;
  kind: string;
  content: string;
  createdAt: string;
}

export interface ApprovalDto {
  decision: string;
  productId: string;
  priceAtApproval: number;
  currency: string;
  decidedAt: string | null;
}

export interface PaymentDto {
  status: string;
  paypalOrderId: string | null;
  captureId: string | null;
  amount: number;
  currency: string;
  demoStoreItem: string | null;
  errorMessage: string | null;
  approveUrl: string | null;
}

export type SessionStatus =
  | 'REQUEST_RECEIVED'
  | 'INTENT_PARSING'
  | 'NEEDS_CLARIFICATION'
  | 'INTENT_CONFIRMED'
  | 'PRODUCT_DISCOVERY'
  | 'PRODUCT_EVALUATION'
  | 'PRODUCT_COMPARISON'
  | 'RECOMMENDATION_READY'
  | 'AWAITING_USER_APPROVAL'
  | 'PAYMENT_INITIATED'
  | 'PAYMENT_PROCESSING'
  | 'PAYMENT_CONFIRMED'
  | 'PAYMENT_FAILED'
  | 'CANCELLED'
  | 'REJECTED';

export interface SessionDto {
  id: string;
  status: SessionStatus;
  rawRequest: string;
  intent: ShoppingIntent | null;
  budget: { amount: number | null; currency: string | null };
  products: ProductDto[];
  messages: MessageDto[];
  activity: ActivityEntry[];
  recommendation: RecommendationDto | null;
  approval: ApprovalDto | null;
  payment: PaymentDto | null;
  createdAt: string;
  updatedAt: string;
}

export interface PreferencesDto {
  preferredBrands: string[];
  defaultBudget: number | null;
  currency: string;
  categories: string[];
  notes: string | null;
}

export interface CreateOrderResult {
  paypalOrderId: string;
  amount: number;
  currency: string;
  demoStoreItem: string;
  priceVerification: 'verified' | 'stale' | 'unavailable';
  /** PayPal approval link — same-tab redirect fallback when popups are blocked. */
  approveUrl: string | null;
}

export interface CaptureResult {
  status: 'COMPLETED' | 'FAILED';
  captureId: string | null;
  amount: number;
  currency: string;
  message: string;
}

export interface TransactionDto {
  id: string;
  sessionId: string;
  request: string;
  sessionStatus: string;
  status: string;
  paypalOrderId: string | null;
  captureId: string | null;
  amount: number;
  currency: string;
  demoStoreItem: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

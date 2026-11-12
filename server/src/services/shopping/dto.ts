import type {
  Message,
  PaymentTransaction,
  Approval,
  SessionProduct,
  ShoppingSession,
} from '@prisma/client';
import type { ProductAssessment, RecommendationExplanation, ShoppingIntent } from '../ai/index.js';
import type { ProductEvaluation } from './scoring.js';
import type { NormalizedProduct } from '../channel3/normalize.js';

/**
 * API-facing DTOs — the contract between server and client.
 * JSON-shaped database columns arrive pre-parsed here.
 */

export interface ActivityEntry {
  label: string;
  status: 'done' | 'failed';
  at: string;
}

export interface ProductDto {
  id: string; // SessionProduct.id (database id, used for selections)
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
  offers: NormalizedProduct['offers'];
  variants: NormalizedProduct['variants'];
  evaluation: (Omit<ProductEvaluation, 'productId'> & { assessment?: ProductAssessment }) | null;
}

export interface RecommendationDto {
  productId: string;
  explanation: RecommendationExplanation;
  /** True when the user overrode the agent's pick with their own choice. */
  userSelected: boolean;
  generatedAt: string;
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
  /** PayPal approval link — same-tab redirect fallback when popups are blocked. */
  approveUrl: string | null;
}

export interface SessionDto {
  id: string;
  status: string;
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

type SessionWithRelations = ShoppingSession & {
  products: SessionProduct[];
  messages: Message[];
  approval: Approval | null;
  payment: PaymentTransaction | null;
};

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toProductDto(p: SessionProduct): ProductDto {
  const normalized = parseJson<NormalizedProduct | null>(p.rawJson, null);
  const evaluation = parseJson<ProductEvaluation | null>(p.evaluationJson, null);
  const { productId: _ignored, ...evaluationRest } = evaluation ?? { productId: '' } as ProductEvaluation;
  return {
    id: p.id,
    c3ProductId: p.c3ProductId,
    title: p.title,
    brand: p.brand,
    imageUrl: p.imageUrl,
    productUrl: p.productUrl,
    merchant: p.merchant,
    price: p.price,
    currency: p.currency,
    compareAtPrice: normalized?.compareAtPrice ?? null,
    availability: normalized?.availability ?? 'Unknown',
    category: normalized?.category ?? null,
    keyFeatures: normalized?.keyFeatures ?? [],
    offers: normalized?.offers ?? [],
    variants: normalized?.variants ?? [],
    evaluation: evaluation ? evaluationRest : null,
  };
}

export function sessionToDto(session: SessionWithRelations): SessionDto {
  const intent = parseJson<ShoppingIntent | null>(session.intentJson, null);
  const recommendation = parseJson<
    { recommendedProductId: string; explanation: RecommendationExplanation; userSelected: boolean; generatedAt: string } | null
  >(session.recommendationJson, null);

  const activity: ActivityEntry[] = session.messages
    .filter((m) => m.kind === 'activity')
    .map((m) => ({
      label: m.content,
      status: parseJson<{ status?: 'done' | 'failed' }>(m.metaJson, {}).status ?? 'done',
      at: m.createdAt.toISOString(),
    }));

  return {
    id: session.id,
    status: session.status,
    rawRequest: session.rawRequest,
    intent,
    budget: { amount: session.budgetAmount, currency: session.budgetCurrency },
    products: session.products.map(toProductDto),
    messages: session.messages
      .filter((m) => m.kind !== 'activity')
      .map((m) => ({
        id: m.id,
        role: m.role,
        kind: m.kind,
        content: m.content,
        createdAt: m.createdAt.toISOString(),
      })),
    activity,
    recommendation: recommendation
      ? {
          productId: recommendation.recommendedProductId,
          explanation: recommendation.explanation,
          userSelected: recommendation.userSelected,
          generatedAt: recommendation.generatedAt,
        }
      : null,
    approval: session.approval
      ? {
          decision: session.approval.decision,
          productId: session.approval.productId,
          priceAtApproval: session.approval.priceAtApproval,
          currency: session.approval.currency,
          decidedAt: session.approval.decidedAt?.toISOString() ?? null,
        }
      : null,
    payment: session.payment
      ? {
          status: session.payment.status,
          paypalOrderId: session.payment.paypalOrderId,
          captureId: session.payment.captureId,
          amount: session.payment.amount,
          currency: session.payment.currency,
          demoStoreItem: session.payment.demoStoreItem,
          errorMessage: session.payment.errorMessage,
          approveUrl: (() => {
            // Only meaningful while the order awaits buyer approval.
            if (!session.payment.rawJson || session.payment.status !== 'CREATED') return null;
            try {
              const raw = JSON.parse(session.payment.rawJson) as {
                links?: Array<{ rel: string; href: string }>;
              };
              return raw.links?.find((l) => l.rel === 'approve')?.href ?? null;
            } catch {
              return null;
            }
          })(),
        }
      : null,
    createdAt: session.createdAt.toISOString(),
    updatedAt: session.updatedAt.toISOString(),
  };
}

import { prisma } from '../../db.js';
import { AppError } from '../../utils/errors.js';
import {
  assessProducts,
  explainRecommendation,
  extractShoppingIntent,
  isAiConfigured,
  verifyRequirements,
  type ProductAssessment,
  type ProductReasoningInput,
  type RecommendationExplanation,
  type ShoppingIntent,
} from '../ai/index.js';
import { searchProducts } from '../channel3/client.js';
import { normalizeProduct, type NormalizedProduct } from '../channel3/normalize.js';
import { evaluateProducts, type ProductEvaluation } from './scoring.js';
import { assertTransition, type SessionState } from './stateMachine.js';
import { getPreferences, toPreferencesContext } from '../preferences/service.js';
import { sessionToDto, type SessionDto } from './dto.js';

/**
 * The autonomous shopping agent (spec §12).
 *
 * The AI proposes and explains; THIS module controls every state transition,
 * budget validation, eligibility gate and approval requirement. The LLM never
 * authorizes payments or modifies amounts.
 */

const SEARCH_LIMIT = 24;
const SHORTLIST_SIZE = 4;

async function setStatus(sessionId: string, to: SessionState): Promise<void> {
  const session = await prisma.shoppingSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { status: true },
  });
  assertTransition(session.status as SessionState, to);
  await prisma.shoppingSession.update({ where: { id: sessionId }, data: { status: to } });
}

async function addMessage(
  sessionId: string,
  role: 'user' | 'agent' | 'system',
  kind: 'text' | 'clarification' | 'activity' | 'error',
  content: string,
  status?: 'done' | 'failed',
): Promise<void> {
  await prisma.message.create({
    data: {
      sessionId,
      role,
      kind,
      content,
      metaJson: status ? JSON.stringify({ status }) : null,
    },
  });
}

async function activity(sessionId: string, label: string): Promise<void> {
  await addMessage(sessionId, 'system', 'activity', label, 'done');
}

function includeAll() {
  return { products: true, messages: { orderBy: { createdAt: 'asc' as const } }, approval: true, payment: true };
}

async function loadSessionDto(sessionId: string): Promise<SessionDto> {
  const session = await prisma.shoppingSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: includeAll(),
  });
  return sessionToDto(session);
}

// ── Pipeline ─────────────────────────────────────────────────────────────────

interface PipelineOutcome {
  needsClarification: boolean;
}

/**
 * Runs intent → discovery → evaluation → recommendation for a session.
 * Throws AppError on hard failures (after recording an honest error message
 * on the session and reverting to a stable state).
 */
async function runPipeline(sessionId: string, intentInput: string): Promise<PipelineOutcome> {
  if (!isAiConfigured()) {
    throw new AppError(
      'The AI agent is not configured (missing NVIDIA_API_KEY).',
      503,
      'AI_NOT_CONFIGURED',
    );
  }

  // ── 1. Intent parsing ──────────────────────────────────────────────────────
  await setStatus(sessionId, 'INTENT_PARSING');
  await activity(sessionId, 'Understanding your requirements…');

  const prefs = await getPreferences();
  let intent: ShoppingIntent;
  try {
    intent = await extractShoppingIntent(intentInput, toPreferencesContext(prefs));
  } catch (err) {
    await addMessage(
      sessionId,
      'agent',
      'error',
      'I could not analyze that request — the AI service had a problem. Please try again.',
      'failed',
    );
    await setStatus(sessionId, 'NEEDS_CLARIFICATION'); // recoverable: user can rephrase
    throw err;
  }

  // ── 2. Clarification gate ─────────────────────────────────────────────────
  if (intent.clarificationRequired && intent.clarificationQuestion) {
    await prisma.shoppingSession.update({
      where: { id: sessionId },
      data: {
        status: 'NEEDS_CLARIFICATION',
        intentJson: JSON.stringify(intent),
      },
    });
    await addMessage(sessionId, 'agent', 'clarification', intent.clarificationQuestion);
    return { needsClarification: true };
  }

  await prisma.shoppingSession.update({
    where: { id: sessionId },
    data: {
      status: 'INTENT_CONFIRMED',
      intentJson: JSON.stringify(intent),
      budgetAmount: intent.budget.amount,
      budgetCurrency: intent.budget.currency,
    },
  });

  const reqList = intent.mandatoryRequirements.length
    ? `Mandatory: ${intent.mandatoryRequirements.join(', ')}.`
    : 'No mandatory constraints.';
  const budgetPart = intent.budget.amount != null ? ` up to ${intent.budget.amount} ${intent.budget.currency}` : '';
  await addMessage(
    sessionId,
    'agent',
    'text',
    `Understood — searching for ${intent.category}${budgetPart}. ${reqList}` +
      (intent.preferences.length ? ` Preferences: ${intent.preferences.join(', ')}.` : ''),
  );

  // ── 3. Product discovery (Channel3) ──────────────────────────────────────
  await setStatus(sessionId, 'PRODUCT_DISCOVERY');
  await activity(sessionId, 'Searching the product catalog (Channel3)…');

  let searchResult;
  try {
    searchResult = await searchProducts({
      query: intent.searchQuery,
      limit: SEARCH_LIMIT,
      filters: {
        conditions: ['new'],
        availability: ['InStock', 'OutOfStock'],
        ...(intent.budget.amount != null && intent.budget.currency === 'USD'
          ? { price: { max_price: intent.budget.amount } }
          : {}),
      },
      config: { currency: intent.budget.currency, mode: 'default' },
    });
  } catch (err) {
    await addMessage(
      sessionId,
      'agent',
      'error',
      'Product search failed. The catalog may be unavailable — please try again in a moment.',
      'failed',
    );
    await setStatus(sessionId, 'INTENT_CONFIRMED'); // stable, retryable state
    throw err;
  }

  const normalized = searchResult.products.map(normalizeProduct);
  if (normalized.length === 0) {
    await setStatus(sessionId, 'PRODUCT_EVALUATION');
    await addMessage(sessionId, 'agent', 'text', 'The catalog returned no products for that search. Try broadening the request.');
    await setStatus(sessionId, 'RECOMMENDATION_READY');
    return { needsClarification: false };
  }

  // Persist products (credit-conserving cache: reuse on session resume).
  const existing = await prisma.sessionProduct.findMany({
    where: { sessionId },
    select: { c3ProductId: true },
  });
  const knownIds = new Set(existing.map((e) => e.c3ProductId));
  for (const p of normalized) {
    if (knownIds.has(p.id)) continue;
    await prisma.sessionProduct.create({
      data: {
        sessionId,
        c3ProductId: p.id,
        title: p.title,
        brand: p.brand,
        imageUrl: p.imageUrl,
        productUrl: p.productUrl,
        merchant: p.merchant,
        price: p.price,
        currency: p.currency,
        rawJson: JSON.stringify(p),
      },
    });
  }

  const retailers = new Set(normalized.map((p) => p.merchant).filter(Boolean));
  await activity(
    sessionId,
    `Found ${normalized.length} products across ${retailers.size} retailers. Evaluating…`,
  );

  // ── 4. Evaluation (deterministic gate + AI-assisted verification) ─────────
  await setStatus(sessionId, 'PRODUCT_EVALUATION');

  let { evaluations } = evaluateProducts(intent, normalized);

  // AI-assisted verification for requirements the matcher couldn't establish —
  // only for products that are otherwise close to qualifying, to bound latency.
  const unresolved = new Map<string, Set<string>>();
  for (const e of evaluations) {
    if (!e.eligible) {
      const unverified = e.ineligibleBecause.filter((f) => f.outcome === 'not_established');
      if (unverified.length === e.ineligibleBecause.length && unverified.length > 0) {
        unresolved.set(
          e.productId,
          new Set(unverified.map((u) => u.requirement)),
        );
      }
    }
  }

  if (unresolved.size > 0 && unresolved.size <= 12) {
    try {
      const inputs = toReasoningInputs(normalized, evaluations);
      const candidates = inputs.filter((p) => unresolved.has(p.id));
      const requirements = [...new Set([...unresolved.values()].flatMap((s) => [...s]))];
      const verdicts = await verifyRequirements(intent, candidates, requirements);
      if (verdicts.length > 0) {
        ({ evaluations } = evaluateProducts(
          intent,
          normalized,
          verdicts.map((v) => ({
            productId: v.productId,
            requirement: v.requirement,
            outcome: v.outcome,
            evidence: v.evidence,
          })),
        ));
      }
    } catch (err) {
      // Verification is an enhancement; deterministic results stand on failure.
      console.error('[agent] AI requirement verification failed; using deterministic results', err);
    }
  }

  // Persist evaluations.
  for (const e of evaluations) {
    const sp = await prisma.sessionProduct.findFirst({
      where: { sessionId, c3ProductId: e.productId },
      select: { id: true },
    });
    if (sp) {
      await prisma.sessionProduct.update({
        where: { id: sp.id },
        data: { evaluationJson: JSON.stringify(e), isEligible: e.eligible },
      });
    }
  }

  const eligibleEvals = evaluations.filter((e) => e.eligible);
  await activity(
    sessionId,
    eligibleEvals.length > 0
      ? `${eligibleEvals.length} of ${evaluations.length} products satisfy all mandatory requirements.`
      : `No product satisfied every mandatory requirement (${evaluations.length} evaluated).`,
  );

  // ── 5. Shortlist assessments + recommendation ─────────────────────────────
  await setStatus(sessionId, 'PRODUCT_COMPARISON');
  const inputsById = new Map(toReasoningInputs(normalized, evaluations).map((p) => [p.id, p]));

  const shortlist = pickShortlist(evaluations);
  let assessments: ProductAssessment[] = [];
  if (shortlist.length > 0) {
    try {
      assessments = await assessProducts(
        intent,
        shortlist.map((id) => inputsById.get(id)!).filter(Boolean),
      );
      await activity(sessionId, 'Prepared grounded assessments for the strongest candidates.');
    } catch (err) {
      console.error('[agent] assessment generation failed', err);
      await addMessage(
        sessionId,
        'agent',
        'error',
        'Some AI explanations were unavailable; scores and eligibility below are deterministic.',
        'failed',
      );
    }
  }

  const assessmentByProduct = new Map(assessments.map((a) => [a.id, a]));
  for (const a of assessments) {
    const sp = await prisma.sessionProduct.findFirst({
      where: { sessionId, c3ProductId: a.id },
      select: { id: true },
    });
    if (sp) {
      const current = await prisma.sessionProduct.findUniqueOrThrow({
        where: { id: sp.id },
        select: { evaluationJson: true },
      });
      const evaluation = current.evaluationJson ? JSON.parse(current.evaluationJson) : null;
      if (evaluation) {
        await prisma.sessionProduct.update({
          where: { id: sp.id },
          data: { evaluationJson: JSON.stringify({ ...evaluation, assessment: a }) },
        });
      }
    }
  }

  let recommendation: {
    recommendedProductId: string;
    explanation: RecommendationExplanation;
    userSelected: boolean;
    generatedAt: string;
  } | null = null;

  if (eligibleEvals.length > 0) {
    const top = [...eligibleEvals].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0]!;
    const recommendedC3Id = top.productId;
    // Resolve the database row id — selections and approvals reference it.
    const recRow = await prisma.sessionProduct.findFirst({
      where: { sessionId, c3ProductId: recommendedC3Id },
      select: { id: true },
    });
    if (!recRow) {
      throw new Error(`Recommended product ${recommendedC3Id} missing from session records`);
    }
    const recommendedDbId = recRow.id;
    try {
      const explanation = await explainRecommendation(
        intent,
        { product: inputsById.get(recommendedC3Id)!, assessment: assessmentByProduct.get(recommendedC3Id) ?? null },
        eligibleEvals
          .filter((e) => e.productId !== recommendedC3Id)
          .slice(0, 3)
          .map((e) => ({
            product: inputsById.get(e.productId)!,
            assessment: assessmentByProduct.get(e.productId) ?? null,
          })),
      );
      recommendation = {
        recommendedProductId: recommendedDbId,
        explanation,
        userSelected: false,
        generatedAt: new Date().toISOString(),
      };
      await addMessage(
        sessionId,
        'agent',
        'text',
        `Recommendation: ${explanation.headline}`,
      );
    } catch (err) {
      // Explanation unavailable — keep the deterministic pick with a plain note.
      console.error('[agent] recommendation explanation failed', err);
      recommendation = {
        recommendedProductId: recommendedDbId,
        explanation: {
          headline: 'Best MatchScore among qualifying products',
          reasoning:
            'This product satisfies all mandatory requirements, fits the budget and earned the highest deterministic MatchScore. The AI explanation service was unavailable when preparing this summary.',
          caveats: [],
          alternativeNotes: [],
        },
        userSelected: false,
        generatedAt: new Date().toISOString(),
      };
      await addMessage(sessionId, 'agent', 'text', `Recommendation: ${recommendation.explanation.headline}`);
    }
  } else if (normalized.length > 0) {
    await addMessage(
      sessionId,
      'agent',
      'text',
      'No product fully satisfies your mandatory requirements within budget. The closest alternatives are listed below with the exact requirements they miss — you can still inspect them, but AutoCart does not recommend completing a purchase.',
    );
  }

  await prisma.shoppingSession.update({
    where: { id: sessionId },
    data: {
      status: 'RECOMMENDATION_READY',
      recommendationJson: recommendation ? JSON.stringify(recommendation) : null,
      recommendationProductId: recommendation?.recommendedProductId ?? null,
    },
  });

  return { needsClarification: false };
}

function toReasoningInputs(
  products: NormalizedProduct[],
  evaluations: ProductEvaluation[],
): ProductReasoningInput[] {
  const evalById = new Map(evaluations.map((e) => [e.productId, e]));
  return products.map((p) => {
    const e = evalById.get(p.id);
    const scoreBreakdown: Record<string, number> = e?.breakdown
      ? {
          useCase: e.breakdown.useCaseRelevance,
          spec: e.breakdown.specificationMatch,
          budget: e.breakdown.budgetValue,
          prefs: e.breakdown.preferenceMatch,
        }
      : {};
    return {
      id: p.id,
      title: p.title,
      brand: p.brand,
      category: p.category,
      price: p.price,
      currency: p.currency,
      availability: p.availability,
      description: p.description,
      keyFeatures: p.keyFeatures,
      materials: p.materials,
      structuredAttributes: p.structuredAttributes,
      rating: p.rating,
      deterministic: {
        eligible: e?.eligible ?? false,
        score: e?.score ?? 0,
        failedRequirements: e?.ineligibleBecause.map((f) => f.requirement) ?? [],
        scoreBreakdown,
      },
    };
  });
}

/** Top eligible by score; when none qualify, the "closest" candidates for transparency. */
function pickShortlist(evaluations: ProductEvaluation[]): string[] {
  const eligible = evaluations.filter((e) => e.eligible);
  if (eligible.length > 0) {
    return [...eligible]
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, SHORTLIST_SIZE)
      .map((e) => e.productId);
  }
  return [...evaluations]
    .sort((a, b) => {
      const satisfiedA = a.requirementOutcomes.filter((o) => o.outcome === 'satisfied').length;
      const satisfiedB = b.requirementOutcomes.filter((o) => o.outcome === 'satisfied').length;
      return satisfiedB - satisfiedA;
    })
    .slice(0, 3)
    .map((e) => e.productId);
}

// ── Public API ───────────────────────────────────────────────────────────────

export async function startSession(rawRequest: string): Promise<SessionDto> {
  const session = await prisma.shoppingSession.create({
    data: {
      status: 'REQUEST_RECEIVED',
      rawRequest,
    },
  });
  await addMessage(session.id, 'user', 'text', rawRequest);
  await runPipeline(session.id, rawRequest);
  return loadSessionDto(session.id);
}

export async function respondToSession(sessionId: string, message: string): Promise<SessionDto> {
  const session = await prisma.shoppingSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { status: true, rawRequest: true, intentJson: true },
  });
  if (session.status !== 'NEEDS_CLARIFICATION') {
    throw new AppError('This session is not waiting for clarification.', 409, 'INVALID_SESSION_STATE');
  }
  await addMessage(sessionId, 'user', 'text', message);

  const priorIntent = session.intentJson ? JSON.parse(session.intentJson) : null;
  const merged =
    `${session.rawRequest}\n\n` +
    (priorIntent?.clarificationQuestion
      ? `Clarification question: ${priorIntent.clarificationQuestion}\n`
      : '') +
    `User's answer: ${message}`;

  await runPipeline(sessionId, merged);
  return loadSessionDto(sessionId);
}

export async function getSession(sessionId: string): Promise<SessionDto> {
  return loadSessionDto(sessionId);
}

/** User accepts the recommended (or another eligible) product → approval screen. */
export async function approveProduct(sessionId: string, productId: string): Promise<SessionDto> {
  const session = await prisma.shoppingSession.findUniqueOrThrow({
    where: { id: sessionId },
    include: { products: true },
  });
  if (session.status !== 'RECOMMENDATION_READY' && session.status !== 'AWAITING_USER_APPROVAL') {
    throw new AppError(
      'This session is not ready for purchase approval.',
      409,
      'INVALID_SESSION_STATE',
    );
  }

  const product = session.products.find((p) => p.id === productId);
  if (!product) {
    throw new AppError('Selected product is not part of this session.', 404, 'PRODUCT_NOT_FOUND');
  }

  // Deterministic re-validation (spec §13) — the LLM cannot influence this.
  const evaluation = product.evaluationJson
    ? (JSON.parse(product.evaluationJson) as ProductEvaluation)
    : null;
  if (!evaluation?.eligible) {
    throw new AppError(
      'That product does not satisfy the mandatory requirements — it cannot be approved.',
      422,
      'PRODUCT_INELIGIBLE',
      evaluation?.ineligibleBecause ?? [],
    );
  }
  const intent = session.intentJson ? (JSON.parse(session.intentJson) as ShoppingIntent) : null;
  if (intent?.budget.amount != null && product.price != null && product.price > intent.budget.amount) {
    throw new AppError(
      `The price (${product.price} ${product.currency}) exceeds your ${intent.budget.amount} ${intent.budget.currency} budget.`,
      422,
      'BUDGET_EXCEEDED',
    );
  }

  if (product.price == null || product.currency == null) {
    throw new AppError(
      'The price could not be verified for this product, so it cannot be approved.',
      422,
      'PRICE_UNVERIFIABLE',
    );
  }

  assertTransition(session.status as SessionState, 'AWAITING_USER_APPROVAL');
  await prisma.$transaction([
    prisma.approval.upsert({
      where: { sessionId },
      create: {
        sessionId,
        productId,
        decision: 'APPROVED',
        priceAtApproval: product.price,
        currency: product.currency,
        decidedAt: new Date(),
      },
      update: {
        productId,
        decision: 'APPROVED',
        priceAtApproval: product.price,
        currency: product.currency,
        decidedAt: new Date(),
      },
    }),
    prisma.shoppingSession.update({ where: { id: sessionId }, data: { status: 'AWAITING_USER_APPROVAL' } }),
  ]);

  // Track user overrides of the agent's recommendation.
  const rec = session.recommendationJson ? JSON.parse(session.recommendationJson) : null;
  if (rec && rec.recommendedProductId !== productId) {
    await prisma.shoppingSession.update({
      where: { id: sessionId },
      data: {
        recommendationJson: JSON.stringify({ ...rec, recommendedProductId: productId, userSelected: true }),
        recommendationProductId: productId,
      },
    });
  }

  await addMessage(sessionId, 'system', 'activity', 'Purchase review opened — awaiting your authorization.', 'done');
  return loadSessionDto(sessionId);
}

export async function rejectSession(sessionId: string): Promise<SessionDto> {
  const session = await prisma.shoppingSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { status: true },
  });
  if (session.status !== 'RECOMMENDATION_READY' && session.status !== 'AWAITING_USER_APPROVAL') {
    throw new AppError('This session cannot be rejected in its current state.', 409, 'INVALID_SESSION_STATE');
  }
  assertTransition(session.status as SessionState, 'REJECTED');
  await prisma.$transaction([
    prisma.approval.upsert({
      where: { sessionId },
      create: { sessionId, productId: 'n/a', decision: 'REJECTED', priceAtApproval: 0, currency: 'USD', decidedAt: new Date() },
      update: { decision: 'REJECTED', decidedAt: new Date() },
    }),
    prisma.shoppingSession.update({ where: { id: sessionId }, data: { status: 'REJECTED' } }),
  ]);
  await addMessage(sessionId, 'user', 'text', 'Purchase rejected.');
  return loadSessionDto(sessionId);
}

export async function cancelSession(sessionId: string): Promise<SessionDto> {
  const session = await prisma.shoppingSession.findUniqueOrThrow({
    where: { id: sessionId },
    select: { status: true },
  });
  const state = session.status as SessionState;
  if (state === 'PAYMENT_CONFIRMED' || state === 'CANCELLED' || state === 'REJECTED') {
    throw new AppError('This session is already closed.', 409, 'INVALID_SESSION_STATE');
  }
  assertTransition(state, 'CANCELLED');
  await prisma.shoppingSession.update({ where: { id: sessionId }, data: { status: 'CANCELLED' } });
  await addMessage(sessionId, 'user', 'text', 'Shopping task cancelled.');
  return loadSessionDto(sessionId);
}

export async function listSessions(limit = 20): Promise<SessionDto[]> {
  const sessions = await prisma.shoppingSession.findMany({
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: includeAll(),
  });
  return sessions.map(sessionToDto);
}

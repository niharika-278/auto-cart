/**
 * Agent state machine (spec §12). Transitions are controlled ONLY by backend
 * logic in the shopping agent — never by the AI layer or the frontend.
 */

export const SESSION_STATES = [
  'REQUEST_RECEIVED',
  'INTENT_PARSING',
  'NEEDS_CLARIFICATION',
  'INTENT_CONFIRMED',
  'PRODUCT_DISCOVERY',
  'PRODUCT_EVALUATION',
  'PRODUCT_COMPARISON',
  'RECOMMENDATION_READY',
  'AWAITING_USER_APPROVAL',
  'PAYMENT_INITIATED',
  'PAYMENT_PROCESSING',
  'PAYMENT_CONFIRMED',
  'PAYMENT_FAILED',
  'CANCELLED',
  'REJECTED',
] as const;

export type SessionState = (typeof SESSION_STATES)[number];

const TRANSITIONS: Record<SessionState, readonly SessionState[]> = {
  REQUEST_RECEIVED: ['INTENT_PARSING', 'CANCELLED'],
  INTENT_PARSING: ['NEEDS_CLARIFICATION', 'INTENT_CONFIRMED'],
  NEEDS_CLARIFICATION: ['INTENT_PARSING', 'CANCELLED'],
  INTENT_CONFIRMED: ['PRODUCT_DISCOVERY', 'CANCELLED'],
  PRODUCT_DISCOVERY: ['PRODUCT_EVALUATION', 'INTENT_CONFIRMED'], // back on discovery failure
  PRODUCT_EVALUATION: ['PRODUCT_COMPARISON', 'RECOMMENDATION_READY'],
  PRODUCT_COMPARISON: ['RECOMMENDATION_READY'],
  RECOMMENDATION_READY: ['AWAITING_USER_APPROVAL', 'REJECTED', 'CANCELLED'],
  AWAITING_USER_APPROVAL: ['PAYMENT_INITIATED', 'RECOMMENDATION_READY', 'REJECTED', 'CANCELLED'],
  // ^ RECOMMENDATION_READY allows returning the session for fresh approval
  // when the source price changed between approval and order creation.
  PAYMENT_INITIATED: ['PAYMENT_PROCESSING', 'PAYMENT_FAILED', 'CANCELLED'],
  PAYMENT_PROCESSING: ['PAYMENT_CONFIRMED', 'PAYMENT_FAILED', 'CANCELLED'],
  PAYMENT_FAILED: ['AWAITING_USER_APPROVAL', 'CANCELLED'],
  PAYMENT_CONFIRMED: [],
  CANCELLED: [],
  REJECTED: [],
};

export function canTransition(from: SessionState, to: SessionState): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Throws unless the transition is legal. */
export function assertTransition(from: SessionState, to: SessionState): void {
  if (!canTransition(from, to)) {
    throw new Error(`Illegal agent state transition: ${from} → ${to}`);
  }
}

export function isTerminal(state: SessionState): boolean {
  return TRANSITIONS[state].length === 0;
}

import { apiInterval, cooldown, LIMITS, USUAL, withinReach } from './limits.ts';

/** There is one permit for the whole browser, so API requests never overlap. */
export interface PermitState {
  holder: { ticket: string; request: string; expiresAt: number } | null;
  nextAt: number;
  cooling: boolean;
  /** Counted when a permit is given, so a crash cannot hide an attempt. */
  attempts: Record<string, number>;
}

export type PermitAnswer =
  | { kind: 'granted'; ticket: string }
  | { kind: 'wait'; until: number }
  | { kind: 'exhausted' };

/**
 * missing: the server says it does not exist. login: the user must sign in.
 * abandoned: the page went away and aborted the request itself.
 */
export type ApiOutcome = 'ok' | 'missing' | 'login' | 'failed' | 'abandoned';

export type Verdict = 'finished' | 'retry' | 'giveUp';

export const FRESH_PERMIT: PermitState = {
  holder: null,
  nextAt: 0,
  cooling: false,
  attempts: {},
};

const BUSY_RECHECK_MS = 1_000;

export function requestPermit(
  before: PermitState,
  request: string,
  ticket: string,
  now: number,
): { state: PermitState; answer: PermitAnswer } {
  const state = settleExpired({ ...before, nextAt: withinReach(before.nextAt, now) }, now);

  if (state.holder) return { state, answer: { kind: 'wait', until: now + BUSY_RECHECK_MS } };
  const attempts = state.attempts[request] ?? 0;
  if (attempts >= LIMITS.attempts) return { state, answer: { kind: 'exhausted' } };
  if (state.nextAt > now) return { state, answer: { kind: 'wait', until: state.nextAt } };

  return {
    state: {
      ...state,
      cooling: false,
      holder: { ticket, request, expiresAt: now + LIMITS.permitLifeMs },
      attempts: { ...state.attempts, [request]: attempts + 1 },
    },
    answer: { kind: 'granted', ticket },
  };
}

export function settlePermit(
  before: PermitState,
  ticket: string,
  outcome: ApiOutcome,
  now: number,
  random: number,
  intervalMs: number = USUAL.apiIntervalMs,
): { state: PermitState; verdict: Verdict } {
  const bad = outcome === 'failed' || outcome === 'login';
  const nextAt = Math.max(
    before.nextAt,
    now + (bad ? cooldown(random) : apiInterval(intervalMs, random)),
  );

  if (before.holder?.ticket !== ticket) {
    // Too late: the permit already passed on. A failure still slows everyone down.
    const state = bad ? { ...before, nextAt, cooling: true } : before;
    return { state, verdict: outcome === 'failed' ? 'retry' : 'finished' };
  }

  const { request } = before.holder;
  const state: PermitState = { ...before, holder: null, nextAt, cooling: bad };
  if (outcome === 'ok' || outcome === 'missing') {
    // Answered, so its count is no longer needed. Long jobs make many requests.
    const { [request]: _, ...attempts } = before.attempts;
    return { state: { ...state, attempts }, verdict: 'finished' };
  }
  if (outcome !== 'failed') return { state, verdict: 'finished' };
  const used = before.attempts[request] ?? LIMITS.attempts;
  return { state, verdict: used >= LIMITS.attempts ? 'giveUp' : 'retry' };
}

/** Drops the attempt counts of requests nobody will repeat. */
export function forgetRequests(state: PermitState, prefix: string): PermitState {
  const kept = Object.entries(state.attempts).filter(([request]) => !request.startsWith(prefix));
  return { ...state, attempts: Object.fromEntries(kept) };
}

/**
 * Nobody reported how the request ended, so it counts as failed at the latest
 * moment it could have: when its timeout ran out.
 */
function settleExpired(state: PermitState, now: number): PermitState {
  const { holder } = state;
  if (!holder) return state;
  const expiresAt = Math.min(holder.expiresAt, now + LIMITS.permitLifeMs);
  if (expiresAt > now) return { ...state, holder: { ...holder, expiresAt } };
  const latestFailure = expiresAt - LIMITS.permitLifeMs + LIMITS.apiTimeoutMs;
  const nextAt = Math.max(state.nextAt, latestFailure + LIMITS.cooldownMs);
  return { ...state, holder: null, nextAt, cooling: true };
}

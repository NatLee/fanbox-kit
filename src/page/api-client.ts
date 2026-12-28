import { LIMITS } from '../core/pacing/limits.ts';
import type { ApiOutcome } from '../core/pacing/permit.ts';
import { describeError, type AskParty } from '../shared/messages.ts';

const API = 'https://api.fanbox.cc/';

export interface RawAnswer {
  outcome: ApiOutcome;
  /** The parsed JSON when the outcome is ok. */
  json: unknown;
  detail: string;
}

export type ApiResult =
  | { kind: 'ok'; json: unknown }
  | { kind: 'missing' | 'login' | 'gaveUp'; detail: string }
  | { kind: 'stopped' };

export interface Line {
  askWorker: AskParty<'worker'>;
  /** Sends one request, right now. */
  send: (request: string, ticket: string) => Promise<RawAnswer>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

/** Long waits are split, which also shows the worker that this page is alive. */
const LONGEST_NAP_MS = 20_000;
const SHORTEST_NAP_MS = 250;

/**
 * Makes one API request, including its retries. Every attempt needs a permit
 * from the worker, which is what keeps all tabs together within the limits.
 */
export async function callApi(line: Line, jobId: number, request: string): Promise<ApiResult> {
  let detail = '';
  for (;;) {
    const permit = await line.askWorker('permit.request', { jobId, request });
    switch (permit.kind) {
      case 'stopped':
        return { kind: 'stopped' };
      case 'exhausted':
        return { kind: 'gaveUp', detail };
      case 'wait': {
        const nap = permit.until - line.now();
        await line.sleep(Math.min(Math.max(nap, SHORTEST_NAP_MS), LONGEST_NAP_MS));
        continue;
      }
    }

    const { ticket } = permit;
    const answer = await line.send(request, ticket);
    detail = answer.detail;
    const { outcome } = answer;
    const verdict = await line.askWorker('permit.settle', { ticket, outcome });
    if (outcome === 'ok') return { kind: 'ok', json: answer.json };
    if (outcome === 'missing' || outcome === 'login') return { kind: outcome, detail };
    if (verdict === 'giveUp') return { kind: 'gaveUp', detail };
    // Otherwise it failed, or the page was left and came back from the cache.
  }
}

let leaving = new AbortController();
let ticketInUse: string | null = null;

export async function sendToFanbox(request: string, ticket: string): Promise<RawAnswer> {
  const signal = AbortSignal.any([leaving.signal, AbortSignal.timeout(LIMITS.apiTimeoutMs)]);
  ticketInUse = ticket;
  try {
    const response = await fetch(API + request, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal,
    });
    const outcome = readApiStatus(response.status);
    const json: unknown = outcome === 'ok' ? await response.json() : null;
    return { outcome, json, detail: `HTTP ${response.status}` };
  } catch (error) {
    // Being rate limited can also end up here instead of giving a status.
    const outcome = leaving.signal.aborted ? 'abandoned' : 'failed';
    return { outcome, json: null, detail: describeError(error) };
  } finally {
    ticketInUse = null;
  }
}

/**
 * Ends the running request when the user leaves and returns its permit at once.
 * If that message gets lost, the permit expires and everyone waits longer.
 */
export function watchForLeaving(askWorker: AskParty<'worker'>): void {
  addEventListener('pagehide', () => {
    const ticket = ticketInUse;
    leaving.abort();
    if (ticket === null) return;
    askWorker('permit.settle', { ticket, outcome: 'abandoned' }).catch(() => {});
  });
  // The page can come back from the browser's cache.
  addEventListener('pageshow', () => {
    if (leaving.signal.aborted) leaving = new AbortController();
  });
}

export function readApiStatus(status: number): ApiOutcome {
  if (status >= 200 && status < 300) return 'ok';
  if (status === 404 || status === 410) return 'missing';
  if (status === 401) return 'login';
  return 'failed';
}

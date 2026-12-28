import { isActive, type Task, type Trouble } from '../plan/task.ts';
import { cooldown, interval, LIMITS, withinReach } from './limits.ts';

/** Shared by all downloads, whichever way the files are saved. */
export interface Pace {
  nextAt: number;
  /** Failures since the last success. */
  streak: number;
  cooling: boolean;
}

export const FRESH_PACE: Pace = { nextAt: 0, streak: 0, cooling: false };

export type Choice =
  | { kind: 'start'; task: Task; pace: Pace }
  | { kind: 'wait'; until: number }
  | { kind: 'full' }
  | { kind: 'idle' };

/**
 * missing: the address does not exist. refused: trying again cannot help.
 * lost: whoever was saving the file vanished without a report.
 */
export type SaveOutcome =
  | { kind: 'saved'; bytes: number; confirmed: boolean }
  | { kind: 'missing'; detail: string }
  | { kind: 'refused'; trouble: Trouble }
  | { kind: 'failed'; trouble: Trouble }
  | { kind: 'canceled' }
  | { kind: 'lost' };

/** Expects at least all active tasks and the best waiting candidates. */
export function chooseNext(
  tasks: Task[],
  before: Pace,
  claim: string,
  now: number,
  random: number,
): Choice {
  if (tasks.filter(isActive).length >= LIMITS.parallelDownloads) return { kind: 'full' };

  const candidates = tasks
    .filter((task) => task.state === 'waiting' || task.state === 'retrying')
    .map((task) => ({ task, readyAt: withinReach(task.retryAt, now) }))
    .sort((a, b) => Math.max(a.readyAt, now) - Math.max(b.readyAt, now) || a.task.id - b.task.id);
  const best = candidates[0];
  if (!best) return { kind: 'idle' };

  // A text comes from ourselves, so no server has to be spared.
  const local = best.task.kind === 'text';
  const readyAt = Math.max(best.readyAt, local ? 0 : withinReach(before.nextAt, now));
  if (readyAt > now) return { kind: 'wait', until: readyAt };

  const nextAt = now + interval(LIMITS.downloadIntervalMs, random);
  return {
    kind: 'start',
    pace: local ? before : { ...before, nextAt, cooling: false },
    task: {
      ...best.task,
      state: 'starting',
      attempts: best.task.attempts + 1,
      claim,
      claimedAt: now,
      heartbeatAt: now,
      downloadId: null,
      blobUrl: null,
      onHold: false,
      received: 0,
      counted: 0,
    },
  };
}

export function settleTask(
  task: Task,
  pace: Pace,
  outcome: SaveOutcome,
  now: number,
  random: number,
): { task: Task; pace: Pace } {
  const after = decide(task, pace, outcome, now, random);
  // How a text fares says nothing about the server.
  return task.kind === 'text' ? { ...after, pace } : after;
}

function decide(
  task: Task,
  pace: Pace,
  outcome: SaveOutcome,
  now: number,
  random: number,
): { task: Task; pace: Pace } {
  const released: Task = { ...task, claim: null, stopping: false };
  // Nothing is tried again after the user said stop.
  if (task.stopping && outcome.kind !== 'saved') {
    return { task: { ...released, state: 'canceled' }, pace };
  }
  const failed = (trouble: Trouble): Task => ({
    ...released,
    state: 'failed',
    trouble,
    // Even a manual retry has to respect the cooldown.
    retryAt: now + cooldown(random),
  });

  switch (outcome.kind) {
    case 'saved':
      return {
        task: {
          ...released,
          state: outcome.confirmed ? 'done' : 'handed',
          received: outcome.bytes,
          total: outcome.bytes,
          trouble: null,
        },
        pace: { ...pace, streak: 0 },
      };

    case 'canceled':
      return { task: { ...released, state: 'canceled' }, pace };

    case 'refused':
      return { task: failed(outcome.trouble), pace };

    case 'missing':
      if (task.urlAt + 1 < task.urls.length) {
        const next = { state: 'waiting', urlAt: task.urlAt + 1, attempts: 0, retryAt: 0 } as const;
        return { task: { ...released, ...next }, pace };
      }
      return { task: failed({ code: 'missing', detail: outcome.detail }), pace };

    case 'lost':
      if (task.attempts >= LIMITS.attempts) {
        return { task: failed({ code: 'lost', detail: '' }), pace };
      }
      return { task: { ...released, state: 'waiting', retryAt: 0 }, pace };

    case 'failed': {
      const streak = pace.streak + 1;
      const after: Task =
        task.attempts >= LIMITS.attempts
          ? failed(outcome.trouble)
          : {
              ...released,
              state: 'retrying',
              trouble: outcome.trouble,
              retryAt: now + cooldown(random),
            };
      // Two in a row suggest that the server is refusing us, not one file.
      const calm: Pace =
        streak >= 2
          ? { streak, cooling: true, nextAt: Math.max(pace.nextAt, now + cooldown(random)) }
          : { ...pace, streak };
      return { task: after, pace: calm };
    }
  }
}

/**
 * A new round for a task that has ended, asked for by the user. It is saved
 * even if it was saved before. After a failure the cooldown still holds.
 */
export function renewTask(task: Task): Task {
  const after = task.state === 'failed' ? 'retrying' : 'waiting';
  const retryAt = task.state === 'failed' ? task.retryAt : 0;
  return { ...task, state: after, retryAt, attempts: 0, urlAt: 0, received: 0, again: true };
}

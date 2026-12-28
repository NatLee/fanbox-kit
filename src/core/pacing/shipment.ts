import { isActive, isLocal, type Task, type Trouble } from '../plan/task.ts';
import { cooldown, downloadInterval, LIMITS, USUAL, withinReach } from './limits.ts';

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
 * lost: whoever was saving the file vanished without a report. tooLarge: it does
 * not fit into an archive. incomplete: files of an archive have disappeared.
 */
export type SaveOutcome =
  | { kind: 'saved'; bytes: number; confirmed: boolean }
  | { kind: 'packed'; bytes: number; crc: number }
  | { kind: 'tooLarge' }
  | { kind: 'incomplete'; missing: number[] }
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
  intervalMs: number = USUAL.downloadIntervalMs,
): Choice {
  if (tasks.filter(isActive).length >= LIMITS.parallelDownloads) return { kind: 'full' };

  const candidates = tasks
    .filter((task) => task.state === 'waiting' || task.state === 'retrying')
    .map((task) => ({ task, readyAt: withinReach(task.retryAt, now) }))
    .sort((a, b) => Math.max(a.readyAt, now) - Math.max(b.readyAt, now) || a.task.id - b.task.id);
  const best = candidates[0];
  if (!best) return { kind: 'idle' };

  // What comes from ourselves needs no server that has to be spared.
  const local = isLocal(best.task);
  const readyAt = Math.max(best.readyAt, local ? 0 : withinReach(before.nextAt, now));
  if (readyAt > now) return { kind: 'wait', until: readyAt };

  const nextAt = now + downloadInterval(intervalMs, random);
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
  // How our own files fare says nothing about the server.
  return isLocal(task) ? { ...after, pace } : after;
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
  if (task.stopping && outcome.kind !== 'saved' && outcome.kind !== 'packed') {
    return { task: { ...released, state: 'canceled' }, pace };
  }
  const packing = task.mode === 'pack';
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

    case 'packed': {
      const { bytes, crc } = outcome;
      const facts = { state: 'packed', crc, size: bytes, received: bytes, total: bytes } as const;
      return { task: { ...released, ...facts, trouble: null }, pace: { ...pace, streak: 0 } };
    }

    case 'tooLarge':
      // The server did answer, so this is not one of the failed attempts.
      return {
        task: { ...released, state: 'waiting', mode: 'direct', attempts: 0, retryAt: 0 },
        pace: { ...pace, streak: 0 },
      };

    case 'incomplete':
      // What is left can be saved at once.
      return { task: { ...released, state: 'waiting', attempts: 0, retryAt: 0 }, pace };

    case 'canceled':
      return { task: { ...released, state: 'canceled' }, pace };

    case 'refused': {
      if (!packing) return { task: failed(outcome.trouble), pace };
      // Saving it by itself needs neither our storage nor our own login.
      const local = outcome.trouble.code === 'disk';
      const after: Task = {
        ...released,
        mode: 'direct',
        state: local ? 'waiting' : 'retrying',
        attempts: local ? 0 : task.attempts,
        retryAt: local ? 0 : now + cooldown(random),
        trouble: outcome.trouble,
      };
      return { task: after, pace };
    }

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
              // The last attempt goes the other way.
              mode: task.attempts >= LIMITS.attempts - 1 ? 'direct' : task.mode,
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
  const fresh = { attempts: 0, urlAt: 0, received: 0, again: true };
  // An archive keeps its files, a file looks for a new archive.
  const packId = task.kind === 'archive' ? task.packId : null;
  return { ...task, ...fresh, state: after, retryAt, packId };
}

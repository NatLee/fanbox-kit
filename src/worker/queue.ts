import { MOST_BYTES } from '../core/archive/zip.ts';
import { downloadInterval, LIMITS, withinReach } from '../core/pacing/limits.ts';
import { allowsFile, FRESH_QUOTA, quotaOn, type Quota } from '../core/pacing/quota.ts';
import {
  chooseNext,
  FRESH_PACE,
  settleTask,
  type Pace,
  type SaveOutcome,
} from '../core/pacing/shipment.ts';
import {
  ACTIVE_STATES,
  isActive,
  isLocal,
  OPEN_STATES,
  type Mode,
  type Task,
  type TextContent,
} from '../core/plan/task.ts';
import type { Hold } from '../shared/jobs.ts';
import type { ClaimAnswer } from '../shared/messages.ts';
import type { SavingRules } from '../shared/settings.ts';
import { rememberSaved, wasSaved } from './history.ts';
import { recordCreator, TRANSFER_RATE } from './creators.ts';
import { completeArchive, placeInPack, refetchMissing, sealIfComplete } from './packs.ts';
import { transact, type Tables } from './store/database.ts';
import { surroundings } from './surroundings.ts';

/** Names of single values in the database. */
export const PACE = 'pace';
export const QUOTA = 'quota';
export const HOLD = 'hold';
/** The hold the user was notified about. */
export const HOLD_TOLD = 'hold-told';

type Claim =
  | { kind: 'start'; task: Task; claim: string; packLimit: number }
  | Exclude<ClaimAnswer, { kind: 'start' }>;

/** Everything that settling a task can change. */
const STORES = ['jobs', 'tasks', 'packs', 'history', 'meta'] as const;

/** Defer a duplicate until the direct transfer settles. Packed files belong to their own ZIP. */
async function candidates(
  tables: Tables, lanes: readonly Mode[], active: Task[], rules: SavingRules,
) {
  const inFlight = new Set(active.filter((task) => task.mode === 'direct').map((task) => task.assetKey));
  const waiting: Task[] = [];
  let deferred = false;
  async function include(task: Task): Promise<boolean> {
    if (task.mode === 'direct' && !task.again && inFlight.has(task.assetKey) &&
        (rules.skipSaved || (await tables.get('jobs', task.jobId))?.incremental)) {
      deferred = true;
      return false;
    }
    waiting.push(task);
    return true;
  }
  for (const lane of lanes) {
    for (const retry of await tables.tasksByMode(lane, 'retrying')) await include(retry);
    // Normally read one row. Look past a run of duplicates without loading a large queue.
    const before = waiting.length;
    let seen = 0;
    while (waiting.length === before) {
      const limit = Math.max(1, seen * 4);
      const rows = await tables.tasksByMode(lane, 'waiting', limit);
      for (const task of rows.slice(seen)) {
        if (await include(task)) break;
      }
      if (rows.length < limit) break;
      seen = limit;
    }
  }
  return { waiting, deferred };
}

/**
 * Decides which file may be saved next. Every way of saving gets its work here,
 * so the limits hold for all of them together. `lanes` are the modes the caller
 * can deal with.
 */
export function claimTask(rules: SavingRules, lanes: readonly Mode[]): Promise<Claim> {
  return transact([...STORES], 'readwrite', async (tables) => {
    const now = surroundings.now();
    const active = await activeTasks(tables);
    const hold = await tables.single<Hold | null>(HOLD, null);
    for (;;) {
      if (hold !== null) {
        const others = [
          ...(await tables.tasksIn('retrying', 1)),
          ...(await tables.tasksIn('waiting', 1)),
        ];
        if (others.length + active.length > 0) return { kind: 'held', hold };
        // Nothing is left to hold back, so later jobs begin normally.
        await changeHold(tables, null);
        return { kind: 'idle' };
      }

      const { waiting, deferred } = await candidates(tables, lanes, active, rules);
      // As with a full queue, a completion will wake the saver to recheck history.
      if (deferred && !waiting.length) return { kind: 'full' };
      const pace = await tables.single<Pace>(PACE, FRESH_PACE);
      const claim = surroundings.token();
      const choice = chooseNext(
        [...active, ...waiting],
        pace,
        claim,
        now,
        surroundings.random(),
        rules.downloadIntervalMs,
      );
      if (choice.kind !== 'start') return choice;
      const { task } = choice;

      // Another job may have saved it since this one was planned.
      const job = await tables.get('jobs', task.jobId);
      if ((rules.skipSaved || job?.incremental) && !task.again && (await wasSaved(tables, task.assetKey))) {
        const original = waiting.find(({ id }) => id === task.id)!;
        await tables.put('tasks', { ...original, state: 'skipped' });
        if (task.mode === 'pack') await sealIfComplete(tables, task.jobId);
        continue;
      }

      if (!isLocal(task) && rules.dailyLimit !== null) {
        const quota = quotaOn(await tables.single<Quota>(QUOTA, FRESH_QUOTA), now);
        const running = active
          .filter((other) => !isLocal(other))
          .map(({ total, received, counted }) => ({ size: total, received, counted }));
        if (!allowsFile(quota, running, task.size, rules.dailyLimit)) {
          await tables.setSingle(HOLD, 'quota' satisfies Hold);
          return { kind: 'held', hold: 'quota' };
        }
      }

      // Written before anything is sent, so a crash can only make us too careful.
      await tables.put('tasks', task);
      await tables.setSingle(PACE, choice.pace);
      return { kind: 'start', task, claim, packLimit: job?.packing?.limit ?? MOST_BYTES };
    }
  });
}

/** Null continues saving. The daily limit is checked again before each file. */
export function setHold(hold: Hold | null): Promise<void> {
  return transact(['meta'], 'readwrite', (tables) => changeHold(tables, hold));
}

async function changeHold(tables: Tables, hold: Hold | null): Promise<void> {
  await tables.setSingle(HOLD, hold);
  await tables.setSingle(HOLD_TOLD, null);
}

export function readHold(): Promise<Hold | null> {
  return transact(['meta'], 'readonly', (tables) => tables.single<Hold | null>(HOLD, null));
}

/**
 * Continuing a paused transfer sends a request too, so it takes a turn like any
 * other. Returns when that is possible, or null when it is now.
 */
export function takeTurn({ downloadIntervalMs }: SavingRules): Promise<number | null> {
  return transact(['meta'], 'readwrite', async (tables) => {
    const now = surroundings.now();
    const pace = await tables.single<Pace>(PACE, FRESH_PACE);
    const nextAt = withinReach(pace.nextAt, now);
    if (nextAt > now) return nextAt;
    const after = now + downloadInterval(downloadIntervalMs, surroundings.random());
    await tables.setSingle(PACE, { ...pace, nextAt: after, cooling: false });
    return null;
  });
}

/** What a task of the kind text writes; null for every other kind. */
export function readText(task: Task): Promise<TextContent | null> {
  if (task.kind !== 'text') return Promise.resolve(null);
  return transact(['texts'], 'readonly', async (tables) => {
    const row = await tables.get('texts', task.id);
    if (!row) throw new Error('the text is missing');
    return { type: row.type, content: row.content };
  });
}

/**
 * Ignores reports about an earlier attempt or a stopped task. `received` counts
 * for the daily limit even when the file was not saved in the end.
 */
export function finishTask(
  taskId: number,
  claim: string,
  outcome: SaveOutcome,
  received = 0,
): Promise<void> {
  return transact([...STORES], 'readwrite', async (tables) => {
    const task = await tables.get('tasks', taskId);
    if (task?.claim === claim) await settle(tables, task, outcome, received);
  });
}

type Progress = Pick<Task, 'received' | 'total' | 'downloadId' | 'blobUrl' | 'onHold'>;

/** Returns false when the transfer must end: stopped, or given to someone else. */
export function recordProgress(
  taskId: number,
  claim: string,
  change: Partial<Progress>,
): Promise<boolean> {
  return transact(['tasks', 'meta'], 'readwrite', async (tables) => {
    const task = await tables.get('tasks', taskId);
    if (task?.claim !== claim) return false;
    const heartbeatAt = surroundings.now();
    const counted = await countBytes(tables, task, change.received ?? 0);
    await tables.put('tasks', { ...task, ...change, counted, heartbeatAt, state: 'moving' });
    return !task.stopping;
  });
}

export function readActiveTasks(): Promise<Task[]> {
  return transact(['tasks'], 'readonly', activeTasks);
}

export function hasOpenTasks(): Promise<boolean> {
  return transact(['tasks'], 'readonly', async (tables) => {
    for (const state of OPEN_STATES) {
      if ((await tables.tasksIn(state, 1)).length > 0) return true;
    }
    return false;
  });
}

/**
 * Takes back the work of somebody who disappeared without a word. Only for
 * lanes that report every second, which the browser's own downloads do not.
 */
export function reclaimSilentTasks(lanes: readonly Mode[]): Promise<void> {
  return transact([...STORES], 'readwrite', async (tables) => {
    const now = surroundings.now();
    for (const task of await activeTasks(tables)) {
      if (!lanes.includes(task.mode)) continue;
      const silence = Math.abs(now - task.heartbeatAt);
      if (silence > LIMITS.heartbeatLifeMs) await settle(tables, task, { kind: 'lost' }, 0);
    }
  });
}

async function activeTasks(tables: Tables): Promise<Task[]> {
  const active: Task[] = [];
  for (const state of ACTIVE_STATES) active.push(...(await tables.tasksIn(state)));
  return active;
}

async function settle(
  tables: Tables,
  task: Task,
  outcome: SaveOutcome,
  received: number,
): Promise<void> {
  if (!isActive(task)) return;
  const whole = outcome.kind === 'saved' || outcome.kind === 'packed';
  await countBytes(tables, task, whole ? outcome.bytes : received);

  if (task.kind === 'archive') {
    if (outcome.kind === 'saved') await completeArchive(tables, task, outcome);
    if (outcome.kind === 'incomplete') {
      if (!(await refetchMissing(tables, task, outcome.missing))) return;
    }
  } else if (outcome.kind === 'saved') {
    await rememberSaved(tables, task, outcome);
    if (outcome.confirmed) await recordCreator(tables, task, surroundings.now());
  }

  // Ignore tiny transfers and long interruptions when estimating throughput.
  const elapsed = surroundings.now() - task.claimedAt;
  if (whole && !isLocal(task) && !task.onHold && outcome.bytes >= 262144 &&
      elapsed >= 250 && elapsed <= 1_800_000) {
    const previous = await tables.single<number>(TRANSFER_RATE, 0);
    const rate = outcome.bytes * 1000 / elapsed;
    await tables.setSingle(TRANSFER_RATE, previous ? previous * .7 + rate * .3 : rate);
  }

  const pace = await tables.single<Pace>(PACE, FRESH_PACE);
  const after = settleTask(task, pace, outcome, surroundings.now(), surroundings.random());
  const packed = after.task.state === 'packed';
  await tables.put('tasks', packed ? await placeInPack(tables, after.task) : after.task);
  await tables.setSingle(PACE, after.pace);
  if (task.mode === 'pack') await sealIfComplete(tables, task.jobId);
}

/** Adds what is new to the quota of today and returns what is counted now. */
async function countBytes(tables: Tables, task: Task, received: number): Promise<number> {
  const fresh = received - task.counted;
  if (isLocal(task) || fresh <= 0) return task.counted;
  const quota = quotaOn(
    await tables.single<Quota>(QUOTA, FRESH_QUOTA),
    surroundings.now(),
  );
  await tables.setSingle(QUOTA, { ...quota, used: quota.used + fresh });
  return received;
}

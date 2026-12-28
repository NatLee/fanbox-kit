import { interval, LIMITS, withinReach } from '../core/pacing/limits.ts';
import { allowsFile, FRESH_QUOTA, quotaOn, type Quota } from '../core/pacing/quota.ts';
import {
  chooseNext,
  FRESH_PACE,
  settleTask,
  type Pace,
  type SaveOutcome,
} from '../core/pacing/shipment.ts';
import { ACTIVE_STATES, isActive, type Task, type TextContent } from '../core/plan/task.ts';
import type { Hold } from '../shared/jobs.ts';
import type { ClaimAnswer } from '../shared/messages.ts';
import type { SavingRules } from '../shared/settings.ts';
import { rememberSaved, wasSaved } from './history.ts';
import { transact, type Tables } from './store/database.ts';
import { surroundings } from './surroundings.ts';

/** Names of single values in the database. */
export const PACE = 'pace';
export const QUOTA = 'quota';
export const HOLD = 'hold';

type Claim =
  | { kind: 'start'; task: Task; claim: string }
  | Exclude<ClaimAnswer, { kind: 'start' }>;

/**
 * Decides which file may be saved next. Both ways of saving, the downloads API
 * and the Android tab, get their work here, so the limits hold for either.
 */
export function claimTask(rules: SavingRules): Promise<Claim> {
  return transact(['tasks', 'history', 'meta'], 'readwrite', async (tables) => {
    const now = surroundings.now();
    const active = await activeTasks(tables);
    const hold = await tables.single<Hold | null>(HOLD, null);
    for (;;) {
      const waiting = [
        ...(await tables.tasksIn('retrying')),
        ...(await tables.tasksIn('waiting', 1)),
      ];
      if (hold !== null) {
        if (waiting.length + active.length > 0) return { kind: 'held', hold };
        // Nothing is left to hold back, so later jobs begin normally.
        await tables.setSingle(HOLD, null);
        return { kind: 'idle' };
      }

      const pace = await tables.single<Pace>(PACE, FRESH_PACE);
      const claim = surroundings.token();
      const choice = chooseNext([...active, ...waiting], pace, claim, now, surroundings.random());
      if (choice.kind !== 'start') return choice;
      const { task } = choice;

      // Another job may have saved it since this one was planned.
      if (rules.skipSaved && !task.again && (await wasSaved(tables, task.assetKey))) {
        const original = waiting.find(({ id }) => id === task.id)!;
        await tables.put('tasks', { ...original, state: 'skipped' });
        continue;
      }

      if (task.kind !== 'text' && rules.dailyLimit !== null) {
        const quota = quotaOn(await tables.single<Quota>(QUOTA, FRESH_QUOTA), now);
        const running = active
          .filter(({ kind }) => kind !== 'text')
          .map(({ total, received, counted }) => ({ size: total, received, counted }));
        if (!allowsFile(quota, running, task.size, rules.dailyLimit)) {
          await tables.setSingle(HOLD, 'quota' satisfies Hold);
          return { kind: 'held', hold: 'quota' };
        }
      }

      // Written before anything is sent, so a crash can only make us too careful.
      await tables.put('tasks', task);
      await tables.setSingle(PACE, choice.pace);
      return { kind: 'start', task, claim };
    }
  });
}

/** Null continues saving. The daily limit is checked again before each file. */
export function setHold(hold: Hold | null): Promise<void> {
  return transact(['meta'], 'readwrite', (tables) => tables.setSingle(HOLD, hold));
}

export function readHold(): Promise<Hold | null> {
  return transact(['meta'], 'readonly', (tables) => tables.single<Hold | null>(HOLD, null));
}

/**
 * Continuing a paused transfer sends a request too, so it takes a turn like any
 * other. Returns when that is possible, or null when it is now.
 */
export function takeTurn(): Promise<number | null> {
  return transact(['meta'], 'readwrite', async (tables) => {
    const now = surroundings.now();
    const pace = await tables.single<Pace>(PACE, FRESH_PACE);
    const nextAt = withinReach(pace.nextAt, now);
    if (nextAt > now) return nextAt;
    const after = now + interval(LIMITS.downloadIntervalMs, surroundings.random());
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
  return transact(['tasks', 'history', 'meta'], 'readwrite', async (tables) => {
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

/** Takes back the work of a saving tab that disappeared without a word. */
export function reclaimSilentTasks(): Promise<void> {
  return transact(['tasks', 'history', 'meta'], 'readwrite', async (tables) => {
    const now = surroundings.now();
    for (const task of await activeTasks(tables)) {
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
  const saved = outcome.kind === 'saved';
  await countBytes(tables, task, saved ? outcome.bytes : received);
  if (saved) await rememberSaved(tables, task, outcome);
  const pace = await tables.single<Pace>(PACE, FRESH_PACE);
  const after = settleTask(task, pace, outcome, surroundings.now(), surroundings.random());
  await tables.put('tasks', after.task);
  await tables.setSingle(PACE, after.pace);
}

/** Adds what is new to the quota of today and returns what is counted now. */
async function countBytes(tables: Tables, task: Task, received: number): Promise<number> {
  const fresh = received - task.counted;
  if (task.kind === 'text' || fresh <= 0) return task.counted;
  const quota = quotaOn(
    await tables.single<Quota>(QUOTA, FRESH_QUOTA),
    surroundings.now(),
  );
  await tables.setSingle(QUOTA, { ...quota, used: quota.used + fresh });
  return received;
}

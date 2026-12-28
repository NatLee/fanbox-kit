import { LIMITS } from '../core/pacing/limits.ts';
import {
  chooseNext,
  FRESH_PACE,
  settleTask,
  type Pace,
  type SaveOutcome,
} from '../core/pacing/shipment.ts';
import { ACTIVE_STATES, isActive, type Task, type TextContent } from '../core/plan/task.ts';
import type { ClaimAnswer } from '../shared/messages.ts';
import { PACE } from './jobs.ts';
import { transact, type Tables } from './store/database.ts';
import { surroundings } from './surroundings.ts';

type Claim =
  | { kind: 'start'; task: Task; claim: string }
  | Exclude<ClaimAnswer, { kind: 'start' }>;

/**
 * Decides which file may be saved next. Both ways of saving, the downloads API
 * and the Android tab, get their work here, so the limits hold for either.
 */
export function claimTask(): Promise<Claim> {
  return transact(['tasks', 'meta'], 'readwrite', async (tables) => {
    const tasks = [
      ...(await activeTasks(tables)),
      ...(await tables.tasksIn('retrying')),
      ...(await tables.tasksIn('waiting', 1)),
    ];
    const pace = await tables.single<Pace>(PACE, FRESH_PACE);
    const claim = surroundings.token();
    const choice = chooseNext(tasks, pace, claim, surroundings.now(), surroundings.random());
    if (choice.kind !== 'start') return choice;
    // Written before anything is sent, so a crash can only make us too careful.
    await tables.put('tasks', choice.task);
    await tables.setSingle(PACE, choice.pace);
    return { kind: 'start', task: choice.task, claim };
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

/** Ignores reports about an earlier attempt or a stopped task. */
export function finishTask(taskId: number, claim: string, outcome: SaveOutcome): Promise<void> {
  return transact(['tasks', 'meta'], 'readwrite', async (tables) => {
    const task = await tables.get('tasks', taskId);
    if (task?.claim === claim) await settle(tables, task, outcome);
  });
}

/** Returns false when the transfer must end: stopped, or given to someone else. */
export function recordProgress(
  taskId: number,
  claim: string,
  change: Partial<Pick<Task, 'received' | 'total' | 'downloadId' | 'blobUrl'>>,
): Promise<boolean> {
  return transact(['tasks'], 'readwrite', async (tables) => {
    const task = await tables.get('tasks', taskId);
    if (task?.claim !== claim) return false;
    const heartbeatAt = surroundings.now();
    await tables.put('tasks', { ...task, ...change, heartbeatAt, state: 'moving' });
    return !task.stopping;
  });
}

export function readActiveTasks(): Promise<Task[]> {
  return transact(['tasks'], 'readonly', activeTasks);
}

/** Takes back the work of a saving tab that disappeared without a word. */
export function reclaimSilentTasks(): Promise<void> {
  return transact(['tasks', 'meta'], 'readwrite', async (tables) => {
    const now = surroundings.now();
    for (const task of await activeTasks(tables)) {
      const silence = Math.abs(now - task.heartbeatAt);
      if (silence > LIMITS.heartbeatLifeMs) await settle(tables, task, { kind: 'lost' });
    }
  });
}

async function activeTasks(tables: Tables): Promise<Task[]> {
  const active: Task[] = [];
  for (const state of ACTIVE_STATES) active.push(...(await tables.tasksIn(state)));
  return active;
}

async function settle(tables: Tables, task: Task, outcome: SaveOutcome): Promise<void> {
  if (!isActive(task)) return;
  const pace = await tables.single<Pace>(PACE, FRESH_PACE);
  const after = settleTask(task, pace, outcome, surroundings.now(), surroundings.random());
  await tables.put('tasks', after.task);
  await tables.setSingle(PACE, after.pace);
}

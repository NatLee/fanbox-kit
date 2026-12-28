import {
  forgetRequests,
  FRESH_PERMIT,
  requestPermit,
  settlePermit,
  type ApiOutcome,
  type PermitAnswer,
  type PermitState,
  type Verdict,
} from '../core/pacing/permit.ts';
import { FRESH_PACE, renewTask, type Pace } from '../core/pacing/shipment.ts';
import type { Post } from '../core/fanbox/post.ts';
import { planFiles, type PlanOptions } from '../core/plan/files.ts';
import { isActive, isOpen, newTask, type Task, type TaskState } from '../core/plan/task.ts';
import type { Scope } from '../core/route/place.ts';
import { rejectPost } from '../core/select/filter.ts';
import type { Platform } from '../shared/browser.ts';
import type { Collected, JobView, Overview } from '../shared/jobs.ts';
import type { Selection } from '../shared/settings.ts';
import { transact, type Job, type Tables } from './store/database.ts';
import { surroundings } from './surroundings.ts';

export const PERMIT = 'permit';
export const PACE = 'pace';

/** A collecting page asks for permits far more often than this. */
const SILENCE_LIMIT_MS = 4 * 60_000;
const FILES_SHOWN = 100;

export function openJob(
  scope: Scope,
  privateWindow: boolean,
  selection: Selection,
): Promise<{ jobId: number; fresh: boolean }> {
  return transact(['jobs', 'posts', 'tasks', 'meta'], 'readwrite', async (tables) => {
    const now = surroundings.now();
    for (const job of await tables.all('jobs')) {
      const tasks = await tables.tasksOfJob(job.id);
      const same = JSON.stringify(job.scope) === JSON.stringify(scope);
      // Files that wait for the user to start saving count as well.
      const working =
        job.ready > 0 ||
        tasks.some(isOpen) ||
        (job.collect === 'collecting' && !isInterrupted(job, now));
      if (same && working) return { jobId: job.id, fresh: false };

      const clean = job.notes.length === 0 && !tasks.some((task) => task.state === 'failed');
      if (!working && (same || (clean && job.collect === 'collected'))) {
        await tables.deleteJob(job.id);
        const permit = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
        await tables.setSingle(PERMIT, forgetRequests(permit, requestPrefix(job.id)));
      }
    }
    const jobId = await tables.addJob({
      scope,
      title: '',
      collect: 'collecting',
      notes: [],
      privateWindow,
      seenAt: now,
      grabbedAt: now,
      selection,
      saving: 'pending',
      ready: 0,
    });
    return { jobId, fresh: true };
  });
}

export function requestForJob(
  jobId: number,
  request: string,
): Promise<PermitAnswer | { kind: 'stopped' }> {
  return transact(['jobs', 'meta'], 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (job?.collect !== 'collecting') return { kind: 'stopped' };

    const now = surroundings.now();
    await tables.put('jobs', { ...job, seenAt: now });
    const before = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
    const key = requestPrefix(jobId) + request;
    const { state, answer } = requestPermit(before, key, surroundings.token(), now);
    await tables.setSingle(PERMIT, state);
    return answer;
  });
}

export function settleRequest(ticket: string, outcome: ApiOutcome): Promise<Verdict> {
  return transact(['meta'], 'readwrite', async (tables) => {
    const before = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
    const { state, verdict } = settlePermit(
      before,
      ticket,
      outcome,
      surroundings.now(),
      surroundings.random(),
    );
    await tables.setSingle(PERMIT, state);
    return verdict;
  });
}

/** How files are named and arranged, which is decided when saving begins. */
export type Arrangement = Pick<PlanOptions, 'naming' | 'layout'>;

/**
 * Stores what the page found. With `begin`, its files are queued in the same
 * step, so that a stop in between cannot separate the two.
 */
export function deliver(
  jobId: number,
  found: Collected,
  arrangement: Arrangement,
  begin: boolean,
): Promise<void> {
  return transact(['jobs', 'posts', 'tasks', 'meta'], 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    // Stopped meanwhile, or delivered twice.
    if (job?.collect !== 'collecting') return;

    const permit = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
    await tables.setSingle(PERMIT, forgetRequests(permit, requestPrefix(jobId)));

    if (found.kind === 'problem') {
      const note = { code: found.code, detail: found.detail };
      await tables.put('jobs', { ...job, collect: 'failed', notes: [...job.notes, note] });
      return;
    }

    const { post } = found;
    const collected: Job = { ...job, title: post.title, collect: 'collected' };
    const rejected = rejectPost(job.selection.filter, post);
    if (rejected) {
      const note = { code: 'filtered', detail: rejected } as const;
      await tables.put('jobs', { ...collected, notes: [...job.notes, note] });
      return;
    }

    await tables.put('posts', { jobId, order: 0, post });
    const plan = planFiles(post, planOptions(job, arrangement), new Set());
    const notes = [...job.notes];
    if (!post.accessible) notes.push({ code: 'locked', detail: String(post.fee) });
    else if (post.assets.length === 0) notes.push({ code: 'empty', detail: '' });
    else if (plan.leftOut > 0) notes.push({ code: 'leftOut', detail: String(plan.leftOut) });
    await tables.put('jobs', { ...collected, notes, ready: plan.files.length });
    if (begin) await queueFiles(tables, jobId, arrangement);
  });
}

/** Names the files of a collected job and queues them. */
export function beginSaving(jobId: number, arrangement: Arrangement): Promise<void> {
  return transact(['jobs', 'posts', 'tasks'], 'readwrite', (tables) =>
    queueFiles(tables, jobId, arrangement),
  );
}

async function queueFiles(
  tables: Tables,
  jobId: number,
  arrangement: Arrangement,
): Promise<void> {
  const job = await tables.get('jobs', jobId);
  if (!job || job.collect === 'collecting' || job.saving === 'begun') return;
  const taken = new Set<string>();
  for (const { post } of await tables.postsOfJob(jobId)) {
    const { files } = planFiles(post, planOptions(job, arrangement), taken);
    for (const file of files) await tables.addTask(newTask(jobId, file));
  }
  await tables.put('jobs', { ...job, saving: 'begun', ready: 0 });
}

function planOptions(job: Job, arrangement: Arrangement): PlanOptions {
  return { ...job.selection, ...arrangement, grabbedAt: job.grabbedAt };
}

/** A post we already know, for the preview of names. */
export function recallPost(postId: string): Promise<Post | null> {
  return transact(['posts'], 'readonly', async (tables) => {
    return (await tables.copiesOfPost(postId)).at(-1)?.post ?? null;
  });
}

/** Running transfers are only marked here; the saver ends them. */
export function stopJob(jobId: number): Promise<void> {
  return transact(['jobs', 'tasks'], 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (job?.collect === 'collecting') await tables.put('jobs', { ...job, collect: 'stopped' });
    for (const task of await tables.tasksOfJob(jobId)) {
      if (isActive(task)) await tables.put('tasks', { ...task, stopping: true });
      else if (isOpen(task)) await tables.put('tasks', { ...task, state: 'canceled' });
    }
  });
}

export function retryFailed(jobId: number): Promise<void> {
  return transact(['tasks'], 'readwrite', async (tables) => {
    for (const task of await tables.tasksOfJob(jobId)) {
      if (task.state === 'failed') await tables.put('tasks', renewTask(task));
    }
  });
}

export function dismissJob(jobId: number): Promise<void> {
  return transact(['jobs', 'posts', 'tasks'], 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job || (job.collect === 'collecting' && !isInterrupted(job, surroundings.now()))) return;
    if ((await tables.tasksOfJob(jobId)).some(isOpen)) return;
    await tables.deleteJob(jobId);
  });
}

export function isPrivateJob(jobId: number): Promise<boolean> {
  return transact(
    ['jobs'],
    'readonly',
    async (tables) => (await tables.get('jobs', jobId))?.privateWindow ?? false,
  );
}

export function readOverview(platform: Platform): Promise<Overview> {
  return transact(['jobs', 'tasks', 'meta'], 'readonly', async (tables) => {
    const now = surroundings.now();
    const permit = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
    const pace = await tables.single<Pace>(PACE, FRESH_PACE);
    const jobs: JobView[] = [];
    for (const job of (await tables.all('jobs')).reverse()) {
      jobs.push(viewJob(job, await tables.tasksOfJob(job.id), now));
    }
    return {
      platform,
      jobs,
      apiPausedUntil: permit.cooling && permit.nextAt > now ? permit.nextAt : null,
      downloadsPausedUntil: pace.cooling && pace.nextAt > now ? pace.nextAt : null,
    };
  });
}

function viewJob(job: Job, tasks: Task[], now: number): JobView {
  const counts: Record<TaskState, number> = {
    waiting: 0,
    starting: 0,
    moving: 0,
    retrying: 0,
    done: 0,
    handed: 0,
    failed: 0,
    canceled: 0,
  };
  for (const task of tasks) counts[task.state]++;
  return {
    id: job.id,
    scope: job.scope,
    title: job.title,
    collect: isInterrupted(job, now) ? 'interrupted' : job.collect,
    notes: job.notes,
    privateWindow: job.privateWindow,
    counts,
    ready: job.ready,
    files: tasks.slice(0, FILES_SHOWN).map((task) => ({
      id: task.id,
      name: task.path.at(-1) ?? '',
      kind: task.kind,
      state: task.state,
      received: task.received,
      total: task.total,
      retryAt: task.retryAt,
      trouble: task.trouble,
    })),
  };
}

function isInterrupted(job: Job, now: number): boolean {
  return job.collect === 'collecting' && now - job.seenAt > SILENCE_LIMIT_MS;
}

function requestPrefix(jobId: number): string {
  return `${jobId}:`;
}

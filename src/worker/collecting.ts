import type { ListedPost } from '../core/collect/lists.ts';
import { singlePages, stepsAfter, type Step } from '../core/collect/steps.ts';
import type { Post } from '../core/fanbox/post.ts';
import { takenPaths } from '../core/naming/render.ts';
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
import { planFiles, type PlanOptions } from '../core/plan/files.ts';
import { newTask } from '../core/plan/task.ts';
import { rejectPost } from '../core/select/filter.ts';
import type { Finding, Note, NoteCode, OpenStep } from '../shared/jobs.ts';
import { ALL_STORES, transact, type Job, type Tables } from './store/database.ts';
import { surroundings } from './surroundings.ts';

export const PERMIT = 'permit';

/** A collecting page asks for permits far more often than this. */
const SILENCE_LIMIT_MS = 4 * 60_000;
/** How soon a job may ask again while another one goes first. */
const YIELD_MS = 2_000;
/** This many posts in a row without an answer mean that something is wrong. */
const STRIKES = 2;

/** How files are named and arranged, which is decided when saving begins. */
export type Arrangement = Pick<PlanOptions, 'naming' | 'layout'>;

export function isInterrupted(job: Job, now: number): boolean {
  if (job.collect !== 'collecting') return false;
  return job.runner === null || job.runner.left || now - job.seenAt > SILENCE_LIMIT_MS;
}

/**
 * A single post goes ahead of everything, since the user is waiting for it.
 * Long jobs take turns in the order in which they began.
 */
export function goesFirst(job: Job, others: Job[], now: number): boolean {
  if (job.scope.kind === 'post') return true;
  return !others.some(
    (other) =>
      other.id !== job.id &&
      other.collect === 'collecting' &&
      !isInterrupted(other, now) &&
      (other.scope.kind === 'post' || other.id < job.id),
  );
}

/** What the runner should do next. Ended: nothing, or not by this page. */
export function nextStep(
  jobId: number,
  runnerId: string,
): Promise<OpenStep | { kind: 'ended' }> {
  return transact(['jobs', 'steps', 'finds'], 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job || !isRunning(job, runnerId)) return { kind: 'ended' };
    await showLife(tables, job);
    const [list] = await tables.ofJob('steps', jobId, 1);
    if (list) return { key: { list: list.id }, step: list.step };
    const [find] = await tables.findsIn(jobId, 'open', 1);
    if (!find) return { kind: 'ended' };
    return { key: { post: find.postId }, step: { kind: 'post', postId: find.postId } };
  });
}

export function requestForJob(
  jobId: number,
  runnerId: string,
  request: string,
): Promise<PermitAnswer | { kind: 'ended' }> {
  return transact(['jobs', 'meta'], 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job || !isRunning(job, runnerId)) return { kind: 'ended' };
    await showLife(tables, job);

    const now = surroundings.now();
    if (!goesFirst(job, await tables.all('jobs'), now)) {
      return { kind: 'wait', until: now + YIELD_MS };
    }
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

/** Lets the user begin a new round of attempts. The cooldown is not affected. */
export async function forgetAttempts(tables: Tables, jobId: number): Promise<void> {
  const permit = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
  await tables.setSingle(PERMIT, forgetRequests(permit, requestPrefix(jobId)));
}

/**
 * Stores what the page found out about one step, together with the steps that
 * follow from it. Once nothing is left, `begin` decides whether saving starts.
 * Returns whether files were queued.
 */
export function deliver(
  jobId: number,
  runnerId: string,
  key: OpenStep['key'],
  found: Finding,
  arrangement: Arrangement,
  begin: boolean,
): Promise<boolean> {
  return transact(ALL_STORES, 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job || !isRunning(job, runnerId)) return false;
    let queued = false;
    job.seenAt = surroundings.now();

    if ('post' in key) await settlePost(tables, job, key.post, found, arrangement);
    else await settleList(tables, job, key.list, found, arrangement);

    const open =
      (await tables.countOfJob('steps', jobId)) + (await tables.countFinds(jobId, 'open'));
    if (job.collect === 'collecting' && open === 0) {
      job.collect = 'collected';
      await forgetAttempts(tables, jobId);
      if (begin && job.ready > 0) {
        await queueFiles(tables, job, arrangement);
        queued = true;
      }
    }
    await tables.put('jobs', job);
    return queued;
  });
}

async function settlePost(
  tables: Tables,
  job: Job,
  postId: string,
  found: Finding,
  arrangement: Arrangement,
): Promise<void> {
  const find = await tables.get('finds', [job.id, postId]);
  // Delivered twice.
  if (find?.state !== 'open') return;
  const single = job.scope.kind === 'post';

  if (found.kind === 'problem') {
    const { code, detail } = found;
    if (code === 'gaveUp') job.strikes++;
    if (!single && (code === 'login' || job.strikes >= STRIKES)) {
      // The post stays open, so it is the first one when the user continues.
      job.collect = 'paused';
      job.pause = { code, detail };
      return;
    }
    const { creatorId, title } = find;
    const subject = single ? null : { creatorId, postId, title };
    await tables.addNote({ jobId: job.id, code, detail, subject });
    if (single) job.collect = 'failed';
  } else if (found.kind === 'post') {
    job.strikes = 0;
    if (single) job.title = found.post.title;
    await keepPost(tables, job, find.order, found.post, arrangement);
  } else {
    return;
  }
  await tables.put('finds', { ...find, state: 'read' });
}

async function settleList(
  tables: Tables,
  job: Job,
  stepId: number,
  found: Finding,
  arrangement: Arrangement,
): Promise<void> {
  const row = await tables.get('steps', stepId);
  if (row?.jobId !== job.id) return;
  const { step } = row;

  if (found.kind === 'problem') {
    const { code, detail } = found;
    if (code === 'gone') {
      const creatorId = 'creatorId' in step ? step.creatorId : null;
      const subject = creatorId === null ? null : { creatorId, postId: null, title: '' };
      await tables.addNote({ jobId: job.id, code, detail, subject });
      await tables.delete('steps', stepId);
    } else if (code === 'gaveUp' && step.kind === 'list' && step.pages.length > 0) {
      await splitLargePages(tables, job.id);
    } else {
      // Going on without this list would lose posts without anyone noticing.
      job.collect = 'paused';
      job.pause = { code, detail };
    }
    return;
  }

  await tables.delete('steps', stepId);
  for (const next of stepsAfter(step, found, job.selection.filter)) {
    await tables.addStep({ jobId: job.id, step: next });
  }
  if (found.kind !== 'list') return;
  for (const item of found.items) await meetPost(tables, job, item, arrangement);
  if (found.broken > 0) {
    const detail = String(found.broken);
    await tables.addNote({ jobId: job.id, code: 'unreadable', detail, subject: null });
  }
}

/** Decides with the facts from the list whether a post has to be read. */
async function meetPost(
  tables: Tables,
  job: Job,
  item: ListedPost,
  arrangement: Arrangement,
): Promise<void> {
  if (await tables.get('finds', [job.id, item.id])) return;
  const find = {
    jobId: job.id,
    postId: item.id,
    creatorId: item.creator.id,
    title: item.title,
    order: job.found++,
  };
  if (rejectPost(job.selection.filter, item)) {
    job.filteredOut++;
    await tables.put('finds', { ...find, state: 'read' });
  } else if (item.restricted) {
    const { restricted: _, pinned: __, ...summary } = item;
    const post: Post = { ...summary, accessible: false, blocks: [], assets: [] };
    await keepPost(tables, job, find.order, post, arrangement);
    await tables.put('finds', { ...find, state: 'read' });
  } else {
    await tables.put('finds', { ...find, state: 'open' });
  }
}

async function keepPost(
  tables: Tables,
  job: Job,
  order: number,
  post: Post,
  arrangement: Arrangement,
): Promise<void> {
  const single = job.scope.kind === 'post';
  const subject: Note['subject'] = single
    ? null
    : { creatorId: post.creator.id, postId: post.id, title: post.title };
  const note = (code: NoteCode, detail: string) =>
    tables.addNote({ jobId: job.id, code, detail, subject });

  const rejected = rejectPost(job.selection.filter, post);
  if (rejected) {
    if (single) await note('filtered', rejected);
    else job.filteredOut++;
    return;
  }
  await tables.put('posts', { jobId: job.id, order, post, queued: 0 });
  const plan = planFiles(post, planOptions(job, arrangement), new Set());
  job.ready += plan.files.length;
  job.leftOut += plan.leftOut;
  if (!post.accessible) await note('locked', String(post.fee));
  else if (post.assets.length === 0) await note('empty', '');
}

/** The enlarged pages do not work, so the original ones take their place. */
async function splitLargePages(tables: Tables, jobId: number): Promise<void> {
  const rows = await tables.ofJob('steps', jobId);
  for (const { id, step } of rows) {
    if (step.kind !== 'list' || step.pages.length === 0) continue;
    await tables.delete('steps', id);
    for (const page of singlePages(step)) await tables.addStep({ jobId, step: page });
  }
}

/** Names the files collected since the last time and queues them. */
export function beginSaving(jobId: number, arrangement: Arrangement): Promise<void> {
  return transact(['jobs', 'posts', 'tasks'], 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job) return;
    await queueFiles(tables, job, arrangement);
    await tables.put('jobs', job);
  });
}

async function queueFiles(tables: Tables, job: Job, arrangement: Arrangement): Promise<void> {
  const rows = await tables.unqueuedPosts(job.id);
  job.ready = 0;
  if (rows.length === 0) return;
  const earlier = await tables.ofJob('tasks', job.id);
  const taken = takenPaths(earlier.map((task) => task.path));
  for (const row of rows) {
    const { files } = planFiles(row.post, planOptions(job, arrangement), taken);
    for (const file of files) await tables.addTask(newTask(job.id, file));
    await tables.put('posts', { ...row, queued: 1 });
  }
}

/** Gives up what is still open. What was collected can be saved nevertheless. */
export async function endCollecting(tables: Tables, job: Job): Promise<void> {
  if (job.collect === 'collected' || job.collect === 'failed') return;
  job.collect = 'stopped';
  job.pause = null;
  for (const { id } of await tables.ofJob('steps', job.id)) await tables.delete('steps', id);
  for (const find of await tables.findsIn(job.id, 'open')) {
    await tables.put('finds', { ...find, state: 'read' });
    // It was not read, so it must not count as found either.
    job.found--;
  }
}

export async function addStep(tables: Tables, job: Job, step: Step): Promise<void> {
  if (step.kind !== 'post') {
    await tables.addStep({ jobId: job.id, step });
    return;
  }
  await tables.put('finds', {
    jobId: job.id,
    postId: step.postId,
    creatorId: '',
    title: '',
    order: job.found++,
    state: 'open',
  });
  await tables.put('jobs', job);
}

function isRunning(job: Job, runnerId: string): boolean {
  return job.collect === 'collecting' && job.runner?.id === runnerId;
}

/** Also corrects a page that said goodbye but came back from the cache. */
async function showLife(tables: Tables, job: Job): Promise<void> {
  const runner = job.runner && { ...job.runner, left: false };
  await tables.put('jobs', { ...job, runner, seenAt: surroundings.now() });
}

function planOptions(job: Job, arrangement: Arrangement): PlanOptions {
  return { ...job.selection, ...arrangement, grabbedAt: job.grabbedAt };
}

function requestPrefix(jobId: number): string {
  return `${jobId}:`;
}

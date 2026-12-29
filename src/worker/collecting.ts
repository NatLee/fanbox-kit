import type { ListedPost } from '../core/collect/lists.ts';
import {
  firstComments,
  nextComments,
  singlePages,
  stepsAfter,
  type Step,
} from '../core/collect/steps.ts';
import { entryBytes } from '../core/archive/zip.ts';
import type { Chapter } from '../core/document/html.ts';
import type { Words } from '../core/document/words.ts';
import type { Post } from '../core/fanbox/post.ts';
import { archiveName, takenPaths } from '../core/naming/render.ts';
import { formatDate } from '../core/naming/template.ts';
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
import { chooseFiles, prepareFiles, type Arrangement, type Choice } from '../core/plan/files.ts';
import { newTask } from '../core/plan/task.ts';
import { fileTypeOf } from '../core/select/file-type.ts';
import { rejectPost } from '../core/select/filter.ts';
import type { Finding, Note, NoteCode, OpenStep, ReadyFiles } from '../shared/jobs.ts';
import type { ReadyPost } from '../shared/messages.ts';
import { wasSaved } from './history.ts';
import { ALL_STORES, transact, type Job, type StoredPost, type Tables } from './store/database.ts';
import { surroundings } from './surroundings.ts';

export const PERMIT = 'permit';

/** A collecting page asks for permits far more often than this. */
const SILENCE_LIMIT_MS = 4 * 60_000;
/** How soon a job may ask again while another one goes first. */
const YIELD_MS = 2_000;
/** This many posts in a row without an answer mean that something is wrong. */
const STRIKES = 2;

/**
 * `skipSaved` leaves out files that were saved by any earlier job. `packLimit`
 * is the largest size of an archive, or null without archives.
 */
export type QueueOptions = Arrangement & { skipSaved: boolean; packLimit: number | null };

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
    if (job.pickFirst) return { kind: 'ended' };
    // A post is completed with its comments before the next one is read.
    const [talk] = await tables.findsIn(jobId, 'comments', 1);
    if (talk?.request) {
      const { postId, request } = talk;
      return { key: { comments: postId }, step: { kind: 'comments', postId, request } };
    }
    const [find] = await tables.findsIn(jobId, 'open', 1);
    if (!find) return { kind: 'ended' };
    return { key: { post: find.postId }, step: { kind: 'post', postId: find.postId } };
  });
}

/** A first-post lookup takes one turn at a time without creating a job. */
const LOOKUP = 'first-post';

export function requestForJob(
  jobId: number | null,
  runnerId: string,
  request: string,
): Promise<PermitAnswer | { kind: 'ended' }> {
  return transact(['jobs', 'meta'], 'readwrite', async (tables) => {
    const now = surroundings.now();
    if (jobId !== null) {
      const job = await tables.get('jobs', jobId);
      if (!job || !isRunning(job, runnerId)) return { kind: 'ended' };
      await showLife(tables, job);
      if (!goesFirst(job, await tables.all('jobs'), now)) {
        return { kind: 'wait', until: now + YIELD_MS };
      }
    }
    const before = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
    if (jobId === null && before.cooling && before.nextAt > now) return { kind: 'ended' };
    const key = jobId === null ? LOOKUP : requestPrefix(jobId) + request;
    const { state, answer } = requestPermit(before, key, surroundings.token(), now);
    await tables.setSingle(PERMIT, state);
    return answer;
  });
}

export function settleRequest(
  ticket: string,
  outcome: ApiOutcome,
  intervalMs: number,
): Promise<Verdict> {
  return transact(['meta'], 'readwrite', async (tables) => {
    const before = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
    const { state, verdict } = settlePermit(
      before,
      ticket,
      outcome,
      surroundings.now(),
      surroundings.random(),
      intervalMs,
    );
    // A failed lookup returns to the user. The global cooldown stays in effect.
    const lookup = before.holder?.ticket === ticket && before.holder.request === LOOKUP;
    await tables.setSingle(PERMIT, lookup ? forgetRequests(state, LOOKUP) : state);
    return lookup && verdict === 'retry' ? 'giveUp' : verdict;
  });
}

/** Lets the user begin a new round of attempts. The cooldown is not affected. */
export async function forgetAttempts(tables: Tables, jobId: number): Promise<void> {
  const permit = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
  await tables.setSingle(PERMIT, forgetRequests(permit, requestPrefix(jobId)));
}

/** An in-flight request can finish during a manual pause, until a failure takes priority. */
function acceptsResult(job: Job): boolean {
  return job.collect === 'collecting' || (job.collect === 'paused' && job.pause?.code === 'user');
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
  arrangement: QueueOptions,
  begin: boolean,
): Promise<boolean> {
  return transact(ALL_STORES, 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job || job.runner?.id !== runnerId || !acceptsResult(job)) return false;
    if (job.pickFirst && !('list' in key)) return false;
    let queued = false;
    job.seenAt = surroundings.now();

    if ('post' in key) await settlePost(tables, job, key.post, found);
    else if ('comments' in key) await settleComments(tables, job, key.comments, found);
    else await settleList(tables, job, key.list, found);

    const lists = await tables.countOfJob('steps', jobId);
    const open = lists +
      (await tables.countFinds(jobId, 'open')) +
      (await tables.countFinds(jobId, 'comments'));
    if (job.pickFirst && lists === 0 && open > 0 && acceptsResult(job)) {
      // A waiting selection never occupies a turn or accepts a late reply.
      job.collect = 'paused';
      job.pause = { code: 'user' };
      job.choosing = true;
      job.runner = null;
    } else if (open === 0 && acceptsResult(job)) {
      const paused = job.collect === 'paused';
      job.collect = 'collected';
      delete job.pickFirst;
      job.pause = null;
      await forgetAttempts(tables, jobId);
      // If this was the last response during a pause, leave the files ready for the user.
      if ((begin || job.quick) && !job.reviewFirst && !paused && job.ready > 0) {
        queued = await queueFiles(tables, job, arrangement);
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
    find.skipped = true;
    const subject = single ? null : { creatorId, postId, title };
    await tables.addNote({ jobId: job.id, code, detail, subject });
    if (single) {
      job.collect = 'failed';
      job.pause = null;
    }
  } else if (found.kind === 'post') {
    const { post } = found;
    job.strikes = 0;
    if (post.creator.id) find.creatorId = post.creator.id;
    if (post.creator.name) find.creatorName = post.creator.name;
    if (post.creator.number) find.creatorNumber = post.creator.number;
    if (post.title) find.title = post.title;
    if (post.publishedAt) find.publishedAt = post.publishedAt;
    if (single) job.title = post.title;
    const request = job.selection.contents.comments ? firstComments(post) : null;
    if (request !== null && !rejectPost(job.selection.filter, post)) {
      const { order } = find;
      await tables.put('posts', { jobId: job.id, order, post, state: 'partial' });
      await tables.put('finds', { ...find, state: 'comments', request });
      return;
    }
    if (!(await keepPost(tables, job, find.order, post))) find.skipped = true;
  } else {
    return;
  }
  await tables.put('finds', { ...find, state: 'read' });
}

/** Adds one page of comments, and completes the post after the last one. */
async function settleComments(
  tables: Tables,
  job: Job,
  postId: string,
  found: Finding,
): Promise<void> {
  const find = await tables.get('finds', [job.id, postId]);
  if (find?.state !== 'comments' || !find.request) return;
  const row = await tables.get('posts', [job.id, find.order]);
  if (!row) return;

  if (found.kind === 'comments') {
    job.strikes = 0;
    const { post } = row;
    row.post = { ...post, comments: [...post.comments, ...found.comments] };
    const request = nextComments(find.request, found);
    if (request !== null) {
      await tables.put('posts', row);
      await tables.put('finds', { ...find, request });
      return;
    }
  } else if (found.kind === 'problem') {
    const { code, detail } = found;
    if (code === 'gaveUp') job.strikes++;
    const single = job.scope.kind === 'post';
    if (!single && (code === 'login' || job.strikes >= STRIKES)) {
      job.collect = 'paused';
      job.pause = { code, detail };
      return;
    }
    // The post itself is fine, so it is saved with the comments we have.
    await addPostNote(tables, job, row.post, 'noComments', detail);
  } else {
    return;
  }
  await keepPost(tables, job, find.order, row.post);
  await tables.put('finds', { ...find, state: 'read', request: null });
}

async function settleList(
  tables: Tables,
  job: Job,
  stepId: number,
  found: Finding,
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
  for (const item of found.items) await meetPost(tables, job, item);
  if (found.broken > 0) {
    const detail = String(found.broken);
    await tables.addNote({ jobId: job.id, code: 'unreadable', detail, subject: null });
  }
}

/** Decides with the facts from the list whether a post has to be read. */
async function meetPost(tables: Tables, job: Job, item: ListedPost): Promise<void> {
  if (await tables.get('finds', [job.id, item.id])) return;
  const find = {
    jobId: job.id,
    postId: item.id,
    creatorId: item.creator.id,
    creatorName: item.creator.name,
    creatorNumber: item.creator.number,
    title: item.title,
    publishedAt: item.publishedAt,
    order: job.found++,
    request: null,
  };
  if (rejectPost(job.selection.filter, item)) {
    job.filteredOut++;
    await tables.put('finds', { ...find, state: 'read', skipped: true });
  } else if (item.restricted) {
    const { restricted: _, pinned: __, ...summary } = item;
    const post: Post = { ...summary, accessible: false, blocks: [], assets: [], comments: [] };
    // A list-only scan must not queue a public cover from an unselected post.
    if (job.pickFirst) await addPostNote(tables, job, post, 'locked', String(post.fee));
    else await keepPost(tables, job, find.order, post);
    await tables.put('finds', { ...find, state: 'read', ...(job.pickFirst && { skipped: true }) });
  } else {
    await tables.put('finds', { ...find, state: 'open' });
  }
}

/** Stores a post that is complete, unless the filter rejects it. */
async function keepPost(tables: Tables, job: Job, order: number, post: Post): Promise<boolean> {
  const rejected = rejectPost(job.selection.filter, post);
  if (rejected) {
    if (job.scope.kind === 'post') await addPostNote(tables, job, post, 'filtered', rejected);
    else job.filteredOut++;
    return false;
  }
  await tables.put('posts', { jobId: job.id, order, post, state: 'ready' });
  const { files, leftOut } = chooseFiles(post, job.selection);
  countReady(job, files);
  job.leftOut += leftOut;
  const onlyCover = files.every((file) => file.kind === 'cover');
  if (!post.accessible) await addPostNote(tables, job, post, 'locked', String(post.fee));
  else if (onlyCover && leftOut === 0) await addPostNote(tables, job, post, 'empty', '');
  return true;
}

function countReady(job: Job, files: Choice['files']): void {
  if (!files.length) return;
  // An already running job without counters gets a summary from its next batch.
  if (job.ready === 0) job.readyFiles = { groups: {}, bytes: 0, known: 0 };
  if (job.readyFiles) addFiles(job.readyFiles, files);
  job.ready += files.length;
}

function addFiles(summary: ReadyFiles, files: Choice['files']): void {
  for (const file of files) {
    const type = file.kind === 'file' ? fileTypeOf(file.extension) : file.kind;
    summary.groups[type] = (summary.groups[type] ?? 0) + 1;
    if (file.size !== null) {
      summary.bytes += file.size;
      summary.known++;
    }
  }
}

async function addPostNote(
  tables: Tables,
  job: Job,
  post: Post,
  code: NoteCode,
  detail: string,
): Promise<void> {
  const subject: Note['subject'] =
    job.scope.kind === 'post'
      ? null
      : { creatorId: post.creator.id, postId: post.id, title: post.title };
  await tables.addNote({ jobId: job.id, code, detail, subject });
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

/** Read once on demand, separate from the frequently refreshed overview. */
export function readyPosts(jobId: number): Promise<ReadyPost[]> {
  return transact(['jobs', 'posts'], 'readonly', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job?.ready) return [];
    const posts: ReadyPost[] = [];
    await tables.visitUnqueuedPosts(jobId, ({ post }) => {
      const { files } = chooseFiles(post, job.selection);
      if (!files.length) return;
      const summary: ReadyFiles = { groups: {}, bytes: 0, known: 0 };
      addFiles(summary, files);
      const { id, creator, title, publishedAt } = post;
      posts.push({
        postId: id, creatorId: creator.id, title, publishedAt, count: files.length, files: summary,
      });
    });
    return posts;
  });
}

/** Names the files collected since the last time and queues them. */
export function beginSaving(
  jobId: number,
  arrangement: QueueOptions,
  postIds?: string[],
): Promise<void> {
  return transact(ALL_STORES, 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job || postIds?.length === 0) return;
    if (await queueFiles(tables, job, arrangement, postIds)) {
      await tables.put('jobs', { ...job, told: null });
    }
  });
}

async function queueFiles(
  tables: Tables,
  job: Job,
  arrangement: QueueOptions,
  postIds?: string[],
): Promise<boolean> {
  job.ready = 0;
  delete job.readyFiles;
  let rows: StoredPost[];
  if (postIds) {
    const selected = new Set(postIds);
    rows = [];
    await tables.visitUnqueuedPosts(job.id, (row) => {
      if (selected.has(row.post.id)) rows.push(row);
      else countReady(job, chooseFiles(row.post, job.selection).files);
    });
    // Re-reading failed posts must not auto-save those the user set aside.
    if (job.ready > 0) job.reviewFirst = true;
  } else {
    rows = await tables.unqueuedPosts(job.id);
  }
  if (rows.length === 0) return false;
  const earlier = await tables.ofJob('tasks', job.id);
  const taken = takenPaths(earlier.map((task) => task.path));
  const { packLimit } = arrangement;
  if (packLimit !== null) {
    const name = job.packing?.name ?? nameArchives(job, rows[0]!.post, arrangement.words);
    job.packing = { limit: packLimit, name };
  }
  const options = { ...job.selection, ...arrangement, grabbedAt: job.grabbedAt };
  const chapters: Chapter[] = [];
  const plans = [];
  for (const row of rows) {
    const { files } = chooseFiles(row.post, options);
    const skipped = new Set<string>();
    if (arrangement.skipSaved || job.incremental) {
      for (const { assetKey } of files) {
        if (await wasSaved(tables, assetKey)) skipped.add(assetKey);
      }
    }
    const { body, write } = prepareFiles(row.post, options, taken, files);
    const index = body && !skipped.has(body.file.assetKey) ? chapters.length : -1;
    if (body && index >= 0) chapters.push({ post: row.post, path: body.path });
    plans.push({ row, skipped, index, write });
  }
  const utf8 = new TextEncoder();
  for (const { row, skipped, index, write } of plans) {
    const order = chapters.length > 1 && index >= 0 ? { chapters, index } : undefined;
    // An earlier file may still be in the download folder, but not in a new archive.
    const omitted = packLimit === null ? undefined : skipped;
    const publishedAt = Date.parse(row.post.publishedAt);
    for (const file of write(omitted, order)) {
      const known = skipped.has(file.assetKey);
      const fits = packLimit !== null && entryBytes(file.path, file.size ?? 0) <= packLimit;
      const task = {
        ...newTask(job.id, file, fits ? 'pack' : 'direct'),
        creatorId: row.post.creator.id,
        ...(file.text && { total: utf8.encode(file.text.content).byteLength }),
        ...(Number.isFinite(publishedAt) ? { publishedAt } : {}),
      };
      const taskId = await tables.addTask(known ? { ...task, state: 'skipped' } : task);
      if (file.text) await tables.put('texts', { taskId, jobId: job.id, ...file.text });
    }
    await tables.put('posts', { ...row, state: 'queued' });
  }
  return true;
}

function nameArchives(job: Job, post: Post, words: Words): string {
  const date = formatDate(new Date(job.grabbedAt), 'YYYY-MM-DD');
  const { scope } = job;
  const { name } = post.creator;
  switch (scope.kind) {
    case 'post':
      return archiveName(`${name} - ${post.title}`, date);
    case 'creator':
      return archiveName(name, date);
    case 'tag':
      return archiveName(`${name} - ${scope.tag}`, date);
    default:
      return archiveName(words[scope.kind], date);
  }
}

/** Gives up what is still open. What was collected can be saved nevertheless. */
export async function endCollecting(tables: Tables, job: Job): Promise<void> {
  if (job.collect === 'collected' || job.collect === 'failed') return;
  job.collect = 'stopped';
  delete job.choosing;
  delete job.pickFirst;
  job.pause = null;
  for (const { id } of await tables.ofJob('steps', job.id)) await tables.delete('steps', id);
  for (const find of await tables.findsIn(job.id, 'open')) {
    await tables.put('finds', { ...find, state: 'read', skipped: true });
    // It was not read, so it must not count as found either.
    job.found--;
  }
  for (const find of await tables.findsIn(job.id, 'comments')) {
    const row = await tables.get('posts', [job.id, find.order]);
    if (row) {
      await addPostNote(tables, job, row.post, 'noComments', '');
      await keepPost(tables, job, find.order, row.post);
    }
    await tables.put('finds', { ...find, state: 'read', request: null });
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
    request: null,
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

function requestPrefix(jobId: number): string {
  return `${jobId}:`;
}

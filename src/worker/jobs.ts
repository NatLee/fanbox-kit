import { firstStep } from '../core/collect/steps.ts';
import type { Post } from '../core/fanbox/post.ts';
import { FRESH_PERMIT, type PermitState } from '../core/pacing/permit.ts';
import { FRESH_QUOTA, quotaOn, type Quota } from '../core/pacing/quota.ts';
import { FRESH_PACE, renewTask, type Pace } from '../core/pacing/shipment.ts';
import type { Selection } from '../core/plan/files.ts';
import {
  ACTIVE_STATES,
  isOpen,
  OPEN_STATES,
  type Task,
  type TaskState,
} from '../core/plan/task.ts';
import type { Scope } from '../core/route/place.ts';
import { publishedRange } from '../core/select/filter.ts';
import type { Platform } from '../shared/browser.ts';
import {
  FILE_PAGE_SIZE,
  POST_QUEUE_SIZE,
  isExpected,
  type FilePage,
  type FileView,
  type Hold,
  type JobView,
  type Note,
  type OpenAnswer,
  type OpenMode,
  type Overview,
  type PostOption,
  type PostQueuePage,
} from '../shared/jobs.ts';
import {
  addStep,
  endCollecting,
  forgetAttempts,
  goesFirst,
  isInterrupted,
  PERMIT,
} from './collecting.ts';
import { dropPacks, markUntidy, sealIfComplete } from './packs.ts';
import { HOLD, PACE, QUOTA } from './queue.ts';
import {
  ALL_STORES,
  transact,
  type Job,
  type Runner,
  type StoredNote,
  type Tables,
} from './store/database.ts';
import { surroundings } from './surroundings.ts';
import { creatorRecords, TRANSFER_RATE } from './creators.ts';

const FILES_SHOWN = 100;
const NOTES_SHOWN = 200;
const POSTS_SHOWN = 3;

export interface OpenRequest {
  scope: Scope;
  mode: OpenMode;
  runner: Runner;
  privateWindow: boolean;
  selection: Selection;
  pickFirst?: boolean;
  reviewFirst?: boolean;
  incremental?: boolean;
  quick?: boolean;
}

export function openJob(request: OpenRequest): Promise<OpenAnswer> {
  const { scope, mode, runner, privateWindow, selection } = request;
  return transact(ALL_STORES, 'readwrite', async (tables) => {
    const now = surroundings.now();
    const unfinished: Job[] = [];
    for (const job of await tables.all('jobs')) {
      if (await isUnfinished(tables, job, now)) unfinished.push(job);
      else if (isSame(job, request) || (await isSettled(tables, job))) {
        await removeJob(tables, job.id);
      }
    }

    if (mode === 'replace') {
      for (const job of unfinished) await dropJob(tables, job);
    } else {
      const same = unfinished.find((job) => isSame(job, request));
      const abandoned = same && scope.kind === 'post' && isInterrupted(same, now);
      if (same && scope.kind === 'post' && request.quick && same.collect === 'collected' &&
          same.ready > 0 && same.privateWindow === privateWindow &&
          JSON.stringify(same.selection) === JSON.stringify(selection)) {
        return { kind: 'readyPost', jobId: same.id };
      }
      if (abandoned) await removeJob(tables, same.id);
      else if (same && (mode === 'join' || scope.kind === 'post' || isBusy(same, now))) {
        return { kind: 'alreadyRunning', jobId: same.id };
      }
      // A single post is quickly done and simply joins the others.
      if (mode === 'ask' && scope.kind !== 'post' && unfinished.length > 0) {
        return { kind: 'unfinished' };
      }
    }

    const fresh: Omit<Job, 'id'> = {
      scope,
      title: '',
      collect: 'collecting',
      pause: null,
      runner,
      seenAt: now,
      privateWindow,
      grabbedAt: now,
      selection,
      ready: 0,
      ...(scope.kind === 'creator' && request.pickFirst && { pickFirst: true }),
      reviewFirst: request.reviewFirst === true,
      incremental: scope.kind === 'creator' && request.incremental === true,
      quick: scope.kind === 'post' && request.quick === true,
      strikes: 0,
      found: 0,
      filteredOut: 0,
      leftOut: 0,
      packing: null,
      archives: 0,
      savedArchives: 0,
      dropped: false,
      told: null,
    };
    const jobId = await tables.addJob(fresh);
    // Numbers begin again when the database was rebuilt.
    await forgetAttempts(tables, jobId);
    await addStep(tables, { ...fresh, id: jobId }, firstStep(scope));
    return { kind: 'opened', jobId };
  });
}

/**
 * Hands the jobs of a tab to the page that was just loaded in it. Returns the
 * jobs this page has to go on with.
 */
export function adoptJobs(runner: Runner): Promise<number[]> {
  return transact(['jobs'], 'readwrite', async (tables) => {
    const adopted: number[] = [];
    for (const job of await tables.all('jobs')) {
      const { runner: before, collect } = job;
      if (collect !== 'collecting' || !before) continue;
      if (before.tabId !== runner.tabId || before.session !== runner.session) continue;
      await tables.put('jobs', { ...job, runner, seenAt: surroundings.now() });
      adopted.push(job.id);
    }
    return adopted;
  });
}

/** The page is going away. Another one in the same tab may still take over. */
export function leaveJobs(runnerId: string): Promise<void> {
  return transact(['jobs'], 'readwrite', async (tables) => {
    for (const job of await tables.all('jobs')) {
      if (job.runner?.id !== runnerId) continue;
      await tables.put('jobs', { ...job, runner: { ...job.runner, left: true } });
    }
  });
}

/** No more API permits for this job. Keep its place and any transfers in progress. */
export function pauseCollecting(jobId: number): Promise<void> {
  return transact(['jobs'], 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job || job.collect !== 'collecting') return;
    await tables.put('jobs', { ...job, collect: 'paused', pause: { code: 'user' } });
  });
}

/** Retrieve only list metadata. The regular overview never loads every candidate. */
export function postOptions(jobId: number): Promise<PostOption[]> {
  return transact(['jobs', 'finds'], 'readonly', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job?.choosing) return [];
    const rows = await tables.findsIn(jobId, 'open');
    return rows.map(({ postId, creatorId, title, publishedAt }) => ({
      postId, creatorId, title, publishedAt: publishedAt ?? '',
    }));
  });
}

/** A single transaction lets only one tab choose, and only among eligible posts. */
export function choosePosts(
  jobId: number, postIds: string[], runner: Runner, reviewFirst = false,
): Promise<boolean> {
  return transact(['jobs', 'finds'], 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job?.choosing || !postIds.length) return false;
    const chosen = new Set(postIds);
    const rows = await tables.findsIn(jobId, 'open');
    const omitted = rows.filter(({ postId }) => !chosen.has(postId));
    if (omitted.length === rows.length) return false;
    await Promise.all(omitted.map((row) => tables.put('finds', { ...row, state: 'read', skipped: true })));
    // Start the detail counter at zero, irrespective of filtered or locked rows.
    job.found = rows.length - omitted.length;
    job.notChosen = omitted.length;
    if (reviewFirst === true) job.reviewFirst = true;
    delete job.pickFirst;
    delete job.choosing;
    await tables.put('jobs', {
      ...job, collect: 'collecting', pause: null, runner, seenAt: surroundings.now(), told: null,
    });
    return true;
  });
}

/**
 * Continues a paused or interrupted job, or reads posts again that failed.
 * Returns whether there is something to do for this page.
 */
export function resumeJob(jobId: number, runner: Runner): Promise<boolean> {
  return transact(ALL_STORES, 'readwrite', async (tables) => {
    const now = surroundings.now();
    const job = await tables.get('jobs', jobId);
    if (!job || job.choosing || job.collect === 'stopped' || job.collect === 'failed') return false;
    if (job.collect === 'collecting' && !isInterrupted(job, now)) return false;

    // A user pause is not a request to retry failures or reset the attempt budget.
    if (job.pause?.code === 'user') {
      await tables.put('jobs', {
        ...job,
        collect: 'collecting',
        pause: null,
        runner,
        seenAt: now,
        told: null,
      });
      return true;
    }

    let again = 0;
    for (const note of await tables.ofJob('notes', jobId)) {
      if (note.code !== 'gaveUp' || !note.subject?.postId) continue;
      const find = await tables.get('finds', [jobId, note.subject.postId]);
      if (!find) continue;
      await tables.put('finds', { ...find, state: 'open' });
      await tables.delete('notes', note.id);
      again++;
    }
    if (job.collect === 'collected' && again === 0) return false;
    if (job.collect !== 'collecting') await forgetAttempts(tables, jobId);
    await tables.put('jobs', {
      ...job,
      collect: 'collecting',
      pause: null,
      strikes: 0,
      runner,
      seenAt: now,
      told: null,
    });
    return true;
  });
}

/** Stops reading. Files that are being saved are not affected. */
export function stopCollecting(jobId: number): Promise<void> {
  return transact(ALL_STORES, 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job) return;
    await endCollecting(tables, job);
    // Files still under way are worth a notification at the end.
    if (!(await hasTasks(tables, jobId, OPEN_STATES))) job.told = 'user';
    await tables.put('jobs', job);
  });
}

/**
 * Running transfers are only marked here; the saver ends them. What is packed
 * already was downloaded, so its archive is still saved.
 */
export function stopJob(jobId: number): Promise<void> {
  return transact(ALL_STORES, 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job) return;
    await endCollecting(tables, job);
    await tables.put('jobs', { ...job, told: 'user' });
    await cancelFiles(tables, jobId, 'keepArchives');
    await sealIfComplete(tables, jobId);
  });
}

async function cancelFiles(
  tables: Tables,
  jobId: number,
  archives: 'keepArchives' | 'dropArchives',
): Promise<void> {
  for (const state of OPEN_STATES) {
    for (const task of await tables.tasksOfJobIn(jobId, state)) {
      if (task.kind === 'archive' && archives === 'keepArchives') continue;
      if (state === 'starting' || state === 'moving') {
        await tables.put('tasks', { ...task, stopping: true });
      } else {
        await tables.put('tasks', { ...task, state: 'canceled' });
      }
    }
  }
}

/** Ends a job and forgets it, unless transfers still have to be ended first. */
async function dropJob(tables: Tables, job: Job): Promise<void> {
  await endCollecting(tables, job);
  job.ready = 0;
  delete job.readyFiles;
  job.dropped = true;
  for (const row of await tables.unqueuedPosts(job.id)) {
    await tables.put('posts', { ...row, state: 'queued' });
  }
  await tables.put('jobs', job);
  await cancelFiles(tables, job.id, 'dropArchives');
  await dropPacks(tables, job.id);
  if (!(await hasTasks(tables, job.id, ACTIVE_STATES))) await removeJob(tables, job.id);
}

export function retryFailed(jobId: number): Promise<void> {
  return transact(['jobs', 'tasks'], 'readwrite', async (tables) => {
    for (const task of await tables.tasksOfJobIn(jobId, 'failed')) {
      await tables.put('tasks', renewTask(task));
    }
    await expectNews(tables, jobId);
  });
}

/** The user set something going again and will want to hear how it ends. */
async function expectNews(tables: Tables, jobId: number): Promise<void> {
  const job = await tables.get('jobs', jobId);
  if (job) await tables.put('jobs', { ...job, told: null });
}

/** Saves files once more that have ended in any way. Null: all skipped ones. */
export function saveAgain(jobId: number, taskIds: number[] | null): Promise<void> {
  return transact(['jobs', 'tasks'], 'readwrite', async (tables) => {
    const tasks: Task[] = taskIds === null ? await tables.tasksOfJobIn(jobId, 'skipped') : [];
    for (const id of taskIds ?? []) {
      const task = await tables.get('tasks', id);
      if (task?.jobId !== jobId || isOpen(task) || task.state === 'packed') continue;
      // The contents of a saved archive are gone, so it is made anew.
      const saved = task.state === 'done' || task.state === 'handed';
      if (task.kind !== 'archive' || !saved) tasks.push(task);
      else tasks.push(...(await tables.filesOfPack(task.packId!)));
    }
    for (const task of tasks) await tables.put('tasks', renewTask(task));
    if (tasks.length > 0) await expectNews(tables, jobId);
  });
}

export function dismissJob(jobId: number): Promise<void> {
  return transact(ALL_STORES, 'readwrite', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job || isBusy(job, surroundings.now())) return;
    if (await hasTasks(tables, jobId, OPEN_STATES)) return;
    await removeJob(tables, jobId);
  });
}

export function hasWaitingFiles(jobId: number): Promise<boolean> {
  return transact(['tasks'], 'readonly', (tables) =>
    hasTasks(tables, jobId, ['waiting', 'retrying']),
  );
}

export function isPrivateJob(jobId: number): Promise<boolean> {
  return transact(
    ['jobs'],
    'readonly',
    async (tables) => (await tables.get('jobs', jobId))?.privateWindow ?? false,
  );
}

/** A post we already know, for the preview of names. */
export function recallPost(postId: string): Promise<Post | null> {
  return transact(['posts'], 'readonly', async (tables) => {
    return (await tables.copiesOfPost(postId)).at(-1)?.post ?? null;
  });
}

export function readOverview(platform: Platform, dailyLimit: number | null): Promise<Overview> {
  return transact(ALL_STORES, 'readonly', async (tables) => {
    const now = surroundings.now();
    const permit = await tables.single<PermitState>(PERMIT, FRESH_PERMIT);
    const pace = await tables.single<Pace>(PACE, FRESH_PACE);
    const all = await tables.all('jobs');
    const jobs: JobView[] = [];
    for (const job of all.toReversed()) jobs.push(await viewJob(tables, job, all, now));
    return {
      platform,
      jobs,
      apiPausedUntil: permit.cooling && permit.nextAt > now ? permit.nextAt : null,
      downloadsPausedUntil: pace.cooling && pace.nextAt > now ? pace.nextAt : null,
      hold: await tables.single<Hold | null>(HOLD, null),
      usedToday: quotaOn(await tables.single<Quota>(QUOTA, FRESH_QUOTA), now).used,
      dailyLimit,
      historySize: await tables.historySize(),
      creators: await creatorRecords(tables),
      transferRate: await tables.single(TRANSFER_RATE, 0),
    };
  });
}

function pageFor(requested: number, total: number, size: number): number {
  if (!Number.isSafeInteger(requested) || requested < 1 || total === 0) return 0;
  return Math.min(requested, Math.floor((total - 1) / size));
}

/** Only choosing posts and stopping early can reduce the original discovery count. */
async function discoveryCount(tables: Tables, job: Job): Promise<number> {
  if (job.notChosen === undefined && job.collect !== 'stopped') return job.found;
  return tables.countFinds(job.id);
}

/** Count and read the same snapshot. The scanner can keep working while the page is displayed. */
export function readPostQueue(jobId: number, page: number, pendingOnly: boolean): Promise<PostQueuePage> {
  return transact(['jobs', 'finds'], 'readonly', async (tables) => {
    const job = Number.isSafeInteger(jobId) && jobId > 0 ? await tables.get('jobs', jobId) : null;
    if (!job) return { posts: [], page: 0, total: 0 };
    const comments = pendingOnly ? await tables.countFinds(jobId, 'comments') : 0;
    const total = pendingOnly
      ? comments + await tables.countFinds(jobId, 'open')
      : await discoveryCount(tables, job);
    const current = pageFor(page, total, POST_QUEUE_SIZE);
    const offset = current * POST_QUEUE_SIZE;
    const limit = Math.min(POST_QUEUE_SIZE, total - offset);
    if (!limit) return { posts: [], page: 0, total: 0 };
    // nextStep finishes comments first. A page may span the two pending states.
    const rows = pendingOnly ? [] : await tables.discoveryPage(jobId, offset, limit);
    if (pendingOnly && offset < comments) {
      rows.push(...await tables.pendingPage(jobId, 'comments', offset, limit));
    }
    if (pendingOnly && rows.length < limit) {
      rows.push(...await tables.pendingPage(jobId, 'open', Math.max(0, offset - comments), limit - rows.length));
    }
    const posts = rows.map(({ postId, creatorId, title, publishedAt, order, state, skipped }) => ({
      postId, creatorId, title, order, state,
      ...(publishedAt && { publishedAt }),
      ...(skipped && { skipped }),
    }));
    return { posts, page: current, total };
  });
}

/** A stable task order lets the user browse while file states change. */
export function readFilePage(jobId: number, page: number, failedOnly: boolean): Promise<FilePage> {
  return transact(['jobs', 'tasks', 'finds'], 'readonly', async (tables) => {
    const job = Number.isSafeInteger(jobId) && jobId > 0 ? await tables.get('jobs', jobId) : null;
    if (!job) return { files: [], page: 0, total: 0 };
    const total = failedOnly
      ? await tables.countTasks(jobId, 'failed')
      : await tables.countOfJob('tasks', jobId);
    if (!total) return { files: [], page: 0, total };
    const current = pageFor(page, total, FILE_PAGE_SIZE);
    const tasks = await tables.taskPage(jobId, failedOnly, current * FILE_PAGE_SIZE, FILE_PAGE_SIZE);
    return { files: await describeFiles(tables, job, tasks), page: current, total };
  });
}

/** One lightweight lookup per distinct post, even for a long series of images. */
async function describeFiles(tables: Tables, job: Job, tasks: Task[]): Promise<FileView[]> {
  const ids = new Set(tasks.map((task) => task.postId).filter(Boolean));
  const sources = new Map(await Promise.all(
    [...ids].map(async (id) => [id, await tables.get('finds', [job.id, id])] as const),
  ));
  const single = job.scope.kind === 'post';
  const fallback = 'creatorId' in job.scope ? job.scope.creatorId : '';
  return tasks.map((task) => {
    const source = sources.get(task.postId);
    const creatorId = task.creatorId || source?.creatorId || fallback;
    const title = source?.title || (single ? job.title : '');
    const complete = task.state === 'done' || task.state === 'packed' || task.state === 'handed';
    return {
      id: task.id,
      name: task.path.at(-1) ?? '',
      postId: single || !task.postId ? null : task.postId,
      ...(task.postId && creatorId && { creatorId }),
      ...(source?.creatorName && { creatorName: source.creatorName }),
      ...(source?.creatorNumber && { creatorNumber: source.creatorNumber }),
      ...(task.postId && title && { postTitle: title }),
      kind: task.kind,
      state: task.state,
      received: task.received,
      total: complete && task.received > 0 ? task.received : task.total ?? task.size,
      retryAt: task.retryAt,
      trouble: task.trouble,
    };
  });
}

/** What needs attention comes first, so that it is shown in any case. */
const SHOWN_FIRST: TaskState[] = [
  'moving',
  'starting',
  'failed',
  'retrying',
  'waiting',
  'packed',
  'handed',
  'done',
  'skipped',
  'canceled',
];

async function viewJob(tables: Tables, job: Job, all: Job[], now: number): Promise<JobView> {
  const counts = {} as Record<TaskState, number>;
  const tasks: Task[] = [];
  for (const state of SHOWN_FIRST) {
    counts[state] = await tables.countTasks(job.id, state);
    const room = FILES_SHOWN - tasks.length;
    // A limit of zero would mean no limit.
    if (room > 0 && counts[state] > 0) {
      tasks.push(...(await tables.tasksOfJobIn(job.id, state, room)));
    }
  }
  // Canceling the browser prompt leaves the contents packed. Keep the ZIP's
  // retry button reachable even when those files fill the whole list.
  if (counts.packed && counts.canceled && tasks.length === FILES_SHOWN) {
    const canceled = await tables.tasksOfJobIn(job.id, 'canceled');
    const archives = canceled.filter((task) => task.kind === 'archive');
    const shown = new Set(tasks.map(({ id }) => id));
    tasks.unshift(...archives.filter(({ id }) => !shown.has(id)).slice(0, FILES_SHOWN));
    tasks.length = FILES_SHOWN;
  }
  tasks.sort((a, b) => a.id - b.id);

  const showPosts =
    !job.choosing && job.scope.kind !== 'post' &&
    (job.collect === 'collecting' || job.collect === 'paused');
  const pendingPosts: JobView['pendingPosts'] = [];
  let read = job.found;
  // Match nextStep: finish the current post's comments before starting another post.
  for (const state of ['comments', 'open'] as const) {
    const count = await tables.countFinds(job.id, state);
    read -= count;
    const room = POSTS_SHOWN - pendingPosts.length;
    if (!showPosts || count === 0 || room === 0) continue;
    for (const { postId, creatorId, title } of await tables.findsIn(job.id, state, room)) {
      pendingPosts.push({ postId, creatorId, title, comments: state === 'comments' });
    }
  }

  const interrupted = isInterrupted(job, now);
  const first = await tables.ofJob('notes', job.id, NOTES_SHOWN);
  const noteCount =
    first.length < NOTES_SHOWN ? first.length : await tables.countOfJob('notes', job.id);
  const notes = noteCount > NOTES_SHOWN ? await previewNotes(tables, job, first) : first;
  return {
    id: job.id,
    scope: job.scope,
    published: job.selection.filter.published,
    title: job.title,
    collect: interrupted ? 'interrupted' : job.collect,
    pause: job.pause,
    queued: job.collect === 'collecting' && !interrupted && !goesFirst(job, all, now),
    progress: { read, found: job.found, lists: await tables.countOfJob('steps', job.id) },
    queueTotal: await discoveryCount(tables, job),
    pendingPosts,
    notes: notes.map(({ code, detail, subject }) => ({ code, detail, subject })),
    noteCount,
    filteredOut: job.filteredOut,
    leftOut: job.leftOut,
    privateWindow: job.privateWindow,
    packing: job.packing !== null,
    ...(job.savedArchives && { savedArchives: job.savedArchives }),
    counts,
    ready: job.ready,
    ...(job.readyFiles && { readyFiles: job.readyFiles }),
    ...(job.pickFirst && { pickFirst: true }),
    ...(job.choosing && { choosing: true }),
    ...(job.notChosen && { notChosen: job.notChosen }),
    ...(job.reviewFirst && { reviewFirst: true }),
    ...(job.incremental && { incremental: true }),
    files: await describeFiles(tables, job, tasks),
  };
}

/** Reserve a place for each problem, including the one that enables retrying. */
async function previewNotes(tables: Tables, job: Job, first: StoredNote[]): Promise<Note[]> {
  const codes: Note['code'][] = ['gone', 'login', 'unreadable', 'gaveUp', 'filtered', 'noComments'];
  if (job.scope.kind === 'post') codes.push('locked', 'empty');
  const samples = await Promise.all(
    codes.map((code) => first.find((note) => note.code === code) ?? tables.firstNote(job.id, code)),
  );
  const problems = samples.filter((note) => note !== undefined).sort((a, b) => a.id - b.id);
  const shown = new Set(problems.map((note) => note.id));
  return [...problems, ...first.filter((note) => !shown.has(note.id))].slice(0, NOTES_SHOWN);
}

/** Different periods for the same creator may be queued separately. */
function isSame(job: Job, request: OpenRequest): boolean {
  if (JSON.stringify(job.scope) !== JSON.stringify(request.scope)) return false;
  if (job.scope.kind !== 'creator') return true;
  const a = publishedRange(job.selection.filter.published);
  const b = publishedRange(request.selection.filter.published);
  return a.start === b.start && a.end === b.end;
}

function isBusy(job: Job, now: number): boolean {
  return job.collect === 'collecting' && !isInterrupted(job, now);
}

/** Something would be lost if the job disappeared now. */
async function isUnfinished(tables: Tables, job: Job, now: number): Promise<boolean> {
  if (job.collect === 'collecting' || job.collect === 'paused' || job.ready > 0) return true;
  return isBusy(job, now) || hasTasks(tables, job.id, [...OPEN_STATES, 'packed']);
}

/** Finished without anything the user should still see. */
async function isSettled(tables: Tables, job: Job): Promise<boolean> {
  if (job.collect === 'failed') return false;
  if (await hasTasks(tables, job.id, ['failed'])) return false;
  const notes = await tables.ofJob('notes', job.id);
  return notes.every((note) => isExpected(note, job.scope));
}

async function hasTasks(
  tables: Tables,
  jobId: number,
  states: readonly TaskState[],
): Promise<boolean> {
  for (const state of states) {
    if ((await tables.countTasks(jobId, state)) > 0) return true;
  }
  return false;
}

async function removeJob(tables: Tables, jobId: number): Promise<void> {
  if ((await tables.get('jobs', jobId))?.packing) await markUntidy(tables);
  await tables.deleteJob(jobId);
  await forgetAttempts(tables, jobId);
}

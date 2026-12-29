import type { Answer, Step } from '../core/collect/steps.ts';
import type { FileKind, TaskState, Trouble, TroubleCode } from '../core/plan/task.ts';
import type { Scope } from '../core/route/place.ts';
import type { Filter } from '../core/select/filter.ts';
import type { FileType } from '../core/select/file-type.ts';
import type { Platform } from './browser.ts';

/** Choices made for a single creator batch, separate from saved preferences. */
export interface JobTarget {
  scope: Scope;
  creator?: {
    published: Filter['published'];
    allContents: boolean;
    /** Offer a choice from the list before requesting individual posts. */
    pickFirst?: boolean;
    reviewFirst?: boolean;
    incremental?: boolean;
  };
  /** A one-off command for a single post only. */
  quick?: boolean;
}

export interface PostOption {
  postId: string;
  creatorId: string;
  title: string;
  publishedAt: string;
}

export const POST_QUEUE_SIZE = 20;

/** List metadata only, with the stable zero-based order in which the job found each post. */
export interface QueuePost {
  postId: string;
  creatorId: string;
  title: string;
  publishedAt?: string;
  order: number;
  state: 'open' | 'comments' | 'read';
  /** Left out of the scan, including posts the user did not select. */
  skipped?: boolean;
}

export interface PostQueuePage {
  posts: QueuePost[];
  /** Zero-based, clamped to the last page in the selected view. */
  page: number;
  total: number;
}

export interface CreatorRecord {
  creatorId: string;
  savedAt: number | null;
  latestPostAt: number | null;
  pinned: boolean;
}

/** Selected files before checking the download history. */
export interface ReadyFiles {
  groups: Partial<Record<FileType | 'cover' | 'text', number>>;
  known: number;
  bytes: number;
}

/** An open step of a job, with the key under which it is stored. */
export interface OpenStep {
  key: { list: number } | { post: string } | { comments: string };
  step: Step;
}

/** What a page found out about one step. */
export type Finding = Answer | { kind: 'problem'; code: ProblemCode; detail: string };

/**
 * gone: Fanbox says that it does not exist. gaveUp: every attempt failed.
 */
export type ProblemCode = 'gone' | 'login' | 'unreadable' | 'gaveUp';

/**
 * locked: no permission. empty: the post contains no files. filtered: the only
 * post of the job fails a filter, named in the detail. noComments: not all of
 * the comments could be read.
 */
export type NoteCode = ProblemCode | 'locked' | 'empty' | 'filtered' | 'noComments';

/** Expected omissions are not failures. */
export function isReadFailure(code: NoteCode): code is ProblemCode | 'noComments' {
  return code !== 'locked' && code !== 'empty' && code !== 'filtered';
}

/** No raw diagnostics, asset addresses, titles or folder paths leave the worker. */
export type JobFailure = { sources: { creatorId: string; postId: string | null }[] } & (
  | { kind: 'file'; name: string; code: TroubleCode | null }
  | { kind: 'read'; code: ProblemCode | 'noComments'; count?: number }
  | { kind: 'pause'; code: ProblemCode }
);

export interface Note {
  code: NoteCode;
  detail: string;
  /** What it is about, unless that is the whole job. */
  subject: { creatorId: string; postId: string | null; title: string } | null;
}

/** paused: only the user can decide to go on. */
export type CollectState = 'collecting' | 'paused' | 'collected' | 'failed' | 'stopped';

export interface JobView {
  id: number;
  scope: Scope;
  published: Filter['published'];
  title: string;
  /** interrupted: the page that was collecting is gone. */
  collect: CollectState | 'interrupted';
  /** Why collecting is paused. */
  pause: { code: ProblemCode; detail: string } | { code: 'user' } | null;
  /** Another job is collecting first. */
  queued: boolean;
  /** Posts read so far and found so far, and lists that are still open. */
  progress: { read: number; found: number; lists: number };
  /** Every discovery, even after choosing or stopping reduces the progress denominator. */
  queueTotal?: number;
  /** The first few posts a batch still has to read, including unfinished comments. */
  pendingPosts: { postId: string; creatorId: string; title: string; comments: boolean }[];
  /** A limited preview including each kind of problem. `noteCount` counts all notes. */
  notes: Note[];
  noteCount: number;
  /** Posts that do not meet the filter. */
  filteredOut: number;
  /** Readable posts the user left out before loading details. */
  notChosen?: number;
  /** Files that are not wanted, in posts that are. */
  leftOut: number;
  /** Started in a private window, where files that need a login may fail. */
  privateWindow: boolean;
  /** Its files go into archives. */
  packing: boolean;
  /** Included in counts.done. Old jobs may lack a breakdown. */
  savedArchives?: number;
  counts: Record<TaskState, number>;
  /** Files that will be saved once the user starts it. */
  ready: number;
  readyFiles?: ReadyFiles;
  pickFirst?: boolean;
  choosing?: boolean;
  reviewFirst?: boolean;
  incremental?: boolean;
  /** Files of interest first when there are too many to show. */
  files: FileView[];
}

export const FILE_PAGE_SIZE = 10;

export interface FilePage {
  files: FileView[];
  /** Zero-based, clamped to the last page available. */
  page: number;
  /** Count after applying the failure filter, before paging. */
  total: number;
}

export interface FileView {
  id: number;
  name: string;
  /** A generated archive can contain many creators and has no single source. */
  creatorId?: string;
  creatorName?: string;
  creatorNumber?: string;
  postTitle?: string;
  /** Identifies the post in a batch even when several files have the same name. */
  postId: string | null;
  kind: FileKind;
  state: TaskState;
  received: number;
  total: number | null;
  retryAt: number;
  trouble: Trouble | null;
}

export interface Overview {
  creators?: CreatorRecord[];
  transferRate?: number;
  platform: Platform;
  /** Newest first. */
  jobs: JobView[];
  /** Set while a failure is holding back all requests of that kind. */
  apiPausedUntil: number | null;
  downloadsPausedUntil: number | null;
  /** Saving waits until the user continues it. */
  hold: Hold | null;
  /** Received today, and the limit in bytes if there is one. */
  usedToday: number;
  dailyLimit: number | null;
  /** Files known to have been saved before. */
  historySize: number;
}

/** user: paused by hand. quota: the daily limit was reached. */
export type Hold = 'user' | 'quota';

/**
 * ask: report unfinished jobs instead of starting next to them. join: keep
 * them. replace: stop them and drop what they have not saved.
 */
export type OpenMode = 'ask' | 'join' | 'replace';

export type OpenAnswer =
  | { kind: 'opened'; jobId: number }
  /** A quick save can use this post's finished scan without another request. */
  | { kind: 'readyPost'; jobId: number }
  | { kind: 'invalidDates' }
  /** The same thing is already being collected or saved. */
  | { kind: 'alreadyRunning'; jobId: number }
  | { kind: 'unfinished' };

export function openFiles({ counts }: JobView): number {
  return counts.waiting + counts.retrying + counts.starting + counts.moving;
}

export function isWorking(job: JobView): boolean {
  return job.collect === 'collecting' || openFiles(job) > 0;
}

/** Among many posts, some without access or files are to be expected. */
export function isExpected(note: Note, scope: Scope): boolean {
  return scope.kind !== 'post' && (note.code === 'locked' || note.code === 'empty');
}

export function needsAttention(job: JobView): boolean {
  return (
    job.collect === 'interrupted' ||
    (job.collect === 'paused' && job.pause?.code !== 'user') ||
    job.counts.failed > 0 ||
    (job.counts.packed > 0 && openFiles(job) === 0) ||
    job.notes.some((note) => !isExpected(note, job.scope))
  );
}

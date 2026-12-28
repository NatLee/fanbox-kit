import type { Post } from '../core/fanbox/post.ts';
import type { FileKind, TaskState, Trouble } from '../core/plan/task.ts';
import type { Scope } from '../core/route/place.ts';
import type { Platform } from './browser.ts';

/** What a page found out about one post. */
export type Collected =
  | { kind: 'post'; post: Post }
  | { kind: 'problem'; code: ProblemCode; detail: string };

/**
 * gone: Fanbox says the post does not exist. gaveUp: every attempt failed.
 */
export type ProblemCode = 'gone' | 'login' | 'unreadable' | 'gaveUp';

/**
 * locked: no permission. empty: the post contains no files. filtered: the post
 * fails a filter, named in the detail. leftOut: this many files are not wanted.
 */
export type NoteCode = ProblemCode | 'locked' | 'empty' | 'filtered' | 'leftOut';

export interface Note {
  code: NoteCode;
  detail: string;
}

export type CollectState = 'collecting' | 'collected' | 'failed' | 'stopped';

export interface JobView {
  id: number;
  scope: Scope;
  title: string;
  /** interrupted: the page that was collecting is gone. */
  collect: CollectState | 'interrupted';
  notes: Note[];
  /** Started in a private window, where files that need a login may fail. */
  privateWindow: boolean;
  counts: Record<TaskState, number>;
  /** Files that will be saved once the user starts it. */
  ready: number;
  files: FileView[];
}

export interface FileView {
  id: number;
  name: string;
  kind: FileKind;
  state: TaskState;
  received: number;
  total: number | null;
  retryAt: number;
  trouble: Trouble | null;
}

export interface Overview {
  platform: Platform;
  /** Newest first. */
  jobs: JobView[];
  /** Set while a failure is holding back all requests of that kind. */
  apiPausedUntil: number | null;
  downloadsPausedUntil: number | null;
}

export function isWorking(job: JobView): boolean {
  const { waiting, retrying, starting, moving } = job.counts;
  return job.collect === 'collecting' || waiting + retrying + starting + moving > 0;
}

export function needsAttention(job: JobView): boolean {
  // Files left out on purpose are worth a remark, not an alarm.
  const notes = job.notes.some((note) => note.code !== 'leftOut');
  return job.collect === 'interrupted' || notes || job.counts.failed > 0;
}

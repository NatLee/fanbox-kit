/**
 * waiting → starting → moving → done, or handed when the browser cannot tell us
 * whether the file was really saved. retrying waits for retryAt. skipped was
 * saved before. packed lies ready for an archive that is not saved yet.
 */
export type TaskState =
  | 'skipped'
  | 'packed'
  | 'waiting'
  | 'starting'
  | 'moving'
  | 'retrying'
  | 'done'
  | 'handed'
  | 'failed'
  | 'canceled';

export type TroubleCode =
  | 'network'
  | 'server'
  | 'forbidden'
  | 'login'
  | 'missing'
  | 'disk'
  | 'refused'
  | 'lost';

export interface Trouble {
  code: TroubleCode;
  detail: string;
}

/** text and archive are made by us, so saving them needs no request. */
export type FileKind = 'image' | 'file' | 'cover' | 'text' | 'archive';

/**
 * pack: we fetch the file and put it into an archive. direct: it is saved by
 * itself, by the browser where that is possible.
 */
export type Mode = 'direct' | 'pack';

export interface TextContent {
  type: 'text/plain' | 'text/html';
  content: string;
}

export interface PlannedFile extends FileFacts {
  /** The content itself when the kind is text, otherwise null. */
  text: TextContent | null;
}

export interface FileFacts {
  /** Identifies the content across jobs, independent of its address. */
  assetKey: string;
  postId: string;
  kind: FileKind;
  /** The preferred address first, then smaller versions to fall back to. */
  urls: string[];
  /** Folder names followed by the file name. */
  path: string[];
  /** The template gave the same path to an earlier file, so a number was added. */
  renamed: boolean;
  size: number | null;
}

/** The content of a text is kept elsewhere, since tasks are read very often. */
export interface Task extends FileFacts {
  /** Used to update the local creator list only after a confirmed save. */
  creatorId?: string;
  publishedAt?: number;
  id: number;
  jobId: number;
  state: TaskState;
  mode: Mode;
  /** The archive a file belongs to, or that this task saves. */
  packId: number | null;
  /** Checksum of a packed file. */
  crc: number;
  urlAt: number;
  /** The blob address under which a text or archive is being saved. */
  blobUrl: string | null;
  /** Attempts for the current address. */
  attempts: number;
  retryAt: number;
  /** Proves that a report belongs to the latest attempt. */
  claim: string | null;
  claimedAt: number;
  heartbeatAt: number;
  downloadId: number | null;
  received: number;
  /** The part of `received` that the daily quota already contains. */
  counted: number;
  total: number | null;
  trouble: Trouble | null;
  /** The user wants it although it was saved before. */
  again: boolean;
  /** We paused the transfer, so it is also up to us to continue it. */
  onHold: boolean;
  /**
   * The user stopped it, but the transfer may still be running. It keeps its
   * place among the active tasks until it has really ended.
   */
  stopping: boolean;
}

export type NewTask = Omit<Task, 'id'>;

export const ACTIVE_STATES = ['starting', 'moving'] as const satisfies TaskState[];
export const OPEN_STATES = [
  'waiting',
  'retrying',
  ...ACTIVE_STATES,
] as const satisfies TaskState[];

export function isActive(task: Task): boolean {
  return (ACTIVE_STATES as readonly TaskState[]).includes(task.state);
}

export function isOpen(task: Task): boolean {
  return (OPEN_STATES as readonly TaskState[]).includes(task.state);
}

export function isLocal(task: Task): boolean {
  return task.kind === 'text' || task.kind === 'archive';
}

/** The address the browser is saving from. */
export function sourceOf(task: Task): string {
  return task.blobUrl ?? task.urls[task.urlAt] ?? '';
}

export function newTask(jobId: number, file: PlannedFile, mode: Mode = 'direct'): NewTask {
  const { text: _, ...facts } = file;
  return {
    ...facts,
    jobId,
    state: 'waiting',
    mode,
    packId: null,
    crc: 0,
    urlAt: 0,
    blobUrl: null,
    attempts: 0,
    retryAt: 0,
    claim: null,
    claimedAt: 0,
    heartbeatAt: 0,
    downloadId: null,
    received: 0,
    counted: 0,
    total: file.size,
    trouble: null,
    again: false,
    onHold: false,
    stopping: false,
  };
}

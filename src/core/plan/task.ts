/**
 * waiting → starting → moving → done, or handed when the browser cannot tell us
 * whether the file was really saved. retrying waits for retryAt.
 */
export type TaskState =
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

export type FileKind = 'image' | 'file' | 'cover';

export interface PlannedFile {
  /** Identifies the content across jobs, independent of its address. */
  assetKey: string;
  kind: FileKind;
  /** The preferred address first, then smaller versions to fall back to. */
  urls: string[];
  /** Folder names followed by the file name. */
  path: string[];
  /** The template gave the same path to an earlier file, so a number was added. */
  renamed: boolean;
  size: number | null;
}

export interface Task extends PlannedFile {
  id: number;
  jobId: number;
  state: TaskState;
  urlAt: number;
  /** Attempts for the current address. */
  attempts: number;
  retryAt: number;
  /** Proves that a report belongs to the latest attempt. */
  claim: string | null;
  claimedAt: number;
  heartbeatAt: number;
  downloadId: number | null;
  received: number;
  total: number | null;
  trouble: Trouble | null;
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

export function newTask(jobId: number, file: PlannedFile): NewTask {
  return {
    ...file,
    jobId,
    state: 'waiting',
    urlAt: 0,
    attempts: 0,
    retryAt: 0,
    claim: null,
    claimedAt: 0,
    heartbeatAt: 0,
    downloadId: null,
    received: 0,
    total: file.size,
    trouble: null,
    stopping: false,
  };
}

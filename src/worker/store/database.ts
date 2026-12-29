import type { Post } from '../../core/fanbox/post.ts';
import type { HistoryEntry } from '../../core/history/format.ts';
import type { Mode, NewTask, Task, TaskState, TextContent } from '../../core/plan/task.ts';
import type { Scope } from '../../core/route/place.ts';
import type { Step } from '../../core/collect/steps.ts';
import type { CollectState, JobView, Note, QueuePost, ReadyFiles } from '../../shared/jobs.ts';
import type { Selection } from '../../core/plan/files.ts';

/** The page that collects a job. */
export interface Runner {
  /** New for every page load. */
  id: string;
  tabId: number;
  /** Tab numbers only mean something until the browser is closed. */
  session: string;
  /** The page announced that it is going away. */
  left: boolean;
}

export interface Job {
  id: number;
  scope: Scope;
  title: string;
  collect: CollectState;
  pause: JobView['pause'];
  runner: Runner | null;
  /** Last sign of life of the runner. */
  seenAt: number;
  privateWindow: boolean;
  grabbedAt: number;
  /** What to save, as it was set when the job began. */
  selection: Selection;
  /** Files of posts that are not queued yet. They get their names then. */
  ready: number;
  readyFiles?: ReadyFiles;
  /** An explicit preview must never auto-start, even after a handover. */
  reviewFirst?: boolean;
  /** Creator list only. Once all pages are in, wait for explicit post IDs. */
  pickFirst?: boolean;
  choosing?: boolean;
  notChosen?: number;
  incremental?: boolean;
  quick?: boolean;
  /** Posts in a row for which every attempt failed. */
  strikes: number;
  /** Counts posts in the order in which they were found. */
  found: number;
  filteredOut: number;
  leftOut: number;
  /** Set when files go into archives of at most this size. */
  packing: { limit: number; name: string } | null;
  /** Archives sealed so far, for their names. */
  archives: number;
  /** Confirmed outer ZIP saves, distinct from files uploaded by the creator. */
  savedArchives?: number;
  /** Replaced by another job: nothing it still brings is wanted. */
  dropped: boolean;
  told: Told;
}

/** What the user knows about a job. user: they ended it themselves. */
export type Told = 'finished' | 'ready' | 'attention' | 'user' | null;

export interface StoredPost {
  jobId: number;
  order: number;
  post: Post;
  /** partial: comments are still being read. queued: its files are tasks now. */
  state: 'partial' | 'ready' | 'queued';
}

/** What a task of the kind text will write. */
export type StoredText = TextContent & { taskId: number; jobId: number };

/** An open request for a list. */
export interface StoredStep {
  id: number;
  jobId: number;
  step: Step;
}

/** A post the job came across. Remembering it prevents reading it twice. */
export interface Find extends QueuePost {
  jobId: number;
  /** File lists should never need to load a post body or its comments. */
  creatorName?: string;
  creatorNumber?: string;
  /** The next page of comments, while the state is comments. */
  request: string | null;
}

export type StoredNote = Note & { id: number; jobId: number };

/** Files that end up in the same archive. */
export interface Pack {
  id: number;
  jobId: number;
  count: number;
  /** Size of the archive so far. */
  bytes: number;
  /** Complete, so a task of the kind archive saves it. */
  sealed: boolean;
}

interface Rows {
  jobs: Job;
  steps: StoredStep;
  finds: Find;
  notes: StoredNote;
  posts: StoredPost;
  tasks: Task;
  texts: StoredText;
  packs: Pack;
  history: HistoryEntry;
  /** Single values such as the request permit. */
  meta: { name: string; value: unknown };
}

type StoreName = keyof Rows;

const NAME = 'fanboxkit';
const VERSION = 7;

export const ALL_STORES: StoreName[] = [
  'jobs',
  'steps',
  'finds',
  'notes',
  'posts',
  'tasks',
  'texts',
  'packs',
  'history',
  'meta',
];

let connection: Promise<IDBDatabase> | null = null;

/**
 * Runs `work` in one transaction: all of its changes are kept, or none. The
 * work may only await the tables it is given, or the transaction ends early.
 */
export async function transact<T>(
  stores: StoreName[],
  mode: IDBTransactionMode,
  work: (tables: Tables) => Promise<T>,
): Promise<T> {
  connection ??= connect();
  const transaction = (await connection).transaction(stores, mode);
  const finished = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('transaction aborted'));
  });
  finished.catch(() => {});
  try {
    const value = await work(new Tables(transaction));
    await finished;
    return value;
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      // It already ended.
    }
    throw error;
  }
}

export class Tables {
  readonly #transaction: IDBTransaction;

  constructor(transaction: IDBTransaction) {
    this.#transaction = transaction;
  }

  get<S extends StoreName>(store: S, key: IDBValidKey): Promise<Rows[S] | undefined> {
    return result(this.#transaction.objectStore(store).get(key));
  }

  all<S extends StoreName>(store: S): Promise<Rows[S][]> {
    return result(this.#transaction.objectStore(store).getAll());
  }

  put<S extends StoreName>(store: S, row: Rows[S]): Promise<IDBValidKey> {
    return result(this.#transaction.objectStore(store).put(row));
  }

  async addJob(job: Omit<Job, 'id'>): Promise<number> {
    return (await result(this.#transaction.objectStore('jobs').add(job))) as number;
  }

  async addTask(task: NewTask): Promise<number> {
    return (await result(this.#transaction.objectStore('tasks').add(task))) as number;
  }

  addStep(step: Omit<StoredStep, 'id'>): Promise<IDBValidKey> {
    return result(this.#transaction.objectStore('steps').add(step));
  }

  addNote(note: Omit<StoredNote, 'id'>): Promise<IDBValidKey> {
    return result(this.#transaction.objectStore('notes').add(note));
  }

  async addPack(pack: Omit<Pack, 'id'>): Promise<number> {
    return (await result(this.#transaction.objectStore('packs').add(pack))) as number;
  }

  async delete(store: 'steps' | 'notes' | 'packs' | 'tasks', id: number): Promise<void> {
    await result(this.#transaction.objectStore(store).delete(id));
  }

  /** The files of an archive, in the order in which they were planned. */
  async filesOfPack(packId: number): Promise<Task[]> {
    const index = this.#transaction.objectStore('tasks').index('pack');
    return (await result<Task[]>(index.getAll(packId))).filter(({ kind }) => kind !== 'archive');
  }

  /** In the order in which they were planned. */
  tasksByMode(mode: Mode, state: TaskState, limit?: number): Promise<Task[]> {
    const index = this.#transaction.objectStore('tasks').index('modeState');
    return result(index.getAll([mode, state], limit));
  }

  countByMode(mode: Mode, state: TaskState): Promise<number> {
    return result(this.#transaction.objectStore('tasks').index('modeState').count([mode, state]));
  }

  countOfJobByMode(jobId: number, mode: Mode, state: TaskState): Promise<number> {
    const index = this.#transaction.objectStore('tasks').index('jobModeState');
    return result(index.count([jobId, mode, state]));
  }

  /** Oldest first. */
  ofJob<S extends 'steps' | 'notes' | 'tasks' | 'packs'>(
    store: S,
    jobId: number,
    limit?: number,
  ): Promise<Rows[S][]> {
    return result(this.#transaction.objectStore(store).index('job').getAll(jobId, limit));
  }

  countOfJob(store: 'steps' | 'notes' | 'tasks', jobId: number): Promise<number> {
    return result(this.#transaction.objectStore(store).index('job').count(jobId));
  }

  firstNote(jobId: number, code: Note['code']): Promise<StoredNote | undefined> {
    return result(this.#transaction.objectStore('notes').index('jobCode').get([jobId, code]));
  }

  tasksOfJobIn(jobId: number, state: TaskState, limit?: number): Promise<Task[]> {
    const index = this.#transaction.objectStore('tasks').index('jobState');
    return result(index.getAll([jobId, state], limit));
  }

  countTasks(jobId: number, state: TaskState): Promise<number> {
    const index = this.#transaction.objectStore('tasks').index('jobState');
    return result(index.count([jobId, state]));
  }

  /** Both indexes order equal keys by task ID. Skip earlier pages inside IndexedDB. */
  taskPage(jobId: number, failedOnly: boolean, offset: number, limit: number): Promise<Task[]> {
    const store = this.#transaction.objectStore('tasks');
    const request = failedOnly
      ? store.index('jobState').openCursor([jobId, 'failed'])
      : store.index('job').openCursor(jobId);
    return cursorPage(request, offset, limit);
  }

  /** In the order in which they were found. */
  findsIn(jobId: number, state: Find['state'], limit?: number): Promise<Find[]> {
    const index = this.#transaction.objectStore('finds').index('jobState');
    return result(index.getAll(within(jobId, state), limit));
  }

  countFinds(jobId: number, state?: Find['state']): Promise<number> {
    const index = this.#transaction.objectStore('finds').index('jobState');
    return result(index.count(state ? within(jobId, state) : within(jobId)));
  }

  /** Discoveries retain their original consecutive order even when they change state. */
  async discoveryPage(jobId: number, offset: number, limit: number): Promise<Find[]> {
    const index = this.#transaction.objectStore('finds').index('jobState');
    const groups = await Promise.all((['open', 'comments', 'read'] as const).map((state) => {
      const range = IDBKeyRange.bound([jobId, state, offset], [jobId, state, offset + limit], false, true);
      return result<Find[]>(index.getAll(range, limit));
    }));
    return groups.flat().sort((a, b) => a.order - b.order);
  }

  /** The pending queue has gaps in discovery order. Skip them within the index. */
  pendingPage(jobId: number, state: 'comments' | 'open', offset: number, limit: number): Promise<Find[]> {
    if (offset === 0) return this.findsIn(jobId, state, limit);
    const index = this.#transaction.objectStore('finds').index('jobState');
    return cursorPage(index.openCursor(within(jobId, state)), offset, limit);
  }

  /** In the order in which they were found. */
  unqueuedPosts(jobId: number): Promise<StoredPost[]> {
    const index = this.#transaction.objectStore('posts').index('jobState');
    return result(index.getAll(within(jobId, 'ready')));
  }

  /** Let a review discard bodies and comments in small batches, in discovery order. */
  async visitUnqueuedPosts(jobId: number, visit: (row: StoredPost) => void): Promise<void> {
    const index = this.#transaction.objectStore('posts').index('jobState');
    const limit = 100;
    let range = within(jobId, 'ready');
    while (true) {
      const rows = await result<StoredPost[]>(index.getAll(range, limit));
      rows.forEach(visit);
      if (rows.length < limit) return;
      const after = rows.at(-1)!.order;
      range = IDBKeyRange.bound([jobId, 'ready', after], [jobId, 'ready', []], true);
    }
  }

  /** The same post from any job, oldest job first. */
  copiesOfPost(postId: string): Promise<StoredPost[]> {
    return result(this.#transaction.objectStore('posts').index('post').getAll(postId));
  }

  /** In the order in which they were planned. */
  tasksIn(state: TaskState, limit?: number): Promise<Task[]> {
    return result(this.#transaction.objectStore('tasks').index('state').getAll(state, limit));
  }

  /** In the order of their keys, beginning after the given one. */
  historyAfter(assetKey: string | null, limit: number): Promise<HistoryEntry[]> {
    const range = assetKey === null ? null : IDBKeyRange.lowerBound(assetKey, true);
    return result(this.#transaction.objectStore('history').getAll(range, limit));
  }

  historySize(): Promise<number> {
    return result(this.#transaction.objectStore('history').count());
  }

  async clearHistory(): Promise<void> {
    await result(this.#transaction.objectStore('history').clear());
  }

  async single<V>(name: string, fallback: V): Promise<V> {
    return ((await this.get('meta', name))?.value as V | undefined) ?? fallback;
  }

  async setSingle(name: string, value: unknown): Promise<void> {
    await this.put('meta', { name, value });
  }

  async withPrefix<T>(prefix: string): Promise<T[]> {
    const store = this.#transaction.objectStore('meta');
    const rows: Rows['meta'][] = await result(store.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff')));
    return rows.map((row) => row.value as T);
  }

  async removeSingle(name: string): Promise<void> {
    await result(this.#transaction.objectStore('meta').delete(name));
  }

  async deleteJob(jobId: number): Promise<void> {
    await result(this.#transaction.objectStore('jobs').delete(jobId));
    for (const name of ['posts', 'finds'] as const) {
      await result(this.#transaction.objectStore(name).delete(within(jobId)));
    }
    for (const name of ['steps', 'notes', 'tasks', 'texts', 'packs'] as const) {
      const store = this.#transaction.objectStore(name);
      for (const key of await result(store.index('job').getAllKeys(jobId))) {
        await result(store.delete(key));
      }
    }
  }
}

/** All keys that begin with these values. Arrays sort after everything else. */
function within(...values: (string | number)[]): IDBKeyRange {
  return IDBKeyRange.bound(values, [...values, []]);
}

/** Lets tests pretend that the worker was stopped and started again. */
export async function disconnect(): Promise<void> {
  const open = connection;
  connection = null;
  (await open)?.close();
}

function connect(): Promise<IDBDatabase> {
  const request = indexedDB.open(NAME, VERSION);
  request.onupgradeneeded = ({ oldVersion }) => {
    const transaction = request.transaction!;
    if (oldVersion < 6) createLayout(request.result, transaction);
    // Version 6 jobs can continue unchanged. IndexedDB indexes existing notes, too.
    if (oldVersion < 7) transaction.objectStore('notes').createIndex('jobCode', ['jobId', 'code']);
  };
  return result(request).then(
    (database) => {
      const reset = () => {
        connection = null;
      };
      database.onclose = reset;
      // A newer version of the extension wants to change the layout.
      database.onversionchange = () => {
        database.close();
        reset();
      };
      return database;
    },
    (error: unknown) => {
      connection = null;
      throw error;
    },
  );
}

/** New installs and pre-6 databases share a layout, preserving history and account limits. */
function createLayout(database: IDBDatabase, transaction: IDBTransaction): void {
  for (const name of [...database.objectStoreNames]) {
    if (name !== 'history' && name !== 'meta') database.deleteObjectStore(name);
  }
  if (!database.objectStoreNames.contains('history')) {
    database.createObjectStore('history', { keyPath: 'assetKey' });
  }
  if (!database.objectStoreNames.contains('meta')) {
    database.createObjectStore('meta', { keyPath: 'name' });
  }
  database.createObjectStore('jobs', { keyPath: 'id', autoIncrement: true });
  const posts = database.createObjectStore('posts', { keyPath: ['jobId', 'order'] });
  posts.createIndex('post', 'post.id');
  posts.createIndex('jobState', ['jobId', 'state', 'order']);
  const texts = database.createObjectStore('texts', { keyPath: 'taskId' });
  texts.createIndex('job', 'jobId');
  const finds = database.createObjectStore('finds', { keyPath: ['jobId', 'postId'] });
  finds.createIndex('jobState', ['jobId', 'state', 'order']);
  for (const name of ['steps', 'notes', 'tasks', 'packs']) {
    const store = database.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
    store.createIndex('job', 'jobId');
  }
  const tasks = transaction.objectStore('tasks');
  tasks.createIndex('state', 'state');
  tasks.createIndex('jobState', ['jobId', 'state']);
  tasks.createIndex('modeState', ['mode', 'state']);
  tasks.createIndex('jobModeState', ['jobId', 'mode', 'state']);
  // Tasks without a pack have null here, which an index leaves out.
  tasks.createIndex('pack', 'packId');
}

/** Materialize only the requested page, even when the offset is large. */
function cursorPage<T>(
  request: IDBRequest<IDBCursorWithValue | null>, offset: number, limit: number,
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const rows: T[] = [];
    let skip = offset;
    request.onerror = () => reject(request.error ?? new Error('reading page failed'));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve(rows);
      if (skip > 0) {
        const step = Math.min(skip, 0xffffffff);
        skip -= step;
        cursor.advance(step);
        return;
      }
      rows.push(cursor.value);
      if (rows.length === limit) resolve(rows);
      else cursor.continue();
    };
  });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('database request failed'));
  });
}

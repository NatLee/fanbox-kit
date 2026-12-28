import type { Post } from '../../core/fanbox/post.ts';
import type { NewTask, Task, TaskState } from '../../core/plan/task.ts';
import type { Scope } from '../../core/route/place.ts';
import type { CollectState, Note } from '../../shared/jobs.ts';
import type { Selection } from '../../shared/settings.ts';

export interface Job {
  id: number;
  scope: Scope;
  title: string;
  collect: CollectState;
  notes: Note[];
  privateWindow: boolean;
  /** Last sign of life of the page that is collecting. */
  seenAt: number;
  grabbedAt: number;
  /** What to save, as it was set when the job began. */
  selection: Selection;
  /**
   * Files get their names when saving begins, so the templates can still be
   * changed until then. `ready` counts the files that wait for it.
   */
  saving: 'pending' | 'begun';
  ready: number;
}

export interface StoredPost {
  jobId: number;
  order: number;
  post: Post;
}

interface Rows {
  jobs: Job;
  posts: StoredPost;
  tasks: Task;
  /** Single values such as the request permit. */
  meta: { name: string; value: unknown };
}

type StoreName = keyof Rows;

const NAME = 'fanboxkit';
const VERSION = 2;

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

  addTask(task: NewTask): Promise<IDBValidKey> {
    return result(this.#transaction.objectStore('tasks').add(task));
  }

  tasksOfJob(jobId: number): Promise<Task[]> {
    return result(this.#transaction.objectStore('tasks').index('job').getAll(jobId));
  }

  /** In the order in which they were collected. */
  postsOfJob(jobId: number): Promise<StoredPost[]> {
    const range = IDBKeyRange.bound([jobId], [jobId, []]);
    return result(this.#transaction.objectStore('posts').getAll(range));
  }

  /** The same post from any job, oldest job first. */
  copiesOfPost(postId: string): Promise<StoredPost[]> {
    return result(this.#transaction.objectStore('posts').index('post').getAll(postId));
  }

  /** In the order in which they were planned. */
  tasksIn(state: TaskState, limit?: number): Promise<Task[]> {
    return result(this.#transaction.objectStore('tasks').index('state').getAll(state, limit));
  }

  async single<V>(name: string, fallback: V): Promise<V> {
    return ((await this.get('meta', name))?.value as V | undefined) ?? fallback;
  }

  async setSingle(name: string, value: unknown): Promise<void> {
    await this.put('meta', { name, value });
  }

  async deleteJob(jobId: number): Promise<void> {
    await result(this.#transaction.objectStore('jobs').delete(jobId));
    const posts = this.#transaction.objectStore('posts');
    await result(posts.delete(IDBKeyRange.bound([jobId], [jobId, []])));
    const tasks = this.#transaction.objectStore('tasks');
    for (const key of await result(tasks.index('job').getAllKeys(jobId))) {
      await result(tasks.delete(key));
    }
  }
}

/** Lets tests pretend that the worker was stopped and started again. */
export async function disconnect(): Promise<void> {
  const open = connection;
  connection = null;
  (await open)?.close();
}

function connect(): Promise<IDBDatabase> {
  const request = indexedDB.open(NAME, VERSION);
  request.onupgradeneeded = () => {
    const database = request.result;
    // Nothing was released yet, so data of older layouts is simply dropped.
    for (const name of [...database.objectStoreNames]) database.deleteObjectStore(name);
    database.createObjectStore('jobs', { keyPath: 'id', autoIncrement: true });
    const posts = database.createObjectStore('posts', { keyPath: ['jobId', 'order'] });
    posts.createIndex('post', 'post.id');
    database.createObjectStore('meta', { keyPath: 'name' });
    const tasks = database.createObjectStore('tasks', { keyPath: 'id', autoIncrement: true });
    tasks.createIndex('job', 'jobId');
    tasks.createIndex('state', 'state');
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

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('database request failed'));
  });
}

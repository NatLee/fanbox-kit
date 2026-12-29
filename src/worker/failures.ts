import type { Task } from '../core/plan/task.ts';
import { isReadFailure, type JobFailure } from '../shared/jobs.ts';
import { transact, type Job, type Tables } from './store/database.ts';

type Sources = JobFailure['sources'];

/** Explicitly copy only identifiers that can form a public, parameter-free link. */
function source(creatorId: string | undefined, postId: string | null): Sources {
  if (!creatorId || !/^[a-z0-9][a-z0-9_-]{0,127}$/i.test(creatorId)) return [];
  if (postId !== null && !/^\d+$/.test(postId)) return [];
  return [{ creatorId, postId }];
}

/** Older tasks have no creator ID. Look it up from the job or its list entries. */
async function fileSources(tables: Tables, job: Job, task: Task): Promise<Sources> {
  const files = task.kind === 'archive' && task.packId !== null
    ? await tables.filesOfPack(task.packId)
    : [task];
  const sources: Sources = [];
  const seen = new Set<string>();
  for (const file of files) {
    const { postId } = file;
    if (!postId || seen.has(postId)) continue;
    seen.add(postId);
    const creator = file.creatorId ?? ('creatorId' in job.scope
      ? job.scope.creatorId
      : (await tables.get('finds', [job.id, postId]))?.creatorId);
    sources.push(...source(creator, postId));
  }
  return sources;
}

/** An error pause leaves its list, post or comments open, without writing a note. */
async function pausedSources(tables: Tables, jobId: number): Promise<Sources> {
  const [list] = await tables.ofJob('steps', jobId, 1);
  if (list) return 'creatorId' in list.step ? source(list.step.creatorId, null) : [];
  for (const state of ['comments', 'open'] as const) {
    const [pending] = await tables.findsIn(jobId, state, 1);
    if (pending) return source(pending.creatorId, pending.postId);
  }
  return [];
}

/** A single snapshot, independent of the overview's limits on tasks and notes. */
export function readFailures(jobId: number): Promise<JobFailure[]> {
  return transact(['jobs', 'tasks', 'finds', 'notes', 'steps'], 'readonly', async (tables) => {
    const job = await tables.get('jobs', jobId);
    if (!job) return [];
    const { pause, scope } = job;
    const fallback = 'creatorId' in scope
      ? source(scope.creatorId, scope.kind === 'post' ? scope.postId : null)
      : [];
    const rows: JobFailure[] = [];
    for (const task of await tables.tasksOfJobIn(jobId, 'failed')) {
      const sources = await fileSources(tables, job, task);
      const base = task.path.at(-1) ?? '';
      // A filename template may have picked up a pasted address or signed query.
      const unsafe = /[\\/?:]|https?___|\S+@\S+\.|(?:token|password|cookie|signature|authorization|key)=/i;
      const name = unsafe.test(base) ? '' : base;
      rows.push({
        kind: 'file', code: task.trouble?.code ?? null, name,
        sources: sources.length ? sources : fallback,
      });
    }
    for (const { code, subject, detail } of await tables.ofJob('notes', jobId)) {
      if (!isReadFailure(code)) continue;
      const sources = subject ? source(subject.creatorId, subject.postId) : fallback;
      // A damaged list page can have a count but no individual post identifiers.
      const count = code === 'unreadable' && !subject && scope.kind !== 'post' && /^\d{1,6}$/.test(detail)
        ? Number(detail) : 0;
      rows.push({ kind: 'read', code, sources, ...(count > 0 && { count }) });
    }
    if (pause && pause.code !== 'user') {
      const sources = await pausedSources(tables, jobId);
      rows.push({ kind: 'pause', code: pause.code, sources: sources.length ? sources : fallback });
    }
    return rows;
  });
}

import { entryBytes, MOST_ENTRIES } from '../core/archive/zip.ts';
import type { SaveOutcome } from '../core/pacing/shipment.ts';
import { newTask, OPEN_STATES, type Task } from '../core/plan/task.ts';
import type { ArchiveEntry } from '../shared/archive.ts';
import { rememberSaved } from './history.ts';
import { transact, type Pack, type Tables } from './store/database.ts';
import { surroundings } from './surroundings.ts';

/** Set when kept contents may have become useless. */
const UNTIDY = 'untidy';

/** Assigns a packed file to the open archive of its job. */
export async function placeInPack(tables: Tables, task: Task): Promise<Task> {
  const job = await tables.get('jobs', task.jobId);
  if (!job?.packing || job.dropped) {
    await markUntidy(tables);
    return { ...task, state: 'canceled' };
  }
  const bytes = entryBytes(task.path, task.received);
  let pack = await openPack(tables, task.jobId);
  const split = job.packing.limit !== Number.MAX_SAFE_INTEGER;
  if (pack && split && (pack.bytes + bytes > job.packing.limit || pack.count >= MOST_ENTRIES)) {
    await seal(tables, pack);
    pack = undefined;
  }
  if (!pack) {
    const fresh = { jobId: task.jobId, count: 0, bytes: 0, sealed: false };
    pack = { ...fresh, id: await tables.addPack(fresh) };
  }
  await tables.put('packs', { ...pack, count: pack.count + 1, bytes: pack.bytes + bytes });
  return { ...task, packId: pack.id };
}

/** Seals the last archive once no more files are on their way to it. */
export async function sealIfComplete(tables: Tables, jobId: number): Promise<void> {
  const pack = await openPack(tables, jobId);
  if (!pack) return;
  for (const state of OPEN_STATES) {
    if ((await tables.countOfJobByMode(jobId, 'pack', state)) > 0) return;
  }
  await seal(tables, pack);
}

/** From now on the archive is a file like any other that has to be saved. */
async function seal(tables: Tables, pack: Pack): Promise<void> {
  const job = (await tables.get('jobs', pack.jobId))!;
  await tables.put('packs', { ...pack, sealed: true });
  const archives = job.archives + 1;
  await tables.put('jobs', { ...job, archives });
  const suffix = archives === 1 ? '' : ` (${archives})`;
  const file = {
    assetKey: `archive:${pack.id}`,
    postId: '',
    kind: 'archive' as const,
    urls: [],
    path: [`${job.packing!.name}${suffix}.zip`],
    renamed: false,
    size: pack.bytes,
    text: null,
  };
  await tables.addTask({ ...newTask(pack.jobId, file), packId: pack.id });
}

export function readArchive(task: Task): Promise<ArchiveEntry[]> {
  return transact(['tasks'], 'readonly', async (tables) => {
    const files = await tables.filesOfPack(task.packId!);
    return files
      .filter(({ state }) => state === 'packed')
      .map(({ id, path, crc, received, claimedAt }) => ({
        taskId: id,
        path,
        crc,
        size: received,
        savedAt: claimedAt,
      }));
  });
}

/** Only now have the files inside really been saved. */
export async function completeArchive(
  tables: Tables,
  archive: Task,
  outcome: Extract<SaveOutcome, { kind: 'saved' }>,
): Promise<void> {
  for (const file of await tables.filesOfPack(archive.packId!)) {
    if (file.state !== 'packed') continue;
    const { confirmed } = outcome;
    await rememberSaved(tables, file, { kind: 'saved', bytes: file.received, confirmed });
    await tables.put('tasks', { ...file, state: confirmed ? 'done' : 'handed' });
  }
  await tables.delete('packs', archive.packId!);
  await markUntidy(tables);
}

/**
 * Fetches files again whose content has disappeared. Returns whether anything
 * is left for the archive itself.
 */
export async function refetchMissing(
  tables: Tables,
  archive: Task,
  missing: number[],
): Promise<boolean> {
  const pack = await tables.get('packs', archive.packId!);
  let rest = 0;
  for (const file of await tables.filesOfPack(archive.packId!)) {
    if (file.state !== 'packed') continue;
    if (!missing.includes(file.id)) {
      rest++;
      continue;
    }
    await tables.put('tasks', { ...file, state: 'waiting', packId: null, attempts: 0, retryAt: 0 });
  }
  if (rest === 0) await tables.delete('packs', archive.packId!);
  else if (pack) await tables.put('packs', { ...pack, count: rest });
  return rest > 0;
}

/** Gives up everything that was packed for a job but not saved. */
export async function dropPacks(tables: Tables, jobId: number): Promise<void> {
  for (const file of await tables.tasksOfJobIn(jobId, 'packed')) {
    await tables.put('tasks', { ...file, state: 'canceled' });
  }
  for (const pack of await tables.ofJob('packs', jobId)) await tables.delete('packs', pack.id);
  await markUntidy(tables);
}

export function hasPackWork(): Promise<boolean> {
  return transact(['tasks'], 'readonly', async (tables) => {
    for (const state of OPEN_STATES) {
      if ((await tables.countByMode('pack', state)) > 0) return true;
    }
    return false;
  });
}

/** Numbers of the contents still needed, or null when nothing has to be done. */
export function readKept(): Promise<{ ids: number[]; before: number } | null> {
  return transact(['tasks', 'meta'], 'readonly', async (tables) => {
    if (!(await tables.single(UNTIDY, false))) return null;
    const ids: number[] = [];
    for (const state of ['packed', ...OPEN_STATES] as const) {
      ids.push(...(await tables.tasksByMode('pack', state)).map(({ id }) => id));
    }
    return { ids, before: surroundings.now() };
  });
}

export function noteTidied(): Promise<void> {
  return transact(['meta'], 'readwrite', (tables) => tables.setSingle(UNTIDY, false));
}

export function markUntidy(tables: Tables): Promise<void> {
  return tables.setSingle(UNTIDY, true);
}

async function openPack(tables: Tables, jobId: number): Promise<Pack | undefined> {
  return (await tables.ofJob('packs', jobId)).find((pack) => !pack.sealed);
}

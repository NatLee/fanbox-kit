import { entryBytes, MOST_ENTRIES } from '../core/archive/zip.ts';
import type { SaveOutcome } from '../core/pacing/shipment.ts';
import { newTask, OPEN_STATES, type Task } from '../core/plan/task.ts';
import type { ArchiveEntry } from '../shared/archive.ts';
import { rememberSaved } from './history.ts';
import { recordCreator } from './creators.ts';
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
  // A replacement for missing content already belongs to a sealed single ZIP.
  if (task.packId !== null) return task;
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

/** Seals the last archive and releases any that were waiting for replacements. */
export async function sealIfComplete(tables: Tables, jobId: number): Promise<void> {
  for (const state of OPEN_STATES) {
    if ((await tables.countOfJobByMode(jobId, 'pack', state)) > 0) return;
  }
  const pack = await openPack(tables, jobId);
  if (pack) await seal(tables, pack);
  // Only an archive awaiting repairs can be packed in the direct lane.
  for (const archive of await tables.tasksByMode('direct', 'packed')) {
    if (archive.jobId !== jobId) continue;
    let size = 0;
    for (const file of await tables.filesOfPack(archive.packId!)) {
      if (file.state === 'packed') size += entryBytes(file.path, file.received);
      // A failed, canceled or separately downloaded file is no longer a member.
      else await tables.put('tasks', { ...file, packId: null });
    }
    if (size > 0) {
      await tables.put('tasks', { ...archive, state: 'waiting', size, total: size });
    } else {
      await tables.delete('tasks', archive.id);
      await tables.delete('packs', archive.packId!);
    }
  }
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
  const creators = new Map<string, Task>();
  const savedAt = surroundings.now();
  const published = (file: Task) => file.publishedAt && file.publishedAt <= savedAt ? file.publishedAt : 0;
  for (const file of await tables.filesOfPack(archive.packId!)) {
    if (file.state !== 'packed') continue;
    const { confirmed } = outcome;
    await rememberSaved(tables, file, { kind: 'saved', bytes: file.received, confirmed });
    if (confirmed && file.creatorId) {
      const earlier = creators.get(file.creatorId);
      if (!earlier || published(file) > published(earlier)) {
        creators.set(file.creatorId, file);
      }
    }
    await tables.put('tasks', { ...file, state: confirmed ? 'done' : 'handed' });
  }
  for (const file of creators.values()) await recordCreator(tables, file, savedAt);
  if (outcome.confirmed) {
    const job = await tables.get('jobs', archive.jobId);
    if (job?.savedArchives !== undefined) {
      await tables.put('jobs', { ...job, savedArchives: job.savedArchives + 1 });
    }
  }
  await tables.delete('packs', archive.packId!);
  await markUntidy(tables);
}

/**
 * Fetches files again whose content has disappeared. Returns whether the
 * archive should retry immediately with what remains.
 */
export async function refetchMissing(
  tables: Tables,
  archive: Task,
  missing: number[],
): Promise<boolean> {
  const pack = await tables.get('packs', archive.packId!);
  if (!pack) {
    // The job was replaced while the workshop was checking its files.
    await tables.delete('tasks', archive.id);
    return false;
  }
  const job = await tables.get('jobs', archive.jobId);
  const together = job?.packing?.limit === Number.MAX_SAFE_INTEGER;
  const lost = new Set(missing);
  let rest = 0;
  for (const file of await tables.filesOfPack(archive.packId!)) {
    if (file.state !== 'packed') continue;
    if (!lost.has(file.id)) {
      rest++;
      continue;
    }
    const packId = together ? archive.packId : null;
    await tables.put('tasks', { ...file, state: 'waiting', packId, attempts: 0, retryAt: 0 });
  }
  if (together) {
    // Keep the original task and name out of circulation until its missing
    // files return. Other batches of this job may have their own open pack.
    await tables.put('tasks', { ...archive, state: 'packed', claim: null, attempts: 0, retryAt: 0 });
    return false;
  }
  if (rest === 0) {
    await tables.delete('tasks', archive.id);
    await tables.delete('packs', archive.packId!);
    return false;
  }
  await tables.put('packs', { ...pack, count: rest });
  return true;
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

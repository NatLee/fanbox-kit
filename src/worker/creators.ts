import type { Task } from '../core/plan/task.ts';
import type { CreatorRecord } from '../shared/jobs.ts';
import { transact, type Tables } from './store/database.ts';

const PREFIX = 'creator/';
export const TRANSFER_RATE = 'download-bytes-per-second';

function valid(id: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id);
}

export async function creatorRecords(tables: Tables): Promise<CreatorRecord[]> {
  const rows = await tables.withPrefix<CreatorRecord>(PREFIX);
  return rows.sort((a, b) =>
    Number(b.pinned) - Number(a.pinned) ||
    (b.savedAt ?? 0) - (a.savedAt ?? 0) ||
    a.creatorId.localeCompare(b.creatorId),
  );
}

function current(tables: Tables, creatorId: string): Promise<CreatorRecord> {
  return tables.single<CreatorRecord>(PREFIX + creatorId, {
    creatorId, savedAt: null, latestPostAt: null, pinned: false,
  });
}

export async function editCreator(creatorId: string, operation: 'pin' | 'unpin' | 'remove') {
  if (!valid(creatorId)) throw new Error('Invalid creator ID');
  return transact(['meta'], 'readwrite', async (tables) => {
    if (operation === 'remove') return tables.removeSingle(PREFIX + creatorId);
    const record = await current(tables, creatorId);
    if (operation === 'unpin' && record.savedAt === null) return tables.removeSingle(PREFIX + creatorId);
    await tables.setSingle(PREFIX + creatorId, { ...record, pinned: operation === 'pin' });
  });
}

/** Keep downloads and publication dates separate. A late retry must not move the cursor back. */
export async function recordCreator(tables: Tables, task: Task, savedAt: number): Promise<void> {
  const id = task.creatorId;
  if (!id || !valid(id) || (await tables.get('jobs', task.jobId))?.privateWindow !== false) return;
  const record = await current(tables, id);
  const stamp = task.publishedAt;
  if (stamp && Number.isFinite(stamp) && stamp > (record.latestPostAt ?? 0) && stamp <= savedAt) {
    record.latestPostAt = stamp;
  }
  record.savedAt = savedAt;
  await tables.setSingle(PREFIX + id, record);
}

export async function clearCreatorDates(tables: Tables): Promise<void> {
  for (const { creatorId, pinned } of await creatorRecords(tables)) {
    if (pinned) {
      await tables.setSingle(PREFIX + creatorId, { creatorId, pinned, savedAt: null, latestPostAt: null });
    } else await tables.removeSingle(PREFIX + creatorId);
  }
  await tables.removeSingle(TRANSFER_RATE);
}

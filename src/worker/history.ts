import { readEntry, type HistoryEntry } from '../core/history/format.ts';
import type { SaveOutcome } from '../core/pacing/shipment.ts';
import type { Task } from '../core/plan/task.ts';
import { transact, type Tables } from './store/database.ts';
import { surroundings } from './surroundings.ts';
import { clearCreatorDates } from './creators.ts';

/** Messages have a size limit, so the history travels in pieces. */
const PIECE = 5_000;

export async function rememberSaved(
  tables: Tables,
  task: Task,
  outcome: Extract<SaveOutcome, { kind: 'saved' }>,
): Promise<void> {
  const savedAt = surroundings.now();
  await tables.put('history', {
    assetKey: task.assetKey,
    postId: task.postId,
    size: outcome.bytes,
    savedAt,
    confirmed: outcome.confirmed,
  });
}

export async function wasSaved(tables: Tables, assetKey: string): Promise<boolean> {
  return (await tables.get('history', assetKey)) !== undefined;
}

export function readHistoryAfter(assetKey: string | null): Promise<HistoryEntry[]> {
  return transact(['history'], 'readonly', (tables) => tables.historyAfter(assetKey, PIECE));
}

/** Keeps the newer of two entries about the same file. */
export function addToHistory(entries: HistoryEntry[]): Promise<number> {
  return transact(['history'], 'readwrite', async (tables) => {
    let added = 0;
    for (const candidate of entries) {
      const entry = readEntry(candidate);
      if (!entry) continue;
      const known = await tables.get('history', entry.assetKey);
      if (!known) added++;
      if (!known || known.savedAt < entry.savedAt) await tables.put('history', entry);
    }
    return added;
  });
}

export function clearHistory(): Promise<void> {
  return transact(['history', 'meta'], 'readwrite', async (tables) => {
    await tables.clearHistory();
    await clearCreatorDates(tables);
  });
}

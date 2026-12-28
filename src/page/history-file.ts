import { readHistory, writeHistory, type HistoryEntry } from '../core/history/format.ts';
import type { AskParty } from '../shared/messages.ts';

const PIECE = 5_000;

/** Asks for the whole history, which can be too large for one message. */
export async function collectHistory(askWorker: AskParty<'worker'>): Promise<string> {
  const entries: HistoryEntry[] = [];
  for (;;) {
    const after = entries.at(-1)?.assetKey ?? null;
    const piece = await askWorker('history.read', { after });
    if (piece.length === 0) return writeHistory(entries);
    entries.push(...piece);
  }
}

/** Adds the entries of a file to the history. Throws if it is no such file. */
export async function importHistory(
  askWorker: AskParty<'worker'>,
  source: string,
): Promise<{ added: number; known: number; broken: number }> {
  const { entries, broken } = readHistory(source);
  let added = 0;
  for (let at = 0; at < entries.length; at += PIECE) {
    const piece = entries.slice(at, at + PIECE);
    added += (await askWorker('history.add', { entries: piece })).added;
  }
  return { added, known: entries.length - added, broken };
}

/** Lets the browser save something that was made on this page. */
export function offerFile(content: string, name: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

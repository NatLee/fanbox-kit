import { count, fields, text } from '../fanbox/values.ts';

/** A file that was saved before. */
export interface HistoryEntry {
  /** The same mark as in tasks; it does not depend on the address or name. */
  assetKey: string;
  postId: string;
  size: number;
  savedAt: number;
  /** False when the browser could not tell whether it was really saved. */
  confirmed: boolean;
}

export interface HistoryFile {
  entries: HistoryEntry[];
  /** Entries that make no sense and were left out. */
  broken: number;
}

export class UnreadableHistory extends Error {
  override name = 'UnreadableHistory';
}

const FORMAT = 'fanboxkit-history';
const VERSION = 1;
const ASSET_KEY = /^(image|reduced|file|cover|body|links|comments):[^\s\u0000-\u001f]{1,400}$/;

export function writeHistory(entries: HistoryEntry[]): string {
  const rows = entries.map((entry) => JSON.stringify(entry));
  return `{"format":"${FORMAT}","version":${VERSION},"entries":[\n${rows.join(',\n')}\n]}\n`;
}

/** Throws when the file is something else entirely. */
export function readHistory(source: string): HistoryFile {
  let content: unknown;
  try {
    content = JSON.parse(source);
  } catch {
    throw new UnreadableHistory('not JSON');
  }
  const file = fields(content);
  if (file?.['format'] !== FORMAT) throw new UnreadableHistory('not a FanboxKit history');
  if (file['version'] !== VERSION) throw new UnreadableHistory('unknown version');
  if (!Array.isArray(file['entries'])) throw new UnreadableHistory('no entries');

  const entries = file['entries'].map(readEntry).filter((entry) => entry !== null);
  return { entries, broken: file['entries'].length - entries.length };
}

export function readEntry(value: unknown): HistoryEntry | null {
  const entry = fields(value);
  const assetKey = text(entry?.['assetKey']);
  const postId = text(entry?.['postId']);
  const size = count(entry?.['size']);
  const savedAt = count(entry?.['savedAt']);
  if (!entry || !ASSET_KEY.test(assetKey) || !/^\d{1,30}$/.test(postId)) return null;
  if (size === null || savedAt === null || savedAt === 0) return null;
  return { assetKey, postId, size, savedAt, confirmed: entry['confirmed'] === true };
}

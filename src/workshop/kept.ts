import { frameZip } from '../core/archive/zip.ts';
import type { ArchiveEntry } from '../shared/archive.ts';
import type { AskParty } from '../shared/messages.ts';
import type { Sink } from './carry.ts';

/**
 * Contents of packed files, one file each in the extension's private storage.
 * An archive is only put together when it is saved: it consists of our headers
 * and references to these files, so nothing is copied or held in memory.
 */
const FOLDER = 'kept';

export interface Kept {
  /** Begins a content under the number of its task. */
  keep(taskId: number): Promise<Sink>;
  open(entries: ArchiveEntry[]): Promise<Blob | { missing: number[] }>;
  /** Protects contents until the returned function is called. */
  hold(taskIds: number[]): () => void;
  /** Removes contents nobody needs any more. */
  tidy(): Promise<void>;
}

export function createKept(askDispatch: AskParty<'dispatch'>): Kept {
  /** Contents that must stay although the worker no longer needs them. */
  const inUse = new Map<number, number>();
  return {
    keep: keepContent,
    open: openArchive,
    hold(taskIds) {
      for (const id of taskIds) inUse.set(id, (inUse.get(id) ?? 0) + 1);
      return () => {
        for (const id of taskIds) {
          const left = inUse.get(id)! - 1;
          if (left > 0) inUse.set(id, left);
          else inUse.delete(id);
        }
      };
    },
    tidy: () => tidy(askDispatch, inUse),
  };
}

async function keepContent(taskId: number): Promise<Sink> {
  const folder = await openFolder();
  const name = String(taskId);
  const handle = await folder.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  let open = true;
  return {
    write: (chunk) => stream.write(chunk as Uint8Array<ArrayBuffer>),
    async close() {
      open = false;
      await stream.close();
      return handle.getFile();
    },
    async discard() {
      if (open) await stream.abort().catch(() => {});
      open = false;
      await folder.removeEntry(name);
    },
  };
}

/** Either the archive, or the numbers of contents that have disappeared. */
async function openArchive(
  entries: ArchiveEntry[],
): Promise<Blob | { missing: number[] }> {
  const folder = await openFolder();
  const files: Blob[] = [];
  const missing: number[] = [];
  for (const { taskId, size } of entries) {
    try {
      const file = await (await folder.getFileHandle(String(taskId))).getFile();
      if (file.size !== size) throw new Error('wrong size');
      files.push(file);
    } catch {
      missing.push(taskId);
    }
  }
  return missing.length > 0 ? { missing } : joinArchive(entries, files);
}

function joinArchive(entries: ArchiveEntry[], files: Blob[]): Blob {
  const { headers, end } = frameZip(entries);
  const parts = files.flatMap((file, index) => [headers[index]!, file]);
  return new Blob([...parts, end], { type: 'application/zip' });
}

async function tidy(
  askDispatch: AskParty<'dispatch'>,
  inUse: ReadonlyMap<number, number>,
): Promise<void> {
  const needed = await askDispatch('kept.needed', null);
  if (needed === null) return;
  const wanted = new Set(needed.ids);
  const folder = await openFolder();
  let complete = true;
  for await (const [name, handle] of folder.entries()) {
    const id = Number(name);
    if (wanted.has(id)) continue;
    // One that began after the worker had answered is not in its list yet.
    const file = handle.kind === 'file' ? await handle.getFile() : null;
    if (inUse.has(id) || (file && file.lastModified >= needed.before)) complete = false;
    else await folder.removeEntry(name, { recursive: true }).catch(() => {});
  }
  if (complete) await askDispatch('kept.tidied', null);
}

async function openFolder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(FOLDER, { create: true });
}

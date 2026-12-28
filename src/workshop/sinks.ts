import type { Sink } from './carry.ts';

const PREFIX = 'saving-';

/**
 * Keeps files in the extension's private file system while they arrive, so that
 * a large file does not have to fit into memory. Falls back to memory where that
 * file system is missing, for instance in private windows.
 */
export async function prepareSinks(): Promise<(name: string) => Promise<Sink>> {
  let folder: FileSystemDirectoryHandle | null = null;
  try {
    folder = await openFolder();
  } catch {
    // Memory it is.
  }
  let counter = 0;
  return async () => (folder ? fileSink(folder, String(++counter)) : memorySink());
}

/** A lock per tab tells which folders still belong to a living tab. */
async function openFolder(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  const own = PREFIX + crypto.randomUUID();
  await new Promise<void>((resolve) => {
    void navigator.locks.request(own, () => {
      resolve();
      return new Promise(() => {});
    });
  });
  const { held = [] } = await navigator.locks.query();
  const alive = new Set(held.map((lock) => lock.name));
  for await (const name of root.keys()) {
    if (name.startsWith(PREFIX) && !alive.has(name)) {
      await root.removeEntry(name, { recursive: true }).catch(() => {});
    }
  }
  return root.getDirectoryHandle(own, { create: true });
}

async function fileSink(folder: FileSystemDirectoryHandle, name: string): Promise<Sink> {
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

export function memorySink(): Sink {
  let chunks: Uint8Array<ArrayBuffer>[] = [];
  return {
    async write(chunk) {
      chunks.push(chunk as Uint8Array<ArrayBuffer>);
    },
    async close() {
      return new Blob(chunks);
    },
    async discard() {
      chunks = [];
    },
  };
}

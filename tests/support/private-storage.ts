/** An imitation of the private file system, as far as it is used here. */
export interface PrivateStorage {
  /** Contents by path, such as kept/12. */
  files: Map<string, { content: Uint8Array<ArrayBuffer>; at: number }>;
  /** Makes every further write fail. */
  full: boolean;
}

export function installPrivateStorage(now: () => number): PrivateStorage {
  const storage: PrivateStorage = { files: new Map(), full: false };
  const missing = () => new DOMException('not found', 'NotFoundError');

  const fileHandle = (path: string) => ({
    kind: 'file' as const,
    async getFile() {
      const file = storage.files.get(path);
      if (!file) throw missing();
      return new File([file.content], path, { lastModified: file.at });
    },
    async createWritable() {
      const chunks: Uint8Array[] = [];
      return {
        async write(chunk: Uint8Array) {
          if (storage.full) throw new DOMException('no space', 'QuotaExceededError');
          chunks.push(chunk.slice());
        },
        // Nothing is visible before the stream is closed, as in browsers.
        async close() {
          const content = new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer());
          storage.files.set(path, { content, at: now() });
        },
        async abort() {},
      };
    },
  });

  const folder = (prefix: string): unknown => ({
    kind: 'directory' as const,
    async getDirectoryHandle(name: string) {
      return folder(`${prefix}${name}/`);
    },
    async getFileHandle(name: string, options?: { create?: boolean }) {
      const path = prefix + name;
      if (!options?.create && !storage.files.has(path)) throw missing();
      return fileHandle(path);
    },
    async removeEntry(name: string) {
      if (!storage.files.delete(prefix + name)) throw missing();
    },
    async *entries() {
      for (const path of [...storage.files.keys()]) {
        if (path.startsWith(prefix)) yield [path.slice(prefix.length), fileHandle(path)];
      }
    },
  });

  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: { getDirectory: async () => folder('') },
  });
  return storage;
}

import type { ZipEntry } from '../core/archive/zip.ts';

/** A packed file, with the number under which its content is kept. */
export type ArchiveEntry = ZipEntry & { taskId: number };

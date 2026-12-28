/**
 * The ZIP format without compression, since images and archives hardly shrink.
 * Only headers are made here; the contents stay where they are.
 */

export interface ZipEntry {
  /** Folder names followed by the file name. */
  path: string[];
  crc: number;
  size: number;
  savedAt: number;
}

export interface ZipFrame {
  /** Goes in front of the content of the entry with the same index. */
  headers: Uint8Array<ArrayBuffer>[];
  /** Goes behind everything. */
  end: Uint8Array<ArrayBuffer>;
}

/** Beyond these numbers another variant of the format would be needed. */
export const MOST_ENTRIES = 65_000;
export const MOST_BYTES = 0xffff_0000;

const VERSION = 20;
/** Names are UTF-8. */
const FLAGS = 0x0800;
const LOCAL_HEADER = 30;
const CENTRAL_HEADER = 46;
const END_RECORD = 22;

export function frameZip(entries: ZipEntry[]): ZipFrame {
  const headers: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encodeName(entry.path);
    const local = header(LOCAL_HEADER, 0x04034b50, name, entry);
    headers.push(local);
    const record = header(CENTRAL_HEADER, 0x02014b50, name, entry);
    new DataView(record.buffer).setUint32(42, offset, true);
    central.push(record);
    offset += local.length + entry.size;
  }

  const size = central.reduce((sum, record) => sum + record.length, 0);
  const end = new Uint8Array(size + END_RECORD);
  let at = 0;
  for (const record of central) {
    end.set(record, at);
    at += record.length;
  }
  const view = new DataView(end.buffer, at);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, entries.length, true);
  view.setUint16(10, entries.length, true);
  view.setUint32(12, size, true);
  view.setUint32(16, offset, true);
  return { headers, end };
}

/** What an entry adds to the size of the whole archive. */
export function entryBytes(path: string[], size: number): number {
  return LOCAL_HEADER + CENTRAL_HEADER + 2 * encodeName(path).length + size;
}

/** Both kinds of header contain the same fields, two bytes apart. */
function header(
  length: number,
  signature: number,
  name: Uint8Array,
  { crc, size, savedAt }: ZipEntry,
): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(length + name.length);
  const view = new DataView(bytes.buffer);
  const shift = length === CENTRAL_HEADER ? 2 : 0;
  view.setUint32(0, signature, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(4 + shift, VERSION, true);
  view.setUint16(6 + shift, FLAGS, true);
  const { date, time } = dosTime(savedAt);
  view.setUint16(10 + shift, time, true);
  view.setUint16(12 + shift, date, true);
  view.setUint32(14 + shift, crc, true);
  view.setUint32(18 + shift, size, true);
  view.setUint32(22 + shift, size, true);
  view.setUint16(26 + shift, name.length, true);
  bytes.set(name, length);
  return bytes;
}

function encodeName(path: string[]): Uint8Array {
  return new TextEncoder().encode(path.join('/'));
}

/** Local time in steps of two seconds, beginning in 1980. */
function dosTime(at: number): { date: number; time: number } {
  const moment = new Date(at);
  const year = Math.min(Math.max(moment.getFullYear(), 1980), 2107);
  return {
    date: ((year - 1980) << 9) | ((moment.getMonth() + 1) << 5) | moment.getDate(),
    time: (moment.getHours() << 11) | (moment.getMinutes() << 5) | (moment.getSeconds() >> 1),
  };
}

const TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

/** Continues a checksum with more bytes. Begins with zero. */
export function crc32(bytes: Uint8Array, before = 0): number {
  let crc = ~before;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ TABLE[(crc ^ bytes[i]!) & 0xff]!;
  return ~crc >>> 0;
}

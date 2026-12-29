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

/** Conservative limits for splitting a job into ordinary ZIP files. */
export const MOST_ENTRIES = 65_000;
export const MOST_BYTES = 0xffff_0000;

const VERSION = 20;
const ZIP64_VERSION = 45;
/** All ones in a classic field means the actual value is in a ZIP64 record. */
const MAX16 = 0xffff;
const MAX32 = 0xffff_ffff;
/** Names are UTF-8. */
const FLAGS = 0x0800;
const LOCAL_HEADER = 30;
const CENTRAL_HEADER = 46;
const END_RECORD = 22;
const ZIP64_END = 56;
const ZIP64_LOCATOR = 20;

export function frameZip(entries: ZipEntry[]): ZipFrame {
  const headers: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  let size = 0;
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.size) || entry.size < 0) throw new RangeError('invalid ZIP size');
    const name = encodeName(entry.path);
    const local = new Uint8Array(LOCAL_HEADER + name.length + extraBytes(entry.size));
    writeHeader(local, name, entry, offset, false);
    headers.push(local);
    size += CENTRAL_HEADER + name.length + extraBytes(entry.size, offset);
    offset += local.length + entry.size;
  }

  const wide = entries.length >= MAX16 || size >= MAX32 || offset >= MAX32;
  const tail = END_RECORD + (wide ? ZIP64_END + ZIP64_LOCATOR : 0);
  if (!Number.isSafeInteger(offset + size + tail)) throw new RangeError('ZIP too large');

  // Write the directory in place, reusing the names in the local headers.
  const end = new Uint8Array(size + tail);
  let at = 0;
  let start = 0;
  for (const [index, entry] of entries.entries()) {
    const local = headers[index]!;
    const name = local.subarray(LOCAL_HEADER, local.length - extraBytes(entry.size));
    at += writeHeader(end.subarray(at), name, entry, start, true);
    start += local.length + entry.size;
  }
  if (wide) {
    writeZip64End(new DataView(end.buffer, at), entries.length, size, offset);
    at += ZIP64_END + ZIP64_LOCATOR;
  }
  const view = new DataView(end.buffer, at);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, Math.min(entries.length, MAX16), true);
  view.setUint16(10, Math.min(entries.length, MAX16), true);
  view.setUint32(12, Math.min(size, MAX32), true);
  view.setUint32(16, Math.min(offset, MAX32), true);
  return { headers, end };
}

/** ZIP64 directory record and locator on a single disk (PKWARE APPNOTE 4.3.14–15). */
function writeZip64End(view: DataView, count: number, size: number, offset: number): void {
  view.setUint32(0, 0x06064b50, true);
  view.setBigUint64(4, BigInt(ZIP64_END - 12), true);
  view.setUint16(12, ZIP64_VERSION, true);
  view.setUint16(14, ZIP64_VERSION, true);
  view.setBigUint64(24, BigInt(count), true);
  view.setBigUint64(32, BigInt(count), true);
  view.setBigUint64(40, BigInt(size), true);
  view.setBigUint64(48, BigInt(offset), true);
  view.setUint32(ZIP64_END, 0x07064b50, true);
  view.setBigUint64(ZIP64_END + 8, BigInt(offset + size), true);
  view.setUint32(ZIP64_END + 16, 1, true);
}

/** What an entry adds to an archive, excluding the shared end records. */
export function entryBytes(path: string[], size: number, offset = 0): number {
  const headers = LOCAL_HEADER + CENTRAL_HEADER + 2 * encodeName(path).length;
  return headers + size + extraBytes(size) + extraBytes(size, offset);
}

/** One four-byte tag followed by both sizes, the offset, or all three. */
function extraBytes(size: number, offset = 0): number {
  const data = (size >= MAX32 ? 16 : 0) + (offset >= MAX32 ? 8 : 0);
  return data === 0 ? 0 : 4 + data;
}

/** Both kinds of header contain the same fields, two bytes apart. */
function writeHeader(
  bytes: Uint8Array,
  name: Uint8Array,
  { crc, size, savedAt }: ZipEntry,
  offset: number,
  central: boolean,
): number {
  const length = central ? CENTRAL_HEADER : LOCAL_HEADER;
  const shift = central ? 2 : 0;
  const extra = extraBytes(size, central ? offset : 0);
  const version = size >= MAX32 || offset >= MAX32 ? ZIP64_VERSION : VERSION;
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  view.setUint32(0, central ? 0x02014b50 : 0x04034b50, true);
  if (central) {
    view.setUint16(4, version, true);
    view.setUint32(42, Math.min(offset, MAX32), true);
  }
  view.setUint16(4 + shift, version, true);
  view.setUint16(6 + shift, FLAGS, true);
  const { date, time } = dosTime(savedAt);
  view.setUint16(10 + shift, time, true);
  view.setUint16(12 + shift, date, true);
  view.setUint32(14 + shift, crc, true);
  view.setUint32(18 + shift, Math.min(size, MAX32), true);
  view.setUint32(22 + shift, Math.min(size, MAX32), true);
  view.setUint16(26 + shift, name.length, true);
  view.setUint16(28 + shift, extra, true);
  bytes.set(name, length);

  // APPNOTE 4.5.3 specifies the order and omits every field that still fits.
  const at = length + name.length;
  if (extra) {
    view.setUint16(at, 0x0001, true);
    view.setUint16(at + 2, extra - 4, true);
    if (size >= MAX32) {
      view.setBigUint64(at + 4, BigInt(size), true);
      view.setBigUint64(at + 12, BigInt(size), true);
    }
    if (central && offset >= MAX32) view.setBigUint64(at + extra - 8, BigInt(offset), true);
  }
  return at + extra;
}

function encodeName(path: string[]): Uint8Array {
  const bytes = new TextEncoder().encode(path.join('/'));
  if (bytes.length > MAX16) throw new RangeError('ZIP name too long');
  return bytes;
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync } from 'fflate';
import { crc32, entryBytes, frameZip, type ZipEntry } from '../../src/core/archive/zip.ts';
import { archiveName, flatName } from '../../src/core/naming/render.ts';

const encode = (text: string) => new TextEncoder().encode(text);

function build(files: { path: string[]; content: Uint8Array }[]): Uint8Array {
  const savedAt = new Date(2026, 4, 6, 9, 8, 7).getTime();
  const entries: ZipEntry[] = files.map(({ path, content }) => ({
    path,
    crc: crc32(content),
    size: content.length,
    savedAt,
  }));
  const { headers, end } = frameZip(entries);
  const parts = files.flatMap(({ content }, index) => [headers[index]!, content]);
  return Buffer.concat([...parts, end]);
}

test('checksums match the standard, also in pieces', () => {
  assert.equal(crc32(encode('123456789')), 0xcbf43926);
  assert.equal(crc32(encode('6789'), crc32(encode('12345'))), 0xcbf43926);
  assert.equal(crc32(encode('')), 0);
});

test('an independent program reads what we write', () => {
  const files = [
    { path: ['創作者', '2026-05-06 朝 😀', '001.png'], content: encode('one') },
    { path: ['創作者', '2026-05-06 朝 😀', '002.txt'], content: encode('') },
    { path: ['top.bin'], content: Uint8Array.from({ length: 70_000 }, (_, i) => i % 251) },
  ];
  const unzipped = unzipSync(build(files));
  assert.deepEqual(Object.keys(unzipped), files.map(({ path }) => path.join('/')));
  for (const { path, content } of files) {
    assert.deepEqual(Buffer.from(unzipped[path.join('/')]!), Buffer.from(content));
  }
  assert.equal(Object.keys(unzipSync(build([]))).length, 0);
});

test('the announced size is exact', () => {
  const files = [
    { path: ['a', 'é.png'], content: encode('12345') },
    { path: ['b.txt'], content: encode('') },
  ];
  const sum = files.reduce((total, file) => total + entryBytes(file.path, file.content.length), 0);
  assert.equal(build(files).length, sum + 22);
});

/** No payload is allocated, even when the declared size is several GiB. */
function virtual(size: number): ZipEntry {
  return { path: ['x'], crc: 0, size, savedAt: 0 };
}

function checkZip64End(end: Uint8Array, count: number, size: number, offset: number): void {
  assert.equal(end.length, size + 56 + 20 + 22);
  const tail = new DataView(end.buffer, end.byteOffset + size);
  assert.equal(tail.getUint32(0, true), 0x06064b50);
  assert.equal(tail.getBigUint64(4, true), 44n);
  assert.equal(tail.getUint16(12, true), 45);
  assert.equal(tail.getUint16(14, true), 45);
  assert.equal(tail.getBigUint64(24, true), BigInt(count));
  assert.equal(tail.getBigUint64(32, true), BigInt(count));
  assert.equal(tail.getBigUint64(40, true), BigInt(size));
  assert.equal(tail.getBigUint64(48, true), BigInt(offset));
  assert.equal(tail.getUint32(56, true), 0x07064b50);
  assert.equal(tail.getBigUint64(64, true), BigInt(offset + size));
  assert.equal(tail.getUint32(72, true), 1);

  const classic = new DataView(end.buffer, end.byteOffset + end.length - 22);
  assert.equal(classic.getUint32(0, true), 0x06054b50);
  assert.equal(classic.getUint16(8, true), Math.min(count, 0xffff));
  assert.equal(classic.getUint16(10, true), Math.min(count, 0xffff));
  assert.equal(classic.getUint32(12, true), size);
  assert.equal(classic.getUint32(16, true), Math.min(offset, 0xffff_ffff));
}

test('the directory offset alone can require ZIP64 even with ordinary files', () => {
  // The local header and its single-byte name take 31 bytes.
  const last = 0xffff_ffff - 31;
  const classic = frameZip([virtual(last - 1)]);
  assert.equal(classic.end.length, 47 + 22);
  assert.equal(new DataView(classic.end.buffer).getUint32(47 + 16, true), 0xffff_fffe);

  const { headers, end } = frameZip([virtual(last)]);
  assert.equal(headers[0]!.length, 31);
  assert.equal(new DataView(end.buffer).getUint16(30, true), 0);
  checkZip64End(end, 1, 47, 0xffff_ffff);
});

test('a small file far into the archive needs only a ZIP64 offset in its directory entry', () => {
  const { headers, end } = frameZip([virtual(0xffff_ffff - 31), virtual(7)]);
  assert.deepEqual(headers.map((header) => header.length), [31, 31]);
  const second = new DataView(end.buffer, 47);
  assert.equal(second.getUint16(6, true), 45);
  assert.equal(second.getUint32(20, true), 7);
  assert.equal(second.getUint32(24, true), 7);
  assert.equal(second.getUint16(30, true), 12);
  assert.equal(second.getUint32(42, true), 0xffff_ffff);
  assert.equal(second.getUint16(47, true), 1);
  assert.equal(second.getUint16(49, true), 8);
  assert.equal(second.getBigUint64(51, true), 0xffff_ffffn);
  checkZip64End(end, 2, 47 + 47 + 12, 0xffff_ffff + 31 + 7);
});

test('large files keep both ZIP64 sizes followed by the offset only when needed', () => {
  const first = virtual(0xffff_ffff);
  const second = virtual(5 * 1024 ** 3 + 7);
  const { headers, end } = frameZip([first, second]);
  const start = 51 + first.size;
  for (const [index, entry] of [first, second].entries()) {
    const local = new DataView(headers[index]!.buffer);
    assert.equal(local.getUint16(4, true), 45);
    assert.equal(local.getUint32(18, true), 0xffff_ffff);
    assert.equal(local.getUint32(22, true), 0xffff_ffff);
    assert.equal(local.getUint16(28, true), 20);
    assert.equal(local.getUint16(31, true), 1);
    assert.equal(local.getUint16(33, true), 16);
    assert.equal(local.getBigUint64(35, true), BigInt(entry.size));
    assert.equal(local.getBigUint64(43, true), BigInt(entry.size));

    const central = new DataView(end.buffer, index * 67);
    assert.equal(central.getUint32(0, true), 0x02014b50);
    assert.equal(central.getUint16(6, true), 45);
    assert.equal(central.getUint32(20, true), 0xffff_ffff);
    assert.equal(central.getUint32(24, true), 0xffff_ffff);
    assert.equal(central.getUint16(30, true), index === 0 ? 20 : 28);
    assert.equal(central.getUint32(42, true), index === 0 ? 0 : 0xffff_ffff);
    assert.equal(central.getUint16(47, true), 1);
    assert.equal(central.getUint16(49, true), index === 0 ? 16 : 24);
    assert.equal(central.getBigUint64(51, true), BigInt(entry.size));
    assert.equal(central.getBigUint64(59, true), BigInt(entry.size));
    if (index === 1) assert.equal(central.getBigUint64(67, true), BigInt(start));
  }
  const offset = start + 51 + second.size;
  checkZip64End(end, 2, 67 + 75, offset);
  const bytes = entryBytes(first.path, first.size) + entryBytes(second.path, second.size, start);
  assert.equal(bytes + 98, offset + end.length);
});

test('entry counts use the ZIP64 end starting at the 16-bit marker', () => {
  const below = frameZip(Array<ZipEntry>(0xfffe).fill(virtual(0))).end;
  assert.equal(below.length, 47 * 0xfffe + 22);
  assert.equal(new DataView(below.buffer).getUint16(below.length - 12, true), 0xfffe);
  for (const count of [0xffff, 0x1_0000]) {
    const { end } = frameZip(Array<ZipEntry>(count).fill(virtual(0)));
    checkZip64End(end, count, 47 * count, 31 * count);
  }
});

test('sizes and offsets must be representable exactly', () => {
  assert.throws(() => frameZip([virtual(-1)]), RangeError);
  assert.throws(() => frameZip([virtual(0.5)]), RangeError);
  assert.throws(() => frameZip([virtual(Number.MAX_SAFE_INTEGER)]), RangeError);
});

test('names without folders stay within the limits and keep the file name', () => {
  assert.equal(flatName(['a', 'b', '001.png']), 'a - b - 001.png');
  assert.equal(flatName(['001.png']), '001.png');
  const long = flatName(['漢'.repeat(60), '字'.repeat(60), '001 file.png']);
  assert.match(long, /^漢+.* - 001 file\.png$/);
  assert.ok(encode(long).length <= 200);
  assert.equal(archiveName('Mira / Vale: "x"', '2026-05-06'), 'Mira _ Vale_ _x_ 2026-05-06');
  assert.equal(archiveName('...', '2026-05-06'), '2026-05-06');
});

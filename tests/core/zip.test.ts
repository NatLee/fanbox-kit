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

test('names without folders stay within the limits and keep the file name', () => {
  assert.equal(flatName(['a', 'b', '001.png']), 'a - b - 001.png');
  assert.equal(flatName(['001.png']), '001.png');
  const long = flatName(['漢'.repeat(60), '字'.repeat(60), '001 file.png']);
  assert.match(long, /^漢+.* - 001 file\.png$/);
  assert.ok(encode(long).length <= 200);
  assert.equal(archiveName('Mira / Vale: "x"', '2026-05-06'), 'Mira _ Vale_ _x_ 2026-05-06');
  assert.equal(archiveName('...', '2026-05-06'), '2026-05-06');
});

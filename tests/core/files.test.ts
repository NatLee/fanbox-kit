import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { cleanName } from '../../src/core/naming/clean.ts';
import { flatName } from '../../src/core/naming/default-path.ts';
import { planFiles } from '../../src/core/plan/files.ts';
import { file, image, noHtml, postAnswer } from '../support/fanbox.ts';

const roomy = { characters: 100, bytes: 200 };
const plan = (change: Record<string, unknown>) => planFiles(readPost(postAnswer(change), noHtml));

test('plans the cover and all files with their paths', () => {
  const files = plan({ body: { images: [image('one')], files: [file('f1', 'Notes', 'pdf')] } });
  assert.deepEqual(
    files.map(({ assetKey, path, size }) => ({ assetKey, path, size })),
    [
      {
        assetKey: 'cover:501:/fanbox/public/images/post/501/cover/c1.jpeg',
        path: ['Mira Vale', '2026-05-06 Harbour sketches', '000.jpeg'],
        size: null,
      },
      {
        assetKey: 'image:one',
        path: ['Mira Vale', '2026-05-06 Harbour sketches', '001.png'],
        size: null,
      },
      {
        assetKey: 'file:f1',
        path: ['Mira Vale', '2026-05-06 Harbour sketches', '002 Notes.pdf'],
        size: 2_000,
      },
    ],
  );
  assert.equal(files[0]?.urls.length, 2);
  assert.equal(flatName(files[1]!.path), 'Mira Vale - 2026-05-06 Harbour sketches - 001.png');
});

test('writes addresses the way the browser reports them', () => {
  const spaced = { ...image('x'), originalUrl: 'https://downloads.fanbox.cc/a b/圖.png' };
  const [, item] = plan({ body: { images: [spaced] } });
  assert.deepEqual(item?.urls, ['https://downloads.fanbox.cc/a%20b/%E5%9C%96.png']);
});

test('a locked post still offers its cover', () => {
  assert.deepEqual(plan({ body: null }).map((item) => item.kind), ['cover']);
});

test('hostile titles cannot leave the folder or grow too long', () => {
  const long = '漢'.repeat(300);
  for (const title of ['../../etc', '..', 'a/b\\c', long, 'CON', '\u202egnp.exe', '']) {
    const [item] = plan({ title, user: { userId: '1', name: title } });
    assert.equal(item?.path.length, 3);
    for (const part of item.path) {
      assert.doesNotMatch(part, /[\\/:*?"<>|\u202e]/);
      assert.doesNotMatch(part, /^\.|[. ]$/);
      assert.ok(new TextEncoder().encode(part).length <= 200);
      assert.notEqual(part, '');
    }
    assert.ok(item.path.join('/').length <= 180);
  }
});

test('cleans single names', () => {
  const cases: Array<[string, string]> = [
    ['plain', 'plain'],
    ['  many   spaces ', 'many spaces'],
    ['a:b?c', 'a_b_c'],
    ['line\nbreak', 'line break'],
    ['...hidden', 'hidden'],
    ['ends...', 'ends'],
    ['nul', '_nul'],
    ['COM1.txt', '_COM1.txt'],
    ['console', 'console'],
    ['???', '___'],
    ['. .', ''],
    ['e\u0301', 'é'],
    ['a\ud800', 'a\ufffd'],
  ];
  for (const [before, after] of cases) assert.equal(cleanName(before, roomy), after, before);
});

test('shortens without cutting a character in half', () => {
  assert.equal(cleanName('ab😀cd', { characters: 3, bytes: 200 }), 'ab');
  assert.equal(cleanName('漢字漢字', { characters: 100, bytes: 7 }), '漢字');
  assert.equal(cleanName('word  end', { characters: 5, bytes: 200 }), 'word');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { chooseFiles, planFiles, type PlanOptions } from '../../src/core/plan/files.ts';
import { NO_FILTER } from '../../src/core/select/filter.ts';
import { outputWords, translator } from '../../src/locales/index.ts';
import { DEFAULT_SETTINGS, parseNaming } from '../../src/shared/settings.ts';
import { file, image, noHtml, postAnswer } from '../support/fanbox.ts';

const usual: PlanOptions = {
  contents: { ...DEFAULT_SETTINGS.contents, body: false },
  words: outputWords(translator('en')),
  filter: NO_FILTER,
  naming: parseNaming(DEFAULT_SETTINGS.naming),
  layout: 'folders',
  grabbedAt: Date.UTC(2026, 5, 1),
};

function plan(
  change: Record<string, unknown>,
  options: Partial<PlanOptions> = {},
  taken = new Set<string>(),
) {
  const post = readPost(postAnswer(change), noHtml);
  const all = { ...usual, ...options };
  return { files: planFiles(post, all, taken), leftOut: chooseFiles(post, all).leftOut };
}

const mixed = {
  body: { images: [image('one'), image('two')], files: [file('f1', 'Notes', 'pdf')] },
};
const names = (files: { path: string[] }[]) => files.map((item) => item.path.at(-1));

test('file posts keep uploaded archives, image attachments and unknown formats by default', () => {
  const body = {
    files: [
      file('a', 'Bundle', 'ZIP'),
      file('b', 'Scan', 'png'),
      file('c', 'Layers', 'psd'),
      file('d', 'Manual', 'pdf'),
      file('e', 'Project', 'custom'),
    ],
  };
  const post = { type: 'file', coverImageUrl: '', body };
  assert.deepEqual(names(plan(post).files), [
    '001 Bundle.zip', '002 Scan.png', '003 Layers.psd', '004 Manual.pdf', '005 Project.custom',
  ]);
  const { files } = plan(post, {
    filter: { ...NO_FILTER, fileType: { on: true, allowed: ['archive', 'image'] } },
  });
  assert.deepEqual(names(files), ['001 Bundle.zip', '002 Scan.png']);
  assert.deepEqual(plan(post, { contents: { ...usual.contents, attachments: false } }).files, []);
});

test('a post with just media gets a playable HTML page only for selected files', () => {
  const contents = { ...usual.contents, body: true, cover: false };
  const post = { type: 'file', body: { files: [file('track', 'Listen', 'mp3')] } };
  const saved = plan(post, { contents }).files;
  assert.deepEqual(names(saved), ['001 Listen.mp3', '002 Text.html']);
  assert.match(saved[1]!.text!.content, /<audio /);
  assert.deepEqual(plan(post, { contents: { ...contents, attachments: false } }).files, []);
  assert.deepEqual(names(plan(post, { contents: { ...contents, textFormat: 'text' } }).files), [
    '001 Listen.mp3',
  ]);
});

test('an article can repeat a ZIP next to an image with the same ID without losing either', () => {
  const body = {
    blocks: [
      { type: 'p', text: 'Tools' },
      { type: 'file', fileId: 'one' },
      { type: 'image', imageId: 'one' },
      { type: 'file', fileId: 'one' },
    ],
    imageMap: { one: image('one') },
    fileMap: { one: file('one', 'Brush set', 'ZIP') },
  };
  const contents = { ...usual.contents, cover: false, body: true, images: 'reduced' as const };
  const { files } = plan({ body }, { contents });
  assert.deepEqual(names(files), ['001 Brush set.zip', '002.jpeg', '003 Text.html']);
  assert.deepEqual(files.slice(0, 2).map((item) => item.assetKey), ['file:one', 'reduced:one']);
  const html = files.at(-1)?.text?.content ?? '';
  assert.equal(html.match(/href="\.\/001%20Brush%20set\.zip"/g)?.length, 2);
  assert.match(html, /<img src="\.\/002\.jpeg" alt="one\.png">/);

  const filtered = plan({ body }, { contents: { ...contents, attachments: false } });
  assert.equal(filtered.leftOut, 1);
  assert.match(filtered.files.at(-1)?.text?.content ?? '', /\[File: Brush set\.zip \(not saved\)\]/);
});

test('an unplaced attachment is kept even when a placed image has its ID', () => {
  const body = {
    blocks: [{ type: 'image', imageId: 'one' }],
    imageMap: { one: image('one') },
    fileMap: { one: file('one', 'Notes', 'pdf') },
  };
  assert.deepEqual(names(plan({ body }).files), ['000.jpeg', '001.png', '002 Notes.pdf']);
});

test('plain text distinguishes same-ID images and files in a non-article post', () => {
  const body = { text: 'Tools', images: [image('one')], files: [file('one', 'Tools', 'zip')] };
  const contents = { ...usual.contents, body: true, textFormat: 'text' as const };
  const { files } = plan({ body }, { contents });
  assert.match(files.at(-1)?.text?.content ?? '', /\[Image: 001\.png\]\n\[File: 002 Tools\.zip\]/);
});

test('posts without ambiguous IDs keep the paths and history keys of older records', () => {
  const body = { ...mixed.body, images: [image('one'), image('one')], text: 'Tools' };
  const post = readPost(postAnswer({ body }), noHtml);
  const previous = {
    ...post,
    blocks: post.blocks.map((block) =>
      block.kind === 'asset' ? { kind: block.kind, assetId: block.assetId } : block,
    ),
  };
  const options = { ...usual, contents: { ...usual.contents, body: true } };
  assert.deepEqual(planFiles(post, options, new Set()), planFiles(previous, options, new Set()));
});

test('plans the cover and all files with their paths', () => {
  const { files, leftOut } = plan(mixed);
  assert.equal(leftOut, 0);
  assert.deepEqual(
    files.map(({ assetKey, path, size }) => ({ assetKey, path, size }))[3],
    {
      assetKey: 'file:f1',
      path: ['Mira Vale', '2026-05-06 Harbour sketches', '003 Notes.pdf'],
      size: 2_000,
    },
  );
  assert.deepEqual(names(files), ['000.jpeg', '001.png', '002.png', '003 Notes.pdf']);
  assert.equal(files[0]?.assetKey, 'cover:501:/fanbox/public/images/post/501/cover/c1.jpeg');
  assert.equal(files[0].urls.length, 2);
});

test('left out files are counted and do not move the numbers', () => {
  const onlyFiles = { ...NO_FILTER, fileType: { on: true, allowed: ['other' as const] } };
  const { files, leftOut } = plan(mixed, { filter: onlyFiles });
  assert.deepEqual(names(files), ['000.jpeg', '003 Notes.pdf'], 'the cover has its own switch');
  assert.equal(leftOut, 2);
});

test('each kind of content can be switched off', () => {
  const without = (part: Partial<PlanOptions['contents']>) =>
    names(plan(mixed, { contents: { ...usual.contents, ...part } }).files);
  assert.deepEqual(without({ cover: false }), ['001.png', '002.png', '003 Notes.pdf']);
  assert.deepEqual(without({ attachments: false }), ['000.jpeg', '001.png', '002.png']);
  assert.deepEqual(without({ images: 'none' }), ['000.jpeg', '003 Notes.pdf']);
});

test('texts follow the other files, with fixed numbers', () => {
  const contents = { ...usual.contents, body: true, links: true, comments: true };
  const body = { ...mixed.body, text: 'See https://example.com/' };
  const texts = (change: Partial<typeof contents>, words = body.text) =>
    plan({ body: { ...body, text: words } }, { contents: { ...contents, ...change } }).files.filter(
      (file) => file.kind === 'text',
    );
  assert.deepEqual(names(texts({})), ['004 Text.html', '005 Links.txt']);
  assert.deepEqual(names(texts({ body: false })), ['005 Links.txt']);
  assert.deepEqual(names(texts({ textFormat: 'text' })), ['004 Text.txt', '005 Links.txt']);
  assert.deepEqual(texts({}, ''), [], 'pictures alone need no text');

  // The mark changes with the content, but not with the names of files.
  const [before] = texts({});
  assert.notEqual(texts({}, 'Edited')[0]?.assetKey, before?.assetKey);
  assert.equal(texts({ images: 'none' })[0]?.assetKey, before?.assetKey);
});

test('omitting an attachment from an archive changes the body but keeps its identity', () => {
  const post = readPost(postAnswer({ body: { ...mixed.body, text: 'Notes' } }), noHtml);
  const options: PlanOptions = {
    ...usual,
    contents: { ...usual.contents, body: true, textFormat: 'text' },
  };
  const { files } = chooseFiles(post, options);
  const direct = planFiles(post, options, new Set(), files);
  const archive = planFiles(post, options, new Set(), files, new Set(['file:f1']));
  assert.deepEqual(names(archive), names(direct));
  assert.equal(archive.at(-1)?.assetKey, direct.at(-1)?.assetKey);
  assert.match(direct.at(-1)?.text?.content ?? '', /\[File: 003 Notes\.pdf\]/);
  assert.match(archive.at(-1)?.text?.content ?? '', /\[File: Notes\.pdf \(not saved\)\]/);
});

test('smaller images use their own address, extension and identity', () => {
  const contents = { ...usual.contents, images: 'reduced' as const };
  const [, item] = plan(mixed, { contents }).files;
  assert.deepEqual(item?.urls, ['https://downloads.fanbox.cc/images/post/501/w/1200/one.jpeg']);
  assert.equal(item.path.at(-1), '001.jpeg');
  assert.equal(item.assetKey, 'reduced:one');

  const alone = { ...image('one'), thumbnailUrl: undefined };
  const [, only] = plan({ body: { images: [alone] } }, { contents }).files;
  assert.equal(only?.assetKey, 'image:one', 'falls back to the only version');
});

test('files with the same name are numbered and marked, also across posts', () => {
  const naming = parseNaming({ images: '<post.title>', others: '<post.title>' });
  const taken = new Set<string>();
  const first = plan(mixed, { naming }, taken).files;
  assert.deepEqual(names(first), [
    'Harbour sketches.jpeg',
    'Harbour sketches.png',
    'Harbour sketches (2).png',
    'Harbour sketches.pdf',
  ]);
  assert.deepEqual(first.map((item) => item.renamed), [false, false, true, false]);
  assert.equal(names(plan(mixed, { naming }, taken).files)[1], 'Harbour sketches (3).png');
});

test('writes addresses the way the browser reports them', () => {
  const spaced = { ...image('x'), originalUrl: 'https://downloads.fanbox.cc/a b/圖.png' };
  const [, item] = plan({ body: { images: [spaced] } }).files;
  assert.deepEqual(item?.urls, ['https://downloads.fanbox.cc/a%20b/%E5%9C%96.png']);
});

test('a locked post still offers its cover', () => {
  assert.deepEqual(plan({ body: null }).files.map((item) => item.kind), ['cover']);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Block } from '../../src/core/fanbox/post.ts';
import { readPost, UnreadablePost } from '../../src/core/fanbox/read-post.ts';
import { element, file, image, noHtml, postAnswer } from '../support/fanbox.ts';

const read = (change: Record<string, unknown>) => readPost(postAnswer(change), noHtml);
const plain = (text: string): Block => ({ kind: 'paragraph', runs: text ? [{ text }] : [] });

test('reads the common facts and an image post', () => {
  const post = read({});
  assert.equal(post.id, '501');
  assert.equal(post.title, 'Harbour sketches');
  assert.deepEqual(post.creator, { id: 'miravale', name: 'Mira Vale', number: '77' });
  assert.deepEqual(post.tags, ['boats', 'ink']);
  assert.equal(post.accessible, true);
  assert.deepEqual(post.cover, {
    original: 'https://pixiv.pximg.net/fanbox/public/images/post/501/cover/c1.jpeg',
    reduced:
      'https://pixiv.pximg.net/c/1200x630_90_a2_g5/fanbox/public/images/post/501/cover/c1.jpeg',
  });
  assert.deepEqual(
    post.assets.map(({ id, kind, extension, url }) => ({ id, kind, extension, url })),
    ['one', 'two'].map((id) => ({
      id,
      kind: 'image',
      extension: 'png',
      url: `https://downloads.fanbox.cc/images/post/501/${id}.png`,
    })),
  );
  assert.deepEqual(post.blocks.slice(2), [plain('First line'), plain(''), plain('Third line')]);
});

test('reads a file post', () => {
  const post = read({
    type: 'file',
    body: { text: '', files: [file('f1', 'Brush set', 'ZIP'), file('f2', '', 'mp3')] },
  });
  assert.deepEqual(
    post.assets.map(({ name, extension, size }) => ({ name, extension, size })),
    [
      { name: 'Brush set', extension: 'zip', size: 2_000 },
      { name: 'f2', extension: 'mp3', size: 2_000 },
    ],
  );
});

test('reads a text post', () => {
  const post = read({ type: 'text', body: { text: 'Just words' } });
  assert.deepEqual(post.assets, []);
  assert.deepEqual(post.blocks, [plain('Just words')]);
});

test('reads a video post', () => {
  const video = (serviceProvider: string) =>
    read({ type: 'video', body: { text: '', video: { serviceProvider, videoId: 'v9' } } });
  assert.deepEqual(video('youtube').blocks[0], {
    kind: 'link',
    url: 'https://www.youtube.com/watch?v=v9',
    label: 'youtube',
  });
  assert.deepEqual(video('someday').blocks[0], { kind: 'unresolved', label: 'someday v9' });
  assert.deepEqual(video('constructor').blocks[0]?.kind, 'unresolved');
});

test('reads an article in the order of its blocks', () => {
  const post = read({
    type: 'article',
    body: {
      blocks: [
        { type: 'header', text: 'Tools' },
        {
          type: 'p',
          text: 'bold and link',
          styles: [{ type: 'bold', offset: 0, length: 4 }],
          links: [{ offset: 9, length: 4, url: 'https://example.com/x' }],
        },
        { type: 'file', fileId: 'f1' },
        { type: 'image', imageId: 'one' },
        { type: 'image', imageId: 'vanished' },
        { type: 'embed', embedId: 'e1' },
        { type: 'url_embed', urlEmbedId: 'u1' },
        { type: 'url_embed', urlEmbedId: 'u2' },
        { type: 'url_embed', urlEmbedId: 'u3' },
      ],
      imageMap: { one: image('one'), two: image('two') },
      fileMap: { f1: file('f1', 'Notes', 'pdf') },
      embedMap: { e1: { id: 'e1', serviceProvider: 'vimeo', contentId: '123' } },
      urlEmbedMap: {
        u1: { id: 'u1', type: 'default', url: 'https://example.com/page' },
        u2: { id: 'u2', type: 'html', html: '<iframe src="https://example.com/?a=1&amp;b=2">' },
        u3: { id: 'u3', type: 'fanbox.post', postInfo: { id: '9', title: 'Old', creatorId: 'x' } },
      },
    },
  });
  assert.deepEqual(post.blocks, [
    { kind: 'heading', runs: [{ text: 'Tools' }] },
    {
      kind: 'paragraph',
      runs: [
        { text: 'bold', bold: true },
        { text: ' and ' },
        { text: 'link', href: 'https://example.com/x' },
      ],
    },
    { kind: 'asset', assetId: 'f1', assetKind: 'file' },
    { kind: 'asset', assetId: 'one', assetKind: 'image' },
    { kind: 'unresolved', label: 'image vanished' },
    { kind: 'link', url: 'https://vimeo.com/123', label: 'vimeo' },
    { kind: 'link', url: 'https://example.com/page', label: '' },
    { kind: 'link', url: 'https://example.com/?a=1&b=2', label: '' },
    { kind: 'link', url: 'https://www.fanbox.cc/@x/posts/9', label: 'Old' },
    { kind: 'asset', assetId: 'two', assetKind: 'image' },
  ]);
  assert.deepEqual(post.assets.map((asset) => asset.id), ['f1', 'one', 'two']);
});

test('overlapping and broken text ranges keep the text intact', () => {
  const post = read({
    body: {
      blocks: [
        {
          type: 'p',
          text: 'abcdef',
          styles: [{ type: 'bold', offset: 1, length: 3 }, { type: 'bold' }],
          links: [
            { offset: 3, length: 99, url: 'https://example.com/' },
            { offset: 0, length: 6, url: 'javascript:alert(1)' },
          ],
        },
      ],
    },
  });
  const [block] = post.blocks;
  assert.ok(block?.kind === 'paragraph');
  assert.equal(block.runs.map((run) => run.text).join(''), 'abcdef');
  assert.ok(block.runs.every((run) => !run.href?.startsWith('javascript')));
});

test('reads an old HTML post without keeping anything executable', () => {
  const tree = element(
    'body',
    {},
    element('p', {}, 'Hello ', element('b', {}, 'there')),
    element('script', {}, 'alert(1)'),
    element('h2', {}, 'Pictures'),
    element(
      'a',
      { href: 'https://downloads.fanbox.cc/images/entry/pic.jpg' },
      element('img', { src: 'https://downloads.fanbox.cc/images/entry/w/1200/pic.jpg' }),
    ),
    element('img', { src: 'https://downloads.fanbox.cc/images/entry/w/1200/other.png' }),
    element('img', { src: 'https://elsewhere.example/tracker.gif' }),
    element('a', { href: 'javascript:alert(1)' }, 'click'),
    element('iframe', { src: 'https://example.com/player' }),
  );
  const post = readPost(postAnswer({ type: 'entry', body: { html: '<p>' } }), () => tree);
  assert.deepEqual(post.blocks, [
    { kind: 'paragraph', runs: [{ text: 'Hello ' }, { text: 'there', bold: true }] },
    { kind: 'heading', runs: [{ text: 'Pictures' }] },
    { kind: 'asset', assetId: 'pic' },
    { kind: 'asset', assetId: 'other' },
    { kind: 'link', url: 'https://elsewhere.example/tracker.gif', label: '' },
    { kind: 'paragraph', runs: [{ text: 'click' }] },
    { kind: 'link', url: 'https://example.com/player', label: '' },
  ]);
  assert.deepEqual(post.assets.map((asset) => asset.url), [
    'https://downloads.fanbox.cc/images/entry/pic.jpg',
    'https://downloads.fanbox.cc/images/entry/other.png',
  ]);
});

test('a legacy thumbnail can link to another image format, never to an off-site file', () => {
  const original = 'https://downloads.fanbox.cc/images/entry/source.BMP?size=full';
  const thumb = 'https://downloads.fanbox.cc/images/entry/w/1200/preview.jpg';
  const fallback = thumb.replace('/w/1200', '');
  for (const [href, url] of [
    [original, original],
    ['https://elsewhere.example/image.bmp', fallback],
    ['https://downloads.fanbox.cc/files/entry/brushes.zip', fallback],
  ] as const) {
    const tree = element('a', { href }, element('img', { src: thumb }));
    const post = readPost(postAnswer({ type: 'entry', body: { html: '<a>' } }), () => tree);
    assert.equal(post.assets[0]?.url, url);
  }
});

test('a locked post keeps only its public facts', () => {
  const post = read({ feeRequired: '500', isRestricted: true, body: null });
  assert.equal(post.accessible, false);
  assert.equal(post.fee, 500);
  assert.ok(post.cover);
  assert.deepEqual(post.assets, []);
});

test('files on foreign servers are never planned for download', () => {
  const foreign = { ...image('x'), originalUrl: 'https://downloads.fanbox.cc.example.com/x.png' };
  const post = read({ body: { images: [foreign] }, coverImageUrl: 'https://example.com/c.png' });
  assert.deepEqual(post.assets, []);
  assert.equal(post.cover, null);
});

test('tolerates missing details but not a missing post', () => {
  const post = readPost({ body: { post: { id: 5, body: { text: 'x' } } } }, noHtml);
  assert.deepEqual([post.id, post.title, post.tags, post.publishedAt], ['5', '', [], '']);

  for (const answer of [null, 'text', {}, { body: null }, { body: { post: {} } }]) {
    assert.throws(() => readPost(answer, noHtml), UnreadablePost);
  }
  assert.throws(() => read({ type: 'hologram', body: { layers: [] } }), /layers/);
});

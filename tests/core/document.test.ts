import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyAsHtml, commentsAsHtml, relativeAddress } from '../../src/core/document/html.ts';
import { collectLinks, splitAddresses } from '../../src/core/document/links.ts';
import {
  bodyAsText,
  commentsAsText,
  linksAsText,
  timeText,
} from '../../src/core/document/plain.ts';
import { nestComments, readComments, type Comment } from '../../src/core/fanbox/comments.ts';
import type { Asset, Block, Post } from '../../src/core/fanbox/post.ts';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { outputWords, translator } from '../../src/locales/index.ts';
import { element, postAnswer } from '../support/fanbox.ts';

const words = outputWords(translator('en'));
const asset = (id: string, kind: Asset['kind'], name: string, extension: string): Asset => ({
  id,
  kind,
  name,
  extension,
  url: '',
  reducedUrl: null,
  size: null,
});

function post(change: Partial<Post>): Post {
  return {
    id: '501',
    title: 'Harbour',
    creator: { id: 'miravale', name: 'Mira Vale', number: '77' },
    fee: 0,
    publishedAt: new Date(2026, 4, 6, 9, 8).toISOString(),
    tags: [],
    accessible: true,
    cover: null,
    blocks: [],
    assets: [],
    commentCount: null,
    comments: [],
    ...change,
  };
}

const article = post({
  blocks: [
    { kind: 'heading', runs: [{ text: 'Tools' }] },
    {
      kind: 'paragraph',
      runs: [
        { text: 'I use ' },
        { text: 'this', bold: true, href: 'https://example.com/pen' },
        { text: ' and\nhttps://example.com/ink.' },
      ],
    },
    { kind: 'asset', assetId: 'one' },
    { kind: 'asset', assetId: 'two' },
    { kind: 'asset', assetId: 'f1' },
    { kind: 'link', url: 'https://vimeo.com/1', label: 'vimeo' },
    { kind: 'unresolved', label: 'image gone' },
  ],
  assets: [
    asset('one', 'image', 'one', 'png'),
    asset('two', 'image', 'two', 'png'),
    asset('f1', 'file', 'Notes', 'pdf'),
  ],
});
const saved = new Map([
  ['image:one', ['Mira', 'Harbour', '001 a#b.png']],
  ['file:f1', ['Mira', 'files', '003 Notes.pdf']],
]);
const page = ['Mira', 'Harbour', '004 Text.html'];

test('plain text keeps the structure readable', () => {
  assert.equal(
    bodyAsText(article, saved, words),
    `Harbour
Mira Vale  2026-05-06 09:08
https://www.fanbox.cc/@miravale/posts/501

# Tools
I use this (https://example.com/pen) and
https://example.com/ink.
[Image: 001 a#b.png]
[Image: two.png (not saved)]
[File: 003 Notes.pdf]
vimeo: https://vimeo.com/1
[Cannot be shown: image gone]
`,
  );
});

test('HTML keeps paragraphs, headings, bold, links and the place of files', () => {
  const html = bodyAsHtml(article, saved, page, words);
  const main = /<main>\n([\s\S]*)\n<\/main>/.exec(html)?.[1]?.split('\n');
  const link = (url: string, label: string) =>
    `<a href="${url}" rel="noopener noreferrer">${label}</a>`;
  assert.deepEqual(main, [
    '<h2>Tools</h2>',
    `<p>I use <strong>${link('https://example.com/pen', 'this')}</strong> and<br>${link('https://example.com/ink', 'https://example.com/ink')}.</p>`,
    '<p><a href="./001%20a%23b.png"><img src="./001%20a%23b.png" alt="one.png"></a></p>',
    '<p>[Image: two.png (not saved)]</p>',
    '<p><a href="./../files/003%20Notes.pdf">Notes.pdf</a></p>',
    `<p>${link('https://vimeo.com/1', 'vimeo')}</p>`,
    '<p>[Cannot be shown: image gone]</p>',
  ]);
  assert.match(html, /<meta charset="utf-8">/);
});

test('local media keeps a separate file link and uses the same escaped relative path', () => {
  const media = post({
    blocks: [
      { kind: 'asset', assetId: 'voice' },
      { kind: 'asset', assetId: 'film' },
    ],
    assets: [
      asset('voice', 'file', 'A & "B"', 'mp3'),
      asset('film', 'file', 'Film', 'MP4'),
    ],
  });
  const paths = new Map([
    ['file:voice', ['Mira', '音', "a'b #1%.mp3"]],
    ['file:film', ['Mira', 'Harbour', '002 Film.mp4']],
  ]);
  const html = bodyAsHtml(media, paths, page, words);
  assertHarmless(html);
  const voice = './../%E9%9F%B3/a&#39;b%20%231%25.mp3';
  const label = 'A &amp; &quot;B&quot;.mp3';
  assert.ok(
    html.includes(`<audio controls preload="none" src="${voice}" aria-label="${label}"></audio>`),
  );
  assert.ok(html.includes(`<a href="${voice}">${label}</a>`));
  assert.ok(
    html.includes('<video controls preload="none" src="./002%20Film.mp4" aria-label="Film.MP4"></video>'),
  );
  assert.ok(html.includes('<a href="./002%20Film.mp4">Film.MP4</a>'));
  assert.doesNotMatch(html, /autoplay|<iframe|<script/);
});

test('only supported local media formats get a player', () => {
  for (const [tag, extensions] of [
    ['audio', 'mp3 m4a aac ogg oga opus wav flac'],
    ['video', 'mp4 m4v webm ogv'],
    ['', 'zip pdf mkv wma m3u8 mp4.zip'],
  ] as const) {
    for (const ext of extensions.split(' ')) {
      const media = post({
        blocks: [{ kind: 'asset', assetId: 'f' }],
        assets: [asset('f', 'file', 'Clip', ext)],
      });
      const paths = new Map([['file:f', [`Clip.${ext}`]]]);
      const html = bodyAsHtml(media, paths, ['Text.html'], words);
      assert.equal(/<(audio|video) /.exec(html)?.[1] ?? '', tag, ext);
      assert.equal(html.includes(words.playback), tag !== '', ext);
      assert.equal(html.includes(words.externalPlayer), ['mkv', 'wma'].includes(ext), ext);
      assert.ok(html.includes(`<a href="./Clip.${ext}">Clip.${ext}</a>`), ext);
    }
  }
});

test('skipped media and external links never become player sources', () => {
  const url = 'https://example.com/film.mp4';
  const media = post({
    blocks: [
      { kind: 'asset', assetId: 'voice' },
      { kind: 'link', label: 'Film', url },
      { kind: 'paragraph', runs: [{ text: 'https://example.com/music.mp3' }] },
    ],
    assets: [{ ...asset('voice', 'file', 'Voice', 'wav'), url: 'https://example.com/voice.wav' }],
  });
  const html = bodyAsHtml(media, new Map(), page, words);
  assertHarmless(html);
  assert.match(html, /\[File: Voice\.wav \(not saved\)\]/);
  assert.ok(html.includes(`href="${url}"`));
  assert.ok(html.includes('href="https://example.com/music.mp3"'));
  assert.doesNotMatch(html, /<audio|<video|<iframe| src=|voice\.wav/);
  assert.match(html, /media-src file:(?:;|")/);
  for (const rule of ['script-src', 'object-src', 'frame-src', 'form-action', 'base-uri']) {
    assert.ok(html.includes(`${rule} &#39;none&#39;`));
  }
});

test('finds the way between saved files', () => {
  const cases: Array<[string, string, string]> = [
    ['a/b/x.html', 'a/b/1.png', './1.png'],
    ['x.html', '1.png', './1.png'],
    ['x.html', 'a/1.png', './a/1.png'],
    ['a/b/x.html', '1.png', './../../1.png'],
    ['a/b/x.html', 'a/c/日本.png', './../c/%E6%97%A5%E6%9C%AC.png'],
    ['a/x.html', 'a/a/1.png', './a/1.png'],
    ['x.html', 'javascript:1.png', './javascript%3A1.png'],
  ];
  for (const [from, to, way] of cases) {
    assert.equal(relativeAddress(from.split('/'), to.split('/')), way);
  }
});

test('the table of contents escapes other posts and only uses local links', () => {
  const zh = outputWords(translator('zh-TW'));
  const chapters = [
    { post: article, path: page },
    { post: post({ title: '"><script>Bad</script> & 海' }), path: ['音', "a'b#1.html"] },
    { post: post({ title: 'End' }), path: ['End.html'] },
  ];
  const html = (index: number) => {
    const chapter = chapters[index]!;
    return bodyAsHtml(chapter.post, saved, chapter.path, zh, { chapters, index });
  };
  const first = html(0);
  assert.match(first, /目錄 · 1 \/ 3/);
  assert.match(first, /&quot;&gt;&lt;script&gt;Bad&lt;\/script&gt; &amp; 海/);
  assert.ok(first.includes('href="./../../%E9%9F%B3/a&#39;b%231.html" rel="next"'));
  assert.match(first, /標有 ↗ 的連結需連網/);
  assert.match(first, /找不到檔案/);
  assert.match(first, /default-src &#39;none&#39;/);
  assert.match(first, /img-src file:;/);
  assert.doesNotMatch(first, /<script|<iframe| src="https?:/);
  const middle = html(1);
  assert.ok(middle.includes('href="./../Mira/Harbour/004%20Text.html#contents"'));
  assert.ok(middle.includes('href="./../Mira/Harbour/004%20Text.html" rel="prev">← 上一篇'));
  assert.ok(middle.includes('href="./../End.html" rel="next">下一篇 →'));
  assert.doesNotMatch(middle, /<section|<script/);
  assert.doesNotMatch(html(2), /rel="next"|<section/);
  assert.doesNotMatch(bodyAsHtml(article, saved, page, zh), /<nav>|<section/);
});

const HOSTILE = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  "' onmouseover='alert(1)",
  '</title></style><script>alert(1)</script>',
  '&lt;script&gt;',
  'javascript:alert(1)',
  'https://example.com/"onclick="alert(1)',
  '<!--',
  ']]><svg/onload=alert(1)>',
];

/** The tags and attributes our own markup consists of. */
const KNOWN_TAG =
  /^<(!doctype html|\/?(html|head|title|style|body|header|h1|h2|p|main|ul|li|strong|small)|br|meta (charset|http-equiv|name)="[^"<>]*"( content="[^"<>]*")?|a href="(https?:\/\/|\.\/)[^"<>]*"( rel="noopener noreferrer")?|\/a|img src="\.\/[^"<>]*" alt="[^"<>]*")>$/;

const LOCAL_PLAYER =
  /^<((audio|video) controls preload="none" src="\.\/[^"<>]*" aria-label="[^"<>]*"|\/(audio|video))>$/;

function assertHarmless(html: string): void {
  const markup = html.replace(/<style>[^<]*<\/style>/, '');
  for (const [tag] of markup.matchAll(/<[^>]*>/g)) {
    assert.ok(KNOWN_TAG.test(tag) || LOCAL_PLAYER.test(tag), tag);
  }
  assert.doesNotMatch(markup.replace(/<[^>]*>/g, ''), /[<>]/);
  assert.match(html, /script-src &#39;none&#39;/);
}

test('hostile content never becomes markup, wherever it appears', () => {
  for (const text of HOSTILE) {
    const blocks: Block[] = [
      { kind: 'heading', runs: [{ text }] },
      { kind: 'paragraph', runs: [{ text, bold: true }, { text, href: text }] },
      { kind: 'link', url: text, label: text },
      { kind: 'link', url: 'https://example.com/', label: text },
      { kind: 'unresolved', label: text },
      { kind: 'asset', assetId: 'one' },
      { kind: 'asset', assetId: 'two' },
      { kind: 'asset', assetId: 'film' },
      { kind: 'asset', assetId: text },
    ];
    const hostile = post({
      title: text,
      creator: { id: text, name: text, number: '1' },
      blocks,
      assets: [
        asset('one', 'image', text, text),
        asset('two', 'file', text, 'zip'),
        asset('film', 'file', text, 'mp4'),
      ],
      comments: [{ id: '1', parentId: '', author: text, createdAt: text, text }],
    });
    const strange = { ...words, missing: text, notSaved: text };
    const paths = new Map([
      ['image:one', [text]],
      ['file:film', [text]],
    ]);
    assertHarmless(bodyAsHtml(hostile, paths, [text], strange));
    assertHarmless(commentsAsHtml(hostile, strange));
  }
});

test('an old HTML post is saved without anything executable', () => {
  const tree = element(
    'body',
    { onload: 'alert(1)' },
    element('p', { onclick: 'alert(1)', style: 'position:fixed' }, 'Hello'),
    element('svg', { onload: 'alert(1)' }, element('script', {}, 'alert(1)')),
    element('a', { href: 'javascript:alert(1)', onfocus: 'alert(1)' }, 'click'),
    element('a', { href: 'data:text/html,<script>alert(1)</script>' }, 'data'),
    element('img', { src: 'x', onerror: 'alert(1)' }),
    element('iframe', { src: 'javascript:alert(1)' }, 'frame'),
    element('form', { action: 'https://example.com' }, element('input', { value: 'x' })),
    element('meta', { 'http-equiv': 'refresh', content: '0;url=https://example.com' }),
  );
  const old = readPost(postAnswer({ body: { html: 'x' } }), () => tree);
  const html = bodyAsHtml(old, new Map(), page, words);
  assertHarmless(html);
  assert.match(html, /Hello/);
  assert.doesNotMatch(html, /alert/);
});

test('recognizes addresses written out in text', () => {
  const found = (text: string) => splitAddresses(text).flatMap(({ url }) => url ?? []);
  assert.deepEqual(found('see https://example.com/a?b=1&c=2, ok'), [
    'https://example.com/a?b=1&c=2',
  ]);
  assert.deepEqual(found('(https://example.com/a)'), ['https://example.com/a']);
  assert.deepEqual(found('https://example.com/a_(b)'), ['https://example.com/a_(b)']);
  assert.deepEqual(found('「https://example.com/」です。'), ['https://example.com/']);
  assert.deepEqual(found('https://example.com/x。次'), ['https://example.com/x']);
  assert.deepEqual(found('http:// https://'), []);
  for (const text of ['a https://example.com/. b', 'https://example.com/https://x.example/']) {
    assert.equal(splitAddresses(text).map((part) => part.text).join(''), text);
  }
});

test('lists every link once, with its name', () => {
  const blocks: Block[] = [
    {
      kind: 'paragraph',
      runs: [
        { text: 'my ', href: 'https://example.com/shop' },
        { text: 'shop', bold: true, href: 'https://example.com/shop' },
        { text: ' or https://example.com/b' },
      ],
    },
    { kind: 'link', url: 'https://example.com/b', label: 'B' },
    { kind: 'link', url: 'https://example.com/shop', label: '' },
  ];
  assert.deepEqual(collectLinks(blocks), [
    { url: 'https://example.com/shop', label: 'my shop' },
    { url: 'https://example.com/b', label: 'B' },
  ]);
  assert.match(linksAsText(post({ blocks })), /\n\nmy shop\nhttps:\/\/example.com\/shop\n\nB\n/);
});

const entry = (id: string, parentCommentId: string, replies: unknown[] = []) => ({
  id,
  parentCommentId,
  body: `text ${id}`,
  createdDatetime: '',
  user: id === '9' ? null : { name: `user ${id}` },
  replies,
});

const shape = (comments: Comment[]) => {
  const write = (nodes: ReturnType<typeof nestComments>): unknown[] =>
    nodes.map(({ comment, replies }) =>
      replies.length ? [comment.id, write(replies)] : comment.id,
    );
  return write(nestComments(comments));
};

test('comments keep who answers whom', () => {
  const { comments, next } = readComments({
    body: {
      commentList: {
        items: [
          // The answers of a thread come as one list, whatever they answer.
          entry('1', '0', [entry('2', '1'), entry('3', '2'), entry('4', '1'), entry('5', '3')]),
          entry('6', '0', [entry('7', '')]),
          entry('9', '0'),
        ],
        nextUrl: 'https://api.fanbox.cc/post.getComments?postId=1&offset=10&limit=10',
      },
    },
  });
  assert.equal(next, 'post.getComments?postId=1&offset=10&limit=10');
  assert.deepEqual(shape(comments), [['1', [['2', [['3', ['5']]]], '4']], ['6', ['7']], '9']);
});

test('strange relations lose no comment and never loop', () => {
  const comment = (id: string, parentId: string): Comment => ({
    id,
    parentId,
    author: 'a',
    createdAt: '',
    text: '',
  });
  const ids = (nodes: unknown[]): number => nodes.flat(9).length;
  for (const list of [
    [comment('1', 'missing'), comment('2', '1')],
    [comment('1', '1')],
    [comment('1', '2'), comment('2', '1')],
    [comment('1', '3'), comment('2', '1'), comment('3', '2'), comment('4', '3')],
  ]) {
    assert.equal(ids(shape(list)), list.length);
  }
  assert.deepEqual(shape([comment('1', ''), comment('1', '')]), ['1'], 'overlapping pages');
});

test('writes comments with their levels', () => {
  const at = new Date(2026, 4, 7, 10, 0).toISOString();
  const comments: Comment[] = [
    { id: '1', parentId: '', author: 'Noor', createdAt: at, text: 'Nice!\n\nReally.' },
    { id: '2', parentId: '1', author: null, createdAt: at, text: 'Yes' },
    { id: '3', parentId: '2', author: 'Mira Vale', createdAt: at, text: 'Thanks' },
  ];
  const text = commentsAsText(post({ comments }), words);
  assert.equal(
    text.split('\n').slice(4).join('\n'),
    `Noor  2026-05-07 10:00
  Nice!

  Really.

    (deleted user)  2026-05-07 10:00
      Yes

        Mira Vale  2026-05-07 10:00
          Thanks
`,
  );
  const html = commentsAsHtml(post({ comments }), words);
  const tags = html.slice(html.indexOf('<main>')).match(/<\/?(ul|li)>/g)?.join('');
  assert.equal(tags, '<ul><li><ul><li><ul><li></li></ul></li></ul></li></ul>');
  assert.match(html, /Nice!<br><br>Really\./);
});

test('unreadable comments are an error, never an empty result', () => {
  for (const json of [null, {}, { body: {} }, { body: { commentList: {} } }]) {
    assert.throws(() => readComments(json));
  }
  const nextUrl = 'https://example.com/post.getComments';
  assert.throws(() => readComments({ body: { commentList: { items: [], nextUrl } } }));
  assert.equal(timeText(''), '');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avoidReserved, cleanText, shorten, trimName } from '../../src/core/naming/clean.ts';
import { DEFAULT_NAMING } from '../../src/core/naming/default-path.ts';
import { makeUnique, renderPath, type Facts, type Layout } from '../../src/core/naming/render.ts';
import { parseTemplate, type Template } from '../../src/core/naming/template.ts';

const FACTS: Facts = {
  creator: { name: 'Mira Vale', id: 'miravale', number: '77' },
  post: {
    title: 'Harbour',
    id: '501',
    fee: 500,
    // Local time, so that the test works in every time zone.
    date: new Date(2026, 4, 6, 9, 8, 7),
    tags: ['boats', 'ink'],
  },
  grabbedAt: new Date(2027, 0, 2),
  file: { index: 3, name: 'photo', extension: 'png' },
};

interface Change {
  creator?: Partial<Facts['creator']>;
  post?: Partial<Facts['post']>;
  file?: Partial<Facts['file']>;
}

function parse(source: string): Template {
  const parsed = parseTemplate(source);
  assert.ok(parsed.ok, source);
  return parsed.template;
}

function render(source: string, change: Change = {}, layout: Layout = 'folders'): string {
  const facts: Facts = {
    ...FACTS,
    creator: { ...FACTS.creator, ...change.creator },
    post: { ...FACTS.post, ...change.post },
    file: { ...FACTS.file, ...change.file },
  };
  return renderPath(parse(source), facts, layout).join('/');
}

test('fills in every variable', () => {
  const cases: Array<[string, string]> = [
    ['<creator.name>', 'Mira Vale.png'],
    ['<creator.id>', 'miravale.png'],
    ['<creator.number>', '77.png'],
    ['<post.title>', 'Harbour.png'],
    ['<post.id>', '501.png'],
    ['<post.fee>', '500.png'],
    ['<post.date>', '2026-05-06.png'],
    ['<post.date:YY.M>', ''],
    ['<post.date:YYYYMMDD_hhmmss>', '20260506_090807.png'],
    ['<grab.date:YYYY年MM月>', '2027年01月.png'],
    ['<post.tags>', 'boats,ink.png'],
    ['<post.tags: & >', 'boats & ink.png'],
    ['<file.index>', '3.png'],
    ['<file.index:0000>', '0003.png'],
    ['<file.name>', 'photo.png'],
    ['<file.ext>/<file.name>', 'png/photo.png'],
    ['a/b/c', 'a/b/c.png'],
  ];
  for (const [source, expected] of cases) {
    if (expected === '') assert.equal(parseTemplate(source).ok, false, source);
    else assert.equal(render(source), expected, source);
  }
  assert.equal(render('<file.index:00>', { file: { index: 123 } }), '123.png');
  assert.equal(render('<post.fee>', { post: { fee: 0 } }), '0.png');
});

test('the default templates give the agreed names', () => {
  assert.equal(render(DEFAULT_NAMING.images), 'Mira Vale/2026-05-06 Harbour/003.png');
  assert.equal(render(DEFAULT_NAMING.others), 'Mira Vale/2026-05-06 Harbour/003 photo.png');
});

test('an extension written at the end is not doubled', () => {
  assert.equal(render('<file.name>.<file.ext>'), 'photo.png');
  assert.equal(render('<file.name>-<file.ext>'), 'photo-png.png');
  assert.equal(render('<file.name>', { file: { extension: '' } }), 'photo');
  assert.equal(render('<file.name>.<file.ext>', { file: { extension: '' } }), 'photo');
});

test('empty values leave no brackets, separators or folders behind', () => {
  const none = { post: { tags: [], title: '' } };
  const cases: Array<[string, string]> = [
    ['<post.id> [<post.tags>]', '501.png'],
    ['[<post.tags>] <post.id>', '501.png'],
    ['<post.id> ([<post.tags>])', '501.png'],
    ['<post.id>【<post.tags>】', '501.png'],
    ['<post.id> - <post.tags> - <file.index>', '501 - 3.png'],
    ['<post.id> - [<post.tags>] - <file.index>', '501 - 3.png'],
    ['<post.id>_<post.tags>', '501.png'],
    ['<post.tags>_<post.id>', '501.png'],
    ['- <post.tags> - <post.id>', '501.png'],
    ['<post.id>_<post.tags>_', '501.png'],
    ['<post.tags> - <post.title> - <post.id>', '501.png'],
    ['<post.id> - <post.title> - <post.tags>', '501.png'],
    ['<post.id><post.tags>_<file.index>', '501_3.png'],
    ['<post.id> <post.tags>-<file.index>', '501-3.png'],
    ['v<post.tags>x', 'vx.png'],
    ['<post.title>/<post.id>', '501.png'],
    ['<creator.id>/<post.tags> - <post.title>/<post.id>', 'miravale/501.png'],
    ['<creator.id>/[<post.tags>]/<post.id>', 'miravale/501.png'],
    ['<creator.id>/<post.title>', 'miravale/501_3.png'],
  ];
  for (const [source, expected] of cases) assert.equal(render(source, none), expected, source);
  // Nothing is touched while the values exist.
  assert.equal(render('- <post.id> - [<post.tags>]_'), '- 501 - [boats,ink]_.png');
});

test('values cannot create folders or illegal names', () => {
  assert.equal(render('<post.title>', { post: { title: 'a/b\\c:d' } }), 'a_b_c_d.png');
  assert.equal(render('<post.title>/x', { post: { title: '..' } }), 'x.png');
  assert.equal(render('<post.title>/x', { post: { title: '../../up' } }), '_.._up/x.png');
  assert.equal(render('<post.title>', { post: { title: 'CON' } }), '_CON.png');
  assert.equal(render('nul/<post.title>'), '_nul/Harbour.png');
  assert.equal(render('desktop', { file: { extension: 'ini' } }), '_desktop.ini');
  assert.equal(render('<post.title> ', { post: { title: 'dots...' } }), 'dots.png');
});

const bytes = (text: string) => new TextEncoder().encode(text).length;

function assertFits(path: string): void {
  assert.ok(path.length <= 180, `${path.length} characters`);
  for (const part of path.split('/')) {
    assert.ok(bytes(part) <= 200, `${bytes(part)} bytes`);
    assert.notEqual(part, '');
    assert.doesNotMatch(part, /^[ .]|[ .]$|[\\:*?"<>|]/);
  }
}

test('long texts are shortened, identifying parts are kept', () => {
  const long = {
    creator: { name: 'n'.repeat(400) },
    post: { title: '漢字'.repeat(300), tags: Array.from({ length: 90 }, (_, i) => `tag${i}`) },
    file: { name: '😀'.repeat(200) },
  };
  const source =
    '<creator.name>/<post.id> <post.title> <post.tags>/<file.index:000> <file.name> <post.id>';
  for (const layout of ['folders', 'flat'] as const) {
    const path = render(source, long, layout);
    assertFits(path);
    assert.match(path, /501 漢字/);
    assert.match(path, /003 😀.* 501\.png$/);
    assert.ok(path.isWellFormed());
  }
});

test('even fixed text that is far too long gives a valid path', () => {
  const literal = 'x'.repeat(230);
  assertFits(render(`${literal}/<post.title>/${literal}`));
  assertFits(render(`${'漢'.repeat(150)}/<file.index>`));
  assertFits(render(`${literal}/<post.title>`, {}, 'flat'));
});

test('without folders, their names become part of the file name', () => {
  assert.equal(render(DEFAULT_NAMING.images, {}, 'flat'), 'Mira Vale - 2026-05-06 Harbour - 003.png');
  const none = { post: { title: '' } };
  assert.equal(render('<post.title>/<file.index>', none, 'flat'), '3.png');
});

test('files never share a path, whatever the case of the letters', () => {
  const taken = new Set<string>();
  const unique = (...path: string[]) => makeUnique(path, 'png', taken).join('/');
  assert.equal(unique('a', 'x.png'), 'a/x.png');
  assert.equal(unique('a', 'X.png'), 'a/X (2).png');
  assert.equal(unique('A', 'x.png'), 'A/x (3).png');
  assert.equal(unique('b', 'x.png'), 'b/x.png');
  assert.equal(makeUnique(['x'], '', taken).join('/'), 'x');
  assert.equal(makeUnique(['x'], '', taken).join('/'), 'x (2)');
});

test('explains what is wrong, and where', () => {
  const cases: Array<[string, string, number]> = [
    ['<post.titel>', 'unknownVariable', 0],
    ['<>', 'unknownVariable', 0],
    ['<toString>', 'unknownVariable', 0],
    ['a <Post.title>', 'unknownVariable', 2],
    ['<post.title:x>', 'noFormatAllowed', 0],
    ['<file.index:3>', 'badFormat', 0],
    ['<file.index:>', 'badFormat', 0],
    ['<post.date:>', 'badFormat', 0],
    ['<post.date:YYYY/MM>', 'badFormat', 0],
    ['<post.date:YYYY-mmm>', 'badFormat', 0],
    ['<post.tags:/>', 'badFormat', 0],
    ['ab<post.title', 'unclosed', 2],
    ['<post.title <post.id>', 'unclosed', 0],
    ['a>b', 'unopened', 1],
    ['a:b', 'forbiddenCharacter', 1],
    ['a\\b', 'forbiddenCharacter', 1],
    ['/<post.id>', 'emptyFolder', 0],
    ['a//b', 'emptyFolder', 2],
    ['a/../b', 'emptyFolder', 2],
    ['a/', 'noFileName', 2],
    ['', 'noFileName', 0],
    ['   ', 'noFileName', 0],
    ['a'.repeat(501), 'tooLong', 500],
  ];
  for (const [source, kind, at] of cases) {
    const parsed = parseTemplate(source);
    assert.ok(!parsed.ok, source);
    assert.deepEqual([parsed.problems[0].kind, parsed.problems[0].at], [kind, at], source);
  }
  const both = parseTemplate('<one>/<two>');
  assert.ok(!both.ok && both.problems.length === 2);
});

test('cleans single names', () => {
  const cases: Array<[string, string]> = [
    ['  many   spaces ', 'many spaces'],
    ['a:b?c', 'a_b_c'],
    ['line\nbreak', 'line break'],
    ['...hidden', 'hidden'],
    ['~temp', 'temp'],
    ['COM1.txt', '_COM1.txt'],
    ['console', 'console'],
    ['e\u0301', 'é'],
    ['a\ud800', 'a\ufffd'],
    ['\u202egnp.exe', 'gnp.exe'],
  ];
  for (const [before, after] of cases) {
    assert.equal(avoidReserved(trimName(cleanText(before))), after, before);
  }
  assert.equal(shorten('ab😀cd', { characters: 3, bytes: 200 }), 'ab');
  assert.equal(shorten('漢字漢字', { characters: 100, bytes: 7 }), '漢字');
});

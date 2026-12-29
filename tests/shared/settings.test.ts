import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOST_BYTES } from '../../src/core/archive/zip.ts';
import {
  readSettingsFile,
  UnreadableSettings,
  writeSettingsFile,
} from '../../src/shared/settings-file.ts';
import {
  DEFAULT_SETTINGS,
  isLoosened,
  readSettings,
  savingRules,
  usesZip,
  type Settings,
} from '../../src/shared/settings.ts';

test('nothing stored gives the defaults', () => {
  for (const stored of [undefined, null, 'x', 5, [], {}]) {
    assert.deepEqual(readSettings(stored), DEFAULT_SETTINGS);
  }
});

test('valid settings come back unchanged', () => {
  const settings: Settings = {
    version: 1,
    contents: {
      images: 'reduced',
      attachments: false,
      cover: false,
      body: false,
      links: true,
      comments: true,
      textFormat: 'text',
    },
    naming: { images: '<post.id>', others: 'x/<file.name>' },
    autoStart: false,
    saving: {
      skipSaved: false,
      conflict: 'overwrite',
      dailyLimit: { on: false, gibibytes: 2.5 },
      zip: true,
      singleZip: true,
      zipGibibytes: 2,
    },
    protection: { apiSeconds: 5, downloadSeconds: 0.5 },
    appearance: { language: 'zh-TW', theme: 'dark' },
    notify: true,
    filter: {
      fileType: { on: true, allowed: ['video', 'design'] },
      fee: { on: true, free: false, paid: true, min: 100, max: 500 },
      published: { on: true, from: '2026-01-01', until: '' },
      postId: { on: true, from: '10', until: '20' },
      title: { on: true, include: ['a', 'b'], exclude: ['c'] },
      attachmentName: { on: true, include: [], exclude: ['d'] },
    },
  };
  assert.deepEqual(readSettings(JSON.parse(JSON.stringify(settings))), settings);
  assert.deepEqual(readSettingsFile(writeSettingsFile(settings)), { settings, unusable: 0 });
});

test('intervals never go below their floors', () => {
  const read = (apiSeconds: unknown, downloadSeconds: unknown) =>
    readSettings({ protection: { apiSeconds, downloadSeconds } }).protection;
  for (const broken of [0, 0.1, -5, 'fast', null, NaN]) {
    assert.deepEqual(read(broken, broken), { apiSeconds: 3, downloadSeconds: 1 });
  }
  assert.deepEqual(read(1, 0.5), { apiSeconds: 1, downloadSeconds: 0.5 });
  assert.deepEqual(read(1e9, 1e9), { apiSeconds: 60, downloadSeconds: 60 });
});

test('notices when the account is protected less than recommended', () => {
  assert.equal(isLoosened(DEFAULT_SETTINGS), false);
  const { saving } = DEFAULT_SETTINGS;
  for (const change of [
    { protection: { apiSeconds: 2.9, downloadSeconds: 1 } },
    { protection: { apiSeconds: 3, downloadSeconds: 0.9 } },
    { saving: { ...saving, dailyLimit: { on: false, gibibytes: 1 } } },
    { saving: { ...saving, dailyLimit: { on: true, gibibytes: 11 } } },
  ]) {
    assert.equal(isLoosened({ ...DEFAULT_SETTINGS, ...change }), true);
  }
  const stricter = { apiSeconds: 10, downloadSeconds: 10 };
  assert.equal(isLoosened({ ...DEFAULT_SETTINGS, protection: stricter }), false);
});

test('imported settings are checked value by value', () => {
  const file = (settings: unknown, format = 'fanboxkit-settings') =>
    JSON.stringify({ format, settings });
  const { settings, unusable } = readSettingsFile(
    file({
      version: 1,
      naming: { images: '<broken', others: '<post.id>' },
      protection: { apiSeconds: 0, downloadSeconds: 2 },
      appearance: { language: 'xx' },
      filter: 'none',
      notify: true,
      somethingNew: 1,
    }),
  );
  assert.equal(unusable, 5);
  assert.deepEqual(settings, {
    ...DEFAULT_SETTINGS,
    naming: { ...DEFAULT_SETTINGS.naming, others: '<post.id>' },
    protection: { apiSeconds: 3, downloadSeconds: 2 },
    notify: true,
  });

  for (const source of [
    '',
    'text',
    'null',
    '[]',
    '{}',
    file({ version: 1 }, 'fanboxkit-history'),
    file({ version: 2 }),
    file({}),
    file(null),
  ]) {
    assert.throws(() => readSettingsFile(source), UnreadableSettings, source);
  }
});

test('an imported impossible date is reported and leaves the other boundary intact', () => {
  const published = { on: true, from: '2024-02-29', until: '2026-02-29' };
  const file = writeSettingsFile({
    ...DEFAULT_SETTINGS,
    filter: { ...DEFAULT_SETTINGS.filter, published },
  });
  const { settings, unusable } = readSettingsFile(file);
  assert.equal(unusable, 1);
  assert.deepEqual(settings.filter.published, { ...published, until: '' });
});

test('a damaged daily limit falls back to protection', () => {
  const limit = (dailyLimit: unknown) => savingRules(readSettings({ saving: { dailyLimit } }));
  const usual = 10 * 1024 ** 3;
  for (const broken of [undefined, null, 'off', {}, { on: 0 }, { on: 'false' }]) {
    assert.equal(limit(broken).dailyLimit, usual);
  }
  for (const gibibytes of [0, -4, 'many', null, Infinity]) {
    assert.equal(limit({ on: true, gibibytes }).dailyLimit, usual);
  }
  assert.equal(limit({ on: false, gibibytes: 5 }).dailyLimit, null);
  assert.equal(limit({ on: true, gibibytes: 1e9 }).dailyLimit, 10_000 * 1024 ** 3);
});

test('ZIP defaults to Android only, retaining existing size limits unless single ZIP is chosen', () => {
  assert.equal(readSettings({ saving: { zip: true, zipGibibytes: 2 } }).saving.singleZip, false);
  assert.equal(readSettings({ saving: { singleZip: 'true' } }).saving.singleZip, false);
  assert.equal(readSettings({ saving: { singleZip: true } }).saving.singleZip, true);
  assert.equal(usesZip(DEFAULT_SETTINGS, 'firefox-android'), true);
  assert.equal(usesZip(DEFAULT_SETTINGS, 'chrome'), false);
  const size = (zipGibibytes: unknown) => readSettings({ saving: { zipGibibytes } }).saving;
  assert.equal(size(50).zipGibibytes, 3.9);
  assert.equal(size(0).zipGibibytes, 0.1);
  assert.equal(size('x').zipGibibytes, 1);
  assert.ok(3.9 * 1024 ** 3 < MOST_BYTES);
});

test('one broken value does not spoil the others', () => {
  const settings = readSettings({
    contents: { images: 'huge', attachments: 'no', cover: false },
    naming: { images: '<broken', others: '<post.id>' },
    autoStart: 1,
    filter: {
      fileType: { on: true, allowed: ['image', 'virus', 7] },
      fee: { on: true, min: -5, max: 'x' },
      published: { on: true, from: 'yesterday', until: '2026-02-03' },
      postId: { on: true, from: '12a', until: 34 },
      title: { on: true, include: ['ok', '', {}, 'x'.repeat(999)], exclude: 'text' },
    },
  });
  assert.deepEqual(settings.contents, { ...DEFAULT_SETTINGS.contents, cover: false });
  assert.equal(settings.naming.images, DEFAULT_SETTINGS.naming.images);
  assert.equal(settings.naming.others, '<post.id>');
  assert.equal(settings.autoStart, true);
  assert.deepEqual(settings.filter.fileType, { on: true, allowed: ['image'] });
  assert.deepEqual([settings.filter.fee.min, settings.filter.fee.max], [null, null]);
  assert.deepEqual(settings.filter.published, { on: true, from: '', until: '2026-02-03' });
  assert.deepEqual(settings.filter.postId, { on: true, from: '', until: '34' });
  assert.deepEqual(settings.filter.title.include, ['ok', 'x'.repeat(200)]);
  assert.deepEqual(settings.filter.title.exclude, []);
});

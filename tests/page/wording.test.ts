import assert from 'node:assert/strict';
import { test } from 'node:test';
import { translator } from '../../src/locales/index.ts';
import {
  byteText,
  clock,
  fileStatus,
  noteSubject,
  noteText,
  readingText,
  selectionText,
  summarize,
} from '../../src/page/ui/wording.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { FileView, JobView, Overview } from '../../src/shared/jobs.ts';

const t = translator('en');
const none = { skipped: 0, packed: 0, waiting: 0, starting: 0, moving: 0, retrying: 0, done: 0, handed: 0, failed: 0 };

function job(change: Partial<JobView>): JobView {
  return {
    id: 1,
    scope: { kind: 'post', creatorId: 'miravale', postId: '1' },
    published: DEFAULT_SETTINGS.filter.published,
    title: '',
    collect: 'collected',
    pause: null,
    queued: false,
    progress: { read: 1, found: 1, lists: 0 },
    notes: [],
    noteCount: 0,
    filteredOut: 0,
    leftOut: 0,
    privateWindow: false,
    packing: false,
    counts: { ...none, canceled: 0 },
    ready: 0,
    files: [],
    ...change,
  };
}

function overview(jobs: JobView[], change: Partial<Overview> = {}): Overview {
  return {
    platform: 'chrome',
    jobs,
    apiPausedUntil: null,
    downloadsPausedUntil: null,
    hold: null,
    usedToday: 0,
    dailyLimit: null,
    historySize: 0,
    ...change,
  };
}

test('the capsule shows what is going on', () => {
  const saving = job({ counts: { ...none, canceled: 0, done: 2, moving: 1, waiting: 2 } });
  const collecting = job({ collect: 'collecting' });
  assert.equal(summarize(null, 0, t), null);
  assert.equal(summarize(overview([job({})]), 0, t), null);
  assert.equal(summarize(overview([saving]), 0, t), 'Saving 2 of 5');
  assert.equal(summarize(overview([saving], { hold: 'quota' }), 0, t), 'Daily limit reached');
  assert.equal(summarize(overview([collecting]), 0, t), 'Reading the post…');
  assert.equal(
    summarize(overview([collecting], { apiPausedUntil: 90_000 }), 0, t),
    'Paused, continues in 1:30',
  );
  const many = job({
    scope: { kind: 'supporting' },
    collect: 'collecting',
    progress: { read: 4, found: 90, lists: 1 },
  });
  const queued = { ...many, id: 2, queued: true, progress: { read: 0, found: 0, lists: 1 } };
  assert.equal(summarize(overview([queued, many]), 0, t), 'Reading 4 of 90 posts');
  assert.equal(readingText(many, t), 'Read 4 of 90 posts. Lists still to read: 1.');
  assert.match(readingText(queued, t), /another job/);
  for (const bad of [
    job({ notes: [{ code: 'locked', detail: '500', subject: null }] }),
    job({ collect: 'paused', pause: { code: 'login', detail: '' } }),
    job({ counts: { ...none, canceled: 0, failed: 1 } }),
    job({ collect: 'interrupted' }),
  ]) {
    assert.equal(summarize(overview([bad]), 0, t), 'Something needs your attention');
  }
});

test('files waiting for the user are announced, expected gaps are no alarm', () => {
  assert.equal(summarize(overview([job({ ready: 4 })]), 0, t), '4 files are ready to save');
  assert.equal(summarize(overview([job({ leftOut: 2 })]), 0, t), null);
  const subject = { creatorId: 'mira', postId: '7', title: 'Hills' };
  const locked = { code: 'locked', detail: '500', subject } as const;
  const scope = { kind: 'supporting' } as const;
  assert.equal(summarize(overview([job({ scope, notes: [locked] })]), 0, t), null);
  assert.deepEqual(noteSubject(locked), {
    label: 'Hills',
    address: 'https://www.fanbox.cc/@mira/posts/7',
  });
});

test('active settings that hold files back are named', () => {
  assert.equal(selectionText(DEFAULT_SETTINGS, t), '');
  const { filter, contents } = DEFAULT_SETTINGS;
  const text = selectionText(
    {
      ...DEFAULT_SETTINGS,
      contents: { ...contents, cover: false },
      filter: { ...filter, title: { ...filter.title, on: true }, fee: { ...filter.fee, on: true } },
    },
    t,
  );
  assert.equal(text, 'Active filters: Price, Post title. Not saved: Cover image.');
  assert.match(noteText({ code: 'filtered', detail: 'title', subject: null }, t), /“Post title”/);
});

test('reasons are spelled out', () => {
  assert.match(noteText({ code: 'locked', detail: '500', subject: null }, t), /500 JPY/);
  assert.match(noteText({ code: 'gaveUp', detail: 'HTTP 429', subject: null }, t), /429\)$/);
  const file: FileView = {
    id: 1,
    name: 'a.png',
    kind: 'image',
    state: 'retrying',
    received: 0,
    total: null,
    retryAt: 61_000,
    trouble: { code: 'forbidden', detail: 'SERVER_FORBIDDEN' },
  };
  assert.match(fileStatus(file, 0, t), /1:01.*refused.*SERVER_FORBIDDEN/);
  assert.equal(fileStatus({ ...file, state: 'handed' }, 0, t), 'Handed to the browser');
  assert.equal(fileStatus({ ...file, state: 'moving', total: 2_048 }, 0, t), '0 B / 2.0 KiB');
});

test('formats sizes and waits', () => {
  assert.deepEqual([0, 1_023, 1_536, 5 * 1024 ** 3].map(byteText), [
    '0 B',
    '1023 B',
    '1.5 KiB',
    '5.0 GiB',
  ]);
  assert.deepEqual([-5, 1, 59_001, 300_000].map(clock), ['0:00', '0:01', '1:00', '5:00']);
});

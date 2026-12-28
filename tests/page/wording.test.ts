import assert from 'node:assert/strict';
import { test } from 'node:test';
import { translator } from '../../src/locales/index.ts';
import {
  byteText,
  clock,
  fileStatus,
  noteText,
  selectionText,
  summarize,
} from '../../src/page/ui/wording.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { FileView, JobView, Overview } from '../../src/shared/jobs.ts';

const t = translator('en');
const none = { waiting: 0, starting: 0, moving: 0, retrying: 0, done: 0, handed: 0, failed: 0 };

function job(change: Partial<JobView>): JobView {
  return {
    id: 1,
    scope: { kind: 'post', creatorId: 'miravale', postId: '1' },
    title: '',
    collect: 'collected',
    notes: [],
    privateWindow: false,
    counts: { ...none, canceled: 0 },
    ready: 0,
    files: [],
    ...change,
  };
}

function overview(jobs: JobView[], change: Partial<Overview> = {}): Overview {
  return { platform: 'chrome', jobs, apiPausedUntil: null, downloadsPausedUntil: null, ...change };
}

test('the capsule shows what is going on', () => {
  const saving = job({ counts: { ...none, canceled: 0, done: 2, moving: 1, waiting: 2 } });
  const collecting = job({ collect: 'collecting' });
  assert.equal(summarize(null, 0, t), null);
  assert.equal(summarize(overview([job({})]), 0, t), null);
  assert.equal(summarize(overview([saving]), 0, t), 'Saving 2 of 5');
  assert.equal(summarize(overview([collecting]), 0, t), 'Reading the post…');
  assert.equal(
    summarize(overview([collecting], { apiPausedUntil: 90_000 }), 0, t),
    'Paused, continues in 1:30',
  );
  for (const bad of [
    job({ notes: [{ code: 'locked', detail: '500' }] }),
    job({ counts: { ...none, canceled: 0, failed: 1 } }),
    job({ collect: 'interrupted' }),
  ]) {
    assert.equal(summarize(overview([bad]), 0, t), 'Something needs your attention');
  }
});

test('files waiting for the user are announced, left out files are no alarm', () => {
  assert.equal(summarize(overview([job({ ready: 4 })]), 0, t), '4 files are ready to save');
  const leftOut = job({ notes: [{ code: 'leftOut', detail: '2' }] });
  assert.equal(summarize(overview([leftOut]), 0, t), null);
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
  assert.match(noteText({ code: 'filtered', detail: 'title' }, t), /“Post title”/);
});

test('reasons are spelled out', () => {
  assert.match(noteText({ code: 'locked', detail: '500' }, t), /500 JPY/);
  assert.match(noteText({ code: 'gaveUp', detail: 'HTTP 429' }, t), /\(HTTP 429\)$/);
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

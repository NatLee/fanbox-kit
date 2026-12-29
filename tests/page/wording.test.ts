import assert from 'node:assert/strict';
import { test } from 'node:test';
import { translator } from '../../src/locales/index.ts';
import {
  byteText,
  clock,
  fileStatus,
  jobProgress,
  noteText,
  postLink,
  queueOrder,
  readingText,
  selectionText,
  summarize,
} from '../../src/page/ui/wording.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import type { FileView, JobView, Overview } from '../../src/shared/jobs.ts';

const t = translator('en');
const none = {
  skipped: 0,
  packed: 0,
  waiting: 0,
  starting: 0,
  moving: 0,
  retrying: 0,
  done: 0,
  handed: 0,
  failed: 0,
  canceled: 0,
};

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
    pendingPosts: [],
    notes: [],
    noteCount: 0,
    filteredOut: 0,
    leftOut: 0,
    privateWindow: false,
    packing: false,
    counts: { ...none },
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
  const saving = job({ counts: { ...none, done: 2, moving: 1, waiting: 2 } });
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
  assert.equal(summarize(overview([queued, many]), 0, t), 'Finding posts · 90 found');
  const first = { ...many, progress: { read: 0, found: 0, lists: 3 } };
  assert.equal(summarize(overview([first]), 0, t), 'Lists to check · 3');
  const listed = { ...many, progress: { ...many.progress, lists: 0 } };
  assert.equal(summarize(overview([queued, listed]), 0, t), 'Reading 4 of 90 posts');
  assert.equal(
    readingText({ ...many, progress: { read: 0, found: 0, lists: 1 } }, t),
    'Finding posts…',
  );
  assert.equal(readingText(many, t), 'Finding posts…');
  assert.equal(readingText(listed, t), 'Processed 4 of 90 posts');
  assert.match(readingText(queued, t), /another job/);
  for (const bad of [
    job({ notes: [{ code: 'locked', detail: '500', subject: null }] }),
    job({ collect: 'paused', pause: { code: 'login', detail: '' } }),
    job({ counts: { ...none, failed: 1 } }),
    job({ collect: 'interrupted' }),
  ]) {
    assert.equal(summarize(overview([bad]), 0, t), 'Something needs your attention');
  }
});

test('jobs in progress come before queued batches, oldest waiting batch first', () => {
  const reading = job({ id: 2, collect: 'collecting' });
  const queued = { ...reading, id: 3, queued: true };
  const jobs = [{ ...queued, id: 4 }, queued, reading, job({ id: 1 })];
  assert.deepEqual(queueOrder(jobs).map(({ id }) => id), [2, 3, 4, 1]);
  assert.deepEqual(jobs.map(({ id }) => id), [4, 3, 2, 1]);
});

test('files waiting for the user are announced, expected gaps are no alarm', () => {
  assert.equal(summarize(overview([job({ ready: 4 })]), 0, t), '4 files are ready to save');
  assert.equal(summarize(overview([job({ leftOut: 2 })]), 0, t), null);
  const subject = { creatorId: 'mira', postId: '7', title: 'Hills' };
  const locked = { code: 'locked', detail: '500', subject } as const;
  const scope = { kind: 'supporting' } as const;
  assert.equal(summarize(overview([job({ scope, notes: [locked] })]), 0, t), null);
  assert.deepEqual(postLink(subject), {
    label: 'Hills',
    address: 'https://www.fanbox.cc/@mira/posts/7',
  });
});

test('file progress uses all tasks and never rounds up to completion', () => {
  const open = { waiting: 1, retrying: 1, starting: 1, moving: 1 };
  const batch = job({
    counts: { ...none, ...open, done: 994, skipped: 1, failed: 1 },
  });
  const view = overview([batch]);
  assert.deepEqual(jobProgress(batch, view), {
    phase: 'saving',
    total: 1_000,
    settled: 996,
    remaining: 4,
    percent: 99,
    failed: 1,
  });
  assert.equal(summarize(view, 0, t), 'Saving 996 of 1000');
  assert.deepEqual(jobProgress(job({}), view), {
    phase: 'empty',
    total: 0,
    settled: 0,
    remaining: 0,
    percent: 0,
    failed: 0,
  });
});

test('reading and saving only pause for the limits that affect them', () => {
  const reading = job({ collect: 'collecting', ready: 2 });
  const saving = job({ counts: { ...none, waiting: 3 } });
  const view = overview([reading, saving]);
  const apiWait = { ...view, apiPausedUntil: 60_000 };
  assert.equal(jobProgress(reading, apiWait).phase, 'paused');
  assert.equal(jobProgress({ ...reading, queued: true }, apiWait).phase, 'queued');
  assert.equal(jobProgress(saving, apiWait).phase, 'saving');
  const waits = [{ hold: 'quota' }, { hold: 'user' }, { downloadsPausedUntil: 60_000 }] as const;
  for (const wait of waits) {
    const onHold = { ...view, ...wait };
    assert.equal(jobProgress(reading, onHold).phase, 'reading');
    assert.equal(jobProgress(saving, onHold).phase, 'paused');
    assert.equal(jobProgress(job({ ready: 3 }), onHold).phase, 'ready');
    assert.equal(jobProgress(job({ counts: { ...none, done: 1 } }), onHold).phase, 'done');
  }
  assert.equal(jobProgress(job({ collect: 'paused' }), view).phase, 'paused');
  assert.equal(jobProgress(job({ collect: 'interrupted' }), view).phase, 'attention');
  assert.equal(jobProgress(job({ collect: 'failed' }), view).phase, 'attention');
  assert.equal(jobProgress(job({ collect: 'stopped' }), view).phase, 'stopped');
  assert.equal(jobProgress(job({ collect: 'stopped', ready: 2 }), view).phase, 'ready');
});

test('finished tasks can include failures, cancellations and unconfirmed handovers', () => {
  const view = overview([]);
  const failed = job({ counts: { ...none, done: 4, failed: 1 } });
  assert.deepEqual(jobProgress(failed, view), {
    phase: 'attention',
    total: 5,
    settled: 5,
    remaining: 0,
    percent: 100,
    failed: 1,
  });
  const stopped = job({ counts: { ...none, done: 1, canceled: 1 } });
  assert.equal(jobProgress(stopped, view).phase, 'stopped');
  const android = overview([], { platform: 'firefox-android' });
  const handed = job({ counts: { ...none, skipped: 1, handed: 3 } });
  assert.equal(jobProgress(handed, android).phase, 'handed');
  assert.equal(jobProgress(failed, android).phase, 'attention');
  const incomplete = job({ notes: [{ code: 'noComments', detail: '', subject: null }] });
  assert.equal(jobProgress(incomplete, view).phase, 'attention');
});

test('packed files await their archive and need attention if it was not saved', () => {
  const packing = job({ packing: true, counts: { ...none, packed: 5, waiting: 1 } });
  const view = overview([packing]);
  assert.deepEqual(jobProgress(packing, view), {
    phase: 'packing',
    total: 6,
    settled: 5,
    remaining: 1,
    percent: 83,
    failed: 0,
  });
  assert.equal(jobProgress(packing, { ...view, hold: 'quota' }).phase, 'paused');
  const unsaved = { ...packing, counts: { ...none, packed: 5, canceled: 1 } };
  assert.equal(jobProgress(unsaved, view).phase, 'attention');
  const saved = { ...packing, counts: { ...none, done: 6 } };
  assert.equal(jobProgress(saved, view).phase, 'done');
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

test('the download summary flags file filters that override image and attachment switches', () => {
  const { filter } = DEFAULT_SETTINGS;
  const summary = selectionText({
    ...DEFAULT_SETTINGS,
    filter: { ...filter, fileType: { on: true, allowed: ['other'] } },
  }, t);
  assert.ok(summary.includes(t('filter.noArchives')));
  assert.ok(summary.includes(t('filter.noImages')));
});

test('reasons are spelled out', () => {
  assert.match(noteText({ code: 'locked', detail: '500', subject: null }, t), /500 JPY/);
  assert.match(noteText({ code: 'gaveUp', detail: 'HTTP 429', subject: null }, t), /429\)$/);
  const file: FileView = {
    id: 1,
    postId: null,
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

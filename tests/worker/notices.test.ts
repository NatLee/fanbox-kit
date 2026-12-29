import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readPostList } from '../../src/core/collect/lists.ts';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { translator } from '../../src/locales/index.ts';
import { needsAttention, type Finding } from '../../src/shared/jobs.ts';
import { savingRules } from '../../src/shared/settings.ts';
import { noticeText, takeNotices } from '../../src/worker/notices.ts';
import { claimTask, finishTask } from '../../src/worker/queue.ts';
import { Tables } from '../../src/worker/store/database.ts';
import type { SaveOutcome } from '../../src/core/pacing/shipment.ts';
import { image, noHtml, postAnswer } from '../support/fanbox.ts';
import {
  createWorker,
  direct,
  FILES_ONLY,
  idleSaver,
  openPost,
  resetWorker,
  stored,
} from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

const askWorker = direct(createWorker(idleSaver));
const saved: SaveOutcome = { kind: 'saved', bytes: 10, confirmed: true };
const refused: SaveOutcome = { kind: 'refused', trouble: { code: 'disk', detail: '' } };

let world: World;
beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
});

async function collect(images: number, postId = '501'): Promise<number> {
  const { jobId, deliver } = await openPost(askWorker, postId);
  assert.deepEqual(await takeNotices(), []);
  const body = { text: '', images: Array.from({ length: images }, (_, i) => image(`p${i}`)) };
  await deliver(readPost(postAnswer({ id: postId, body, coverImageUrl: '' }), noHtml));
  return jobId;
}

/** Saves what is waiting, one file after the other. */
async function saveAll(outcome: SaveOutcome): Promise<void> {
  for (;;) {
    const next = await claimTask(savingRules(stored.settings), ['direct']);
    if (next.kind === 'start') await finishTask(next.task.id, next.claim, outcome);
    else if (next.kind === 'wait') await world.pass(next.until - world.now());
    else return;
  }
}

test('tells once that a job has finished, and again after another round', async () => {
  const jobId = await collect(2);
  assert.deepEqual(await takeNotices(), []);
  await saveAll(refused);
  assert.deepEqual(await takeNotices(), [{ kind: 'finished', saved: 0, handed: 0, failed: 2 }]);
  assert.deepEqual(await takeNotices(), []);

  await askWorker('job.retry', { jobId });
  await saveAll(saved);
  assert.deepEqual(await takeNotices(), [{ kind: 'finished', saved: 2, handed: 0, failed: 0 }]);
});

test('tells that files are ready when saving does not begin by itself', async () => {
  stored.settings = { ...FILES_ONLY, autoStart: false };
  const jobId = await collect(3);
  assert.deepEqual(await takeNotices(), [{ kind: 'ready', count: 3 }]);
  await askWorker('job.start', { jobId });
  assert.deepEqual(await takeNotices(), []);
  await saveAll(saved);
  assert.equal((await takeNotices())[0]?.kind, 'finished');
});

test('what the user stops is no news to them', async () => {
  const jobId = await collect(3);
  await askWorker('job.stop', { jobId });
  assert.deepEqual(await takeNotices(), []);
  const { jobId: other } = await openPost(askWorker, '502');
  await askWorker('job.pauseReading', { jobId: other });
  assert.deepEqual(await takeNotices(), []);
  await askWorker('job.stopReading', { jobId: other });
  assert.deepEqual(await takeNotices(), []);
});

test('a single post that fails during a manual pause still needs attention', async () => {
  const { jobId, deliver } = await openPost(askWorker);
  await askWorker('job.pauseReading', { jobId });
  await deliver({ kind: 'problem', code: 'login', detail: '' });
  const [job] = (await askWorker('jobs.view', null)).jobs;
  assert.equal(job?.collect, 'failed');
  assert.equal(job.pause, null);
  assert.deepEqual(await takeNotices(), [{ kind: 'attention' }]);
});

test('a full list of locked posts cannot hide failures or prevent retrying', async (t) => {
  const runner = 'page';
  const opened = await askWorker('job.open', { scope: { kind: 'supporting' }, mode: 'ask', runner });
  assert.equal(opened.kind, 'opened');
  const request = { runner, jobId: opened.jobId };
  const deliver = async (found: Finding) => {
    const next = await askWorker('job.next', request);
    assert.ok('key' in next);
    await askWorker('job.deliver', { ...request, key: next.key, found });
  };
  const items = Array.from({ length: 202 }, (_, i) => ({
    id: String(i + 1),
    creatorId: 'mira',
    isRestricted: i < 200,
  }));
  await deliver({ kind: 'list', ...readPostList({ body: { items } }) });
  const reads = t.mock.method(Tables.prototype, 'ofJob');
  const lookups = t.mock.method(Tables.prototype, 'firstNote');
  const [before] = (await askWorker('jobs.view', null)).jobs;
  assert.equal(before?.noteCount, 200);
  assert.equal(lookups.mock.callCount(), 0);
  await deliver({ kind: 'problem', code: 'gone', detail: 'HTTP 404' });
  await deliver({ kind: 'problem', code: 'gaveUp', detail: 'HTTP 503' });

  const [job] = (await askWorker('jobs.view', null)).jobs;
  assert.equal(job?.collect, 'collected');
  assert.equal(job.noteCount, 202);
  const limits = reads.mock.calls
    .filter(({ arguments: [store] }) => store === 'notes')
    .map(({ arguments: args }) => args[2]);
  assert.deepEqual(limits, [200, 200]);
  const codes = lookups.mock.calls.map(({ arguments: args }) => args[1]);
  assert.ok(codes.includes('gaveUp'));
  assert.equal(codes.length, new Set(codes).size);
  assert.equal(job.notes.length, 200);
  assert.ok(needsAttention(job));
  assert.deepEqual(job.notes.slice(0, 2).map((note) => note.code), ['gone', 'gaveUp']);
  assert.deepEqual(
    job.notes.slice(2).map((note) => note.subject?.postId),
    items.slice(0, 198).map((item) => item.id),
  );
  assert.deepEqual(await askWorker('job.resume', request), { going: true });
  const next = await askWorker('job.next', request);
  assert.ok('step' in next);
  assert.deepEqual(next.step, { kind: 'post', postId: '202' });
});

test('canceling the ZIP prompts for attention until the archive is saved', async () => {
  stored.settings = { ...FILES_ONLY, saving: { ...FILES_ONLY.saving, zip: true } };
  const jobId = await collect(1);
  const file = await claimTask(savingRules(stored.settings), ['pack']);
  assert.equal(file.kind, 'start');
  await finishTask(file.task.id, file.claim, { kind: 'packed', bytes: 10, crc: 0 });
  const view = async () => (await askWorker('jobs.view', null)).jobs[0]!;
  assert.equal(needsAttention(await view()), false);
  assert.deepEqual(await takeNotices(), []);

  await saveAll({ kind: 'canceled' });
  const job = await view();
  assert.equal(job.counts.packed, 1);
  assert.ok(needsAttention(job));
  assert.deepEqual(await takeNotices(), [{ kind: 'attention' }]);
  assert.deepEqual(await takeNotices(), []);

  const archive = job.files.find(({ kind }) => kind === 'archive');
  assert.equal(archive?.state, 'canceled');
  await askWorker('files.again', { jobId, taskIds: [archive.id] });
  await saveAll(saved);
  assert.equal(needsAttention(await view()), false);
  assert.equal((await takeNotices())[0]?.kind, 'finished');
});

test('tells about a post that cannot be read, and about the daily limit', async () => {
  const { deliver } = await openPost(askWorker);
  await deliver({ kind: 'problem', code: 'login', detail: '' });
  assert.deepEqual(await takeNotices(), [{ kind: 'attention' }]);

  const dailyLimit = { on: true, gibibytes: 5 / 1024 ** 3 };
  stored.settings = { ...FILES_ONLY, saving: { ...FILES_ONLY.saving, dailyLimit } };
  await collect(2, '502');
  await saveAll(saved);
  assert.deepEqual(await takeNotices(), [{ kind: 'quota' }]);
  assert.deepEqual(await takeNotices(), []);
  await askWorker('saving.continue', null);
  await saveAll(saved);
  assert.deepEqual(await takeNotices(), [{ kind: 'quota' }]);
});

test('completion notices count source files and generated ZIPs separately', () => {
  const notice = { kind: 'finished', saved: 2, archives: 1, handed: 0, failed: 0 } as const;
  assert.equal(noticeText(notice, translator('zh-TW')), '已儲存 2 個檔案。 已輸出 1 包 ZIP。');
  assert.equal(noticeText(notice, translator('en')), 'Files saved: 2. ZIPs created: 1.');
});

test('notifications name no post and no creator', () => {
  const t = translator('en');
  const text = noticeText({ kind: 'finished', saved: 12, handed: 0, failed: 1 }, t);
  assert.match(text, /12/);
  assert.match(text, /1\b/);
  const nothing = noticeText({ kind: 'finished', saved: 0, handed: 0, failed: 0 }, t);
  assert.notEqual(nothing, '');
  for (const language of ['en', 'zh-TW'] as const) {
    const all = [{ kind: 'ready', count: 3 }, { kind: 'attention' }, { kind: 'quota' }] as const;
    for (const notice of all) {
      assert.doesNotMatch(noticeText(notice, translator(language)), /[{}]/);
    }
  }
});

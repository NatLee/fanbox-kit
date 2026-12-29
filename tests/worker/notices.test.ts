import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { translator } from '../../src/locales/index.ts';
import { savingRules } from '../../src/shared/settings.ts';
import { noticeText, takeNotices } from '../../src/worker/notices.ts';
import { claimTask, finishTask } from '../../src/worker/queue.ts';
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

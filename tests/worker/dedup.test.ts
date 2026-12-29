import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { savingRules } from '../../src/shared/settings.ts';
import { claimTask, finishTask, recordProgress } from '../../src/worker/queue.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { image, noHtml, postAnswer } from '../support/fanbox.ts';
import { createWorker, direct, idleSaver, openPost, resetWorker, stored } from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

const ask = direct(createWorker(idleSaver));
const claim = () => claimTask(savingRules(stored.settings), ['direct']);
const view = () => ask('jobs.view', null);
const saved = { kind: 'saved', bytes: 100, confirmed: true } as const;
let world: World;

beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
  stored.settings = { ...stored.settings, saving: { ...stored.settings.saving, skipSaved: true } };
});

function post(id: string, asset = '42') {
  return readPost(postAnswer({ id, coverImageUrl: '', body: { images: [image(asset)] } }), noHtml);
}

async function single(id: string, asset = '42') {
  const job = await openPost(ask, id);
  await job.deliver(post(id, asset));
  return job.jobId;
}

async function creator() {
  const runner = 'batch';
  const scope = { kind: 'creator', creatorId: 'miravale' } as const;
  const creator = { incremental: true, published: stored.settings.filter.published, allContents: false };
  const opened = await ask('job.open', { runner, scope, creator, mode: 'join' });
  assert.equal(opened.kind, 'opened');
  const { jobId } = opened;
  const item = post('501');
  const requests = ['post.listCreator?creatorId=miravale&limit=10'];
  const items = [{ ...item, restricted: false, pinned: false }];
  for (const found of [
    { kind: 'pages' as const, requests },
    { kind: 'list' as const, items, next: null, broken: 0 },
    { kind: 'post' as const, post: item },
  ]) {
    const next = await ask('job.next', { runner, jobId });
    assert.ok('key' in next);
    await ask('job.deliver', { runner, jobId, key: next.key, found });
  }
  return jobId;
}

async function start() {
  // Leave enough time for the randomized interval between direct transfers.
  await world.pass(2_300);
  const next = await claim();
  assert.equal(next.kind, 'start');
  return next;
}

test('a single post waits for a creator download, including across worker restarts', async () => {
  const batch = await creator();
  const first = await start();
  assert.equal(first.task.jobId, batch);
  const second = await single('501');
  await world.pass(2_300);
  assert.equal((await claim()).kind, 'full');
  await recordProgress(first.task.id, first.claim, { received: 60 });
  await disconnect();
  assert.equal((await claim()).kind, 'full');
  const waiting = (await view()).jobs.find((job) => job.id === second)!;
  assert.equal(waiting.counts.waiting, 1);
  assert.equal(waiting.counts.skipped, 0);
  await finishTask(first.task.id, first.claim, saved);
  assert.equal((await claim()).kind, 'idle');
  const result = await view();
  assert.equal(result.jobs.find((job) => job.id === second)?.counts.skipped, 1);
  assert.equal(result.usedToday, 100);
});

test('a run of duplicates does not block an unrelated file, even in the same lane', async () => {
  await single('501');
  const first = await start();
  for (let i = 502; i < 511; i++) await single(String(i));
  const fresh = await single('511', '43');
  const next = await start();
  assert.equal(next.task.jobId, fresh);
  assert.equal(next.task.assetKey, 'image:43');
  await finishTask(first.task.id, first.claim, saved);
  await finishTask(next.task.id, next.claim, saved);
  await world.pass(2_300);
  assert.equal((await claim()).kind, 'idle');
  assert.equal((await view()).jobs.filter((job) => job.counts.skipped === 1).length, 9);
});

for (const outcome of [
  { kind: 'canceled' },
  { kind: 'refused', trouble: { code: 'disk', detail: '' } },
] as const) {
  test(`the waiting download takes over after the first is ${outcome.kind}`, async () => {
    await single('501');
    const first = await start();
    const second = await single('502');
    await world.pass(2_300);
    assert.equal((await claim()).kind, 'full');
    await finishTask(first.task.id, first.claim, outcome);
    const next = await start();
    assert.equal(next.task.jobId, second);
    assert.equal(next.task.attempts, 1);
  });
}

test('an automatic retry waits while the same file is already being transferred', async () => {
  await single('501');
  const first = await start();
  const other = await single('502');
  await finishTask(first.task.id, first.claim, {
    kind: 'failed', trouble: { code: 'network', detail: '' },
  });
  const next = await start();
  assert.equal(next.task.jobId, other);
  await world.pass(6 * 60_000);
  assert.equal((await claim()).kind, 'full');
  await finishTask(next.task.id, next.claim, saved);
  assert.equal((await claim()).kind, 'idle');
  assert.equal((await view()).jobs.find((job) => job.id === first.task.jobId)?.counts.skipped, 1);
});

test('disabling history checks permits duplicates but creator updates still wait', async () => {
  stored.settings = { ...stored.settings, saving: { ...stored.settings.saving, skipSaved: false } };
  await single('501');
  const first = await start();
  const batch = await creator();
  await world.pass(2_300);
  assert.equal((await claim()).kind, 'full');
  const other = await single('502');
  const next = await start();
  assert.equal(next.task.jobId, other);
  await finishTask(first.task.id, first.claim, saved);
  await finishTask(next.task.id, next.claim, saved);
  await world.pass(2_300);
  assert.equal((await claim()).kind, 'idle');
  assert.equal((await view()).jobs.find((job) => job.id === batch)?.counts.skipped, 1);
});

test('the explicit save-again command can start another copy', async () => {
  const jobId = await single('501');
  const first = await start();
  await single('502');
  await finishTask(first.task.id, first.claim, { kind: 'canceled' });
  const other = await start();
  assert.notEqual(other.task.jobId, jobId);
  await ask('files.again', { jobId, taskIds: [first.task.id] });
  const again = await start();
  assert.equal(again.task.id, first.task.id);
  assert.equal(again.task.again, true);
});

test('a browser handoff keeps its history and does not trigger automatic redownload', async () => {
  await single('501');
  const first = await start();
  const second = await single('502');
  await world.pass(2_300);
  assert.equal((await claim()).kind, 'full');
  await finishTask(first.task.id, first.claim, { ...saved, confirmed: false });
  assert.equal((await claim()).kind, 'idle');
  assert.equal((await view()).jobs.find((job) => job.id === second)?.counts.skipped, 1);
});

test('a ZIP member can be fetched and sealed while a direct copy is in flight', async () => {
  await single('501');
  const first = await start();
  await single('502');
  stored.settings = { ...stored.settings, saving: { ...stored.settings.saving, zip: true } };
  const packed = await single('503');
  await world.pass(2_300);
  const copy = await claimTask(savingRules(stored.settings), ['direct', 'pack']);
  assert.equal(copy.kind, 'start');
  assert.equal(copy.task.jobId, packed);
  assert.equal(copy.task.mode, 'pack');
  await finishTask(copy.task.id, copy.claim, { kind: 'packed', bytes: 100, crc: 1 });
  const zip = await start();
  assert.equal(zip.task.kind, 'archive');
  assert.equal(zip.task.jobId, packed);
  await finishTask(zip.task.id, zip.claim, saved);
  await finishTask(first.task.id, first.claim, saved);
  assert.equal((await claim()).kind, 'idle');
  assert.equal((await view()).jobs.find((job) => job.id === packed)?.counts.done, 2);
});

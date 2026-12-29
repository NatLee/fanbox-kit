import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Post } from '../../src/core/fanbox/post.ts';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import type { SaveOutcome } from '../../src/core/pacing/shipment.ts';
import { savingRules } from '../../src/shared/settings.ts';
import { takeNotices } from '../../src/worker/notices.ts';
import { claimTask, finishTask } from '../../src/worker/queue.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { image, noHtml, postAnswer } from '../support/fanbox.ts';
import { createWorker, direct, idleSaver, resetWorker, stored } from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

const worker = createWorker(idleSaver);
const ask = direct(worker);
const view = () => ask('jobs.view', null);
const runner = 'page';
const saved = { kind: 'saved', bytes: 100, confirmed: true } as const;
let world: World;

beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
});

function post(id: string, day: number, creatorId = 'mira'): Post {
  const publishedDatetime = new Date(2026, 0, day, 12).toISOString();
  const body = { images: [image(id)] };
  return readPost(postAnswer({ id, creatorId, publishedDatetime, coverImageUrl: '', body }), noHtml);
}

async function single(item: Post, quick = false, incognito = false) {
  const send = direct(worker, { incognito });
  const scope = { kind: 'post', creatorId: item.creator.id, postId: item.id } as const;
  const job = await send('job.open', { runner, scope, mode: 'ask', quick });
  assert.equal(job.kind, 'opened');
  await send('job.deliver', {
    jobId: job.jobId, runner, key: { post: item.id }, found: { kind: 'post', post: item },
  });
  return job.jobId;
}

/** The library asks for a preview on a full scan, then includes the last saved day on updates. */
async function scan(posts: Post[], from = '') {
  const scope = { kind: 'creator', creatorId: 'mira' } as const;
  const creator = {
    published: { on: Boolean(from), from, until: '' },
    allContents: false,
    incremental: true,
    reviewFirst: !from,
  };
  const job = await ask('job.open', { runner, scope, mode: 'ask', creator });
  assert.equal(job.kind, 'opened');
  const { jobId } = job;
  const items = posts.map((item) => ({ ...item, pinned: false, restricted: false }));
  const requests = ['post.listCreator?creatorId=mira&limit=10'];
  for (const found of [
    { kind: 'pages' as const, requests },
    { kind: 'list' as const, items, next: null, broken: 0 },
  ]) {
    const next = await ask('job.next', { jobId, runner });
    assert.ok('key' in next);
    assert.equal(next.step.kind, found.kind);
    await ask('job.deliver', { runner, jobId, key: next.key, found });
  }
  for (;;) {
    const next = await ask('job.next', { jobId, runner });
    if (!('key' in next)) break;
    const { key, step } = next;
    assert.equal(step.kind, 'post');
    const item = posts.find((item) => item.id === step.postId);
    assert.ok(item);
    await ask('job.deliver', { runner, jobId, key, found: { kind: 'post', post: item } });
  }
  return jobId;
}

async function finish(outcome: SaveOutcome = saved) {
  const take = () => claimTask(savingRules(stored.settings), ['direct', 'pack']);
  let next = await take();
  if (next.kind === 'wait') {
    await world.pass(next.until - world.now());
    next = await take();
  }
  assert.equal(next.kind, 'start');
  await finishTask(next.task.id, next.claim, outcome);
  return next.task;
}

test('a later download of an older post updates the save time without moving publication back', async () => {
  const newest = post('502', 25);
  await single(newest);
  assert.deepEqual((await view()).creators, []);
  await finish();
  const first = world.now();
  const latestPostAt = Date.parse(newest.publishedAt);
  const record = { creatorId: 'mira', savedAt: first, latestPostAt, pinned: false };
  assert.deepEqual((await view()).creators, [record]);
  await ask('creators.edit', { creatorId: 'mira', operation: 'pin' });
  await single(post('501', 15));
  await finish();
  assert.ok(world.now() > first);
  await disconnect();
  assert.deepEqual((await view()).creators, [{ ...record, savedAt: world.now(), pinned: true }]);
});

test('pinning, unpinning and removing creators are independent of file history', async () => {
  const edit = (creatorId: string, operation: 'pin' | 'unpin' | 'remove') =>
    ask('creators.edit', { creatorId, operation });
  await single(post('501', 15));
  await finish();
  await edit('zora', 'pin');
  assert.deepEqual((await view()).creators?.map((row) => row.creatorId), ['zora', 'mira']);
  await edit('zora', 'unpin');
  await edit('mira', 'pin');
  await edit('mira', 'unpin');
  assert.deepEqual((await view()).creators?.map((row) => row.creatorId), ['mira']);
  await edit('mira', 'remove');
  assert.equal((await view()).historySize, 1);
  await assert.rejects(edit('../bad', 'pin'));
  assert.deepEqual((await view()).creators, []);
});

test('clearing history forgets dates and unpinned creators but preserves pins', async () => {
  await ask('creators.edit', { creatorId: 'mira', operation: 'pin' });
  await single(post('501', 15));
  const next = await claimTask(savingRules(stored.settings), ['direct']);
  assert.equal(next.kind, 'start');
  await world.pass(1_000);
  await finishTask(next.task.id, next.claim, { ...saved, bytes: 524_288 });
  assert.equal((await view()).transferRate, 524_288);
  await single(post('502', 20, 'noor'));
  await finish();
  assert.equal((await view()).creators?.length, 2);
  await ask('history.clear', null);
  const after = await view();
  assert.equal(after.historySize, 0);
  assert.equal(after.transferRate, 0);
  assert.deepEqual(after.creators, [{ creatorId: 'mira', pinned: true, savedAt: null, latestPostAt: null }]);
});

test('private, unconfirmed and failed saves do not advance the creator record', async () => {
  await single(post('501', 15));
  await finish();
  const before = (await view()).creators;
  await single(post('502', 20), false, true);
  await finish();
  await single(post('503', 21));
  await finish({ ...saved, confirmed: false });
  await single(post('504', 22));
  await finish({ kind: 'refused', trouble: { code: 'disk', detail: 'full' } });
  assert.deepEqual((await view()).creators, before);
});

test('the first scan waits for review and updates always skip saved files, including late arrivals', async () => {
  stored.settings = { ...stored.settings, saving: { ...stored.settings.saving, skipSaved: false } };
  const initial = post('501', 15);
  const jobId = await scan([initial]);
  const [review] = (await view()).jobs;
  assert.ok(review?.reviewFirst && review.incremental);
  assert.equal(review.ready, 1);
  assert.equal(review.counts.waiting, 0);
  await ask('job.start', { jobId });
  await finish();
  await scan([post('503', 18), post('502', 15), initial, post('500', 14)], '2026-01-15');
  const [update] = (await view()).jobs;
  assert.ok(update?.incremental);
  assert.equal(update.filteredOut, 1);
  assert.equal(update.counts.skipped, 1);
  assert.equal(update.counts.waiting, 2);
  const late = { assetKey: 'image:503', postId: '503', confirmed: true, size: 100, savedAt: world.now() };
  await ask('history.add', { entries: [late] });
  assert.equal((await finish()).postId, '502');
  assert.equal((await view()).jobs[0]?.counts.skipped, 2);
  await ask('files.again', { jobId: update.id, taskIds: null });
  assert.equal((await finish()).postId, '503', 'the user can still explicitly re-save skipped files');
  assert.equal(stored.settings.saving.skipSaved, false);
});

test('only the requested quick post starts when automatic saving is disabled', async () => {
  stored.settings = { ...stored.settings, autoStart: false };
  const ordinary = await single(post('501', 15));
  const quick = await single(post('502', 16), true);
  assert.equal((await finish()).jobId, quick);
  assert.equal((await view()).jobs.find((job) => job.id === ordinary)?.ready, 1);
  assert.equal(stored.settings.autoStart, false);
});

test('a quick save reuses an existing manual scan once and never queues a duplicate', async () => {
  stored.settings = { ...stored.settings, autoStart: false };
  const jobId = await single(post('501', 15));
  const scope = { kind: 'post', creatorId: 'mira', postId: '501' } as const;
  const quick = () => ask('job.open', { scope, runner, mode: 'ask', quick: true });
  assert.deepEqual(await quick(), { kind: 'readyPost', jobId });
  assert.deepEqual(await quick(), { kind: 'alreadyRunning', jobId });
  const { jobs } = await view();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.counts.waiting, 1);
  assert.equal(jobs[0]?.ready, 0);
  assert.equal((await finish()).jobId, jobId);
});

test('a ZIP records the latest valid date only after the archive itself is saved', async () => {
  stored.settings = { ...stored.settings, saving: { ...stored.settings.saving, zip: true } };
  const newest = post('502', 20);
  const future = { ...post('503', 23), publishedAt: new Date(world.now() + 86_400_000).toISOString() };
  const posts = [future, newest, post('501', 15)];
  await ask('job.start', { jobId: await scan(posts) });
  for (const item of posts) {
    const task = await finish({ kind: 'packed', crc: 0, bytes: 100 });
    assert.equal(task.postId, item.id);
  }
  assert.deepEqual((await view()).creators, []);
  assert.equal((await finish()).kind, 'archive');
  const [completed] = (await view()).jobs;
  assert.equal(completed?.savedArchives, 1);
  assert.equal(completed.counts.done, posts.length + 1);
  assert.deepEqual(await takeNotices(), [
    { kind: 'finished', saved: posts.length, archives: 1, handed: 0, failed: 0 },
  ]);
  assert.deepEqual((await view()).creators, [{
    creatorId: 'mira', savedAt: world.now(), latestPostAt: Date.parse(newest.publishedAt), pinned: false,
  }]);
});

test('handing off a ZIP without confirmation does not create a creator record', async () => {
  stored.settings = { ...stored.settings, saving: { ...stored.settings.saving, zip: true } };
  await single(post('501', 15));
  await finish({ kind: 'packed', crc: 0, bytes: 100 });
  assert.equal((await finish({ ...saved, confirmed: false })).kind, 'archive');
  assert.equal((await view()).jobs[0]?.savedArchives, undefined);
  assert.deepEqual((await view()).creators, []);
});

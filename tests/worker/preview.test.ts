import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { NO_FILTER } from '../../src/core/select/filter.ts';
import { collectJob } from '../../src/page/collect.ts';
import type { JobTarget } from '../../src/shared/jobs.ts';
import { takeNotices } from '../../src/worker/notices.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { noHtml } from '../support/fanbox.ts';
import { Site } from '../support/site.ts';
import { createWorker, direct, idleSaver, resetWorker, stored } from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

const runner = 'first';
const ask = direct(createWorker(idleSaver));
let world: World;
let site: Site;

beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
  site = new Site(world);
});

async function open(change: Partial<JobTarget['creator']> = {}, creatorId = 'mira') {
  const scope = { kind: 'creator', creatorId } as const;
  const creator = { published: NO_FILTER.published, allContents: false, pickFirst: true, ...change };
  const answer = await ask('job.open', { runner, scope, creator, mode: 'join' });
  assert.equal(answer.kind, 'opened');
  return answer.jobId;
}

async function view(id: number) {
  const job = (await ask('jobs.view', null)).jobs.find((item) => item.id === id);
  assert.ok(job);
  return job;
}

async function collect(jobId: number, page = runner) {
  const line = { runner: page, askWorker: ask, send: site.send, sleep: world.sleep, now: world.now };
  let done = false;
  const work = collectJob(line, jobId, noHtml);
  void work.then(() => { done = true; }, () => { done = true; });
  await world.runUntil(() => done);
  await work;
}

test('picking 20 of 500 reads only those details in list order and preserves API spacing', async () => {
  site.fill('mira', 500, 500);
  const jobId = await open();
  await collect(jobId);
  const before = await view(jobId);
  assert.ok(before.pickFirst && before.choosing);
  assert.equal(before.collect, 'paused');
  assert.deepEqual(before.progress, { read: 0, found: 500, lists: 0 });
  assert.equal(site.readPosts().length, 0);
  assert.equal(site.requests('post.getComments').length, 0);
  assert.equal(before.ready, 0);
  assert.deepEqual(await takeNotices(), []);
  const options = await ask('job.options', { jobId });
  assert.equal(options.length, 500);
  assert.deepEqual(options[0], {
    postId: '999', creatorId: 'mira', title: 'mira 499',
    publishedAt: new Date(site.posts[499]!.at).toISOString(),
  });
  const selected = options.filter((_, i) => i % 25 === 0).map((post) => post.postId);
  const requests = [...selected.toReversed(), selected[0]!, '12345'];
  assert.ok((await ask('job.choose', { jobId, runner, postIds: requests })).going);
  const after = await view(jobId);
  assert.ok(!after.pickFirst && !after.choosing);
  assert.equal(after.filteredOut, 0);
  assert.equal(after.notChosen, 480);
  assert.deepEqual(after.progress, { read: 0, found: 20, lists: 0 });
  await collect(jobId);
  assert.deepEqual(site.readPosts(), selected.map(Number));
  assert.equal((await view(jobId)).counts.waiting, 40);
  for (let i = 1; i < site.log.length; i++) {
    assert.ok(site.log[i]!.start - site.log[i - 1]!.end >= 3_000);
  }
});

test('a locked cover and filtered posts never become choices or downloads', async () => {
  site.fill('mira', 5, 600);
  site.posts[1]!.restricted = true;
  site.posts[2]!.title = 'skip';
  stored.settings = {
    ...stored.settings, filter: { ...NO_FILTER, title: { on: true, include: [], exclude: ['skip'] } },
  };
  const published = { on: true, from: '2026-03-04', until: '' };
  site.posts[0]!.at = Date.parse('2026-02-20');
  site.posts[4]!.at = new Date(2026, 2, 4, 11).getTime();
  for (let i = 1; i <= 3; i++) site.posts[i]!.at = site.posts[4]!.at - (4 - i) * 3_600_000;
  const jobId = await open({ published });
  await collect(jobId);
  const options = await ask('job.options', { jobId });
  assert.deepEqual(options.map(({ postId }) => postId), ['604', '603']);
  assert.equal((await view(jobId)).filteredOut, 2);
  assert.equal((await view(jobId)).notes[0]?.code, 'locked');
  await ask('job.start', { jobId });
  assert.equal((await view(jobId)).counts.waiting, 0);
  for (const postIds of [[], ['600', '601', '602', '12345']]) {
    assert.equal((await ask('job.choose', { jobId, runner, postIds })).going, false);
  }
  assert.deepEqual(await ask('job.options', { jobId }), options);
  const postIds = ['600', '601', '602', '603'];
  assert.ok((await ask('job.choose', { jobId, runner, postIds })).going);
  await collect(jobId);
  assert.deepEqual(site.readPosts(), [603]);
  const completed = await view(jobId);
  assert.equal(completed.counts.waiting, 2);
  assert.ok(completed.files.every(({ postId }) => postId === '603'));
  assert.equal(completed.notChosen, 1);
});

test('a choice waits across restarts, releases the queue, and can be submitted just once', async () => {
  site.fill('mira', 3, 500);
  site.fill('noor', 1, 800);
  const jobId = await open({ reviewFirst: true });
  const second = await open({ pickFirst: false }, 'noor');
  assert.ok((await view(second)).queued);
  await collect(jobId);
  assert.equal((await view(second)).queued, false);
  await collect(second);
  assert.deepEqual(site.readPosts(), [800]);
  await disconnect();
  stored.session = 'second';
  const next = 'next';
  assert.deepEqual(await ask('job.adopt', { runner: next }), { jobIds: [] });
  assert.equal((await ask('job.resume', { jobId, runner: next })).going, false);
  assert.equal((await ask('job.options', { jobId })).length, 3);
  assert.deepEqual(await ask('job.next', { jobId, runner }), { kind: 'ended' });
  const choose = () => ask('job.choose', { jobId, runner: next, postIds: ['500'], reviewFirst: false });
  const replies = await Promise.all([choose(), choose()]);
  assert.equal(replies.filter(({ going }) => going).length, 1);
  assert.deepEqual(await ask('job.options', { jobId }), []);
  assert.deepEqual(await ask('job.next', { jobId, runner }), { kind: 'ended' });
  await ask('job.leave', { runner: next });
  assert.ok((await ask('job.resume', { jobId, runner: 'again' })).going);
  await collect(jobId, 'again');
  assert.deepEqual(site.readPosts(), [800, 500]);
  const job = await view(jobId);
  assert.equal(job.ready, 2);
  assert.equal(job.counts.waiting, 0);
  assert.ok(job.reviewFirst);
});

test('a user pause between lists cannot bypass choosing when resumed', async () => {
  site.fill('mira', 4, 500);
  site.comments = { 500: 1, 501: 1 };
  const jobId = await open({ allContents: true });
  world.after(100, () => void ask('job.pauseReading', { jobId }));
  await collect(jobId);
  assert.equal((await view(jobId)).collect, 'paused');
  assert.deepEqual(await ask('job.options', { jobId }), []);
  assert.ok((await ask('job.resume', { jobId, runner })).going);
  await collect(jobId);
  assert.ok((await view(jobId)).choosing);
  assert.deepEqual(site.readPosts(), []);
  assert.ok((await ask('job.choose', { jobId, runner, postIds: ['500'], reviewFirst: true })).going);
  await collect(jobId);
  assert.deepEqual(site.readPosts(), [500]);
  assert.deepEqual(site.requests('post.getComments'), ['post.getComments?postId=500&offset=0&limit=10']);
  const job = await view(jobId);
  assert.ok(job.reviewFirst && job.ready > 0);
  assert.equal(job.counts.waiting, 0);
  assert.equal(stored.settings.autoStart, true);
});

test('an in-flight last page enters selection even when paused, with automatic saving off', async () => {
  site.fill('mira', 2, 500);
  stored.settings = { ...stored.settings, autoStart: false };
  const jobId = await open();
  const send = site.send;
  site.send = async (request) => {
    const result = await send(request);
    if (request.startsWith('post.listCreator')) await ask('job.pauseReading', { jobId });
    return result;
  };
  await collect(jobId);
  assert.ok((await view(jobId)).choosing);
  assert.equal((await ask('job.resume', { jobId, runner })).going, false);
  assert.ok((await ask('job.choose', { jobId, runner, postIds: ['500'] })).going);
  await collect(jobId);
  assert.deepEqual(site.readPosts(), [500]);
  const job = await view(jobId);
  assert.equal(job.ready, 2);
  assert.equal(job.counts.waiting, 0);
  await ask('job.start', { jobId });
  assert.equal((await view(jobId)).counts.waiting, 2);
});

test('stopping a pending choice discards it and rejects a stale submission', async () => {
  site.fill('mira', 4, 500);
  const jobId = await open();
  await collect(jobId);
  await ask('job.stopReading', { jobId });
  const job = await view(jobId);
  assert.equal(job.collect, 'stopped');
  assert.ok(!job.choosing && !job.pickFirst);
  assert.deepEqual(await ask('job.options', { jobId }), []);
  assert.equal((await ask('job.choose', { jobId, runner, postIds: ['500'] })).going, false);
  assert.deepEqual(site.readPosts(), []);
});

test('no eligible options finishes immediately without collecting even public covers', async () => {
  site.fill('mira', 2, 500);
  for (const item of site.posts) item.restricted = true;
  for (const id of ['mira', 'noor']) {
    const jobId = await open({}, id);
    await collect(jobId);
    const job = await view(jobId);
    assert.equal(job.collect, 'collected');
    assert.ok(!job.choosing && !job.pickFirst);
    assert.equal(job.ready, 0);
    assert.equal(job.counts.waiting, 0);
    assert.deepEqual(await ask('job.options', { jobId }), []);
  }
  assert.deepEqual(site.readPosts(), []);
});

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readPostList } from '../../src/core/collect/lists.ts';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { NO_FILTER } from '../../src/core/select/filter.ts';
import { POST_QUEUE_SIZE, type Finding } from '../../src/shared/jobs.ts';
import { disconnect, Tables } from '../../src/worker/store/database.ts';
import { noHtml, postAnswer } from '../support/fanbox.ts';
import { createWorker, direct, idleSaver, resetWorker, stored } from '../support/worker.ts';
import { createWorld } from '../support/world.ts';

const ask = direct(createWorker(idleSaver));
const runner = 'page';
const queue = (jobId: number, page = 0, pendingOnly = false) =>
  ask('job.queue', { jobId, page, pendingOnly });
const idAt = (order: number) => String(6000 - order);
const publishedDatetime = '2026-05-06T12:00:00+09:00';

beforeEach(async () => {
  await resetWorker(createWorld());
});

async function deliver(jobId: number, found: Finding) {
  const next = await ask('job.next', { jobId, runner });
  assert.ok('key' in next);
  await ask('job.deliver', { jobId, runner, key: next.key, found });
}

async function discover(total: number, pickFirst = false) {
  const answer = await ask('job.open', {
    scope: { kind: 'creator', creatorId: 'miravale' }, mode: 'join', runner,
    creator: { published: NO_FILTER.published, allContents: false, pickFirst, reviewFirst: true },
  });
  assert.equal(answer.kind, 'opened');
  const { jobId } = answer;
  const requests = Array.from({ length: Math.ceil(total / 200) }, (_, index) =>
    `post.listCreator?creatorId=miravale&page=${index + 1}`);
  await deliver(jobId, { kind: 'pages', requests });
  for (let offset = 0; offset < total; offset += 200) {
    const items = Array.from({ length: Math.min(200, total - offset) }, (_, i) => ({
      creatorId: 'miravale', id: idAt(offset + i), title: `Sketch ${offset + i}`, publishedDatetime,
    }));
    await deliver(jobId, { kind: 'list', ...readPostList({ body: { items } }) });
  }
  return jobId;
}

test('a thousand discoveries stay browsable after pausing without sending every post to the panel', async (t) => {
  const jobId = await discover(1037);
  await ask('job.pauseReading', { jobId });
  const [view] = (await ask('jobs.view', null)).jobs;
  assert.equal(view?.collect, 'paused');
  assert.equal(view.queueTotal, 1037);
  assert.equal(view.pendingPosts.length, 3);
  assert.equal(POST_QUEUE_SIZE, 20);
  await disconnect();
  const bulk = t.mock.method(Tables.prototype, 'findsIn');
  const reads = t.mock.method(Tables.prototype, 'get');
  const last = await queue(jobId, Number.MAX_SAFE_INTEGER);
  assert.equal(last.total, 1037);
  assert.equal(last.page, 51);
  assert.equal(last.posts.length, 17);
  assert.deepEqual(last.posts.at(-1), {
    postId: idAt(1036), creatorId: 'miravale', title: 'Sketch 1036', publishedAt: publishedDatetime,
    order: 1036, state: 'open',
  });
  assert.deepEqual(await queue(jobId, 51, true), last);
  assert.equal((await queue(jobId, -1)).page, 0);
  assert.equal((await queue(jobId, 0.5)).page, 0);
  assert.equal(bulk.mock.callCount(), 0);
  assert.ok(reads.mock.calls.every((call) => call.arguments[0] === 'jobs'));
});

test('pending pages follow the scanner through comments and skip filtered items, without exposing requests', async () => {
  stored.settings = {
    ...stored.settings, contents: { ...stored.settings.contents, comments: true },
    filter: { ...NO_FILTER, title: { on: true, include: [], exclude: ['Sketch 0'] } },
  };
  const jobId = await discover(42);
  const post = readPost(postAnswer({ id: idAt(1), commentCount: 2 }), noHtml);
  await deliver(jobId, { kind: 'post', post });
  const mixed = await queue(jobId);
  assert.equal(mixed.total, 42);
  assert.equal(mixed.posts[0]?.skipped, true);
  assert.equal(mixed.posts[1]?.state, 'comments');
  assert.equal(mixed.posts[2]?.state, 'open');
  const pending = await queue(jobId, 0, true);
  assert.equal(pending.total, 41);
  assert.equal(pending.posts[0]?.state, 'comments');
  assert.equal(pending.posts[0]?.title, post.title);
  assert.ok(!JSON.stringify(pending).includes('post.getComments'));
  assert.deepEqual(pending.posts.map((p) => p.order), Array.from({ length: 20 }, (_, i) => i + 1));
  assert.equal((await queue(jobId, 1, true)).posts[0]?.order, 21);
  assert.equal((await queue(jobId, 2, true)).posts[0]?.order, 41);
  await deliver(jobId, { kind: 'comments', comments: [], next: null });
  const after = await queue(jobId, 2, true);
  assert.equal(after.total, 40);
  assert.equal(after.page, 1);
  assert.equal(after.posts[0]?.order, 22);
  assert.equal((await queue(jobId)).posts[1]?.state, 'read');
  await ask('job.stopReading', { jobId });
  const [stopped] = (await ask('jobs.view', null)).jobs;
  assert.equal(stopped?.queueTotal, 42);
  assert.equal(stopped.progress.found, 2);
  assert.deepEqual(await queue(jobId, 0, true), { page: 0, total: 0, posts: [] });
  assert.ok((await queue(jobId, 2)).posts.every((entry) => entry.skipped));
});

test('all discoveries remain in order after selection, collection and a worker restart', async () => {
  const jobId = await discover(45, true);
  const postIds = [idAt(1), idAt(44)];
  assert.ok((await ask('job.choose', { jobId, runner, postIds })).going);
  const [view] = (await ask('jobs.view', null)).jobs;
  assert.equal(view?.progress.found, 2);
  assert.equal(view.queueTotal, 45);
  assert.deepEqual((await queue(jobId, 0, true)).posts.map(({ postId }) => postId), postIds);
  for (const id of postIds) {
    await deliver(jobId, { kind: 'post', post: readPost(postAnswer({ id }), noHtml) });
  }
  await disconnect();
  assert.equal((await ask('jobs.view', null)).jobs[0]?.collect, 'collected');
  const page = await queue(jobId, 2);
  assert.equal(page.total, 45);
  assert.deepEqual(page.posts.map((item) => item.order), [40, 41, 42, 43, 44]);
  assert.ok(page.posts.slice(0, 4).every((item) => item.skipped));
  assert.equal(page.posts[4]?.state, 'read');
  assert.ok(!page.posts[4]?.skipped);
  assert.deepEqual(await queue(jobId, 99, true), { page: 0, total: 0, posts: [] });
});

test('a missing post stays in the list as skipped', async () => {
  const jobId = await discover(2);
  await deliver(jobId, { kind: 'problem', code: 'gone', detail: '' });
  assert.equal((await queue(jobId)).posts[0]?.skipped, true);
  assert.equal((await queue(jobId, 0, true)).posts[0]?.postId, idAt(1));
});

test('invalid, missing and empty jobs have an empty page', async () => {
  const empty = await discover(0);
  for (const id of [empty, -1, Number.NaN, empty + 1]) {
    assert.deepEqual(await queue(id, 500), { page: 0, total: 0, posts: [] });
  }
});

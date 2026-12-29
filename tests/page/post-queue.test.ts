import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTER } from '../../src/core/select/filter.ts';
import { translator } from '../../src/locales/index.ts';
import { POST_QUEUE_SIZE, type JobView, type QueuePost } from '../../src/shared/jobs.ts';
import { makeOverview, NO_COUNTS, openPanel, redrawn } from '../support/panel.ts';

const t = translator('en');
const total = 2 * POST_QUEUE_SIZE + 3;
const posts = Array.from({ length: total }, (_, order): QueuePost => ({
  order, creatorId: 'mira', postId: String(500 - order), title: `Sketch ${order}`,
  state: order < 2 ? 'read' : 'open', skipped: order === 0,
}));

function openQueue(change: Partial<JobView> = {}) {
  const job: JobView = {
    id: 8, title: '', scope: { kind: 'creator', creatorId: 'mira' },
    published: NO_FILTER.published, collect: 'collecting', pause: null, queued: false,
    progress: { found: total, read: 2, lists: 0 }, queueTotal: total,
    pendingPosts: posts.slice(2, 5).map((post) => ({ ...post, comments: false })),
    notes: [], noteCount: 0, filteredOut: 1, leftOut: 0, privateWindow: false,
    packing: false, counts: NO_COUNTS, ready: 0, files: [], ...change,
  };
  const panel = openPanel({ tab: 'here', overview: makeOverview({ jobs: [job] }) });
  const requests: [number, boolean][] = [];
  panel.props.actions.postQueue = async (id, page, pendingOnly) => {
    assert.equal(id, job.id);
    requests.push([page, pendingOnly]);
    const rows = pendingOnly ? posts.slice(job.progress.read) : posts;
    const start = page * POST_QUEUE_SIZE;
    const result = rows.slice(start, start + POST_QUEUE_SIZE).map((post) =>
      job.collect === 'stopped' && post.state === 'open'
        ? { ...post, state: 'read' as const, skipped: true }
        : post,
    );
    return { posts: result, total: rows.length, page };
  };
  const queue = () => panel.visible((node) => node.get('class') === 'post-queue')[0]!;
  const rows = () => queue().all((node) => node.localName === 'li');
  return { ...panel, requests, queue, rows, job };
}

test('pending pages count from the next post, switching to all restores discovery order', async () => {
  const { update, button, requests, queue, rows } = openQueue();
  await redrawn();
  assert.deepEqual(requests, []);
  update({ tab: 'jobs' });
  await redrawn();
  assert.equal(button(t('queue.waitList', { count: String(total - 2) })).get('aria-pressed'), 'true');
  assert.equal(rows().length, POST_QUEUE_SIZE);
  assert.equal(rows()[0]!.textContent, '1 Sketch 2 Reading');
  queue().all((node) => node.get('aria-label') === t('pick.next'))[0]!.fire('click');
  await redrawn();
  assert.equal(rows()[0]!.textContent, '21 Sketch 22 Pending');
  queue().all((node) => node.get('aria-label') === t('page.last'))[0]!.fire('click');
  await redrawn();
  assert.deepEqual(rows().map((row) => row.textContent), [`${total - 2} Sketch ${total - 1} Pending`]);
  queue().all((node) => node.get('aria-label') === t('page.first'))[0]!.fire('click');
  await redrawn();
  assert.equal(rows()[0]!.textContent, '1 Sketch 2 Reading');

  button(t('queue.all', { count: String(total) })).fire('click');
  await redrawn();
  assert.deepEqual(requests, [[0, true], [1, true], [2, true], [0, true], [0, false]]);
  assert.deepEqual(rows().slice(0, 3).map((row) => row.textContent),
    ['1 Sketch 0 Skipped', '2 Sketch 1 Processed', '3 Sketch 2 Reading']);
});

test('finishing a scan preserves the queue toggle, chosen page and storage controls', async () => {
  const { update, button, queue, rows, job, visible } = openQueue();
  const format = () => visible((node) => node.get('class') === 'compact-method')[0];
  update({ tab: 'jobs' });
  await redrawn();
  const originalFormat = format();
  const originalToggle = button(t('queue.posts'));
  assert.ok(originalFormat);
  button(t('queue.all', { count: String(total) })).fire('click');
  await redrawn();
  queue().all((node) => node.get('aria-label') === t('page.last'))[0]!.fire('click');
  await redrawn();
  const lastPage = rows().map((row) => row.all((node) => node.localName === 'a')[0]!.get('href'));
  assert.equal(lastPage.length, 3);
  job.collect = 'collected';
  job.ready = 10;
  job.progress.read = total;
  job.pendingPosts = [];
  update({ overview: makeOverview({ jobs: [job] }) });
  await redrawn();
  assert.equal(format(), originalFormat);
  assert.equal(button(t('queue.posts')), originalToggle);
  assert.equal(originalToggle.get('aria-expanded'), 'true');
  assert.deepEqual(rows().map((row) => row.all((node) => node.localName === 'a')[0]!.get('href')), lastPage);
});

test('a collapsed queue does not poll, and a short pending list needs only the preview', async () => {
  const { update, button, requests, rows, job } = openQueue();
  update({ tab: 'jobs' });
  await redrawn();
  button(t('queue.posts')).fire('click');
  await redrawn();
  job.progress.read++;
  job.pendingPosts.shift();
  update({ overview: makeOverview({ jobs: [job] }) });
  await redrawn();
  assert.equal(rows().length, 0);

  job.progress.read = total - 1;
  job.pendingPosts = [{ ...posts.at(-1)!, comments: true }];
  update({ overview: makeOverview({ jobs: [job] }) });
  button(t('queue.posts')).fire('click');
  await redrawn();
  assert.deepEqual(requests, [[0, true]]);
  assert.deepEqual(rows().map((row) => row.textContent), [`1 Sketch ${total - 1} Reading comments`]);
});

test('stopped jobs open their full discovery history only on demand', async () => {
  const { update, button, requests, rows, queue } = openQueue({
    collect: 'stopped', progress: { found: 2, read: 2, lists: 0 }, pendingPosts: [],
  });
  update({ tab: 'jobs' });
  await redrawn();
  assert.equal(button(t('queue.posts')).get('aria-expanded'), 'false');
  assert.ok(queue().textContent.includes(t('queue.total', { count: String(total) })));
  assert.deepEqual(requests, []);
  button(t('queue.posts')).fire('click');
  await redrawn();
  assert.deepEqual(requests, [[0, false]]);
  assert.equal(rows().length, POST_QUEUE_SIZE);
  assert.equal(rows()[2]!.textContent, '3 Sketch 2 Skipped');
  assert.equal(queue().all((node) => node.get('aria-pressed') !== null).length, 0);
});

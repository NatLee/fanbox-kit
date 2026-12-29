import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { FILE_PAGE_SIZE } from '../../src/shared/jobs.ts';
import { savingRules } from '../../src/shared/settings.ts';
import { claimTask, finishTask } from '../../src/worker/queue.ts';
import { disconnect, Tables, transact } from '../../src/worker/store/database.ts';
import { file, image, noHtml, postAnswer } from '../support/fanbox.ts';
import { createWorker, direct, idleSaver, openPost, resetWorker, stored } from '../support/worker.ts';
import { createWorld } from '../support/world.ts';

const ask = direct(createWorker(idleSaver));
const page = (jobId: number, page = 0, failedOnly = false) =>
  ask('job.files', { jobId, page, failedOnly });

beforeEach(async () => {
  await resetWorker(createWorld());
  stored.settings = {
    ...stored.settings, autoStart: true,
    saving: { ...stored.settings.saving, zip: false },
  };
});

async function queueImages(count: number) {
  const { jobId, deliver } = await openPost(ask);
  const body = { images: Array.from({ length: count }, (_, i) => image(`picture${i}`)) };
  await deliver(readPost(postAnswer({ body, coverImageUrl: '' }), noHtml));
  return jobId;
}

test('browsing past the overview limit reads only one page, clamping to valid task ranges', async (t) => {
  const jobId = await queueImages(127);
  assert.equal(FILE_PAGE_SIZE, 10);
  const [job] = (await ask('jobs.view', null)).jobs;
  assert.equal(job?.files.length, 100);
  assert.equal(job.files[0]?.postTitle, 'Harbour sketches');
  assert.equal(job.files[0]?.creatorName, 'Mira Vale');
  assert.equal(job.files[0]?.creatorNumber, '77');
  assert.equal(job.files[0]?.total, null);
  assert.deepEqual((await page(jobId, -2)).files, job.files.slice(0, FILE_PAGE_SIZE));
  await disconnect();
  const bulk = t.mock.method(Tables.prototype, 'ofJob');
  const filtered = t.mock.method(Tables.prototype, 'tasksOfJobIn');
  const reads = t.mock.method(Tables.prototype, 'get');
  const last = await page(jobId, Number.MAX_SAFE_INTEGER);
  assert.equal(last.page, 12);
  assert.equal(last.total, 127);
  assert.deepEqual(last.files.map((entry) => entry.id), [121, 122, 123, 124, 125, 126, 127]);
  assert.equal(last.files[0]?.postId, null);
  assert.equal(last.files[0]?.creatorId, 'miravale');
  assert.equal(reads.mock.calls.filter((call) => call.arguments[0] === 'finds').length, 1);
  assert.equal(reads.mock.calls.filter((call) => call.arguments[0] === 'posts').length, 0);
  assert.equal(bulk.mock.callCount(), 0);
  assert.equal(filtered.mock.callCount(), 0);
  assert.ok(!JSON.stringify(last).includes('https://'));
});

test('the failure index is paged before rendering, without disturbing the full list order', async () => {
  const jobId = await queueImages(132);
  const failed = [2, 12, 24, 36, 48, 60, 71, 82, 95, 105, 121, 132];
  await transact(['tasks'], 'readwrite', async (tables) => {
    for (const id of failed) {
      const task = await tables.get('tasks', id);
      assert.ok(task);
      await tables.put('tasks', { ...task, state: 'failed' });
    }
  });
  const second = await page(jobId, 1, true);
  assert.deepEqual(second.files.map(({ id }) => id), [121, 132]);
  assert.equal(second.total, failed.length);
  assert.deepEqual((await page(jobId, 12)).files.map(({ id }) => id),
    [121, 122, 123, 124, 125, 126, 127, 128, 129, 130]);
  await ask('job.retry', { jobId });
  assert.deepEqual(await page(jobId, 1, true), { files: [], page: 0, total: 0 });
});

test('several authors can share one filename and still have their own names and sizes', async () => {
  const runner = 'page';
  const job = await ask('job.open', { scope: { kind: 'supporting' }, mode: 'ask', runner });
  assert.equal(job.kind, 'opened');
  const request = { jobId: job.jobId, runner };
  const posts = ['Nia', 'Mira'].map((name, i) => readPost(postAnswer({
    id: String(504 + i), creatorId: name.toLowerCase(), title: `A day with ${name}`,
    user: { userId: String(90 + i), name }, coverImageUrl: '',
    body: { files: [file(`art${i}`, 'Artwork', 'zip')] },
  }), noHtml));
  const next = await ask('job.next', request);
  assert.ok('key' in next);
  const items = posts.map((post) => ({ ...post, title: '', pinned: false, restricted: false }));
  await ask('job.deliver', {
    ...request, key: next.key, found: { kind: 'list', items, next: null, broken: 0 },
  });
  for (const post of posts) {
    const step = await ask('job.next', request);
    assert.ok('key' in step);
    await ask('job.deliver', { ...request, key: step.key, found: { kind: 'post', post } });
  }
  const { files } = await page(job.jobId);
  assert.deepEqual(files.map(({ creatorId, creatorNumber, creatorName, postId, postTitle, total }) =>
    [creatorId, creatorNumber, creatorName, postId, postTitle, total]), [
    ['nia', '90', 'Nia', '504', 'A day with Nia', 2000],
    ['mira', '91', 'Mira', '505', 'A day with Mira', 2000],
  ]);
  assert.deepEqual((await ask('jobs.view', null)).jobs[0]?.files, files);
});

test('a generated text has its actual UTF-8 byte count without returning any body content', async () => {
  stored.settings = {
    ...stored.settings, contents: { ...stored.settings.contents, body: true, textFormat: 'text' },
  };
  const { jobId, deliver } = await openPost(ask);
  const body = { text: '夜空の花火', images: [] };
  await deliver(readPost(postAnswer({ type: 'text', body, coverImageUrl: '' }), noHtml));
  const result = await page(jobId);
  const [text] = result.files;
  assert.equal(text?.kind, 'text');
  const row = await transact(['texts'], 'readonly', (tables) => tables.get('texts', text.id));
  assert.ok(row);
  assert.ok(row.content.includes(body.text));
  assert.equal(text.total, new TextEncoder().encode(row.content).length);
  assert.ok(!JSON.stringify(result).includes(body.text));
});

test('empty jobs, deleted jobs and invalid IDs return an empty first page', async () => {
  const { jobId } = await openPost(ask);
  const empty = { files: [], page: 0, total: 0 };
  assert.deepEqual(await page(jobId, 5), empty);
  assert.deepEqual(await page(122), empty);
  assert.deepEqual(await page(NaN), empty);
});

test('a file page uses browser progress only in flight and keeps finalized bytes after a restart', async () => {
  const jobId = await queueImages(1);
  let refinements = 0;
  const active = direct(createWorker({
    ...idleSaver,
    async refineFiles(files) {
      refinements++;
      const file = files[0]!;
      file.received = 128;
      file.total = 4096;
    },
  }));
  const read = async () => (await active('job.files', { jobId, page: 0, failedOnly: false })).files[0]!;
  assert.equal((await read()).total, null);
  const next = await claimTask(savingRules(stored.settings), ['direct']);
  assert.equal(next.kind, 'start');
  const current = await read();
  assert.equal(current.received, 128);
  assert.equal(current.total, 4096);
  await finishTask(next.task.id, next.claim, { kind: 'saved', bytes: 4120, confirmed: true });
  await disconnect();
  const final = await read();
  assert.equal(final.state, 'done');
  assert.equal(final.total, 4120);
  assert.equal(refinements, 1);
});

test('a downloaded ZIP attachment keeps its post, while the outer archive has no author attribution', async () => {
  stored.settings = {
    ...stored.settings, saving: { ...stored.settings.saving, zip: true, singleZip: true },
  };
  const { jobId, deliver } = await openPost(ask);
  const body = { files: [file('ink', 'Ink', 'zip')] };
  await deliver(readPost(postAnswer({ body, coverImageUrl: '' }), noHtml));
  const next = await claimTask(savingRules(stored.settings), ['pack']);
  assert.equal(next.kind, 'start');
  await finishTask(next.task.id, next.claim, { kind: 'packed', bytes: 2500, crc: 1 });
  const { files } = await page(jobId);
  const [asset, archive] = files;
  assert.equal(asset?.kind, 'file');
  assert.equal(asset.creatorName, 'Mira Vale');
  assert.equal(asset.total, 2500);
  assert.equal(archive?.kind, 'archive');
  assert.ok(archive.total && archive.total > 2500);
  assert.equal(archive.creatorId, undefined);
  assert.equal(archive.postTitle, undefined);
});

test('a pre-existing single-post record can still show its title and creator', async () => {
  const jobId = await queueImages(1);
  await transact(['finds'], 'readwrite', async (tables) => {
    await tables.put('finds', {
      jobId, postId: '501', state: 'read', order: 0, creatorId: '', title: '', request: null,
    });
  });
  const [item] = (await page(jobId)).files;
  assert.equal(item?.creatorId, 'miravale');
  assert.equal(item?.postTitle, 'Harbour sketches');
  assert.equal(item.creatorNumber, undefined);
});

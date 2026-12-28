import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readApiStatus, type Line, type RawAnswer } from '../../src/page/api-client.ts';
import { collectPost, type PostScope } from '../../src/page/collect.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { noHtml, postAnswer } from '../support/fanbox.ts';
import { createWorker, direct, idleSaver, resetWorker, stored } from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

const MINUTE = 60_000;
const post = (postId: string): PostScope => ({ kind: 'post', creatorId: 'miravale', postId });
const good: RawAnswer = { outcome: 'ok', json: postAnswer(), detail: 'HTTP 200' };
const bad: RawAnswer = { outcome: 'failed', json: null, detail: 'HTTP 429' };

let world: World;
const askWorker = direct(createWorker(idleSaver));

beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
});

/** A tab whose requests take a second and are logged. */
function openTab(log: { start: number; end: number }[], answer: (attempt: number) => RawAnswer) {
  let attempt = 0;
  const line: Line = {
    askWorker,
    now: world.now,
    sleep: world.sleep,
    async send() {
      const entry = { start: world.now(), end: Infinity };
      log.push(entry);
      await world.sleep(1_000);
      entry.end = world.now();
      return answer(++attempt);
    },
  };
  return line;
}

async function runAll<T>(work: Promise<T>[]): Promise<T[]> {
  let done = false;
  const all = Promise.all(work).finally(() => (done = true));
  all.catch(() => {});
  await world.runUntil(() => done);
  return all;
}

test('collects a post and plans its files', async () => {
  await runAll([collectPost(openTab([], () => good), post('501'), noHtml)]);
  const [job] = (await askWorker('jobs.view', null)).jobs;
  assert.equal(job?.title, 'Harbour sketches');
  assert.equal(job.collect, 'collected');
  assert.equal(job.counts.waiting, 3);
  assert.deepEqual(job.notes, []);
});

test('names can be changed until saving begins, the filter cannot', async () => {
  const naming = { images: '<file.index>', others: '<file.name>' };
  stored.settings = { ...DEFAULT_SETTINGS, autoStart: false };
  await runAll([collectPost(openTab([], () => good), post('501'), noHtml)]);
  const [job] = (await askWorker('jobs.view', null)).jobs;
  assert.deepEqual([job?.ready, job?.counts.waiting], [3, 0]);
  assert.equal((await askWorker('job.open', { scope: post('501') })).fresh, false);

  const contents = { images: 'none', attachments: false, cover: false } as const;
  stored.settings = { ...stored.settings, naming, contents };
  // Starting twice must not queue anything twice.
  await askWorker('job.start', { jobId: job!.id });
  await askWorker('job.start', { jobId: job!.id });
  const [started] = (await askWorker('jobs.view', null)).jobs;
  assert.equal(started?.ready, 0);
  assert.deepEqual(started.files.map((item) => item.name), ['0.jpeg', '1.png', '2.png']);
});

test('a post that fails the filter is not saved, and the reason is given', async () => {
  const { filter } = DEFAULT_SETTINGS;
  const title = { on: true, include: ['mountain'], exclude: [] };
  stored.settings = { ...DEFAULT_SETTINGS, filter: { ...filter, title } };
  await runAll([collectPost(openTab([], () => good), post('501'), noHtml)]);
  const [job] = (await askWorker('jobs.view', null)).jobs;
  assert.deepEqual(job?.notes, [{ code: 'filtered', detail: 'title' }]);
  assert.equal(job.files.length, 0);
});

test('tells how many files the settings left out', async () => {
  const { filter } = DEFAULT_SETTINGS;
  const fileType = { on: true, allowed: ['archive' as const] };
  stored.settings = { ...DEFAULT_SETTINGS, filter: { ...filter, fileType } };
  await runAll([collectPost(openTab([], () => good), post('501'), noHtml)]);
  const [job] = (await askWorker('jobs.view', null)).jobs;
  assert.deepEqual(job?.notes, [{ code: 'leftOut', detail: '2' }]);
  assert.deepEqual(job.files.map((item) => item.kind), ['cover']);
});

test('remembers a post for the preview without asking Fanbox', async () => {
  assert.equal(await askWorker('post.recall', { postId: '501' }), null);
  await runAll([collectPost(openTab([], () => good), post('501'), noHtml)]);
  assert.equal((await askWorker('post.recall', { postId: '501' }))?.title, 'Harbour sketches');
});

test('several tabs never request at the same time or too soon', async () => {
  const log: { start: number; end: number }[] = [];
  const tabs = Array.from({ length: 6 }, (_, i) =>
    collectPost(openTab(log, () => good), post(String(i + 1)), noHtml),
  );
  await runAll(tabs);
  assert.equal(log.length, 6);
  for (let i = 1; i < log.length; i++) {
    assert.ok(log[i]!.start - log[i - 1]!.end >= 3_000, `gap before request ${i}`);
  }
});

test('failures wait five minutes, end after five attempts and are reported', async () => {
  const log: { start: number; end: number }[] = [];
  await runAll<unknown>([
    collectPost(openTab(log, () => bad), post('1'), noHtml),
    // Restarting the worker meanwhile must not reset anything.
    ...[1, 7, 13].map((minutes) => world.sleep(minutes * MINUTE).then(disconnect)),
  ]);
  assert.equal(log.length, 5);
  for (let i = 1; i < log.length; i++) {
    assert.ok(log[i]!.start - log[i - 1]!.end >= 5 * MINUTE, `pause before attempt ${i + 1}`);
  }
  const [job] = (await askWorker('jobs.view', null)).jobs;
  assert.equal(job?.collect, 'failed');
  assert.deepEqual(job.notes, [{ code: 'gaveUp', detail: 'HTTP 429' }]);

  // Saving again is a new round, but the cooldown still holds.
  await runAll([collectPost(openTab(log, () => good), post('1'), noHtml)]);
  assert.ok(log[5]!.start - log[4]!.end >= 5 * MINUTE);
});

test('one failing tab also holds back the others', async () => {
  const log: { start: number; end: number }[] = [];
  await runAll([
    collectPost(openTab(log, (attempt) => (attempt === 1 ? bad : good)), post('1'), noHtml),
    collectPost(openTab(log, () => good), post('2'), noHtml),
  ]);
  assert.equal(log.length, 3);
  assert.ok(log[1]!.start - log[0]!.end >= 5 * MINUTE);
});

test('tells why a post was skipped', async () => {
  const cases: Array<[RawAnswer, string]> = [
    [{ outcome: 'missing', json: null, detail: 'HTTP 404' }, 'gone'],
    [{ outcome: 'login', json: null, detail: 'HTTP 401' }, 'login'],
    [{ outcome: 'ok', json: { body: {} }, detail: '' }, 'unreadable'],
    [{ outcome: 'ok', json: postAnswer({ body: null, feeRequired: 300 }), detail: '' }, 'locked'],
    [{ outcome: 'ok', json: postAnswer({ body: { text: 'words' } }), detail: '' }, 'empty'],
  ];
  for (const [answer, code] of cases) {
    const log: { start: number; end: number }[] = [];
    await runAll([collectPost(openTab(log, () => answer), post(code), noHtml)]);
    const { jobs } = await askWorker('jobs.view', null);
    assert.equal(jobs[0]?.notes[0]?.code, code);
    assert.equal(log.length, 1, `${code} is not repeated`);
  }
});

test('stopping ends the wait and stores nothing', async () => {
  const collecting = collectPost(openTab([], () => bad), post('1'), noHtml);
  const stopping = world.sleep(MINUTE).then(async () => {
    const [job] = (await askWorker('jobs.view', null)).jobs;
    await askWorker('job.stop', { jobId: job!.id });
  });
  const [result] = await runAll<unknown>([collecting, stopping]);
  assert.equal(result, 'stopped');
  assert.ok(world.now() < createWorld().now() + 2 * MINUTE);
  const [job] = (await askWorker('jobs.view', null)).jobs;
  assert.equal(job?.collect, 'stopped');
});

test('the same post is not collected twice at once', async () => {
  const log: { start: number; end: number }[] = [];
  const results = await runAll(
    [1, 2].map(() => collectPost(openTab(log, () => good), post('1'), noHtml)),
  );
  assert.deepEqual(results.sort(), ['alreadyRunning', 'collected']);
  assert.equal(log.length, 1);
});

test('a job whose tab vanished is shown as interrupted and can start over', async () => {
  await askWorker('job.open', { scope: post('1') });
  await world.pass(5 * MINUTE);
  assert.equal((await askWorker('jobs.view', null)).jobs[0]?.collect, 'interrupted');
  const again = await askWorker('job.open', { scope: post('1') });
  assert.equal(again.fresh, true);
  assert.equal((await askWorker('jobs.view', null)).jobs.length, 1);
});

test('remembers when a job came from a private window', async () => {
  await direct(createWorker(idleSaver), true)('job.open', { scope: post('1') });
  assert.equal((await askWorker('jobs.view', null)).jobs[0]?.privateWindow, true);
});

test('sorts API answers', () => {
  assert.equal(readApiStatus(200), 'ok');
  assert.equal(readApiStatus(404), 'missing');
  assert.equal(readApiStatus(401), 'login');
  for (const status of [400, 403, 429, 500, 503]) assert.equal(readApiStatus(status), 'failed');
});

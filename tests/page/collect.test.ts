import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Scope } from '../../src/core/route/place.ts';
import { readApiStatus, type Line, type RawAnswer } from '../../src/page/api-client.ts';
import { collectJob } from '../../src/page/collect.ts';
import { findFirstPost } from '../../src/page/first-post.ts';
import type { JobView } from '../../src/shared/jobs.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { noHtml, postAnswer } from '../support/fanbox.ts';
import {
  createWorker,
  direct,
  FILES_ONLY,
  idleSaver,
  resetWorker,
  stored,
} from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

const MINUTE = 60_000;
type Log = { start: number; end: number }[];
const post = (postId: string): Scope => ({ kind: 'post', creatorId: 'miravale', postId });
const good: RawAnswer = { outcome: 'ok', json: postAnswer(), detail: 'HTTP 200' };
const bad: RawAnswer = { outcome: 'failed', json: null, detail: 'HTTP 429' };

let world: World;
let tabs = 0;
const askWorker = direct(createWorker(idleSaver));

beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
});

/** A tab whose requests take a second and are logged. */
function openTab(log: Log, answer: (attempt: number) => RawAnswer): Line {
  let attempt = 0;
  return {
    askWorker,
    runner: `tab-${++tabs}`,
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
}

/** What a page does when the user presses the button. */
async function save(line: Line, scope: Scope): Promise<string> {
  const { runner } = line;
  const answer = await askWorker('job.open', { scope, mode: 'ask', runner });
  if (answer.kind === 'opened') await collectJob(line, answer.jobId, noHtml);
  return answer.kind;
}

async function runAll<T>(work: Promise<T>[]): Promise<T[]> {
  let done = false;
  const all = Promise.all(work).finally(() => (done = true));
  all.catch(() => {});
  await world.runUntil(() => done);
  return all;
}

async function newest(): Promise<JobView> {
  return (await askWorker('jobs.view', null)).jobs[0]!;
}

test('both dates share the original tail and pinned first page without a download job', async () => {
  const logged: Log = [];
  const line = openTab(logged, () => good);
  const calls: string[] = [];
  const send = line.send;
  const pages = Array.from(
    { length: 35 },
    (_, i) => `https://api.fanbox.cc/post.listCreator?creatorId=mira&page=${i + 1}&limit=10`,
  );
  pages[0] += '&withPinned=true';
  const pinned = [
    { id: '88', publishedDatetime: '2026-04-22T11:00:00+09:00' },
    { id: '1', publishedDatetime: '2018-12-01T00:15:00+09:00', isPinned: true },
  ];
  const tail = [
    { id: '5', publishedDatetime: '2020-06-02T08:00:00Z' },
    { id: '2', publishedDatetime: '2019-01-01T00:00:00Z', isRestricted: true },
  ];
  line.send = async (request, ticket) => {
    calls.push(request);
    const response = await send(request, ticket);
    const body = request.startsWith('post.paginateCreator')
      ? { pageUrls: pages }
      : { posts: request.includes('withPinned') ? pinned : tail };
    return { ...response, json: { body } };
  };
  const [oldest] = await runAll([findFirstPost(line, 'mira', new AbortController().signal)]);
  assert.deepEqual(oldest, {
    kind: 'found',
    postId: '1',
    publishedAt: Date.parse('2018-12-01T00:15:00+09:00'),
    latest: { postId: '88', publishedAt: Date.parse(pinned[0]!.publishedDatetime) },
  });
  assert.deepEqual(calls, [
    'post.paginateCreator?creatorId=mira',
    pages[34]!.slice('https://api.fanbox.cc/'.length),
    pages[0]!.slice('https://api.fanbox.cc/'.length),
  ]);
  assert.equal((await askWorker('jobs.view', null)).jobs.length, 0);
  for (let i = 1; i < logged.length; i++) {
    assert.ok(logged[i]!.start - logged[i - 1]!.end >= 3_000);
  }
});

test('one pinned page is read once even when the most recent post is pinned', async () => {
  const log: Log = [];
  const page = 'https://api.fanbox.cc/post.listCreator?creatorId=mira&withPinned=true';
  const posts = [
    { id: '38', publishedDatetime: '2026-01-01T01:00:00Z', isPinned: true },
    { id: '15', publishedDatetime: '2023-01-02T01:00:00Z', isRestricted: true },
    { id: '42', publishedDatetime: '2025-02-01T01:00:00Z' },
  ];
  const line = openTab(log, (n) => ({
    ...good,
    json: { body: n === 1 ? { pageUrls: [page] } : { posts } },
  }));
  const [oldest] = await runAll([findFirstPost(line, 'mira', new AbortController().signal)]);
  assert.deepEqual(oldest, {
    kind: 'found',
    postId: '15',
    publishedAt: Date.parse(posts[1]!.publishedDatetime),
    latest: { postId: '38', publishedAt: Date.parse(posts[0]!.publishedDatetime) },
  });
  assert.equal(log.length, 2);
});

test('an unpinned first page supplies the latest actual date and the middle pages are skipped', async () => {
  const calls: string[] = [];
  const pages = Array.from({ length: 1000 }, (_, i) =>
    `https://api.fanbox.cc/post.listCreator?creatorId=mira&page=${i + 1}`);
  const line = openTab([], () => good);
  const send = line.send;
  line.send = async (request, ticket) => {
    calls.push(request);
    const response = await send(request, ticket);
    const body = calls.length === 1 ? { pageUrls: pages } : {
      posts: request.endsWith('page=1') ? [
        { id: '501', publishedDatetime: '2026-04-01T00:00:00+09:00' },
        { id: '520', publishedDatetime: '2026-03-31T22:30:00Z' },
      ] : [{ id: '101', publishedDatetime: '2018-01-01T10:30:00Z' }],
    };
    return { ...response, json: { body } };
  };
  const [range] = await runAll([findFirstPost(line, 'mira', new AbortController().signal)]);
  assert.deepEqual(range, {
    kind: 'found', postId: '101', publishedAt: Date.parse('2018-01-01T10:30:00Z'),
    latest: { postId: '520', publishedAt: Date.parse('2026-03-31T22:30:00Z') },
  });
  assert.deepEqual(calls, [
    'post.paginateCreator?creatorId=mira',
    'post.listCreator?creatorId=mira&page=1000',
    'post.listCreator?creatorId=mira&page=1',
  ]);
});

test('a distinct pinned page can extend either end of the range and is never requested twice', async () => {
  const log: Log = [];
  const base = 'https://api.fanbox.cc/post.listCreator?creatorId=mira';
  const pinned = base + '&page=2&withPinned=1';
  const pageUrls = [base + '&page=1', pinned, pinned, base + '&page=3'];
  const oldest = { id: '51', publishedDatetime: '2019-01-01T00:00:00Z', isPinned: true };
  const latest = { id: '52', publishedDatetime: '2026-01-01T00:00:00Z', isPinned: true };
  const line = openTab(log, (n) => {
    const posts = n === 4 ? [latest, oldest] : [{ id: String(n), publishedDatetime: '2025-01-01T00:00:00Z' }];
    return { ...good, json: { body: n === 1 ? { pageUrls } : { posts } } };
  });
  const [range] = await runAll([findFirstPost(line, 'mira', new AbortController().signal)]);
  assert.deepEqual(range, {
    kind: 'found', postId: oldest.id, publishedAt: Date.parse(oldest.publishedDatetime),
    latest: { postId: latest.id, publishedAt: Date.parse(latest.publishedDatetime) },
  });
  assert.equal(log.length, 4);
});

test('a single post on repeated pages supplies both ends with just one list request', async () => {
  const page = 'https://api.fanbox.cc/post.listCreator?creatorId=mira&withPinned=1';
  const log: Log = [];
  const post = { id: '101', publishedDatetime: '2025-02-28T12:34:56Z' };
  const line = openTab(log, (n) => ({
    ...good, json: { body: n === 1 ? { pageUrls: [page, page] } : { posts: [post] } },
  }));
  const [range] = await runAll([findFirstPost(line, 'mira', new AbortController().signal)]);
  const edge = { postId: post.id, publishedAt: Date.parse(post.publishedDatetime) };
  assert.deepEqual(range, { kind: 'found', ...edge, latest: edge });
  assert.equal(log.length, 2);
});

test('a missing or mismatched first page never presents the tail as the latest post', async () => {
  const head = 'https://api.fanbox.cc/post.listCreator?creatorId=mira&page=1';
  const pageUrls = [head, head.replace('page=1', 'page=2')];
  const tail = { id: '1', publishedDatetime: '2025-02-28T12:34:56Z' };
  const badPages = [
    [],
    [{ ...tail, creatorId: 'tea' }],
    [{ ...tail, publishedDatetime: '2025-02-30T12:34:56Z' }],
  ];
  for (const posts of badPages) {
    const line = openTab([], (n) => ({
      ...good, json: { body: n === 1 ? { pageUrls } : { posts: n === 2 ? [tail] : posts } },
    }));
    const [outcome] = await runAll([findFirstPost(line, 'mira', new AbortController().signal)]);
    assert.deepEqual(outcome, { kind: 'unavailable' });
  }
});

test('cancelling an in-flight date lookup prevents the next page request', async () => {
  const log: Log = [];
  const page = 'https://api.fanbox.cc/post.listCreator?creatorId=mira';
  const line = openTab(log, () => ({ ...good, json: { body: { pageUrls: [page] } } }));
  const controller = new AbortController();
  const lookup = findFirstPost(line, 'mira', controller.signal);
  await world.runUntil(() => log.length === 1);
  controller.abort();
  assert.deepEqual(await runAll([lookup]), [{ kind: 'unavailable' }]);
  assert.equal(log.length, 1);
  assert.equal((await askWorker('jobs.view', null)).jobs.length, 0);
});

test('cancelling during the final request cannot return a stale date range', async () => {
  const log: Log = [];
  const page = 'https://api.fanbox.cc/post.listCreator?creatorId=mira';
  const posts = [{ id: '500', publishedDatetime: '2026-01-01T10:00:00Z' }];
  const line = openTab(log, (n) => ({
    ...good, json: { body: n === 1 ? { pageUrls: [page] } : { posts } },
  }));
  const controller = new AbortController();
  const lookup = findFirstPost(line, 'mira', controller.signal);
  await world.runUntil(() => log.length === 2);
  controller.abort();
  assert.deepEqual(await runAll([lookup]), [{ kind: 'unavailable' }]);
  assert.equal(log.length, 2);
});

test('date lookup does not guess on bad data, download anything or bypass a cooldown', async () => {
  const log: Log = [];
  const signal = new AbortController().signal;
  const page = 'https://api.fanbox.cc/post.listCreator?creatorId=mira';
  const empty = openTab(log, () => ({ ...good, json: { body: { pageUrls: [] } } }));
  assert.deepEqual(await runAll([findFirstPost(empty, 'mira', signal)]), [{ kind: 'empty' }]);
  const broken = openTab(log, (n) => ({
    ...good,
    json: { body: n === 1 ? { pageUrls: [page] } : { posts: [{ id: '1' }] } },
  }));
  assert.deepEqual(await runAll([findFirstPost(broken, 'mira', signal)]), [{ kind: 'unavailable' }]);
  const failed = openTab(log, () => bad);
  assert.deepEqual(await runAll([findFirstPost(failed, 'mira', signal)]), [{ kind: 'unavailable' }]);
  const count = log.length;
  assert.deepEqual(await findFirstPost(empty, 'mira', signal), { kind: 'unavailable' });
  assert.equal(log.length, count);
  const normal = openTab(log, () => good);
  await runAll([save(normal, post('501'))]);
  assert.ok(log.at(-1)!.start - log.at(-2)!.end >= 5 * MINUTE);
});

test('requests keep the interval the user chose, but never less than the floor', async () => {
  for (const [apiSeconds, least] of [
    [12, 12_000],
    [1, 1_000],
    // Cannot be stored, but would do no harm either.
    [0, 1_000],
  ] as const) {
    world = createWorld();
    await resetWorker(world);
    const protection = { ...FILES_ONLY.protection, apiSeconds };
    stored.settings = { ...FILES_ONLY, protection };
    const log: Log = [];
    const tabs = ['501', '502', '503'].map((id) => save(openTab(log, () => good), post(id)));
    await runAll(tabs);
    assert.equal(log.length, 3);
    for (let i = 1; i < log.length; i++) {
      const gap = log[i]!.start - log[i - 1]!.end;
      assert.ok(gap >= least && gap < least * 1.5 + 3_000, String(gap));
    }
  }
});

test('collects a post and plans its files', async () => {
  await runAll([save(openTab([], () => good), post('501'))]);
  const job = await newest();
  assert.equal(job.title, 'Harbour sketches');
  assert.equal(job.collect, 'collected');
  assert.equal(job.counts.waiting, 3);
  assert.deepEqual(job.notes, []);
});

test('names can be changed until saving begins, the filter cannot', async () => {
  const naming = { images: '<file.index>', others: '<file.name>' };
  stored.settings = { ...FILES_ONLY, autoStart: false };
  await runAll([save(openTab([], () => good), post('501'))]);
  const job = await newest();
  assert.deepEqual([job.ready, job.counts.waiting], [3, 0]);
  assert.equal(await save(openTab([], () => good), post('501')), 'alreadyRunning');

  const contents = { ...FILES_ONLY.contents, images: 'none', cover: false } as const;
  stored.settings = { ...stored.settings, naming, contents };
  // Starting twice must not queue anything twice.
  await askWorker('job.start', { jobId: job.id });
  await askWorker('job.start', { jobId: job.id });
  const started = await newest();
  assert.equal(started.ready, 0);
  assert.deepEqual(started.files.map((item) => item.name), ['0.jpeg', '1.png', '2.png']);
  assert.ok(started.files.every((item) => item.postId === null));
});

test('a post that fails the filter is not saved, and the reason is given', async () => {
  const { filter } = FILES_ONLY;
  const title = { on: true, include: ['mountain'], exclude: [] };
  stored.settings = { ...FILES_ONLY, filter: { ...filter, title } };
  await runAll([save(openTab([], () => good), post('501'))]);
  const job = await newest();
  assert.deepEqual(job.notes, [{ code: 'filtered', detail: 'title', subject: null }]);
  assert.equal(job.files.length, 0);
});

test('tells how many files the settings left out', async () => {
  const { filter } = FILES_ONLY;
  const fileType = { on: true, allowed: ['archive' as const] };
  stored.settings = { ...FILES_ONLY, filter: { ...filter, fileType } };
  await runAll([save(openTab([], () => good), post('501'))]);
  const job = await newest();
  assert.equal(job.leftOut, 2);
  assert.deepEqual(job.files.map((item) => item.kind), ['cover']);
});

test('remembers a post for the preview without asking Fanbox', async () => {
  assert.equal(await askWorker('post.recall', { postId: '501' }), null);
  await runAll([save(openTab([], () => good), post('501'))]);
  assert.equal((await askWorker('post.recall', { postId: '501' }))?.title, 'Harbour sketches');
});

test('several tabs never request at the same time or too soon', async () => {
  const log: Log = [];
  const work = Array.from({ length: 6 }, (_, i) =>
    save(openTab(log, () => good), post(String(i + 1))),
  );
  await runAll(work);
  assert.equal(log.length, 6);
  for (let i = 1; i < log.length; i++) {
    assert.ok(log[i]!.start - log[i - 1]!.end >= 3_000, `gap before request ${i}`);
  }
});

test('failures wait five minutes, end after five attempts and are reported', async () => {
  const log: Log = [];
  await runAll<unknown>([
    save(openTab(log, () => bad), post('1')),
    // Restarting the worker meanwhile must not reset anything.
    ...[1, 7, 13].map((minutes) => world.sleep(minutes * MINUTE).then(disconnect)),
  ]);
  assert.equal(log.length, 5);
  for (let i = 1; i < log.length; i++) {
    assert.ok(log[i]!.start - log[i - 1]!.end >= 5 * MINUTE, `pause before attempt ${i + 1}`);
  }
  const job = await newest();
  assert.equal(job.collect, 'failed');
  assert.deepEqual(job.notes, [{ code: 'gaveUp', detail: 'HTTP 429', subject: null }]);

  // Saving again is a new round, but the cooldown still holds.
  await runAll([save(openTab(log, () => good), post('1'))]);
  assert.ok(log[5]!.start - log[4]!.end >= 5 * MINUTE);
});

test('one failing tab also holds back the others', async () => {
  const log: Log = [];
  await runAll([
    save(openTab(log, (attempt) => (attempt === 1 ? bad : good)), post('1')),
    save(openTab(log, () => good), post('2')),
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
  for (const [index, [answer, code]] of cases.entries()) {
    const log: Log = [];
    await runAll([save(openTab(log, () => answer), post(String(index + 1)))]);
    assert.equal((await newest()).notes[0]?.code, code);
    assert.equal(log.length, 1, `${code} is not repeated`);
  }
});

test('stopping ends the wait and stores nothing', async () => {
  const collecting = save(openTab([], () => bad), post('1'));
  const stopping = world.sleep(MINUTE).then(async () => {
    await askWorker('job.stop', { jobId: (await newest()).id });
  });
  await runAll<unknown>([collecting, stopping]);
  assert.ok(world.now() < createWorld().now() + 2 * MINUTE);
  const job = await newest();
  assert.equal(job.collect, 'stopped');
  assert.equal(job.files.length, 0);
});

test('the same post is not collected twice at once', async () => {
  const log: Log = [];
  const results = await runAll([1, 2].map(() => save(openTab(log, () => good), post('1'))));
  assert.deepEqual(results.sort(), ['alreadyRunning', 'opened']);
  assert.equal(log.length, 1);
});

test('a job whose tab vanished is shown as interrupted and can start over', async () => {
  const open = () => askWorker('job.open', { scope: post('1'), mode: 'ask', runner: 'x' });
  await open();
  await world.pass(5 * MINUTE);
  assert.equal((await newest()).collect, 'interrupted');
  assert.equal((await open()).kind, 'opened');
  assert.equal((await askWorker('jobs.view', null)).jobs.length, 1);
});

test('remembers when a job came from a private window', async () => {
  const hidden = direct(createWorker(idleSaver), { incognito: true });
  await hidden('job.open', { scope: post('1'), mode: 'ask', runner: 'x' });
  assert.equal((await newest()).privateWindow, true);
});

test('sorts API answers', () => {
  assert.equal(readApiStatus(200), 'ok');
  assert.equal(readApiStatus(404), 'missing');
  assert.equal(readApiStatus(401), 'login');
  for (const status of [400, 403, 429, 500, 503]) assert.equal(readApiStatus(status), 'failed');
});

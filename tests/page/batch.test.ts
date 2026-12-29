import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Scope } from '../../src/core/route/place.ts';
import { NO_FILTER, type Filter } from '../../src/core/select/filter.ts';
import type { Line, RawAnswer } from '../../src/page/api-client.ts';
import { collectJob } from '../../src/page/collect.ts';
import type { JobTarget, JobView, OpenMode } from '../../src/shared/jobs.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { noHtml } from '../support/fanbox.ts';
import { Site } from '../support/site.ts';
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
const DAY = 24 * 60 * MINUTE;
const MIRA: Scope = { kind: 'creator', creatorId: 'mira' };
const bad: RawAnswer = { outcome: 'failed', json: null, detail: 'HTTP 500' };

let world: World;
let site: Site;
let pages = 0;
const worker = createWorker(idleSaver);
const askWorker = direct(worker);

beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
  site = new Site(world);
});

/** A page in a tab. Once it is gone, nothing it waits for ever happens. */
function openPage(tabId = 1) {
  const page = { gone: false, problem: null as unknown };
  const unlessGone = async <T>(work: Promise<T>): Promise<T> => {
    const value = await work;
    return page.gone ? new Promise<never>(() => {}) : value;
  };
  const ask = direct(worker, { id: tabId });
  const line: Line = {
    runner: `page-${++pages}`,
    askWorker: (topic, data) => unlessGone(ask(topic, data)),
    send: (request) => unlessGone(site.send(request)),
    sleep: (ms) => unlessGone(world.sleep(ms)),
    now: world.now,
  };
  const { runner } = line;
  const collect = (jobId: number) => {
    collectJob(line, jobId, noHtml).catch((error: unknown) => (page.problem = error));
  };
  return {
    page,
    runner,
    async open(scope: Scope, mode: OpenMode = 'ask', creator?: JobTarget['creator']) {
      const target = creator ? { scope, creator } : { scope };
      const answer = await ask('job.open', { ...target, mode, runner });
      if (answer.kind === 'opened') collect(answer.jobId);
      return answer.kind;
    },
    async adopt() {
      const { jobIds } = await ask('job.adopt', { runner });
      jobIds.forEach(collect);
      return jobIds;
    },
    async resume(jobId: number) {
      const { going } = await ask('job.resume', { jobId, runner });
      if (going) collect(jobId);
      return going;
    },
    async leave() {
      page.gone = true;
      await ask('job.leave', { runner });
    },
  };
}

async function jobs(): Promise<JobView[]> {
  return (await askWorker('jobs.view', null)).jobs;
}

/** Lets time pass until every job fulfils the condition. */
async function until(condition: (job: JobView) => boolean): Promise<JobView[]> {
  let last: JobView[] = [];
  const stop = world.every(5_000, () => void jobs().then((all) => (last = all)));
  await world.runUntil(() => last.length > 0 && last.every(condition), 30 * DAY);
  stop();
  return last;
}

const isOver = (job: JobView) => job.collect !== 'collecting';

function assertPace(): void {
  site.log.forEach((entry, index) => {
    const before = site.log[index - 1];
    if (!before) return;
    const least = before.good ? 3_000 : 5 * MINUTE;
    assert.ok(entry.start - before.end >= least, `${before.request} → ${entry.request}`);
  });
}

function useFilter(filter: Partial<Filter>): void {
  stored.settings = { ...FILES_ONLY, filter: { ...NO_FILTER, ...filter } };
}

const localDay = (time: number) => {
  const date = new Date(time);
  const two = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
};

const ids = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);
const sorted = (numbers: number[]) => [...numbers].sort((a, b) => a - b);

test('a creator: every post once, with few list requests', async () => {
  site.fill('mira', 47, 100);
  site.fill('noor', 5, 900);
  await openPage().open(MIRA);
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'collected');
  assert.deepEqual(sorted(site.readPosts()), ids(100, 47));
  // The final seven posts need a check against their original page.
  assert.equal(site.requests('post.listCreator').length, 2);
  assert.deepEqual(job.progress, { read: 47, found: 47, lists: 0 });
  // One image and one cover per post.
  assert.equal(job.counts.waiting, 94);
  assertPace();
});

test('more than one large page', async () => {
  site.fill('mira', 615, 1_000);
  useFilter({ title: { on: true, include: ['nothing'], exclude: [] } });
  await openPage().open(MIRA);
  const [job] = await until(isOver);
  assert.equal(job?.filteredOut, 615);
  assert.equal(site.requests('post.listCreator').length, 4);
  assert.equal(site.readPosts().length, 0, 'filtered posts are never asked for');
});

test('nothing is lost when the server ignores the larger page size', async () => {
  site.fill('mira', 38, 100);
  site.mostPerList = 10;
  await openPage().open(MIRA);
  await until(isOver);
  assert.deepEqual(sorted(site.readPosts()), ids(100, 38));
  // The large request already covered the first page.
  assert.equal(site.requests('post.listCreator').length, 4);
});

test('a server cap in the middle of the last page loses no posts', async () => {
  site.fill('mira', 30, 100);
  site.mostPerList = 25;
  await openPage().open(MIRA);
  const [job] = await until(isOver);
  assert.deepEqual(sorted(site.readPosts()), ids(100, 30));
  assert.equal(job?.counts.waiting, 60);
  const requests = site.requests('post.listCreator');
  assert.equal(requests.length, 2);
  assert.match(requests[0]!, /firstId=129&limit=30$/);
  assert.match(requests[1]!, /firstId=109&limit=10$/);
  assertPace();
});

test('nothing is lost when the server refuses the larger page size', async () => {
  site.fill('mira', 25, 100);
  site.trouble = (request) => (request.endsWith('limit=30') ? bad : null);
  await openPage().open(MIRA);
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'collected');
  assert.deepEqual(sorted(site.readPosts()), ids(100, 25));
  assertPace();
});

test('the posts with a tag', async () => {
  site.fill('mira', 41, 100);
  site.fill('noor', 6, 900);
  await openPage().open({ kind: 'tag', creatorId: 'mira', tag: 'even' });
  await until(isOver);
  assert.deepEqual(sorted(site.readPosts()), ids(100, 41).filter((id) => id % 2 === 0));
  assert.equal(site.requests('post.listTagged').length, 3);
});

test('all supported creators', async () => {
  site.fill('mira', 12, 100);
  site.fill('noor', 9, 900);
  site.mostPerList = 8;
  await openPage().open({ kind: 'supporting' });
  await until(isOver);
  assert.deepEqual(sorted(site.readPosts()), [...ids(100, 12), ...ids(900, 9)]);
});

test('the next three posts appear during listing and advance after comments', async () => {
  site.fill('mira', 7, 100);
  site.mostPerList = 6;
  site.posts[6]!.restricted = true;
  site.posts[5]!.title = 'Draft';
  site.comments = { 104: 2 };
  useFilter({ title: { on: true, include: [], exclude: ['draft'] } });
  stored.settings.contents = { ...FILES_ONLY.contents, comments: true };
  await openPage().open({ kind: 'supporting' });

  await world.runUntil(() => site.requests('post.listSupporting').length === 2);
  const [listing] = await jobs();
  assert.deepEqual(listing?.progress, { read: 2, found: 6, lists: 1 });
  assert.deepEqual(listing.pendingPosts, [
    { postId: '104', creatorId: 'mira', title: 'mira 4', comments: false },
    { postId: '103', creatorId: 'mira', title: 'mira 3', comments: false },
    { postId: '102', creatorId: 'mira', title: 'mira 2', comments: false },
  ]);

  await world.runUntil(() => site.requests('post.getComments').length === 1);
  const [commenting] = await jobs();
  assert.deepEqual(commenting?.pendingPosts, [
    { ...listing.pendingPosts[0], comments: true },
    ...listing.pendingPosts.slice(1),
  ]);
  await world.runUntil(() => site.requests('post.info').length === 2);
  const [reading] = await jobs();
  assert.deepEqual(reading?.pendingPosts.map((post) => post.postId), ['103', '102', '101']);
  const [done] = await until(isOver);
  assert.deepEqual(done?.pendingPosts, []);
  assert.deepEqual(site.readPosts(), [104, 103, 102, 101, 100]);
});

test('all followed creators, even if one is gone or has no posts', async () => {
  site.fill('mira', 12, 100);
  site.fill('noor', 3, 900);
  site.following = ['mira', 'nobody', 'silent', 'noor'];
  await openPage().open({ kind: 'following' });
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'collected');
  assert.deepEqual(sorted(site.readPosts()), [...ids(100, 12), ...ids(900, 3)]);
  assert.deepEqual(job.notes.map(({ code, subject }) => [code, subject?.creatorId]), [
    ['gone', 'nobody'],
  ]);
});

test('list pages outside the dates are not requested', async () => {
  // One post per hour, so these are about 25 days.
  site.fill('mira', 600, 1_000);
  const from = world.now() - 6 * DAY;
  const until_ = world.now() - 4 * DAY;
  useFilter({ published: { on: true, from: localDay(from), until: localDay(until_) } });
  await openPage().open(MIRA);
  const [job] = await until(isOver);
  const [list] = site.requests('post.listCreator');
  assert.equal(site.requests('post.listCreator').length, 1);
  assert.ok(Number(/limit=(\d+)/.exec(list!)?.[1]) <= 90, list);
  assert.equal(site.readPosts().length, 72, 'three whole days');
  assert.ok(job!.progress.found <= 90);
});

test('a creator date override survives a handover and keeps the other filters', async () => {
  site.fill('mira', 6, 100);
  // Four posts on the chosen day, plus one at either side of its boundaries.
  for (const post of site.posts) post.at = new Date(2026, 1, 27, (post.id - 101) * 6).getTime();
  site.posts[2]!.title = 'Draft';
  useFilter({
    published: { on: true, from: '2026-03-01', until: '' },
    title: { on: true, include: [], exclude: ['draft'] },
  });
  const saved = structuredClone(stored.settings);
  const published = { on: true, from: '2026-02-27', until: '2026-02-27' };
  const first = openPage();
  assert.equal(await first.open(MIRA, 'ask', { published, allContents: false }), 'opened');
  // Leave after pagination, before the second tab needs to filter any posts.
  await world.pass(1_000);
  await first.leave();
  const [interrupted] = await jobs();
  assert.equal(interrupted?.collect, 'interrupted');
  assert.deepEqual(interrupted.published, published);
  assert.equal(await openPage(2).resume(interrupted.id), true);
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'collected');
  assert.deepEqual(job.published, published);
  assert.deepEqual(sorted(site.readPosts()), [101, 103, 104]);
  assert.equal(job.counts.waiting, 6);
  assert.deepEqual(stored.settings, saved);
  assertPace();
});

test('a one-off review waits after handover and only packs when explicitly started', async () => {
  site.fill('mira', 3, 100);
  assert.equal(stored.settings.autoStart, true);
  const first = openPage();
  const preview = { published: NO_FILTER.published, allContents: false, reviewFirst: true };
  assert.equal(await first.open(MIRA, 'ask', preview), 'opened');
  await world.pass(1_000);
  await first.leave();
  const [interrupted] = await jobs();
  assert.equal(interrupted?.collect, 'interrupted');
  await disconnect();
  assert.equal(await openPage(2).resume(interrupted.id), true);
  const [review] = await until(isOver);
  assert.equal(review?.ready, 6);
  assert.equal(review.reviewFirst, true);
  assert.deepEqual(review.readyFiles, { groups: { image: 3, cover: 3 }, known: 0, bytes: 0 });
  assert.equal(review.files.length, 0);
  assert.equal(stored.settings.autoStart, true);
  stored.settings = { ...stored.settings, saving: { ...stored.settings.saving, zip: true, singleZip: true } };
  await askWorker('job.start', { jobId: review.id });
  const [queued] = await jobs();
  assert.equal(queued?.ready, 0);
  assert.equal(queued.readyFiles, undefined);
  assert.equal(queued.packing, true);
  assert.equal(queued.counts.waiting, 6);
  assertPace();
});

test('a reviewed subset queues once and leaves all other posts ready after restart', async () => {
  site.fill('mira', 102, 200);
  await openPage().open(MIRA, 'ask', {
    published: NO_FILTER.published, allContents: false, reviewFirst: true,
  });
  const [job] = await until(isOver);
  assert.equal(job?.ready, 204);
  const jobId = job.id;
  const requests = site.log.length;
  const list = await askWorker('job.posts', { jobId });
  assert.deepEqual(list.map((p) => p.postId), ids(200, 102).reverse().map(String));
  assert.equal(list[0]?.title, 'mira 101');
  assert.equal(list[0]?.creatorId, 'mira');
  assert.equal(Date.parse(list[0]!.publishedAt), site.posts.at(-1)?.at);
  assert.equal(list[0]?.count, 2);
  assert.deepEqual(list[0]?.files, { groups: { image: 1, cover: 1 }, known: 0, bytes: 0 });
  await askWorker('job.start', { jobId, postIds: [] });
  assert.equal((await jobs())[0]?.ready, 204);
  const postIds = ['200', '301', '301', '999'];
  await askWorker('job.start', { jobId, postIds });
  await disconnect();
  await askWorker('job.start', { jobId, postIds });
  const [partial] = await jobs();
  assert.equal(partial?.counts.waiting, 4);
  assert.deepEqual(partial.files.map((file) => file.postId), ['301', '301', '200', '200']);
  assert.equal(partial.ready, 200);
  assert.deepEqual(partial.readyFiles, { groups: { image: 100, cover: 100 }, known: 0, bytes: 0 });
  assert.deepEqual(await askWorker('job.posts', { jobId }), list.slice(1, -1));
  await askWorker('job.start', { jobId });
  const [all] = await jobs();
  assert.equal(all?.counts.waiting, 204);
  assert.equal(all.ready, 0);
  assert.equal(all.readyFiles, undefined);
  assert.deepEqual(await askWorker('job.posts', { jobId }), []);
  assert.equal(site.log.length, requests);
});

test('all creator content ignores saved filters but respects access and history', async () => {
  site.fill('mira', 3, 100);
  site.posts[0]!.restricted = true;
  site.comments = { 100: 1, 101: 2 };
  useFilter({
    published: { on: true, from: '', until: '2025-01-01' },
    title: { on: true, include: ['nothing'], exclude: [] },
    fileType: { on: true, allowed: [] },
  });
  stored.settings.saving = { ...FILES_ONLY.saving, skipSaved: true };
  stored.settings.contents = {
    ...FILES_ONLY.contents,
    images: 'none',
    cover: false,
    textFormat: 'text',
  };
  const saved = structuredClone(stored.settings);
  await askWorker('history.add', {
    entries: [
      { assetKey: 'image:i102', postId: '102', size: 100, savedAt: world.now(), confirmed: true },
    ],
  });
  const creator = { published: NO_FILTER.published, allContents: true };
  assert.equal(await openPage().open(MIRA, 'ask', creator), 'opened');
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'collected');
  assert.deepEqual(job.published, NO_FILTER.published);
  assert.deepEqual(sorted(site.readPosts()), [101, 102]);
  assert.deepEqual(job.notes.map(({ code, subject }) => [code, subject?.postId]), [
    ['locked', '100'],
  ]);
  assert.equal(site.requests('post.getComments').length, 1);
  assert.equal((await askWorker('post.recall', { postId: '101' }))?.comments.length, 2);
  assert.match(job.files.find((file) => file.kind === 'text')!.name, /\.txt$/);
  // Three public covers, two images (one previously saved), and the comments.
  assert.equal(job.counts.waiting, 5);
  assert.equal(job.counts.skipped, 1);
  assert.deepEqual(stored.settings, saved);
  assertPace();
});

test('two different periods for one creator can be queued, an identical one cannot', async () => {
  site.fill('mira', 48, 100);
  const page = openPage();
  const period = (day: string) => ({
    published: { on: true, from: day, until: day },
    allContents: false,
  });
  const earlier = period(localDay(world.now() - DAY));
  const later = period(localDay(world.now()));
  assert.equal(await page.open(MIRA, 'ask', earlier), 'opened');
  assert.equal(await page.open(MIRA, 'ask', later), 'unfinished');
  assert.equal(await page.open(MIRA, 'join', later), 'opened');
  assert.equal(await page.open(MIRA, 'join', earlier), 'alreadyRunning');
  const both = await until(isOver);
  assert.deepEqual(both.map((job) => job.published), [later.published, earlier.published]);
  assert.equal(new Set(site.readPosts()).size, site.readPosts().length);
  assertPace();
});

test('reversed dates cannot start a job or replace unfinished work', async () => {
  site.fill('mira', 2, 100);
  const page = openPage();
  const published = { on: true, from: '2026-03-02', until: '2026-03-01' };
  const creator = { published, allContents: true };
  assert.equal(await page.open(MIRA, 'ask', creator), 'invalidDates');
  assert.deepEqual(await jobs(), []);
  assert.equal(site.log.length, 0);

  assert.equal(await page.open(MIRA), 'opened');
  const before = await until(isOver);
  assert.equal(before[0]?.counts.waiting, 4);
  const requests = site.log.length;
  assert.equal(await page.open(MIRA, 'replace', creator), 'invalidDates');
  useFilter({ published });
  assert.equal(await page.open(MIRA, 'replace'), 'invalidDates');
  assert.deepEqual(await jobs(), before);
  assert.equal(site.log.length, requests);
});

test('lists that lead to the next page end at the oldest wanted date', async () => {
  site.fill('mira', 200, 1_000);
  site.mostPerList = 20;
  useFilter({ published: { on: true, from: localDay(world.now() - DAY), until: '' } });
  await openPage().open({ kind: 'supporting' });
  await until(isOver);
  const lists = site.requests('post.listSupporting').length;
  assert.ok(lists >= 2 && lists <= 3, `${lists} lists`);
});

test('posts without access are not requested, but noted with their cover', async () => {
  site.fill('mira', 6, 100);
  for (const post of site.posts.slice(0, 2)) Object.assign(post, { restricted: true, fee: 500 });
  await openPage().open(MIRA);
  const [job] = await until(isOver);
  assert.deepEqual(sorted(site.readPosts()), ids(102, 4));
  assert.deepEqual(job?.notes.map((note) => [note.code, note.subject?.postId]).sort(), [
    ['locked', '100'],
    ['locked', '101'],
  ]);
  assert.equal(job.counts.waiting, 2 + 4 * 2);
});

test('comments are read page by page and saved with their post', async () => {
  site.fill('mira', 4, 100);
  site.comments = { 101: 23, 102: 3 };
  const contents = { ...FILES_ONLY.contents, comments: true };
  stored.settings = { ...FILES_ONLY, contents };
  await openPage().open(MIRA);
  const [job] = await until(isOver);
  // Posts without comments are known from their count.
  assert.equal(site.requests('post.getComments?postId=101').length, 3);
  assert.equal(site.requests('post.getComments').length, 4);
  assert.equal(job?.counts.waiting, 4 * 2 + 2);
  assert.deepEqual(job.notes, []);
  assert.equal((await askWorker('post.recall', { postId: '101' }))?.comments.length, 23);
  assertPace();
});

test('a post is saved even if its comments fail, and a page can take over', async () => {
  site.fill('mira', 3, 100);
  site.comments = { 100: 5, 101: 25, 102: 5 };
  stored.settings = { ...FILES_ONLY, contents: { ...FILES_ONLY.contents, comments: true } };
  site.trouble = (request) => (request.includes('getComments?postId=100') ? bad : null);
  const first = openPage(5);
  await first.open(MIRA);
  // Leaves in the middle of the comments of the second post.
  await world.runUntil(() => site.requests('post.getComments?postId=101').length === 2);
  await world.pass(1_000);
  await first.leave();
  await openPage(5).adopt();
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'collected');
  assert.equal(job.counts.waiting, 3 * 2 + 2);
  assert.deepEqual(job.notes.map((note) => [note.code, note.subject?.postId]), [
    ['noComments', '100'],
  ]);
  assert.equal((await askWorker('post.recall', { postId: '101' }))?.comments.length, 25);
  assertPace();
});

test('stopping within the comments keeps the post', async () => {
  site.fill('mira', 1, 100);
  site.comments = { 100: 95 };
  stored.settings = { ...FILES_ONLY, contents: { ...FILES_ONLY.contents, comments: true } };
  await openPage().open(MIRA);
  await world.pass(40_000);
  await askWorker('job.stopReading', { jobId: (await jobs())[0]!.id });
  const [job] = await jobs();
  assert.equal(job?.collect, 'stopped');
  assert.equal(job.ready, 3);
  assert.deepEqual(job.notes.map((note) => note.code), ['noComments']);
  assert.deepEqual(job.progress, { read: 1, found: 1, lists: 0 });
});

test('one bad post is skipped, the others are collected', async () => {
  site.fill('mira', 8, 100);
  site.trouble = (request) => {
    if (request.endsWith('=103')) return { outcome: 'missing', json: null, detail: 'HTTP 404' };
    if (request.endsWith('=105')) return { outcome: 'ok', json: { body: {} }, detail: '' };
    return request.endsWith('=106') ? bad : null;
  };
  await openPage().open(MIRA);
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'collected');
  assert.deepEqual(job.notes.map((note) => [note.code, note.subject?.title]).sort(), [
    ['gaveUp', 'mira 6'],
    ['gone', 'mira 3'],
    ['unreadable', 'mira 5'],
  ]);
  assertPace();

  // The user can read the failed one again later.
  site.trouble = () => null;
  assert.equal(await openPage().resume(job.id), true);
  const [again] = await until(isOver);
  assert.ok(site.readPosts().includes(106));
  assert.deepEqual(again?.notes.map((note) => note.code).sort(), ['gone', 'unreadable']);
  assert.equal(again.counts.waiting, 6 * 2, 'nothing is queued twice');
});

test('pauses when posts keep failing, and continues without losing any', async () => {
  site.fill('mira', 6, 100);
  let down = true;
  site.trouble = (request) => (down && request.startsWith('post.info') ? bad : null);
  const page = openPage();
  await page.open(MIRA);
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'paused');
  assert.equal(job.pause?.code, 'gaveUp');
  assert.equal(site.log.filter((entry) => !entry.good).length, 10, 'two posts, five attempts');

  down = false;
  assert.equal(await page.resume(job.id), true);
  const [after] = await until(isOver);
  assert.equal(after?.collect, 'collected');
  assert.deepEqual(sorted(site.readPosts()), ids(100, 6));
  assert.deepEqual(after.notes, []);
  assertPace();
});

test('pauses when a list fails, because posts would be missing', async () => {
  site.fill('mira', 6, 100);
  site.trouble = (request) => (request.startsWith('post.listCreator') ? bad : null);
  await openPage().open(MIRA);
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'paused');
  assert.equal(job.progress.lists, 1);
  assert.equal(site.requests('post.listCreator').length, 5);
});

test('pauses until the user has signed in', async () => {
  site.fill('mira', 3, 100);
  let signedOut = true;
  const login: RawAnswer = { outcome: 'login', json: null, detail: 'HTTP 401' };
  site.trouble = (request) => (signedOut && request.startsWith('post.info') ? login : null);
  const page = openPage();
  await page.open(MIRA);
  const [job] = await until(isOver);
  assert.equal(job?.pause?.code, 'login');
  signedOut = false;
  await page.resume(job.id);
  await until(isOver);
  assert.deepEqual(sorted(site.readPosts()), ids(100, 3));
  assertPace();
});

test('several tabs share one request at a time, and jobs take turns', async () => {
  site.fill('mira', 20, 100);
  site.fill('noor', 15, 900);
  await openPage(1).open(MIRA);
  await openPage(2).open({ kind: 'creator', creatorId: 'noor' }, 'join');
  await world.pass(20_000);
  assert.deepEqual((await jobs()).map((job) => job.queued), [true, false]);

  // A single post does not have to wait for the long job.
  const before = site.log.length;
  await openPage(3).open({ kind: 'post', creatorId: 'noor', postId: '900' });
  assert.deepEqual((await jobs())[0]?.pendingPosts, []);
  await world.pass(12_000);
  const soon = site.log.slice(before, before + 2).map(({ request }) => request);
  assert.ok(soon.includes('post.info?postId=900'), soon.join());

  await until(isOver);
  const [firstOfNoor] = site.requests('post.paginateCreator?creatorId=noor');
  const order = site.log.map(({ request }) => request);
  assert.ok(order.indexOf(firstOfNoor!) > order.lastIndexOf('post.info?postId=100'));
  assert.equal(site.readPosts().length, 36);
  assertPace();
});

test('pausing during a list keeps its response, yields to other jobs and survives a restart', async () => {
  site.fill('mira', 6, 100);
  site.fill('noor', 2, 900);
  const page = openPage();
  await page.open(MIRA);
  await world.runUntil(() => site.requests('post.listCreator').length === 1);
  const jobId = (await jobs())[0]!.id;
  await askWorker('job.pauseReading', { jobId });
  await world.pass(MINUTE);
  const [paused] = await jobs();
  assert.equal(paused?.pause?.code, 'user');
  assert.equal(paused.collect, 'paused');
  assert.deepEqual(paused.progress, { found: 6, read: 0, lists: 0 });
  assert.deepEqual(site.readPosts(), []);
  await page.leave();
  await disconnect();
  assert.deepEqual(await openPage().adopt(), []);
  const other = openPage(2);
  await other.open({ kind: 'creator', creatorId: 'noor' }, 'join');
  await until(isOver);
  assert.deepEqual(site.readPosts(), [901, 900]);
  assert.equal(await other.resume(jobId), true);
  await until(isOver);
  assert.deepEqual(site.readPosts(), [901, 900, 105, 104, 103, 102, 101, 100]);
  assert.equal(site.requests('post.listCreator').length, 2);
  assertPace();
});

test('manual resume picks up the next comment page and leaves downloads paused', async () => {
  site.fill('mira', 2, 100);
  site.comments = { 100: 21 };
  stored.settings = { ...FILES_ONLY, contents: { ...FILES_ONLY.contents, comments: true } };
  await openPage().open(MIRA);
  await world.runUntil(() => site.requests('post.getComments').length === 1);
  const jobId = (await jobs())[0]!.id;
  await askWorker('job.pauseReading', { jobId });
  await world.pass(MINUTE);
  assert.equal((await jobs())[0]?.pendingPosts[0]?.comments, true);
  await askWorker('job.start', { jobId });
  assert.equal((await jobs())[0]?.counts.waiting, 2);
  await askWorker('saving.pause', null);
  assert.equal(await openPage(2).resume(jobId), true);
  const [finished] = await until(isOver);
  assert.equal(finished?.counts.waiting, 5);
  assert.equal((await askWorker('jobs.view', null)).hold, 'user');
  assert.deepEqual(site.readPosts(), [101, 100]);
  assert.deepEqual(site.requests('post.getComments').map((request) =>
    new URLSearchParams(request.split('?')[1]).get('offset')), ['0', '10', '20']);
  assertPace();
});

test('a manual pause preserves failed attempts and does not bypass cooling down', async () => {
  site.fill('mira', 3, 100);
  site.trouble = (request) => request.startsWith('post.info') ? bad : null;
  await openPage().open(MIRA);
  await world.runUntil(() => site.requests('post.info').length === 6);
  await world.pass(500);
  const jobId = (await jobs())[0]!.id;
  await askWorker('job.pauseReading', { jobId });
  await world.pass(MINUTE);
  assert.equal(await openPage(2).resume(jobId), true);
  const [job] = await until(isOver);
  assert.equal(job?.pause?.code, 'gaveUp');
  assert.equal(site.requests('post.info').length, 10);
  assertPace();
});

test('a final response during a pause leaves the files ready without auto-starting', async () => {
  site.fill('mira', 1, 100);
  await openPage().open(MIRA);
  await world.runUntil(() => site.requests('post.info').length === 1);
  const jobId = (await jobs())[0]!.id;
  await askWorker('job.pauseReading', { jobId });
  await world.pass(MINUTE);
  const [job] = await jobs();
  assert.equal(job?.collect, 'collected');
  assert.equal(job.pause, null);
  assert.equal(job.ready, 2);
  assert.equal(job.counts.waiting, 0);
  await askWorker('job.start', { jobId });
  assert.equal((await jobs())[0]?.counts.waiting, 2);
});

test('stop reading keeps what was collected', async () => {
  site.fill('mira', 30, 100);
  await openPage().open(MIRA);
  await world.pass(45_000);
  const [running] = await jobs();
  await askWorker('job.stopReading', { jobId: running!.id });
  await world.pass(MINUTE);
  const requests = site.log.length;
  await world.pass(10 * MINUTE);
  assert.equal(site.log.length, requests, 'no further requests');

  const [job] = await jobs();
  assert.equal(job?.collect, 'stopped');
  assert.ok(job.ready > 0);
  assert.equal(job.progress.read, job.progress.found);
  assert.deepEqual(job.pendingPosts, []);
  await askWorker('job.start', { jobId: job.id });
  const [started] = await jobs();
  assert.equal(started?.counts.waiting, job.ready);
});

test('saving can begin early, and the rest follows with unique names', async () => {
  site.fill('mira', 10, 100);
  stored.settings = {
    ...FILES_ONLY,
    naming: { images: '<creator.id>', others: '<creator.id>' },
  };
  await openPage().open(MIRA);
  await world.pass(25_000);
  const [early] = await jobs();
  assert.ok(early!.ready > 0);
  await askWorker('job.start', { jobId: early!.id });
  const [job] = await until(isOver);
  assert.equal(job?.counts.waiting, 20);
  assert.equal(new Set(job.files.map((file) => file.name)).size, 20);
  assert.equal(new Set(job.files.map((file) => file.postId)).size, 10);
});

test('a page loaded in the same tab goes on by itself', async () => {
  site.fill('mira', 12, 100);
  const first = openPage(5);
  await first.open(MIRA);
  await world.pass(15_000);
  await first.leave();
  assert.equal((await jobs())[0]?.collect, 'interrupted');

  assert.deepEqual(await openPage(6).adopt(), [], 'another tab does not');
  assert.equal((await openPage(5).adopt()).length, 1);
  const [job] = await until(isOver);
  assert.equal(job?.collect, 'collected');
  const read = sorted(site.readPosts());
  assert.deepEqual([...new Set(read)], ids(100, 12));
  // At most the request that was cut off is repeated.
  assert.ok(read.length <= 13);
});

test('after a browser restart only the user continues a job', async () => {
  site.fill('mira', 12, 100);
  const first = openPage(5);
  await first.open(MIRA);
  await world.pass(15_000);
  first.page.gone = true;
  await disconnect();
  stored.session = 'second';

  const page = openPage(5);
  assert.deepEqual(await page.adopt(), []);
  const [job] = await jobs();
  assert.equal(await page.resume(job!.id), false, 'the old page could still be alive');
  await world.pass(5 * MINUTE);
  assert.equal((await jobs())[0]?.collect, 'interrupted');
  assert.equal(await page.resume(job!.id), true);
  await until(isOver);
  assert.deepEqual([...new Set(sorted(site.readPosts()))], ids(100, 12));
  assertPaceExceptCut();
});

/** A request that was cut off has no answer in the log of the old page. */
function assertPaceExceptCut(): void {
  for (let i = 1; i < site.log.length; i++) {
    assert.ok(site.log[i]!.start - site.log[i - 1]!.start >= 3_000);
  }
}

test('a tab that slept for hours goes on where it was', async () => {
  site.fill('mira', 12, 100);
  let asleep = false;
  const send = site.send;
  site.send = async (request) => {
    if (asleep) {
      asleep = false;
      await world.sleep(3 * 60 * MINUTE);
    }
    return send(request);
  };
  await openPage().open(MIRA);
  await world.pass(15_000);
  asleep = true;
  const [job] = await until((view) => view.collect === 'collected');
  assert.equal(job?.progress.read, 12);
  assert.deepEqual([...new Set(sorted(site.readPosts()))], ids(100, 12));
});

test('a page that was replaced stops by itself', async () => {
  site.fill('mira', 12, 100);
  const first = openPage(5);
  await first.open(MIRA);
  await world.pass(15_000);
  // The first page stays alive here, as if it had come back from the cache.
  await openPage(5).adopt();
  await until(isOver);
  assert.deepEqual([...new Set(sorted(site.readPosts()))], ids(100, 12));
  assert.ok(site.readPosts().length <= 13);
  assert.equal(first.page.problem, null);
  assertPace();
});

test('asks before starting next to unfinished work', async () => {
  site.fill('mira', 4, 100);
  site.fill('noor', 2, 900);
  const NOOR: Scope = { kind: 'creator', creatorId: 'noor' };
  stored.settings = { ...FILES_ONLY, autoStart: false };
  const page = openPage();
  assert.equal(await page.open(MIRA), 'opened');
  assert.equal(await page.open(MIRA), 'alreadyRunning');
  await until(isOver);
  assert.equal((await jobs())[0]?.ready, 8);

  assert.equal(await page.open(NOOR), 'unfinished');
  assert.equal(await page.open(MIRA), 'unfinished');
  assert.equal(await page.open(MIRA, 'join'), 'alreadyRunning');
  assert.equal((await jobs()).length, 1, 'asking changes nothing');

  assert.equal(await page.open(NOOR, 'join'), 'opened');
  assert.equal((await until(isOver)).length, 2);
  assert.equal(await page.open(MIRA, 'replace'), 'opened');
  assert.deepEqual((await jobs()).map((job) => job.scope), [MIRA]);
});

test('finished jobs make room without a question', async () => {
  const page = openPage();
  assert.equal(await page.open({ kind: 'creator', creatorId: 'silent' }), 'opened');
  await until(isOver);
  assert.equal(await page.open(MIRA), 'opened');
  assert.equal((await jobs()).length, 1);
});

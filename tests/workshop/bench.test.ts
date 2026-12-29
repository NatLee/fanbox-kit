import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import type { JobView } from '../../src/shared/jobs.ts';
import { createTabSaver, dispatchDuties } from '../../src/worker/tab-saver.ts';
import { createBench, type BenchTools, type BenchView } from '../../src/workshop/bench.ts';
import { memorySink } from '../../src/workshop/sinks.ts';
import { image, noHtml, postAnswer } from '../support/fanbox.ts';
import { DEFAULT_SETTINGS, savingRules } from '../../src/shared/settings.ts';
import {
  createWorker,
  direct,
  FILES_ONLY,
  openPost,
  resetWorker,
  stored,
} from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

const MINUTE = 60_000;
type Answer = (url: string, attempt: number) => { ms: number; status: number; cut?: boolean };

let world: World;
let starts: { url: string; at: number; running: number }[];
let failures: { url: string; at: number }[];
let running: number;
let handed: { name: string; text: string }[];

const saver = createTabSaver({
  ask: () => Promise.reject(new Error('no tab')),
  async close() {},
});
// Opening a tab is not simulated; the tests start benches themselves.
const askWorker = direct(createWorker({ ...saver, async wake() {} }, 'firefox-android'));

beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
  starts = [];
  failures = [];
  handed = [];
  running = 0;
});

/** One saving tab. `frozen` imitates Android suspending it. */
function openTab(answer: Answer, change: Partial<BenchTools> = {}) {
  const dispatch = direct(
    dispatchDuties(
      async () => savingRules(stored.settings),
      async () => ['direct', 'pack'],
    ),
  );
  const tab = { frozen: false, view: null as BenchView | null };
  const bench = createBench({
    askDispatch: (topic, data) => (tab.frozen ? new Promise(() => {}) : dispatch(topic, data)),
    async fetchFile(url, signal) {
      running++;
      const attempt = starts.filter((start) => start.url === url).length + 1;
      starts.push({ url, at: world.now(), running });
      const { ms, status, cut } = answer(url, attempt);
      try {
        await new Promise<void>((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
          world.after(ms, resolve);
        });
      } finally {
        running--;
      }
      if (status !== 200 || cut) failures.push({ url, at: world.now() });
      const headers = { 'Content-Length': cut ? '99' : '4' };
      return new Response('data', { status, headers });
    },
    openSink: async () => memorySink(),
    openArchive: () => Promise.reject(new Error('no archives in this test')),
    hold: () => () => {},
    async tidy() {},
    hand: (file, name) => void file.text().then((text) => handed.push({ name, text })),
    everySecond: (work) => world.every(1_000, () => !tab.frozen && work()),
    now: world.now,
    sleep: world.sleep,
    show: (view) => (tab.view = view),
    ...change,
  });
  void bench.run();
  return { ...bench, tab };
}

async function deliver(images: number, text = ''): Promise<number> {
  const opened = await openPost(askWorker);
  const body = { text, images: Array.from({ length: images }, (_, i) => image(`p${i + 1}`)) };
  const post = readPost(postAnswer({ body, coverImageUrl: '' }), noHtml);
  await opened.deliver(post);
  return opened.jobId;
}

async function finish(): Promise<JobView> {
  let last: JobView | undefined;
  const end = world.every(3_000, () => {
    void askWorker('jobs.view', null).then(({ jobs }) => (last = jobs[0]));
  });
  await world.runUntil(() => {
    if (!last) return false;
    const { waiting, starting, moving, retrying } = last.counts;
    return waiting + starting + moving + retrying === 0;
  });
  end();
  return last!;
}

function assertLimits(): void {
  starts.forEach((start, i) => {
    assert.ok(start.running <= 3, 'at most three at once');
    if (i > 0) assert.ok(start.at - starts[i - 1]!.at >= 1_000, 'interval');
    const failed = failures.filter(({ url, at }) => url === start.url && at <= start.at);
    const last = failed.at(-1);
    if (last) assert.ok(start.at - last.at >= 5 * MINUTE, 'cooldown');
    assert.ok(failed.length < 5, 'at most five attempts');
  });
}

test('hands every file to the browser within the same limits', async () => {
  await deliver(9);
  openTab(() => ({ ms: 15_000, status: 200 }));
  const job = await finish();
  assert.equal(job.counts.handed, 9);
  assert.equal(job.counts.done, 0, 'nothing is claimed to be saved');
  assert.equal(Math.max(...starts.map((start) => start.running)), 3);
  assert.deepEqual(handed[0], {
    name: 'Mira Vale - 2026-05-06 Harbour sketches - 001.png',
    text: 'data',
  });
  assertLimits();
});

test('hands over texts without fetching anything', async () => {
  stored.settings = { ...DEFAULT_SETTINGS, saving: FILES_ONLY.saving };
  await deliver(1, 'Good morning');
  openTab(() => ({ ms: 1_000, status: 200 }));
  const job = await finish();
  assert.equal(job.counts.handed, 2);
  assert.equal(starts.length, 1);
  const page = handed.find(({ name }) => name.endsWith('.html'));
  assert.equal(page?.name, 'Mira Vale - 2026-05-06 Harbour sketches - 002 Text.html');
  assert.match(page.text, /<p>Good morning<\/p>/);
  // The picture lies next to the page, under its joined name.
  assert.match(page.text, /src="\.\/Mira%20Vale%20-%202026-05-06%20Harbour%20sketches%20-%20001\.png"/);
});

test('two open tabs share the limits', async () => {
  await deliver(10);
  openTab(() => ({ ms: 15_000, status: 200 }));
  openTab(() => ({ ms: 15_000, status: 200 }));
  assert.equal((await finish()).counts.handed, 10);
  assert.equal(starts.length, 10);
  assertLimits();
});

test('failed and incomplete files wait five minutes', async () => {
  await deliver(4);
  openTab((url, attempt) => ({
    ms: 2_000,
    status: url.includes('p1') && attempt < 3 ? 503 : 200,
    cut: url.includes('p2') && attempt < 2,
  }));
  assert.equal((await finish()).counts.handed, 4);
  assert.equal(handed.length, 4);
  assertLimits();
});

test('stops after five attempts and reports the reason', async () => {
  await deliver(1);
  openTab(() => ({ ms: 100, status: 429 }));
  const job = await finish();
  assert.equal(starts.length, 5);
  assert.deepEqual(job.files[0]?.trouble, { code: 'server', detail: 'HTTP 429' });
  assertLimits();
});

test('a closed tab returns its files, and a new tab goes on', async () => {
  await deliver(5);
  const first = openTab(() => ({ ms: 40_000, status: 200 }));
  await world.pass(10_000);
  assert.equal(running, 3);
  first.leave();
  first.tab.frozen = true;
  await world.pass(100);
  assert.equal(running, 0);
  openTab(() => ({ ms: 5_000, status: 200 }));
  assert.equal((await finish()).counts.handed, 5);
});

test('a tab that vanished without a word is replaced after a while', async () => {
  await deliver(4);
  const first = openTab(() => ({ ms: 10 * MINUTE, status: 200 }));
  await world.pass(5_000);
  first.tab.frozen = true;
  const vanishedAt = world.now();
  running = 0;
  openTab(() => ({ ms: 3_000, status: 200 }));
  assert.equal((await finish()).counts.handed, 4);
  const later = starts.filter((start) => start.at > vanishedAt);
  const again = later.filter((start) => start.url === starts[0]!.url);
  assert.ok(again[0]!.at - vanishedAt >= 59_000);
});

test('remembers files as saved, but not as confirmed', async () => {
  await deliver(2);
  openTab(() => ({ ms: 500, status: 200 }));
  await finish();
  const entries = await askWorker('history.read', { after: null });
  assert.deepEqual(entries.map(({ confirmed }) => confirmed), [false, false]);

  stored.settings = { ...FILES_ONLY, saving: { ...FILES_ONLY.saving, skipSaved: true } };
  await deliver(3);
  const job = await finish();
  assert.deepEqual([job.counts.skipped, job.counts.handed], [2, 1]);
});

test('pause finishes what is under way and waits for the user', async () => {
  await deliver(8);
  const { tab, ...bench } = openTab(() => ({ ms: 20_000, status: 200 }));
  await world.pass(10_000);
  await askWorker('saving.pause', null);
  await world.pass(60 * MINUTE);
  assert.equal(starts.length, 3);
  assert.equal(handed.length, 3);
  assert.equal(tab.view?.hold, 'user');
  await bench.continue();
  assert.equal((await finish()).counts.handed, 8);
  assertLimits();
});

test('the daily limit holds in the saving tab, too', async () => {
  // Each file has four bytes.
  const dailyLimit = { on: true, gibibytes: 20 / 1024 ** 3 };
  stored.settings = { ...FILES_ONLY, saving: { ...FILES_ONLY.saving, dailyLimit } };
  await deliver(12);
  const { tab, ...bench } = openTab(() => ({ ms: 1_500, status: 200 }));
  await world.pass(30 * MINUTE);
  assert.equal(tab.view?.hold, 'quota');
  const today = starts.length;
  assert.ok(today >= 5 && today <= 7, String(today));
  assert.equal((await askWorker('jobs.view', null)).usedToday, today * 4);

  // Closing the tab and opening it on the next day changes nothing by itself.
  bench.leave();
  tab.frozen = true;
  await world.pass(24 * 60 * MINUTE);
  const next = openTab(() => ({ ms: 1_500, status: 200 }));
  await world.pass(MINUTE);
  assert.equal(starts.length, today);
  await next.continue();
  await world.pass(30 * MINUTE);
  assert.ok(starts.length > today);
  assertLimits();
});

test('stop ends the transfers before others may start', async () => {
  const jobId = await deliver(6);
  openTab(() => ({ ms: 60_000, status: 200 }));
  await world.pass(10_000);
  await askWorker('job.stop', { jobId });
  const job = await finish();
  assert.equal(job.counts.canceled, 6);
  assert.equal(running, 0);
  assert.equal(starts.length, 3);
  assert.equal(handed.length, 0);
});

test('a full disk is reported and not retried', async () => {
  await deliver(1);
  openTab(() => ({ ms: 100, status: 200 }), {
    openSink: async () => {
      throw new Error('quota exceeded');
    },
  });
  const job = await finish();
  assert.deepEqual(job.files[0]?.trouble, { code: 'disk', detail: 'quota exceeded' });
  assert.equal(starts.length, 1);
});

test('keeps a copy for saving again, but not forever', async () => {
  await deliver(1);
  const { tab } = openTab(() => ({ ms: 100, status: 200 }));
  await finish();
  assert.equal(tab.view?.items[0]?.state, 'handed');
  assert.ok(tab.view.items[0].file);
  await world.pass(11 * MINUTE);
  assert.equal(tab.view.items[0].file, null);
});

test('without the user, no tab is opened', async () => {
  await saver.wake(false);
  await assert.rejects(saver.wake(true), /no tab/);
});

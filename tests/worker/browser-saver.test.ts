import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { JobView } from '../../src/shared/jobs.ts';
import type { AskParty } from '../../src/shared/messages.ts';
import { createBrowserSaver, type DownloadsApi } from '../../src/worker/browser-saver.ts';
import type { Saver } from '../../src/worker/saver.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { image, noHtml, postAnswer } from '../support/fanbox.ts';
import type { TextContent } from '../../src/core/plan/task.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { createWorker, direct, openPost, resetWorker, stored } from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

type Item = chrome.downloads.DownloadItem;
/** How long an attempt takes and how it ends: null means success. */
type Course = (url: string, attempt: number) => { ms: number; error: string | null };

const MINUTE = 60_000;

/** The browser: keeps running while our worker comes and goes. */
class Browser implements DownloadsApi {
  items: Item[] = [];
  starts: { url: string; at: number; running: number }[] = [];
  failures: { url: string; at: number }[] = [];
  onChanged = () => {};
  onStart = () => {};
  /** Simulates the worker being stopped right after a download began. */
  forgetToAnswer = false;
  readonly #world: World;
  readonly #course: Course;

  constructor(world: World, course: Course) {
    this.#world = world;
    this.#course = course;
  }

  running(): number {
    return this.items.filter((item) => item.state === 'in_progress').length;
  }

  async download({ url, filename }: chrome.downloads.DownloadOptions): Promise<number> {
    if (filename?.includes('refuse')) throw new Error('Invalid filename');
    const id = this.items.length + 1;
    const attempt = this.starts.filter((start) => start.url === url).length + 1;
    const startTime = new Date(this.#world.now()).toISOString();
    const item = { id, url, filename, startTime, state: 'in_progress' } as Item;
    Object.assign(item, { bytesReceived: 10, totalBytes: 100, fileSize: 100 });
    this.items.push(item);
    this.starts.push({ url, at: this.#world.now(), running: this.running() });
    const { ms, error } = this.#course(url, attempt);
    this.#world.after(ms, () => {
      if (item.state === 'in_progress') this.#end(item, error);
    });
    this.onStart();
    if (this.forgetToAnswer) return new Promise(() => {});
    return id;
  }

  async search({ id, url }: chrome.downloads.DownloadQuery): Promise<Item[]> {
    return this.items.filter((item) => (id ? item.id === id : item.url === url));
  }

  async cancel(id: number): Promise<void> {
    const item = this.items.find((candidate) => candidate.id === id);
    if (item?.state === 'in_progress') this.#end(item, 'USER_CANCELED');
  }

  async erase({ id }: chrome.downloads.DownloadQuery): Promise<void> {
    const item = this.items.find((candidate) => candidate.id === id);
    if (item) item.id = -item.id;
  }

  #end(item: Item, error: string | null): void {
    item.state = error ? 'interrupted' : 'complete';
    if (error) {
      item.error = error as NonNullable<Item['error']>;
      this.failures.push({ url: item.url, at: this.#world.now() });
    }
    this.onChanged();
  }
}

let world: World;
let browser: Browser;
let saver: Saver;
let askWorker: AskParty<'worker'>;

/** The document that keeps blobs for the worker. */
let blobs: {
  opened: ({ url: string } & TextContent)[];
  closed: string[];
  rests: number;
  broken: boolean;
};

let killWorker = () => {};

function startWorker(): void {
  let cancel = () => {};
  let alive = true;
  // A stopped worker may have asked for something, but never hears the answer.
  const heard = async <T>(answer: Promise<T>): Promise<T> => {
    const value = await answer;
    return alive ? value : new Promise<never>(() => {});
  };
  const connection: DownloadsApi = {
    download: (options) => heard(browser.download(options)),
    search: (query) => heard(browser.search(query)),
    cancel: (id) => heard(browser.cancel(id)),
    erase: (query) => heard(browser.erase(query)),
  };
  killWorker = () => {
    alive = false;
    cancel();
  };
  const mine = createBrowserSaver(
    connection,
    (time) => {
      cancel();
      if (time !== null) {
        cancel = world.after(time - world.now(), () => void saver.wake(false));
      }
    },
    async () => ({}),
    {
      async open(text) {
        if (blobs.broken) throw new Error('no document');
        const url = `blob:test/${blobs.opened.length + 1}`;
        blobs.opened.push({ url, ...text });
        return heard(Promise.resolve(url));
      },
      async close(url) {
        blobs.closed.push(url);
      },
      async rest() {
        assert.equal(browser.running(), 0, 'no transfer may lose its blob');
        blobs.rests++;
      },
    },
  );
  saver = mine;
  browser.onChanged = () => void saver.wake(false);
  askWorker = direct(createWorker(saver));
}

async function restartWorker(): Promise<void> {
  killWorker();
  await disconnect();
  startWorker();
  void saver.wake(false);
}

beforeEach(() => {
  blobs = { opened: [], closed: [], rests: 0, broken: false };
  world = createWorld();
});

async function begin(course: Course, images: number, change = {}, text = ''): Promise<number> {
  await resetWorker(world);
  if (text !== '') stored.settings = DEFAULT_SETTINGS;
  browser = new Browser(world, course);
  startWorker();
  const { jobId, deliver } = await openPost(askWorker);
  const body = { text, images: Array.from({ length: images }, (_, i) => image(`p${i + 1}`)) };
  const post = readPost(postAnswer({ body, coverImageUrl: '', ...change }), noHtml);
  void deliver(post);
  return jobId;
}

async function view(): Promise<JobView> {
  return (await askWorker('jobs.view', null)).jobs[0]!;
}

/** Runs until every file has reached a final state. */
async function finish(limitMs?: number): Promise<JobView> {
  let last: JobView | undefined;
  const watch = world.every(5_000, () => void view().then((job) => (last = job)));
  await world.runUntil(() => {
    if (!last) return false;
    const { waiting, starting, moving, retrying } = last.counts;
    return waiting + starting + moving + retrying === 0 && last.files.length > 0;
  }, limitMs);
  watch();
  return last!;
}

function assertLimits(): void {
  browser.starts.forEach((start, i) => {
    assert.ok(start.running <= 3, 'at most three at once');
    if (i > 0) assert.ok(start.at - browser.starts[i - 1]!.at >= 1_000, 'interval');
    const failedBefore = browser.failures.filter(
      (failure) => failure.url === start.url && failure.at <= start.at,
    );
    const last = failedBefore.at(-1);
    if (last) assert.ok(start.at - last.at >= 5 * MINUTE, 'cooldown');
    assert.ok(failedBefore.length < 5, 'at most five attempts');
  });
}

test('saves every file once, never more than three at a time', async () => {
  await begin(() => ({ ms: 20_000, error: null }), 12);
  const job = await finish();
  assert.equal(job.counts.done, 12);
  assert.equal(browser.starts.length, 12);
  assert.equal(Math.max(...browser.starts.map((start) => start.running)), 3);
  assertLimits();
});

test('uses the planned folders and never overwrites', async () => {
  await begin(() => ({ ms: 10, error: null }), 1);
  await finish();
  assert.equal(browser.items[0]?.filename, 'Mira Vale/2026-05-06 Harbour sketches/001.png');
});

test('keeps the limits while files fail at random', async () => {
  await begin((url, attempt) => {
    const lucky = (url.length * 7 + url.charCodeAt(url.length - 5) + attempt * 3) % 4 !== 0;
    return { ms: 4_000, error: lucky ? null : 'SERVER_FAILED' };
  }, 20);
  const job = await finish();
  assert.equal(job.counts.done + job.counts.failed, 20);
  assert.ok(browser.failures.length > 0);
  assertLimits();
});

test('gives up after five attempts and tells why; the user may start a new round', async () => {
  let broken = true;
  const jobId = await begin(() => ({ ms: 500, error: broken ? 'SERVER_FORBIDDEN' : null }), 1);
  const job = await finish();
  assert.equal(browser.starts.length, 5);
  assert.equal(job.files[0]?.trouble?.code, 'forbidden');
  assertLimits();

  broken = false;
  const lastFailure = browser.failures.at(-1)!.at;
  void askWorker('job.retry', { jobId });
  assert.equal((await finish()).counts.done, 1);
  assert.ok(browser.starts[5]!.at - lastFailure >= 5 * MINUTE);
});

test('a cover that does not exist in full size is saved smaller', async () => {
  await begin((url) => ({ ms: 500, error: url.includes('/c/') ? null : 'SERVER_BAD_CONTENT' }), 0, {
    body: null,
    coverImageUrl: 'https://pixiv.pximg.net/c/1200x630/fanbox/cover.jpeg',
  });
  assert.equal((await finish(MINUTE)).counts.done, 1);
  assert.equal(browser.starts.length, 2);
});

test('survives being stopped at any moment without losing or repeating files', async () => {
  await begin(() => ({ ms: 9_000, error: null }), 10);
  for (let i = 0; i < 40; i++) void world.sleep(i * 700).then(restartWorker);
  // The most awkward moment: right after a download began.
  let kills = 0;
  browser.onStart = () => {
    if (++kills % 2 === 0) void restartWorker();
  };
  const job = await finish();
  assert.ok(kills > 0);
  assert.equal(job.counts.done, 10);
  assert.equal(new Set(browser.starts.map((start) => start.url)).size, 10);
  assert.equal(browser.starts.length, 10);
  assertLimits();
});

test('finds a download again whose number was never stored', async () => {
  await begin(() => ({ ms: 9_000, error: null }), 1);
  browser.forgetToAnswer = true;
  await world.pass(2_000);
  assert.equal(browser.starts.length, 1);
  browser.forgetToAnswer = false;
  await restartWorker();
  assert.equal((await finish()).counts.done, 1);
  assert.equal(browser.starts.length, 1);
});

test('saves the text of a post through a blob and gives it back', async () => {
  await begin(() => ({ ms: 500, error: null }), 2, {}, 'Good morning');
  const job = await finish();
  assert.equal(job.counts.done, 3);
  const item = browser.items.find(({ url }) => url.startsWith('blob:'));
  assert.equal(item?.filename, 'Mira Vale/2026-05-06 Harbour sketches/003 Text.html');
  assert.equal(blobs.opened.length, 1);
  assert.equal(blobs.opened[0]?.type, 'text/html');
  assert.match(blobs.opened[0].content, /src="\.\/001\.png"/);
  assert.deepEqual(blobs.closed, [blobs.opened[0].url]);
  assert.ok(blobs.rests > 0);
});

test('a text survives a stopped worker, wherever it was', async () => {
  await begin(() => ({ ms: 2_000, error: null }), 1, {}, 'Good morning');
  let kills = 0;
  browser.onStart = () => {
    if (++kills < 3) void restartWorker();
  };
  for (let i = 1; i < 30; i++) void world.sleep(i * 130).then(restartWorker);
  const job = await finish();
  assert.equal(job.counts.done, 2);
  assert.equal(browser.items.filter(({ url }) => url.startsWith('blob:')).length, 1);
});

test('a text that cannot be prepared is tried again later', async () => {
  await begin(() => ({ ms: 500, error: null }), 0, {}, 'Good morning');
  blobs.broken = true;
  await world.pass(MINUTE);
  assert.equal((await view()).counts.retrying, 1);
  blobs.broken = false;
  assert.equal((await finish()).counts.done, 1);
});

test('stop cancels running files and starts no others', async () => {
  const jobId = await begin(() => ({ ms: 60_000, error: null }), 8);
  await world.pass(10_000);
  assert.equal(browser.running(), 3);
  void askWorker('job.stop', { jobId });
  const job = await finish();
  assert.equal(job.counts.canceled, 8);
  assert.equal(browser.running(), 0);
  assert.equal(browser.starts.length, 3);
});

test('a file the user cancels in the browser is left alone, the others go on', async () => {
  await begin(() => ({ ms: 20_000, error: null }), 5);
  await world.pass(5_000);
  await browser.cancel(1);
  const job = await finish();
  assert.deepEqual([job.counts.canceled, job.counts.done], [1, 4]);
  assert.equal(browser.starts.length, 5);
});

test('shows the progress only the browser knows', async () => {
  await begin(() => ({ ms: 60_000, error: null }), 1);
  await world.pass(5_000);
  const [file] = (await view()).files;
  assert.deepEqual([file?.state, file?.received, file?.total], ['moving', 10, 100]);
});

test('a refusal by the browser is reported and not repeated', async () => {
  await begin(() => ({ ms: 1, error: null }), 1, { title: 'refuse' });
  const job = await finish();
  assert.equal(job.files[0]?.trouble?.code, 'refused');
});

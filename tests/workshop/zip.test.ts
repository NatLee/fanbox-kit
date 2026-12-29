import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { unzipSync } from 'fflate';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import type { JobView } from '../../src/shared/jobs.ts';
import type { AskParty } from '../../src/shared/messages.ts';
import { DEFAULT_SETTINGS, savingRules, type Settings } from '../../src/shared/settings.ts';
import { createBrowserSaver, type DownloadsApi } from '../../src/worker/browser-saver.ts';
import type { Saver } from '../../src/worker/saver.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { dispatchDuties } from '../../src/worker/tab-saver.ts';
import { createBench } from '../../src/workshop/bench.ts';
import { createKept } from '../../src/workshop/kept.ts';
import { memorySink } from '../../src/workshop/sinks.ts';
import { image, noHtml, postAnswer } from '../support/fanbox.ts';
import { installPrivateStorage, type PrivateStorage } from '../support/private-storage.ts';
import {
  createWorker,
  direct,
  FILES_ONLY,
  openPost,
  resetWorker,
  stored,
} from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

type Item = chrome.downloads.DownloadItem;
type Platform = 'chrome' | 'firefox-android';
/** What the server does with an attempt. Every address has its own content. */
type Course = (
  url: string,
  attempt: number,
) => { status?: number; size?: number; hidden?: boolean; ms?: number };

const MINUTE = 60_000;
const PLATFORMS = ['chrome', 'firefox-android'] as const;

let world: World;
let storage: PrivateStorage;
let course: Course;
let requests: { url: string; at: number; good: boolean; by: 'us' | 'browser' }[];
let running: number;
let most: number;
/** What ended up on the disk, by name. */
let disk: { name: string; content: Uint8Array }[];
let askWorker: AskParty<'worker'>;
let killWorkshop: () => void;
let startWorkshop: () => void;
let refuseArchives: boolean;

beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
  storage = installPrivateStorage(world.now);
  course = () => ({});
  requests = [];
  disk = [];
  running = 0;
  most = 0;
  refuseArchives = false;
});

function useZip(change: Partial<Settings['saving']> = {}, contents = FILES_ONLY.contents): void {
  const saving = { ...DEFAULT_SETTINGS.saving, zip: true, singleZip: false, ...change };
  stored.settings = { ...DEFAULT_SETTINGS, contents, saving };
}

const contentOf = (url: string, size = 100) =>
  new Uint8Array(Buffer.from(`${url} `.repeat(Math.ceil(size / url.length))).subarray(0, size));

/** One request to the server, whoever makes it. */
async function request(url: string, by: 'us' | 'browser', signal?: AbortSignal) {
  const attempt = requests.filter((entry) => entry.url === url).length + 1;
  const { status = 200, size = 100, hidden = false, ms = 1_500 } = course(url, attempt);
  requests.push({ url, at: world.now(), good: status === 200, by });
  most = Math.max(most, ++running);
  try {
    await new Promise<void>((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason));
      world.after(ms, resolve);
    });
  } finally {
    running--;
  }
  return { status, content: contentOf(url, size), hidden };
}

function setUp(platform: Platform): void {
  const lanes = platform === 'chrome' ? (['pack'] as const) : (['direct', 'pack'] as const);
  let saver: Saver = {
    // The saving tab on Android is open already and only has to be told.
    async wake(asked) {
      if (asked) ring?.();
    },
    refine: async (overview) => overview,
  };
  const rules = async () => savingRules(stored.settings);
  const duties = dispatchDuties(
    rules,
    async () => lanes,
    () => void saver.wake(false),
  );

  let ring: (() => void) | null = null;
  let kept = createKept(direct(duties));
  startWorkshop = () => {
    let alive = true;
    const own = new AbortController();
    const asked = direct(duties);
    const askDispatch: AskParty<'dispatch'> = (topic, data) =>
      alive ? asked(topic, data) : new Promise(() => {});
    kept = createKept(askDispatch);
    const bench = createBench({
      askDispatch,
      async fetchFile(url, signal) {
        const both = AbortSignal.any([signal, own.signal]);
        const { status, content, hidden } = await request(url, 'us', both);
        const headers = hidden ? {} : { 'Content-Length': String(content.length) };
        return new Response(content, { status, headers });
      },
      openSink: async (task) => (task.mode === 'pack' ? kept.keep(task.id) : memorySink()),
      openArchive: kept.open,
      hold: kept.hold,
      tidy: kept.tidy,
      hand: (file, name) =>
        void file.arrayBuffer().then((content) => {
          disk.push({ name, content: new Uint8Array(content) });
        }),
      everySecond: (work) => world.every(1_000, () => alive && work()),
      now: world.now,
      sleep: world.sleep,
      show() {},
    });
    killWorkshop = () => {
      alive = false;
      own.abort(new Error('gone'));
      ring = null;
    };
    ring = bench.ring;
    void bench.run();
  };

  if (platform === 'chrome') saver = createDesktopSaver();
  else startWorkshop();
  askWorker = direct(createWorker(saver, platform));

  function createDesktopSaver(): Saver {
    const items: Item[] = [];
    const blobs = new Map<string, Blob>();
    const end = (item: Item, error?: Item['error']) => {
      if (item.state !== 'in_progress') return;
      item.state = error ? 'interrupted' : 'complete';
      if (error) item.error = error;
      void saver.wake(false);
    };
    const downloads: DownloadsApi = {
      async download({ url, filename }) {
        const startTime = new Date(world.now()).toISOString();
        const id = items.length + 1;
        const item = { id, url, filename, startTime, state: 'in_progress' } as Item;
        Object.assign(item, { bytesReceived: 0, totalBytes: -1, fileSize: -1 });
        items.push(item);
        void (async () => {
          const blob = blobs.get(url);
          if (blob) await world.sleep(200);
          const { status, content } = blob
            ? { status: 200, content: new Uint8Array(await blob.arrayBuffer()) }
            : await request(url, 'browser');
          if (blob && refuseArchives) return end(item, 'USER_CANCELED');
          if (status !== 200) return end(item, 'SERVER_FAILED');
          disk.push({ name: filename!, content });
          item.bytesReceived = item.fileSize = content.length;
          end(item);
        })();
        return id;
      },
      search: async ({ id, url }) => items.filter((item) => (id ? item.id === id : item.url === url)),
      cancel: async (id) => end(items[id - 1]!, 'USER_CANCELED'),
      async pause() {},
      async resume() {},
      async erase() {},
    };
    let cancel = () => {};
    const mine: Saver = createBrowserSaver(
      downloads,
      (time) => {
        cancel();
        if (time !== null) cancel = world.after(time - world.now(), () => void saver.wake(false));
      },
      async () => ({}),
      {
        open: () => Promise.reject(new Error('texts are packed here')),
        async openArchive(entries) {
          const opened = await kept.open(entries);
          if (!(opened instanceof Blob)) return opened;
          const url = `blob:test/${blobs.size + 1}`;
          blobs.set(url, opened);
          return { url };
        },
        async close(url) {
          blobs.delete(url);
        },
        async pack() {
          if (ring) ring();
          else startWorkshop();
        },
        tidy: () => kept.tidy(),
        async rest() {},
      },
      rules,
    );
    return mine;
  }
}

async function save(images: number, text = '', id = '501'): Promise<number> {
  const { jobId, deliver } = await openPost(askWorker, id);
  const pictures = Array.from({ length: images }, (_, i) => image(`p${i + 1}`));
  const post = readPost(
    postAnswer({ id, coverImageUrl: '', body: { text, images: pictures } }),
    noHtml,
  );
  await deliver(post);
  return jobId;
}

async function view(): Promise<JobView> {
  return (await askWorker('jobs.view', null)).jobs[0]!;
}

async function finish(): Promise<JobView> {
  let last: JobView | undefined;
  const end = world.every(2_000, () => void view().then((job) => (last = job)));
  await world.runUntil(() => {
    if (!last) return false;
    const { waiting, starting, moving, retrying } = last.counts;
    return waiting + starting + moving + retrying === 0;
  });
  end();
  return last!;
}

const archives = () => disk.filter(({ name }) => name.endsWith('.zip'));
const singles = () => disk.filter(({ name }) => !name.endsWith('.zip'));

/** Everything on the disk after unpacking all archives. */
function unpacked(): Map<string, Uint8Array> {
  const all = new Map<string, Uint8Array>();
  for (const { name, content } of disk) {
    const files = name.endsWith('.zip') ? unzipSync(content) : { [name]: content };
    for (const [path, file] of Object.entries(files)) {
      assert.ok(!all.has(path), `${path} twice`);
      all.set(path, file);
    }
  }
  return all;
}

/** Checks that each picture exists exactly once with the right content. */
function assertPictures(count: number, sizeOf: (index: number) => number = () => 100): void {
  const files = unpacked();
  for (let i = 1; i <= count; i++) {
    const number = String(i).padStart(3, '0');
    const [found, ...others] = [...files].filter(([path]) => path.endsWith(`${number}.png`));
    assert.ok(found, `${number}.png is missing`);
    assert.equal(others.length, 0);
    const url = `https://downloads.fanbox.cc/images/post/501/p${i}.png`;
    assert.deepEqual(Buffer.from(found[1]), Buffer.from(contentOf(url, sizeOf(i))));
  }
}

function assertLimits(): void {
  assert.ok(most <= 3, `${most} at once`);
  requests.forEach((entry, i) => {
    if (i > 0) assert.ok(entry.at - requests[i - 1]!.at >= 1_000, 'interval');
    const failed = requests.slice(0, i).filter(({ url, good }) => url === entry.url && !good);
    const last = failed.at(-1);
    if (last) assert.ok(entry.at - last.at >= 5 * MINUTE, 'cooldown');
    assert.ok(failed.length < 5, 'at most five attempts');
  });
}

for (const platform of PLATFORMS) {
  const confirmed = platform === 'chrome';
  const end = confirmed ? 'done' : 'handed';

  test(`${platform}: default settings save one archive with folders, texts and all contents`, async () => {
    setUp(platform);
    stored.settings = DEFAULT_SETTINGS;
    await save(7, 'Good morning');
    const job = await finish();
    assert.deepEqual(archives().map(({ name }) => name), [
      'Mira Vale - Harbour sketches 2026-03-04.zip',
    ]);
    assert.equal(singles().length, 0);
    assertPictures(7);
    const page = unpacked().get('Mira Vale/2026-05-06 Harbour sketches/008 Text.html');
    assert.match(new TextDecoder().decode(page), /src="\.\/001\.png"/);

    // Seven pictures, the text, and the archive itself.
    assert.equal(job.counts[end], 9);
    const history = await askWorker('history.read', { after: null });
    assert.equal(history.length, 8, 'the archive is not a file of the post');
    assert.ok(history.every((entry) => entry.confirmed === confirmed));
    assertLimits();
    await world.pass(15 * MINUTE);
    assert.equal(storage.files.size, 0, 'nothing is left in the browser');
  });

  test(`${platform}: an archived page links only to newly saved pictures`, async () => {
    setUp(platform);
    useZip({ zip: false });
    await save(1);
    await finish();
    const [first] = await askWorker('history.read', { after: null });

    disk = [];
    useZip({ skipSaved: true }, DEFAULT_SETTINGS.contents);
    await save(2, 'A second picture');
    const job = await finish();
    assert.equal(job.counts.skipped, 1);
    assert.equal(requests.length, 2, 'the first picture was not fetched again');
    assert.equal(archives().length, 1);
    assert.equal(singles().length, 0);
    const files = unpacked();
    const folder = 'Mira Vale/2026-05-06 Harbour sketches/';
    assert.equal(files.size, 2);
    assert.ok(files.has(folder + '002.png'));
    const page = new TextDecoder().decode(files.get(folder + '003 Text.html'));
    assert.doesNotMatch(page, /001\.png/);
    assert.match(page, /p1\.png \(not saved\)/);
    assert.match(page, /src="\.\/002\.png"/);
    const history = await askWorker('history.read', { after: null });
    assert.equal(history.length, 3);
    assert.deepEqual(history.find((entry) => entry.assetKey === 'image:p1'), first);
  });

  test(`${platform}: single ZIP ignores the previous split size and saves just once`, async () => {
    setUp(platform);
    useZip({ singleZip: true, zipGibibytes: 1_300 / 1024 ** 3 });
    await save(17);
    await finish();
    assert.equal(archives().length, 1);
    assert.equal(singles().length, 0);
    assertPictures(17);
    assert.equal(requests.length, 17);
    assertLimits();
  });

  test(`${platform}: large jobs are split, and no file is lost`, async () => {
    setUp(platform);
    useZip({ zipGibibytes: 1_300 / 1024 ** 3 });
    await save(17);
    await finish();
    assert.ok(archives().length > 2);
    for (const { content } of archives()) assert.ok(content.length <= 1_300);
    assert.equal(new Set(archives().map(({ name }) => name)).size, archives().length);
    assertPictures(17);
    assert.equal(requests.length, 17);
  });

  test(`${platform}: files that are too large are saved by themselves`, async () => {
    setUp(platform);
    useZip({ zipGibibytes: 1_300 / 1024 ** 3 });
    // One announces its size, the other does not.
    const sizeOf = (index: number) => (index === 2 || index === 4 ? 5_000 : 100);
    course = (url) => {
      const index = Number(/p(\d+)\.png/.exec(url)?.[1]);
      return { size: sizeOf(index), hidden: index === 4 };
    };
    await save(6);
    await finish();
    assert.equal(singles().length, 2);
    assertPictures(6, sizeOf);
    assertLimits();
  });

  test(`${platform}: the last attempt does without the archive`, async () => {
    setUp(platform);
    useZip();
    course = (url, attempt) => ({ status: url.includes('p3') && attempt < 5 ? 503 : 200 });
    await save(5);
    const job = await finish();
    assert.equal(singles().length, 1);
    assertPictures(5);
    assert.equal(job.counts.failed, 0);
    const tries = requests.filter(({ url }) => url.includes('p3'));
    assert.equal(tries.length, 5);
    if (confirmed) assert.deepEqual(tries.map(({ by }) => by), ['us', 'us', 'us', 'us', 'browser']);
    assertLimits();
  });

  test(`${platform}: a file that is missing does not hold back the others`, async () => {
    setUp(platform);
    useZip();
    course = (url) => ({ status: url.includes('p2') ? 404 : 200 });
    await save(4);
    const job = await finish();
    assert.equal(job.counts.failed, 1);
    assert.equal(archives().length, 1);
    assert.equal(unpacked().size, 3);
  });

  test(`${platform}: without space for packing, files are saved directly`, async () => {
    setUp(platform);
    useZip();
    storage.full = true;
    await save(4);
    await finish();
    assert.equal(archives().length, 0);
    assert.equal(singles().length, 4);
    assertPicturesFlatOrNot(4);
    assertLimits();
  });

  test(`${platform}: goes on after everything was interrupted`, async () => {
    setUp(platform);
    useZip();
    await save(12);
    await world.pass(9_000);
    const packed = (await view()).counts.packed;
    assert.ok(packed > 0 && packed < 12);
    killWorkshop();
    await disconnect();
    if (platform === 'firefox-android') startWorkshop();
    await finish();
    assert.equal(archives().length, 1);
    assertPictures(12);
    // Only what was under way is fetched again.
    assert.ok(requests.length <= 15, String(requests.length));
    assertLimits();
  });

  test(`${platform}: contents that disappeared are fetched again`, async () => {
    setUp(platform);
    useZip();
    await save(6);
    await world.runUntil(() => storage.files.size === 4);
    const [lost] = storage.files.keys();
    storage.files.delete(lost!);
    await finish();
    assertPictures(6);
    assert.equal(requests.length, 7);
  });

  test(`${platform}: missing contents rejoin the same single ZIP before it is saved`, async () => {
    setUp(platform);
    useZip({ singleZip: true });
    await save(6);
    await world.runUntil(() => storage.files.size === 4);
    const [lost] = storage.files.keys();
    storage.files.delete(lost!);
    const job = await finish();
    assert.deepEqual(archives().map(({ name }) => name), [
      'Mira Vale - Harbour sketches 2026-03-04.zip',
    ]);
    assertPictures(6);
    assert.equal(job.counts.packed, 0);
    assert.equal((await askWorker('jobs.view', null)).historySize, 6);
    assert.equal(requests.length, 7);
    assertLimits();
  });

  test(`${platform}: stop still saves what was packed`, async () => {
    setUp(platform);
    useZip();
    const jobId = await save(12);
    await world.pass(9_000);
    await askWorker('job.stop', { jobId });
    const job = await finish();
    assert.equal(archives().length, 1);
    const inside = unpacked().size;
    assert.ok(inside > 0 && inside < 12);
    assert.equal(job.counts.canceled, 12 - inside);
    assert.equal(job.counts.packed, 0);
  });

  test(`${platform}: a replaced job leaves nothing behind`, async () => {
    setUp(platform);
    useZip();
    await save(12);
    await world.pass(9_000);
    const scope = { kind: 'creator', creatorId: 'mira' } as const;
    await askWorker('job.open', { scope, mode: 'replace', runner: 'x' });
    await world.pass(20 * MINUTE);
    assert.equal(disk.length, 0);
    await save(1, '', '502');
    await world.pass(20 * MINUTE);
    assert.equal(archives().length, 1);
    assert.equal(storage.files.size, 0);
  });

  test(`${platform}: the daily limit and a pause also hold for packing`, async () => {
    setUp(platform);
    useZip({ dailyLimit: { on: true, gibibytes: 500 / 1024 ** 3 } });
    await save(12);
    await world.pass(30 * MINUTE);
    assert.equal((await askWorker('jobs.view', null)).hold, 'quota');
    assert.ok(requests.length >= 5 && requests.length <= 7);
    const today = requests.length;
    await world.pass(24 * 60 * MINUTE);
    assert.equal(requests.length, today);
    useZip({ dailyLimit: { on: false, gibibytes: 10 } });
    await askWorker('saving.continue', null);
    // On Android the panel would wake the tab.
    if (platform === 'firefox-android') {
      killWorkshop();
      startWorkshop();
    }
    await finish();
    assertPictures(12);
    assert.equal(archives().length, 1);
  });
}

/** Without archives Android has no folders, so only names are compared. */
function assertPicturesFlatOrNot(count: number): void {
  const names = singles().map(({ name }) => name.slice(-7)).sort();
  assert.deepEqual(names, Array.from({ length: count }, (_, i) => `00${i + 1}.png`));
}

test('an archive the user canceled can be saved later without fetching again', async () => {
  setUp('chrome');
  useZip();
  refuseArchives = true;
  const jobId = await save(5);
  const job = await finish();
  assert.deepEqual([job.counts.packed, job.counts.canceled], [5, 1]);
  assert.equal(disk.length, 0);
  assert.equal((await askWorker('jobs.view', null)).historySize, 0, 'not saved yet');

  refuseArchives = false;
  const archive = job.files.find((file) => file.kind === 'archive')!;
  await askWorker('files.again', { jobId, taskIds: [archive.id] });
  await finish();
  assertPictures(5);
  assert.equal(requests.length, 5);
});

test('a canceled single ZIP is available for retry even when its files fill the panel', async () => {
  setUp('chrome');
  useZip({ singleZip: true });
  refuseArchives = true;
  const jobId = await save(100);
  const job = await finish();
  assert.equal(job.counts.packed, 100);
  assert.equal((await askWorker('jobs.view', null)).historySize, 0);
  const archive = job.files.find((file) => file.kind === 'archive');
  assert.equal(archive?.state, 'canceled');

  refuseArchives = false;
  await askWorker('files.again', { jobId, taskIds: [archive.id] });
  await finish();
  assert.equal(archives().length, 1);
  assertPictures(100);
  assert.equal(requests.length, 100);
  assert.equal((await askWorker('jobs.view', null)).historySize, 100);
});

test('repairing a canceled single ZIP keeps a separate retry out of it', async () => {
  setUp('chrome');
  useZip({ singleZip: true });
  course = (url) => ({ status: url.includes('p3.') ? 404 : 200 });
  refuseArchives = true;
  const jobId = await save(3);
  const job = await finish();
  const archive = job.files.find((file) => file.kind === 'archive')!;
  const failed = job.files.find((file) => file.state === 'failed')!;
  const [lost] = storage.files.keys();
  storage.files.delete(lost!);

  refuseArchives = false;
  course = () => ({});
  await askWorker('files.again', { jobId, taskIds: [archive.id, failed.id] });
  await finish();
  assertPictures(3);
  const folders = archives().map(({ name, content }) => ({
    name,
    files: Object.keys(unzipSync(content)).map((path) => path.split('/').at(-1)),
  }));
  assert.deepEqual(folders, [
    { name: archive.name, files: ['001.png', '002.png'] },
    { name: 'Mira Vale - Harbour sketches 2026-03-04 (2).zip', files: ['003.png'] },
  ]);
  assert.equal(requests.length, 5);
  assertLimits();
});

test('a single ZIP with no recoverable files leaves no empty archive or history', async () => {
  setUp('chrome');
  useZip({ singleZip: true });
  refuseArchives = true;
  const jobId = await save(3);
  const archive = (await finish()).files.find((file) => file.kind === 'archive')!;
  storage.files.clear();
  refuseArchives = false;
  course = () => ({ status: 404 });
  await askWorker('files.again', { jobId, taskIds: [archive.id] });
  const job = await finish();
  assert.equal(job.counts.failed, 3);
  assert.equal(job.counts.packed, 0);
  assert.equal(archives().length, 0);
  assert.equal((await askWorker('jobs.view', null)).historySize, 0);
  assertLimits();
});

test('packing leaves long downloads of the browser alone', async () => {
  setUp('chrome');
  // The browser reports nothing for half an hour, which is no reason to worry.
  course = (url) => ({ ms: url.includes('p1.') ? 30 * MINUTE : 1_500 });
  useZip({ zip: false });
  await save(1);
  await world.pass(2_000);
  useZip({ skipSaved: false });
  course = (url) => ({ ms: url.includes('p1.') ? 1_500 : 50_000 });
  await save(6, '', '502');
  await world.pass(3 * 60 * MINUTE);
  const { jobs } = await askWorker('jobs.view', null);
  assert.ok(jobs.every((job) => job.counts.failed === 0));
  assert.equal(singles().length, 1);
  assert.equal(archives().length, 1);
  assert.equal(requests.filter(({ by }) => by === 'browser').length, 1);
  assertLimits();
});

test('a saved archive can be made anew', async () => {
  setUp('chrome');
  useZip();
  const jobId = await save(3);
  const archive = (await finish()).files.find((file) => file.kind === 'archive')!;
  disk = [];
  await askWorker('files.again', { jobId, taskIds: [archive.id] });
  await finish();
  assertPictures(3);
  assert.deepEqual(archives().map(({ name }) => name), [
    'Mira Vale - Harbour sketches 2026-03-04 (2).zip',
  ]);
});

test('a fresh ZIP includes previously saved files by default', async () => {
  setUp('chrome');
  stored.settings = DEFAULT_SETTINGS;
  await save(2, 'Good morning');
  await finish();
  disk = [];
  await save(2, 'Good morning');
  const job = await finish();
  assert.equal(job.counts.skipped, 0);
  assert.equal(archives().length, 1);
  assertPictures(2);
  assert.equal(unpacked().size, 3);
});

test('files saved before are left out of archives when requested', async () => {
  setUp('chrome');
  useZip({ skipSaved: true });
  await save(3);
  await finish();
  disk = [];
  await save(5);
  const job = await finish();
  assert.equal(job.counts.skipped, 3);
  assert.equal(unpacked().size, 2);
  // Nothing new at all: no empty archive.
  disk = [];
  await save(5);
  await finish();
  assert.equal(disk.length, 0);
});

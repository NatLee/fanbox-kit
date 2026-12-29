import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync, zipSync } from 'fflate';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { savingRules } from '../../src/shared/settings.ts';
import { dispatchDuties } from '../../src/worker/tab-saver.ts';
import { carry, type Tools } from '../../src/workshop/carry.ts';
import { createKept } from '../../src/workshop/kept.ts';
import { memorySink } from '../../src/workshop/sinks.ts';
import { file, image, noHtml, postAnswer } from '../support/fanbox.ts';
import { installPrivateStorage } from '../support/private-storage.ts';
import {
  createWorker,
  direct,
  FILES_ONLY,
  idleSaver,
  openPost,
  resetWorker,
  stored,
} from '../support/worker.ts';
import { createWorld } from '../support/world.ts';

const picture = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0, 255);
const brushes = new Uint8Array(zipSync({ 'ink/brush.bin': Uint8Array.of(0, 255, 1, 128) }));
const notes = new TextEncoder().encode('How to use the brushes');
const sources = new Map([
  ['https://downloads.fanbox.cc/images/post/501/ink.png', picture],
  ['https://downloads.fanbox.cc/files/post/501/set.zip', brushes],
  ['https://downloads.fanbox.cc/files/post/501/guide.txt', notes],
]);

const body = {
  blocks: [
    { type: 'image', imageId: 'ink' },
    { type: 'file', fileId: 'set' },
    { type: 'file', fileId: 'guide' },
  ],
  imageMap: { ink: image('ink') },
  fileMap: {
    set: { ...file('set', 'Brush set', 'zip'), size: brushes.length },
    guide: { ...file('guide', 'Notes', 'txt'), size: notes.length },
  },
};

test('the preview counts the creator archive separately and sums only reported sizes', async () => {
  await resetWorker(createWorld());
  stored.settings = { ...FILES_ONLY, autoStart: false };
  const askWorker = direct(createWorker(idleSaver));
  const { deliver } = await openPost(askWorker);
  await deliver(readPost(postAnswer({ type: 'article', coverImageUrl: '', body }), noHtml));
  const [review] = (await askWorker('jobs.view', null)).jobs;
  assert.equal(review?.ready, 3);
  assert.deepEqual(review.readyFiles, {
    groups: { image: 1, archive: 1, other: 1 },
    known: 2,
    bytes: brushes.length + notes.length,
  });
});

/** The saving tab can process both direct downloads and archives. */
async function saveArticle(zip: boolean) {
  const world = createWorld();
  await resetWorker(world);
  installPrivateStorage(world.now);
  stored.settings = { ...FILES_ONLY, saving: { ...FILES_ONLY.saving, zip } };
  const askWorker = direct(createWorker(idleSaver, 'firefox-android'));
  const { deliver } = await openPost(askWorker);
  await deliver(readPost(postAnswer({ type: 'article', coverImageUrl: '', body }), noHtml));

  const rules = savingRules(stored.settings);
  const askDispatch = direct(dispatchDuties(async () => rules, async () => ['direct', 'pack']));
  const kept = createKept(askDispatch);
  const handed: { name: string; file: Blob }[] = [];
  const requested: string[] = [];
  const tools: Tools = {
    askDispatch,
    async fetchFile(url) {
      requested.push(url);
      const bytes = sources.get(url);
      assert.ok(bytes, url);
      return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
    },
    openSink: async (task) => (task.mode === 'pack' ? kept.keep(task.id) : memorySink()),
    openArchive: kept.open,
    hand: (file, name) => handed.push({ name, file }),
    everySecond: (work) => world.every(1_000, work),
    now: world.now,
  };

  for (;;) {
    const next = await askDispatch('task.claim', null);
    if (next.kind === 'idle') break;
    if (next.kind === 'wait') {
      await world.pass(next.until - world.now());
      continue;
    }
    assert.equal(next.kind, 'start');
    const packing = zip && next.task.kind !== 'archive';
    assert.equal(next.task.mode, packing ? 'pack' : 'direct');
    const { outcome } = await carry(tools, next, new AbortController().signal, () => {});
    assert.equal(outcome.kind, packing ? 'packed' : 'saved');
  }
  assert.deepEqual(requested, [...sources.keys()]);
  const history = await askWorker('history.read', { after: null });
  assert.deepEqual(history.map((entry) => entry.assetKey), ['file:guide', 'file:set', 'image:ink']);
  return handed;
}

test('direct downloads hand over the inline image, original ZIP and notes separately', async () => {
  const files = await saveArticle(false);
  const prefix = 'Mira Vale - 2026-05-06 Harbour sketches - ';
  assert.deepEqual(files.map(({ name }) => name), [
    prefix + '001.png',
    prefix + '002 Brush set.zip',
    prefix + '003 Notes.txt',
  ]);
  const contents = await Promise.all(files.map(({ file }) => file.bytes()));
  assert.deepEqual(contents, [picture, brushes, notes]);
});

test('packing an article leaves the attached ZIP intact alongside the image and notes', async () => {
  const files = await saveArticle(true);
  assert.equal(files.length, 1);
  const folder = 'Mira Vale/2026-05-06 Harbour sketches/';
  const entries = unzipSync(await files[0]!.file.bytes());
  assert.deepEqual({ ...entries }, {
    [folder + '001.png']: picture,
    [folder + '002 Brush set.zip']: brushes,
    [folder + '003 Notes.txt']: notes,
  });
});

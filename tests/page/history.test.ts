import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  readHistory,
  UnreadableHistory,
  writeHistory,
  type HistoryEntry,
} from '../../src/core/history/format.ts';
import { collectHistory, importHistory } from '../../src/page/history-file.ts';
import { setHold } from '../../src/worker/queue.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { createWorker, direct, idleSaver, resetWorker } from '../support/worker.ts';
import { createWorld } from '../support/world.ts';

const askWorker = direct(createWorker(idleSaver));
const entry = (id: number, change: Partial<HistoryEntry> = {}): HistoryEntry => ({
  assetKey: `image:asset${id}`,
  postId: '501',
  size: 10,
  savedAt: 1_000,
  confirmed: true,
  ...change,
});

beforeEach(() => resetWorker(createWorld()));

test('an exported history can be imported elsewhere', async () => {
  const entries = Array.from({ length: 12_345 }, (_, id) => entry(id));
  const imported = await importHistory(askWorker, writeHistory(entries));
  assert.deepEqual(imported, { added: 12_345, known: 0, broken: 0 });

  const exported = await collectHistory(askWorker);
  assert.equal(readHistory(exported).entries.length, 12_345);
  assert.deepEqual(await importHistory(askWorker, exported), {
    added: 0,
    known: 12_345,
    broken: 0,
  });

  await askWorker('history.clear', null);
  assert.equal((await askWorker('jobs.view', null)).historySize, 0);
  assert.deepEqual(readHistory(await collectHistory(askWorker)).entries, []);
});

test('the newer of two entries is kept', async () => {
  const read = async () => (await askWorker('history.read', { after: null }))[0];
  await askWorker('history.add', { entries: [entry(1, { savedAt: 50, size: 1 })] });
  await askWorker('history.add', { entries: [entry(1, { savedAt: 90, size: 2 })] });
  await askWorker('history.add', { entries: [entry(1, { savedAt: 70, size: 3 })] });
  assert.equal((await read())?.size, 2);
});

test('refuses other files and leaves out senseless entries', () => {
  const file = (change: object) =>
    JSON.stringify({ format: 'fanboxkit-history', version: 1, entries: [], ...change });
  for (const source of [
    '',
    'text',
    '[]',
    'null',
    file({ format: 'other' }),
    file({ version: 2 }),
    file({ entries: {} }),
  ]) {
    assert.throws(() => readHistory(source), UnreadableHistory, source);
  }
  const { entries, broken } = readHistory(
    file({
      entries: [
        entry(1),
        entry(2, { assetKey: 'strange:1' }),
        entry(3, { assetKey: 'image:a b' }),
        entry(4, { postId: '../5' }),
        entry(5, { size: -1 }),
        entry(6, { savedAt: Number.NaN }),
        null,
        'text',
        { ...entry(7), confirmed: 'yes', extra: '<b>' },
      ],
    }),
  );
  assert.deepEqual(entries, [entry(1), entry(7, { confirmed: false })]);
  assert.equal(broken, 7);
});

test('the worker checks entries as well', async () => {
  const bad = { assetKey: 5 } as unknown as HistoryEntry;
  assert.deepEqual(await askWorker('history.add', { entries: [bad, entry(1)] }), { added: 1 });
});

test('a new database layout keeps the history and the protective values', async () => {
  await disconnect();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('fanboxkit');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  // An older version with some of the present tables.
  await new Promise<void>((resolve) => {
    const request = indexedDB.open('fanboxkit', 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      database.createObjectStore('history', { keyPath: 'assetKey' }).put(entry(1));
      database
        .createObjectStore('meta', { keyPath: 'name' })
        .put({ name: 'quota', value: { day: '2026-03-04', used: 77 } });
      database.createObjectStore('tasks', { keyPath: 'other' });
    };
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });
  await setHold('user');
  const view = await askWorker('jobs.view', null);
  assert.equal(view.historySize, 1);
  assert.equal(view.usedToday, 77);
  assert.equal(view.hold, 'user');
});

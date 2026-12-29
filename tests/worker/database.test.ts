import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_STORES, transact } from '../../src/worker/store/database.ts';
import { resetWorker } from '../support/worker.ts';
import { createWorld } from '../support/world.ts';

test('upgrading version 6 indexes existing notes and keeps every store intact', async () => {
  await resetWorker(createWorld());
  const notes = [
    { id: 1, jobId: 7, code: 'locked', detail: '100', subject: null },
    { id: 2, jobId: 8, code: 'gaveUp', detail: 'HTTP 429', subject: null },
    { id: 3, jobId: 7, code: 'gaveUp', detail: 'HTTP 503', subject: null },
    { id: 4, jobId: 7, code: 'gaveUp', detail: 'HTTP 500', subject: null },
  ];
  const rows = {
    jobs: [{ id: 7, collect: 'paused' }],
    steps: [{ id: 1, jobId: 7, step: { kind: 'following' } }],
    finds: [{ jobId: 7, postId: '99', order: 0, state: 'open' }],
    notes,
    posts: [{ jobId: 7, order: 1, state: 'ready' }],
    tasks: [{ id: 1, jobId: 7, state: 'waiting' }],
    texts: [{ taskId: 1, jobId: 7, content: 'text' }],
    packs: [{ id: 1, jobId: 7, count: 2 }],
    history: [{ assetKey: 'image:example', savedAt: 100 }],
    meta: [{ name: 'quota', value: { day: '2026-03-04', used: 77 } }],
  };
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('fanboxkit', 6);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of ['jobs', 'steps', 'notes', 'tasks', 'packs'] as const) {
        const store = db.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
        if (name !== 'jobs') store.createIndex('job', 'jobId');
      }
      db.createObjectStore('finds', { keyPath: ['jobId', 'postId'] });
      db.createObjectStore('posts', { keyPath: ['jobId', 'order'] });
      db.createObjectStore('texts', { keyPath: 'taskId' });
      db.createObjectStore('history', { keyPath: 'assetKey' });
      db.createObjectStore('meta', { keyPath: 'name' });
      for (const name of ALL_STORES) {
        const store = request.transaction!.objectStore(name);
        for (const row of rows[name]) store.put(row);
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.close();
      resolve();
    };
  });

  await transact(ALL_STORES, 'readonly', async (tables) => {
    for (const name of ALL_STORES) assert.deepEqual(await tables.all(name), rows[name], name);
    assert.equal(await tables.countOfJob('notes', 7), 3);
    assert.deepEqual(await tables.firstNote(7, 'gaveUp'), notes[2]);
    assert.equal(await tables.firstNote(7, 'gone'), undefined);
  });
});

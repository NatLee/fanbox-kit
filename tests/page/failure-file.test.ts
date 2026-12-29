import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { newTask, type NewTask } from '../../src/core/plan/task.ts';
import { translator } from '../../src/locales/index.ts';
import { failureFile } from '../../src/page/failure-file.ts';
import { transact } from '../../src/worker/store/database.ts';
import { openPanel } from '../support/panel.ts';
import { createWorker, direct, idleSaver, openPost, resetWorker } from '../support/worker.ts';
import { createWorld } from '../support/world.ts';

const ask = direct(createWorker(idleSaver));
const en = translator('en');
const zh = translator('zh-TW');
const detail = 'https://downloads.fanbox.cc/private?token=secret';
beforeEach(() => resetWorker(createWorld()));

async function batch() {
  const opened = await ask('job.open', { scope: { kind: 'supporting' }, runner: 'page', mode: 'ask' });
  assert.equal(opened.kind, 'opened');
  return opened.jobId;
}

function failedFile(jobId: number, postId: string, name: string): NewTask {
  const task = newTask(jobId, {
    kind: 'image', postId, path: ['private folder', name], assetKey: 'private key',
    text: null, renamed: false, size: 1, urls: [detail],
  });
  return {
    ...task, creatorId: 'mira', state: 'failed',
    trouble: { code: 'forbidden', detail }, blobUrl: 'blob:private',
  };
}

test('the report goes beyond both previews, without resource URLs or raw diagnostics', async () => {
  const jobId = await batch();
  await transact(['tasks', 'notes'], 'readwrite', async (tables) => {
    for (let i = 1; i <= 101; i++) {
      await tables.addTask(failedFile(jobId, '501', `${i}.png`));
    }
    for (let i = 1; i <= 201; i++) {
      const subject = { creatorId: 'mira', postId: String(600 + i), title: 'private title' };
      await tables.addNote({ jobId, code: 'gaveUp', detail, subject });
    }
    for (const code of ['filtered', 'empty', 'locked'] as const) {
      await tables.addNote({ jobId, code, detail, subject: null });
    }
    await tables.addNote({ jobId, code: 'unreadable', detail: '5', subject: null });
    await tables.addTask({ ...failedFile(jobId, '502', 'private.png'), state: 'retrying' });
    await tables.addTask(failedFile(jobId + 1, '900', 'private.png'));
  });
  const [job] = (await ask('jobs.view', null)).jobs;
  assert.equal(job?.files.length, 100);
  assert.equal(job.notes.length, 200);
  const rows = await ask('job.failures', { jobId });
  assert.equal(rows.length, 303);
  assert.doesNotMatch(JSON.stringify(rows), /private|secret|downloads\.fanbox\.cc/);
  const output = failureFile(rows, en);
  assert.doesNotMatch(output, /private|secret|downloads\.fanbox\.cc/);
  const { failures } = JSON.parse(output);
  assert.deepEqual(failures[100], {
    kind: 'file', code: 'forbidden', reason: en('trouble.forbidden'),
    fileName: '101.png', links: ['https://www.fanbox.cc/@mira/posts/501'],
  });
  assert.deepEqual(failures[301], {
    kind: 'read', code: 'gaveUp', reason: en('note.gaveUp'),
    links: ['https://www.fanbox.cc/@mira/posts/801'],
  });
  assert.equal(failures[302].count, 5);
  assert.equal(failures[302].reason, en('notes.unreadable', { count: '5' }));
  await ask('job.retry', { jobId });
  assert.equal((await ask('job.failures', { jobId })).length, 202);
});

test('a failed archive links each member post once, including old tasks with no creator ID', async () => {
  const jobId = await batch();
  await transact(['tasks', 'finds'], 'readwrite', async (tables) => {
    await tables.put('finds', {
      jobId, creatorId: 'noor', postId: '502', title: 'private title',
      order: 1, state: 'read', request: null,
    });
    for (const id of ['501', '501', '502']) {
      const member = failedFile(jobId, id, 'private.png');
      if (id === '502') delete member.creatorId;
      await tables.addTask({ ...member, state: 'packed', packId: 3 });
    }
    await tables.addTask({ ...failedFile(jobId, '', 'files.zip'), kind: 'archive', packId: 3 });
  });
  const rows = await ask('job.failures', { jobId });
  const { failures } = JSON.parse(failureFile(rows, zh));
  assert.deepEqual(failures, [{
    kind: 'file', fileName: 'files.zip', code: 'forbidden', reason: zh('trouble.forbidden'),
    links: ['https://www.fanbox.cc/@mira/posts/501', 'https://www.fanbox.cc/@noor/posts/502'],
  }]);
});

test('a failed post with no file tasks enables local export for that job', async () => {
  const { jobId, deliver } = await openPost(ask);
  await deliver({ kind: 'problem', code: 'gone', detail });
  const { props, button } = openPanel({ tab: 'jobs', overview: await ask('jobs.view', null) }, 'zh-TW');
  const requested: number[] = [];
  props.actions.exportFailures = (id) => void requested.push(id);
  button(zh('report.export')).fire('click');
  assert.deepEqual(requested, [jobId]);
  const rows = await ask('job.failures', { jobId });
  assert.deepEqual(JSON.parse(failureFile(rows, zh)).failures, [{
    kind: 'read', code: 'gone', reason: zh('note.gone'),
    links: ['https://www.fanbox.cc/@miravale/posts/501'],
  }]);
  await ask('job.dismiss', { jobId });
  assert.deepEqual(await ask('job.failures', { jobId }), []);
});

test('an API error pause is reported, a user pause is not', async () => {
  const jobId = await batch();
  await ask('job.pauseReading', { jobId });
  assert.deepEqual(await ask('job.failures', { jobId }), []);
  const panel = openPanel({ tab: 'jobs', overview: await ask('jobs.view', null) });
  assert.throws(() => panel.button(en('report.export')));
  const runner = 'page';
  await ask('job.resume', { runner, jobId });
  const next = await ask('job.next', { runner, jobId });
  assert.ok('key' in next);
  await ask('job.deliver', {
    runner, jobId, key: next.key, found: { kind: 'problem', code: 'login', detail },
  });
  panel.update({ overview: await ask('jobs.view', null) });
  assert.ok(panel.button(en('report.export')));
  assert.deepEqual(await ask('job.failures', { jobId }), [{ kind: 'pause', code: 'login', sources: [] }]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTER } from '../../src/core/select/filter.ts';
import { translator } from '../../src/locales/index.ts';
import type { FilePage, FileView, JobView } from '../../src/shared/jobs.ts';
import { makeOverview, NO_COUNTS, openPanel, redrawn } from '../support/panel.ts';

const t = translator('en');
const file = (id: number, changes: Partial<FileView> = {}): FileView => ({
  id, creatorId: 'mira', creatorName: 'Mira', creatorNumber: '77', postId: '500',
  postTitle: 'Sketchbook', kind: 'image', name: `page-${id}.png`, state: 'done',
  received: 1024, total: 1024, retryAt: 0, trouble: null, ...changes,
});

function job(files: FileView[], counts: Partial<JobView['counts']>): JobView {
  return {
    id: 10, title: '', scope: { kind: 'supporting' },
    published: NO_FILTER.published, collect: 'collected', pause: null, queued: false,
    progress: { found: 2, read: 2, lists: 0 }, pendingPosts: [],
    notes: [], noteCount: 0, filteredOut: 0, leftOut: 0, privateWindow: false,
    packing: true, counts: { ...NO_COUNTS, ...counts }, ready: 0, files,
  };
}

test('the right rail opens the job list even after the last job has finished', () => {
  const jobs = [job([file(1)], { done: 1 })];
  const { props, visible } = openPanel({ open: false, tab: 'settings', overview: makeOverview({ jobs }) });
  const rail = visible((node) => node.get('class') === 'side-rail')[0]!;
  const buttons = rail.all((node) => node.localName === 'button');
  assert.deepEqual(buttons.map((node) => node.get('data-tab')), ['here', 'jobs', 'settings']);
  assert.equal(buttons[1]!.get('data-count'), '1');
  buttons[1]!.fire('click');
  assert.ok(props.open);
  assert.equal(props.tab, 'jobs');
});

test('source ZIPs keep their author and post, generated archives do not inflate page sizes', () => {
  const jobs = [job([
    file(1, { kind: 'file', name: 'brushes.zip' }),
    file(2, { total: null, received: 0, creatorId: 'tea', creatorName: 'Tea', creatorNumber: '88', postId: '502' }),
    file(3, { kind: 'archive', name: 'collection.zip', postId: null, total: 8192 }),
  ], { done: 3 })];
  const artwork = new Map([['mira', { number: '77', icon: 'mira.jpeg' }], ['tea', { number: '77', icon: 'wrong.jpeg' }]]);
  const { visible } = openPanel({ tab: 'jobs', overview: makeOverview({ jobs }), artwork });
  const creators = visible((node) => node.get('class') === 'file-author');
  assert.equal(creators.length, 2);
  assert.match(creators[0]!.textContent, /Mira.*@mira.*Sketchbook.*Post #500.*brushes.zip.*1.0 KiB/);
  assert.match(creators[1]!.textContent, /Tea.*@tea.*Post #502.*Unknown size/);
  assert.equal(creators[1]!.all((node) => node.localName === 'img').length, 0);
  assert.match(visible((node) => node.get('class') === 'file-output')[0]!.textContent, /collection.zip.*8.0 KiB/);
  assert.match(visible((node) => node.get('class') === 'page-size')[0]!.textContent, /Known 1.0 KiB.*Unknown sizes · 1/);
});

test('an older page cannot replace a newer response, and filtering starts on page one', async () => {
  const jobs = [job([file(1)], { done: 110, failed: 12 })];
  const { props, visible, button, update } = openPanel({ tab: 'here', overview: makeOverview({ jobs }) });
  const calls: [number, boolean][] = [];
  let finishFirst!: (value: FilePage) => void;
  props.actions.filePage = async (id, page, failed) => {
    assert.equal(id, 10);
    calls.push([page, failed]);
    if (calls.length === 1) return new Promise((finish) => { finishFirst = finish; });
    return { files: [file(failed ? 88 : 11, { state: failed ? 'failed' : 'done' })], total: failed ? 12 : 122, page };
  };
  await redrawn();
  assert.equal(calls.length, 0);
  update({ tab: 'jobs' });
  await redrawn();
  const next = visible((node) => node.get('aria-label') === t('pick.next'))[0]!;
  next.fire('click');
  await redrawn();
  finishFirst({ files: [file(1)], page: 0, total: 122 });
  await redrawn();
  const names = () => visible((node) => node.get('class') === 'filename').map((node) => node.textContent);
  assert.deepEqual(names(), ['page-11.png']);
  button(t('files.failedOnly')).fire('click');
  await redrawn();
  assert.deepEqual(calls, [[0, false], [1, false], [0, true]]);
  assert.deepEqual(names(), ['page-88.png']);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTER } from '../../src/core/select/filter.ts';
import { translator } from '../../src/locales/index.ts';
import type { JobView } from '../../src/shared/jobs.ts';
import type { ReadyPost } from '../../src/shared/messages.ts';
import { makeOverview, NO_COUNTS, openPanel, redrawn } from '../support/panel.ts';

const en = translator('en');
const posts: ReadyPost[] = Array.from({ length: 13 }, (_, i) => ({
  postId: String(i < 11 ? 501 + i : 900 + i - 11),
  creatorId: 'mira',
  title: i < 11 ? `Harbour ${i + 1}` : 'River',
  publishedAt: '2026-05-12T09:00:00Z',
  count: 1,
  files: { groups: { image: 1 }, known: 0, bytes: 0 },
}));

const job: JobView = {
  id: 7, title: '', scope: { kind: 'creator', creatorId: 'mira' },
  published: NO_FILTER.published, collect: 'collected', pause: null, queued: false,
  progress: { found: posts.length, read: posts.length, lists: 0 }, pendingPosts: [],
  notes: [], noteCount: 0, filteredOut: 0, leftOut: 0, privateWindow: false, packing: false,
  counts: NO_COUNTS, ready: posts.length, files: [],
};

test('search and bulk actions cover all matching pages and keep hidden selections', async () => {
  const { button, visible, field, text, props } = openPanel({
    tab: 'jobs', overview: makeOverview({ jobs: [job] }),
  });
  let loads = 0;
  const saves: (string[] | undefined)[] = [];
  props.actions.readyPosts = async () => {
    loads++;
    return posts;
  };
  props.actions.start = (_, ids) => void saves.push(ids);
  button(en('pick.choose')).fire('click');
  await redrawn();
  const [search] = visible((node) => node.get('aria-label') === en('checklist.search'));
  assert.ok(search);
  button(en('pick.next')).fire('click');
  await redrawn();
  search.enter('901');
  await redrawn();
  assert.ok(text().includes(en('checklist.matches', { count: '1' })));
  assert.ok(text().includes('River'));
  assert.ok(!text().includes('Harbour'));
  button(en('pick.none')).fire('click');
  await redrawn();

  search.enter('  hARBOUR ');
  await redrawn();
  assert.ok(text().includes(en('checklist.matches', { count: '11' })));
  assert.ok(text().includes('Harbour 1'));
  assert.ok(!text().includes('Harbour 11'));
  assert.ok(!text().includes('River'));
  button(en('pick.none')).fire('click');
  await redrawn();
  assert.ok(button(en('pick.save', { count: '1' })));
  button(en('pick.all')).fire('click');
  await redrawn();
  assert.ok(button(en('pick.save', { count: '12' })));
  button(en('pick.invert')).fire('click');
  await redrawn();
  assert.ok(button(en('pick.save', { count: '1' })));
  button(en('pick.next')).fire('click');
  await redrawn();
  field('Harbour 11').fire('change');
  await redrawn();
  search.enter('no matches');
  await redrawn();
  assert.ok(text().includes(en('checklist.empty')));
  for (const key of ['pick.all', 'pick.none', 'pick.invert'] as const) {
    assert.notEqual(button(en(key)).get('disabled'), null);
  }
  button(en('pick.save', { count: '2' })).fire('click');
  assert.deepEqual(saves, [['511', '900']]);
  assert.equal(loads, 1);
});

test('before scanning, rows show post IDs and the checklist waits during submission', async () => {
  const zh = translator('zh-TW');
  const choosing: JobView = {
    ...job, collect: 'paused', pause: { code: 'user' }, ready: 0,
    choosing: true, pickFirst: true, reviewFirst: true,
  };
  const { button, visible, props, text, update } = openPanel({
    overview: makeOverview({ jobs: [choosing] }),
  }, 'zh-TW');
  props.actions.postOptions = async () => posts.map(({ postId, title, creatorId, publishedAt }) =>
    ({ postId, title, creatorId, publishedAt }),
  );
  const request = Promise.withResolvers<void>();
  const sent: string[][] = [];
  props.actions.choosePosts = (_, ids) => {
    sent.push(ids);
    return request.promise;
  };
  update({ tab: 'jobs' });
  await redrawn();
  assert.ok(text().includes(zh('files.post', { id: '501' })));
  assert.notEqual(button(zh('before.empty')).get('disabled'), null);
  const [search] = visible((node) => node.get('aria-label') === zh('checklist.search'));
  assert.ok(search);
  search.enter('River');
  await redrawn();
  button(zh('pick.all')).fire('click');
  await redrawn();
  button(zh('before.scan', { count: '2' })).fire('click');
  await redrawn();
  assert.deepEqual(sent, [['900', '901']]);
  assert.notEqual(search.get('disabled'), null);
  assert.notEqual(button(zh('pick.none')).get('disabled'), null);
  const boxes = visible((node) => node.get('type') === 'checkbox');
  assert.equal(boxes.length, 2);
  assert.ok(boxes.every((box) => box.get('disabled') !== null));
  request.resolve();
  await redrawn();
  assert.equal(search.get('disabled'), null);
});

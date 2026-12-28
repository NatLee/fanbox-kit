import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  readCreatorNumber,
  readFollowing,
  readPageRequests,
  readPostList,
  toRequest,
  UnreadableList,
} from '../../src/core/collect/lists.ts';
import { newestOf, planPages } from '../../src/core/collect/pages.ts';
import { firstStep, requestOf } from '../../src/core/collect/steps.ts';

const API = 'https://api.fanbox.cc/';
const NO_DATES = { on: false, from: '', until: '' };
const page = (day: number, limit = 10) =>
  `post.listCreator?creatorId=x&maxPublishedDatetime=2026-03-${day}%2009%3A00%3A00&maxId=${day}&limit=${limit}`;

test('only addresses of the API become requests', () => {
  assert.equal(toRequest(`${API}post.listCreator?limit=10`), 'post.listCreator?limit=10');
  for (const address of [
    '',
    'https://api.fanbox.cc.example.com/post.listCreator',
    'http://api.fanbox.cc/post.listCreator',
    `${API}../post.listCreator`,
    `${API}user.delete`,
  ]) {
    assert.equal(toRequest(address), null, address);
  }
});

test('reads lists under either name and counts what it cannot read', () => {
  const entry = { id: '5', title: 'A', isRestricted: true };
  for (const name of ['posts', 'items']) {
    const list = readPostList({ body: { [name]: [entry, { title: 'no id' }, null] } });
    assert.deepEqual(list.items.map(({ id, restricted }) => [id, restricted]), [['5', true]]);
    assert.equal(list.broken, 2);
    assert.equal(list.next, null);
  }
  const next = readPostList({ body: { items: [], nextUrl: `${API}post.listSupporting?maxId=4` } });
  assert.equal(next.next, 'post.listSupporting?maxId=4');
});

test('entries without type, body and cover are read, as post.listCreator gives them', () => {
  const entry = {
    id: '501',
    title: 'Harbour sketches',
    feeRequired: 0,
    publishedDatetime: '2026-05-06T09:00:00+09:00',
    tags: ['sketch'],
    isRestricted: false,
    user: { userId: '77', name: 'Mira Vale' },
    creatorId: 'miravale',
    commentCount: 2,
  };
  const { items, broken } = readPostList({ body: { posts: [entry] } });
  assert.equal(broken, 0);
  assert.deepEqual(items, [
    {
      id: '501',
      title: 'Harbour sketches',
      creator: { id: 'miravale', name: 'Mira Vale', number: '77' },
      fee: 0,
      publishedAt: '2026-05-06T09:00:00+09:00',
      tags: ['sketch'],
      cover: null,
      commentCount: 2,
      restricted: false,
      pinned: false,
    },
  ]);
});

test('an unexpected list is an error, never an empty result', () => {
  for (const json of [null, {}, { body: null }, { body: {} }, { body: { posts: 'x' } }]) {
    assert.throws(() => readPostList(json), UnreadableList);
    assert.throws(() => readPageRequests(json), UnreadableList);
    assert.throws(() => readFollowing(json), UnreadableList);
    assert.throws(() => readCreatorNumber(json), UnreadableList);
  }
  const foreign = 'https://example.com/post.listSupporting';
  assert.throws(() => readPostList({ body: { items: [], nextUrl: foreign } }), UnreadableList);
  assert.throws(() => readPageRequests({ body: { pageUrls: [foreign] } }), UnreadableList);
});

test('times in page addresses are Japanese time', () => {
  assert.equal(newestOf(page(10)), Date.UTC(2026, 2, 10, 0));
  assert.equal(newestOf('post.listCreator?maxPublishedDatetime=2026-03-10+09:00:00'), Date.UTC(2026, 2, 10));
  assert.equal(newestOf('post.listCreator?limit=10'), null);
});

test('joins neighbouring pages but keeps the originals at hand', () => {
  const pages = [28, 25, 20].map((day) => page(day));
  assert.deepEqual(planPages(pages, NO_DATES), [
    { kind: 'list', request: page(28, 30), pages, atLeast: 21 },
  ]);
  const [single] = planPages([page(28)], NO_DATES);
  assert.deepEqual([single?.request, single?.atLeast], [page(28), 0]);
  // Without a known page size nothing can be joined.
  const plain = ['post.listCreator?creatorId=x', 'post.listCreator?creatorId=x&p=2'];
  assert.deepEqual(planPages(plain, NO_DATES).map((step) => step.request), plain);
  assert.deepEqual(planPages([], NO_DATES), []);
});

test('names in requests are encoded', () => {
  const step = firstStep({ kind: 'creator', creatorId: 'a&b=c' });
  assert.equal(requestOf(step), 'post.paginateCreator?creatorId=a%26b%3Dc');
});

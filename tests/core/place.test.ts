import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPlace, samePlace, scopesAt, type Place } from '../../src/core/route/place.ts';

const cases: Array<[string, Place]> = [
  ['https://www.fanbox.cc/', { kind: 'home' }],
  ['https://www.fanbox.cc/?utm=x#top', { kind: 'home' }],
  ['https://www.fanbox.cc/home', { kind: 'home' }],
  ['https://www.fanbox.cc/home/supporting', { kind: 'supporting' }],
  ['https://www.fanbox.cc/creators/following', { kind: 'following' }],
  ['https://www.fanbox.cc/creators/find', { kind: 'elsewhere' }],
  ['https://www.fanbox.cc/notifications', { kind: 'elsewhere' }],

  ['https://www.fanbox.cc/@sample', { kind: 'creator', creatorId: 'sample' }],
  ['https://www.fanbox.cc/@sample/posts', { kind: 'creator', creatorId: 'sample' }],
  ['https://www.fanbox.cc/@sample/plans', { kind: 'creator', creatorId: 'sample' }],
  ['https://sample.fanbox.cc/', { kind: 'creator', creatorId: 'sample' }],
  ['https://my-name_1.fanbox.cc/posts?page=3', { kind: 'creator', creatorId: 'my-name_1' }],

  ['https://www.fanbox.cc/@sample/posts/42', { kind: 'post', creatorId: 'sample', postId: '42' }],
  ['https://sample.fanbox.cc/posts/42/', { kind: 'post', creatorId: 'sample', postId: '42' }],
  ['https://sample.fanbox.cc/posts/draft', { kind: 'creator', creatorId: 'sample' }],

  [
    'https://sample.fanbox.cc/tags/%E8%8D%89%E7%A8%BF',
    { kind: 'tag', creatorId: 'sample', tag: '草稿' },
  ],
  [
    'https://www.fanbox.cc/@sample/tags/a%2Fb',
    { kind: 'tag', creatorId: 'sample', tag: 'a/b' },
  ],
  ['https://sample.fanbox.cc/tags/100%', { kind: 'tag', creatorId: 'sample', tag: '100%' }],

  ['https://api.fanbox.cc/post.info', { kind: 'elsewhere' }],
  ['https://downloads.fanbox.cc/files/1', { kind: 'elsewhere' }],
  ['https://a.b.fanbox.cc/', { kind: 'elsewhere' }],
  ['https://fanbox.cc.example.com/@sample', { kind: 'elsewhere' }],
  ['https://notfanbox.cc/', { kind: 'elsewhere' }],
  ['http://sample.fanbox.cc/', { kind: 'elsewhere' }],
  ['https://www.fanbox.cc/@', { kind: 'elsewhere' }],
  ['not an address', { kind: 'elsewhere' }],
];

for (const [address, expected] of cases) {
  test(`reads ${address}`, () => assert.deepEqual(readPlace(address), expected));
}

test('both creator addresses mean the same place', () => {
  assert.ok(
    samePlace(
      readPlace('https://www.fanbox.cc/@sample/posts/7'),
      readPlace('https://sample.fanbox.cc/posts/7'),
    ),
  );
  assert.ok(
    !samePlace(readPlace('https://sample.fanbox.cc/posts/7'), readPlace('https://sample.fanbox.cc/posts/8')),
  );
});

test('home offers both feeds and a creator page offers the creator once', () => {
  const kinds = (place: Place) => scopesAt(place).map((scope) => scope.kind);
  assert.deepEqual(kinds({ kind: 'home' }), ['supporting', 'following']);
  assert.deepEqual(kinds({ kind: 'supporting' }), ['supporting']);
  assert.deepEqual(kinds({ kind: 'creator', creatorId: 'sample' }), ['creator']);
  assert.deepEqual(kinds({ kind: 'elsewhere' }), []);
});

test('posts and tags also offer the whole creator without carrying over the tag or post', () => {
  for (const base of ['https://sample.fanbox.cc', 'https://www.fanbox.cc/@sample']) {
    for (const path of ['/posts/17', '/tags/trees']) {
      const place = readPlace(base + path);
      assert.deepEqual(scopesAt(place), [place, { kind: 'creator', creatorId: 'sample' }]);
    }
  }
});

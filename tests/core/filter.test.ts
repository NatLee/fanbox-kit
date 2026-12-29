import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Asset } from '../../src/core/fanbox/post.ts';
import { fileTypeOf } from '../../src/core/select/file-type.ts';
import {
  allowsAsset,
  NO_FILTER,
  publishedRange,
  rejectPost,
  startOfDay,
  validPublishedRange,
  type Filter,
  type PostFacts,
} from '../../src/core/select/filter.ts';

const POST: PostFacts = {
  id: '500',
  title: 'Harbour Sketches',
  fee: 300,
  publishedAt: new Date(2026, 4, 6, 12).toISOString(),
};

function reject(filter: Partial<Filter>, post: Partial<PostFacts> = {}) {
  return rejectPost({ ...NO_FILTER, ...filter }, { ...POST, ...post });
}

function asset(name: string, extension: string, kind: Asset['kind'] = 'file'): Asset {
  return { id: 'a', kind, url: '', reducedUrl: null, name, extension, size: null };
}

test('without active conditions everything passes', () => {
  assert.equal(reject({}), null);
  const off = { on: false, include: ['never'], exclude: ['harbour'] };
  assert.equal(reject({ title: off }), null);
  assert.ok(allowsAsset({ ...NO_FILTER, attachmentName: off }, asset('x', 'zip')));
});

test('price', () => {
  const fee = { on: true, free: true, paid: true, min: null, max: null };
  assert.equal(reject({ fee: { ...fee, free: false } }, { fee: 0 }), 'fee');
  assert.equal(reject({ fee: { ...fee, free: false } }), null);
  assert.equal(reject({ fee: { ...fee, paid: false } }), 'fee');
  assert.equal(reject({ fee: { ...fee, paid: false } }, { fee: 0 }), null);
  assert.equal(reject({ fee: { ...fee, min: 300, max: 300 } }), null);
  assert.equal(reject({ fee: { ...fee, min: 301 } }), 'fee');
  assert.equal(reject({ fee: { ...fee, max: 299 } }), 'fee');
  // The range does not concern free posts.
  assert.equal(reject({ fee: { ...fee, min: 301 } }, { fee: 0 }), null);
});

test('publication date, both days included', () => {
  const at = (...time: [number, number, number, number, number]) => ({
    publishedAt: new Date(...time).toISOString(),
  });
  const published = { on: true, from: '2026-05-06', until: '2026-05-07' };
  assert.equal(reject({ published }, at(2026, 4, 5, 23, 59)), 'published');
  assert.equal(reject({ published }, at(2026, 4, 6, 0, 0)), null);
  assert.equal(reject({ published }, at(2026, 4, 7, 23, 59)), null);
  assert.equal(reject({ published }, at(2026, 4, 8, 0, 0)), 'published');
  assert.equal(reject({ published: { ...published, from: '' } }, at(2001, 0, 1, 0, 0)), null);
  assert.equal(reject({ published: { ...published, until: '' } }, at(2050, 0, 1, 0, 0)), null);
  assert.equal(reject({ published }, { publishedAt: '' }), 'published');
});

test('publication dates must exist before advancing to the following day', () => {
  for (const day of [
    '2026-02-29', '2024-02-30', '2026-04-31', '2026-13-01', '2026-00-01',
    '2026-01-00', '0000-01-01', '2026-2-01', 'yesterday', '',
  ]) {
    assert.equal(startOfDay(day, 0), null, day);
    assert.equal(startOfDay(day, 1), null, day);
  }
  assert.equal(startOfDay('2024-02-29', 0), new Date(2024, 1, 29).getTime());
  assert.equal(startOfDay('2024-02-29', 1), new Date(2024, 2, 1).getTime());
  assert.equal(startOfDay('2026-12-31', 1), new Date(2027, 0, 1).getTime());
});

test('publication ranges allow either open end and reject reversed or invalid dates', () => {
  const valid = (from: string, until: string) => validPublishedRange({ on: true, from, until });
  assert.ok(valid('', ''));
  assert.ok(valid('2024-02-29', ''));
  assert.ok(valid('', '2024-02-29'));
  assert.ok(valid('2024-02-29', '2024-02-29'));
  assert.ok(valid('2024-02-29', '2024-03-01'));
  assert.ok(!valid('2024-03-01', '2024-02-29'));
  assert.ok(!valid('2026-02-29', ''));
  assert.ok(!valid('', '2026-02-29'));
  assert.ok(validPublishedRange({ on: false, from: '2026-02-29', until: '2025-01-01' }));
});

test('a one-day range ends at the next local midnight across clock changes', () => {
  for (const [day, month, date] of [['2026-03-08', 2, 8], ['2026-11-01', 10, 1]] as const) {
    assert.deepEqual(publishedRange({ on: true, from: day, until: day }), {
      start: new Date(2026, month, date).getTime(),
      end: new Date(2026, month, date + 1).getTime(),
    });
  }
});

test('post ID, compared as numbers', () => {
  const postId = { on: true, from: '99', until: '500' };
  assert.equal(reject({ postId }), null);
  assert.equal(reject({ postId }, { id: '98' }), 'postId');
  assert.equal(reject({ postId }, { id: '501' }), 'postId');
  assert.equal(reject({ postId: { ...postId, until: '' } }, { id: '9'.repeat(30) }), null);
});

test('title, with several texts and in any case', () => {
  const title = (include: string[], exclude: string[] = []) => ({
    title: { on: true, include, exclude },
  });
  assert.equal(reject(title(['HARBOUR'])), null);
  assert.equal(reject(title(['nothing', 'sketch'])), null);
  assert.equal(reject(title(['nothing'])), 'title');
  assert.equal(reject(title([], ['wip', 'SKETCH'])), 'title');
  assert.equal(reject(title(['harbour'], ['sketch'])), 'title');
  assert.equal(reject(title(['', ' '])), null);
  assert.equal(reject(title(['abc12']), { title: 'ＡＢＣ１２' }), null);
  assert.equal(reject(title(['.*'])), 'title', 'texts are not patterns');
});

test('all active conditions must hold', () => {
  const filter: Partial<Filter> = {
    title: { on: true, include: ['harbour'], exclude: [] },
    postId: { on: true, from: '1', until: '1000' },
  };
  assert.equal(reject(filter), null);
  assert.equal(reject(filter, { id: '2000' }), 'postId');
  assert.equal(reject(filter, { title: 'Other' }), 'title');
});

test('attachment names do not concern images', () => {
  const filter: Filter = {
    ...NO_FILTER,
    attachmentName: { on: true, include: ['brush', '.PDF'], exclude: ['old'] },
  };
  assert.ok(allowsAsset(filter, asset('My Brushes', 'zip')));
  assert.ok(allowsAsset(filter, asset('notes', 'pdf')));
  assert.ok(!allowsAsset(filter, asset('notes', 'txt')));
  assert.ok(!allowsAsset(filter, asset('old brushes', 'zip')));
  assert.ok(allowsAsset(filter, asset('xyz', 'png', 'image')));
});

test('file types', () => {
  const types = { png: 'image', MP4: 'video', flac: 'audio', '7z': 'archive', psd: 'design' };
  for (const [extension, type] of Object.entries(types)) assert.equal(fileTypeOf(extension), type);
  for (const extension of ['pdf', '', 'constructor']) assert.equal(fileTypeOf(extension), 'other');

  const filter: Filter = { ...NO_FILTER, fileType: { on: true, allowed: ['image', 'other'] } };
  assert.ok(allowsAsset(filter, asset('a', 'jpg')), 'a picture attached as a file');
  assert.ok(allowsAsset(filter, asset('a', '', 'image')));
  assert.ok(allowsAsset(filter, asset('a', 'pdf')));
  assert.ok(!allowsAsset(filter, asset('a', 'zip')));
});

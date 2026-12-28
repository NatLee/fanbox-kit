import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowsFile, FRESH_QUOTA, quotaOn, type Transfer } from '../../src/core/pacing/quota.ts';

test('a new day begins at local midnight', () => {
  const evening = new Date(2026, 4, 6, 23, 59).getTime();
  const today = quotaOn(FRESH_QUOTA, evening);
  assert.deepEqual(today, { day: '2026-05-06', used: 0 });
  const used = { ...today, used: 500 };
  assert.equal(quotaOn(used, evening + 59_000).used, 500);
  assert.deepEqual(quotaOn(used, evening + 60_000), { day: '2026-05-07', used: 0 });
});

test('counts what is received, under way and about to start', () => {
  const allows = (used: number, running: Transfer[], size: number | null) =>
    allowsFile({ day: '', used }, running, size, 100);
  const half: Transfer = { size: 40, received: 20, counted: 20 };
  assert.ok(allows(0, [], 40));
  assert.ok(allows(60, [], 40));
  assert.ok(!allows(61, [], 40));
  assert.ok(allows(20, [half], 60), 'twenty more are to come');
  assert.ok(!allows(20, [half], 61));
  assert.ok(allows(99, [], null), 'an unknown size cannot be judged');
  assert.ok(!allows(100, [], null));
  assert.ok(!allows(60, [{ size: 40, received: 0, counted: 0 }], null));
});

test('a file above the limit is possible, but only as the first of a day', () => {
  assert.ok(allowsFile({ day: '', used: 0 }, [], 500, 100));
  assert.ok(!allowsFile({ day: '', used: 1 }, [], 500, 100));
  const other: Transfer = { size: null, received: 0, counted: 0 };
  assert.ok(!allowsFile({ day: '', used: 0 }, [other], 500, 100));
});

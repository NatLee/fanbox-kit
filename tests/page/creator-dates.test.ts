import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_FILTER } from '../../src/core/select/filter.ts';
import { translator } from '../../src/locales/index.ts';
import type { FirstPost } from '../../src/page/first-post.ts';
import { quickRange } from '../../src/page/ui/quick-range.ts';
import type { JobTarget } from '../../src/shared/jobs.ts';
import { openPanel, redrawn } from '../support/panel.ts';

const en = translator('en');
const boundaries = {
  kind: 'found',
  postId: '100',
  publishedAt: new Date(2018, 11, 31, 23, 59).getTime(),
  latest: { postId: '506', publishedAt: new Date(2024, 2, 1, 0, 1).getTime() },
} as const;

function creatorPanel() {
  const panel = openPanel({ place: { kind: 'creator', creatorId: 'miravale' } });
  const targets: JobTarget[] = [];
  panel.props.actions.save = (target) => void targets.push(target);
  panel.props.actions.firstPost = async () => boundaries;
  panel.update({});
  const submit = () => {
    const before = targets.length;
    panel.visible((node) => node.localName === 'form')[0]!.fire('submit');
    assert.equal(targets.length, before + 1);
    return targets[before]!.creator!.published;
  };
  const click = async (label: string) => {
    panel.button(label).fire('click');
    await redrawn();
  };
  return { ...panel, submit, click, targets };
}

test('inclusive local calendar ranges cross New Year and leap day without changing the end date', () => {
  const end = new Date(2024, 0, 2, 0, 1);
  const stamp = end.getTime();
  assert.deepEqual(quickRange(7, end), { on: true, from: '2023-12-27', until: '2024-01-02' });
  assert.equal(end.getTime(), stamp);
  assert.deepEqual(quickRange(1, new Date(2024, 1, 29, 23, 59)), {
    on: true, from: '2024-02-29', until: '2024-02-29',
  });
  assert.deepEqual(quickRange(7, new Date(2024, 2, 11, 0, 1)), {
    on: true, from: '2024-03-05', until: '2024-03-11',
  });
});

test('all quick ranges can end on the last publication day and all dates clears the filter', async () => {
  const { props, button, click, submit } = creatorPanel();
  await click(en('first.lookup'));
  await click(en('range.latest'));
  assert.deepEqual(submit(), NO_FILTER.published);
  for (const [key, from] of [
    ['range.one', '2024-03-01'],
    ['range.week', '2024-02-24'],
    ['range.recent', '2024-02-01'],
    ['range.quarter', '2023-12-03'],
    ['range.year', '2023-03-03'],
  ] as const) {
    await click(en(key));
    assert.equal(button(en(key)).get('aria-pressed'), 'true');
    assert.deepEqual(submit(), { on: true, from, until: '2024-03-01' });
  }
  await click(en('range.all'));
  assert.equal(button(en('range.all')).get('aria-pressed'), 'true');
  assert.deepEqual(submit(), NO_FILTER.published);
  assert.deepEqual(props.settings?.filter.published, NO_FILTER.published);
});

test('switching the endpoint recalculates the selected shortcut but keeps manually entered dates', async () => {
  const { button, click, field, submit } = creatorPanel();
  await click(en('range.week'));
  const todayRange = submit();
  await click(en('first.lookup'));
  assert.deepEqual(submit(), todayRange);
  await click(en('range.latest'));
  assert.deepEqual(submit(), { on: true, from: '2024-02-24', until: '2024-03-01' });
  field(en('range.from')).enter('2024-02-23');
  await redrawn();
  field(en('range.from')).enter('2024-02-24');
  await redrawn();
  // Even an identical hand-typed range no longer follows the shortcut.
  await click(en('range.today'));
  assert.deepEqual(submit(), { on: true, from: '2024-02-24', until: '2024-03-01' });
  await click(en('range.latest'));
  field(en('range.from')).enter('2023-09-15');
  await redrawn();
  field(en('range.until')).enter('2023-11-05');
  await redrawn();
  assert.equal(button(en('range.week')).get('aria-pressed'), 'false');
  await click(en('range.today'));
  assert.deepEqual(submit(), { on: true, from: '2023-09-15', until: '2023-11-05' });
  await click(en('range.week'));
  assert.deepEqual(submit(), todayRange);
});

test('the two publication links and the independent and combined date actions use local days', async () => {
  const { click, field, submit, visible, targets } = creatorPanel();
  field(en('range.from')).enter('2022-01-02');
  await redrawn();
  await click(en('first.lookup'));
  const [bounds] = visible((node) => node.get('class') === 'date-bounds');
  assert.ok(bounds);
  assert.deepEqual(bounds.all((node) => node.localName === 'a').map((node) => node.get('href')), [
    'https://www.fanbox.cc/@miravale/posts/100',
    'https://www.fanbox.cc/@miravale/posts/506',
  ]);
  assert.equal(targets.length, 0);
  assert.deepEqual(submit(), { on: true, from: '2022-01-02', until: '' });
  await click(en('first.end'));
  assert.deepEqual(submit(), { on: true, from: '2022-01-02', until: '2024-03-01' });
  await click(en('range.all'));
  await click(en('first.both'));
  assert.deepEqual(submit(), { on: true, from: '2018-12-31', until: '2024-03-01' });
});

test('leaving the creator tab cancels a delayed lookup and discards its late response', async () => {
  const { props, click, update, visible } = creatorPanel();
  const signals: AbortSignal[] = [];
  let resolve!: (value: FirstPost) => void;
  props.actions.firstPost = (_, signal) => {
    signals.push(signal);
    return new Promise((finish) => { resolve = finish; });
  };
  update({});
  await click(en('first.lookup'));
  assert.equal(signals[0]?.aborted, false);
  update({ tab: 'jobs' });
  await redrawn();
  assert.equal(signals[0]?.aborted, true);
  resolve(boundaries);
  update({ tab: 'here' });
  await redrawn();
  const [bounds] = visible((node) => node.get('class') === 'date-bounds');
  assert.ok(bounds);
  assert.equal(bounds.all((node) => node.localName === 'a' && !!node.get('href')).length, 0);
});

test('date lookup updates the existing controls in place, including during a manual refresh', async () => {
  const { button, click, field, visible } = creatorPanel();
  const start = field(en('range.from'));
  const apply = button(en('first.both'));
  const latest = button(en('range.latest'));
  const [bounds] = visible((node) => node.get('class') === 'date-bounds');
  assert.ok(bounds);
  assert.ok([apply, latest].every((item) => item.get('disabled') !== null));
  for (const action of ['first.lookup', 'first.refresh'] as const) {
    await click(en(action));
    assert.equal(field(en('range.from')), start);
    assert.equal(button(en('range.latest')), latest);
    assert.equal(button(en('first.both')), apply);
    assert.equal(visible((node) => node.get('class') === 'date-bounds')[0], bounds);
    assert.ok([apply, latest].every((item) => item.get('disabled') === null));
  }
});

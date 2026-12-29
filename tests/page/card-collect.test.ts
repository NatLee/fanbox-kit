import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectCards } from '../../src/page/card-collect.ts';

/** A page with one rendered card and two cards sharing a popup. */
function example(mode: 'normal' | 'no-popup' | 'unreadable' | 'no-close' = 'normal') {
  const events: string[] = [];
  let active = '';
  let top: object | null = null;
  const node = (innerText: string, click: () => void = () => assert.fail('Unexpected click')) => ({
    innerText, click, title: '', isConnected: true,
    width: 320, height: 200, offsetWidth: 320, offsetHeight: 200,
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 320, height: 200 }),
    checkVisibility: () => true,
    scrollIntoView() { top = this; },
    contains(other: object) { return other === this; },
    getAttribute: () => null, closest: () => null, matches: () => false,
  });
  const open = (id: string) => () => {
    assert.equal(active, '');
    events.push(id);
    if (mode !== 'no-popup') active = id;
  };
  const close = {
    ...node('Close', () => { events.push('close'); active = ''; }),
    checkVisibility: () => !!active && mode !== 'no-close',
  };
  const surface = {
    ...node(''), checkVisibility: () => !!active,
    parentElement: { querySelectorAll: () => [close, node('Cancel support')] },
  };
  const controls = [
    node('View Fan Card', open('one')), node('Cancel support'),
    { ...node('Fan Card'), checkVisibility: () => false },
    { ...node('Fan Card'), title: 'Change plan' },
    { ...node('Fan Card'), matches: () => true },
    { ...node('Fan Card'), closest: (selector: string) => selector.includes('form') ? {} : null },
    node('ファンカードを見る', open('two')), close,
  ];
  const cards = [node(''), surface];
  const address = { href: 'https://www.fanbox.cc/creators/supporting' };
  Object.assign(globalThis, {
    location: address, scrollX: 0, scrollY: 0, scrollTo() {},
    HTMLImageElement: class {},
    document: {
      hidden: false,
      querySelectorAll: (selector: string) => selector.includes('canvas') ? cards : controls,
      elementFromPoint: () => top,
      createElement: () => ({
        getContext: () => ({
          drawImage() {},
          getImageData() {
            if (active && mode === 'unreadable') throw new Error('Tainted canvas');
            return { data: Uint8Array.of(0, 0, 0, 255) };
          },
        }),
        toBlob: (callback: (blob: Blob) => void) => callback(new Blob([active || 'visible'])),
      }),
    },
  });
  return { events, address, task: new AbortController() };
}

test('reads displayed and popup cards in order with an interval and no unrelated clicks', async (t) => {
  const { events, task } = example();
  const waits: number[] = [];
  t.mock.method(globalThis, 'setTimeout', (callback: () => void, ms: number) => {
    waits.push(ms);
    queueMicrotask(callback);
  });
  const progress: number[] = [];
  const { cards, missed } = await collectCards(task.signal, () => 5_000, (i) => progress.push(i));
  assert.deepEqual(progress, [1, 2, 3]);
  assert.equal(missed, 0);
  assert.deepEqual(events, ['one', 'close', 'two', 'close']);
  assert.deepEqual(await Promise.all(cards.map((card) => card.text())), ['visible', 'one', 'two']);
  assert.equal(waits.filter((ms) => ms >= 5_000).length, 1);
});

test('canceling a pending popup prevents further actions', async () => {
  const { events, task } = example();
  const pending = collectCards(task.signal, () => 3_000, (i) => {
    if (i === 2) queueMicrotask(() => task.abort());
  });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(events, ['one']);
});

test('an unresponsive entry, unreadable popup or missing close button stops further clicks', async (t) => {
  t.mock.method(globalThis, 'setTimeout', (callback: () => void) => queueMicrotask(callback));
  for (const mode of ['no-popup', 'unreadable', 'no-close'] as const) {
    const { events, task } = example(mode);
    const { cards, missed } = await collectCards(task.signal, () => 3_000, () => {});
    const count = mode === 'no-close' ? 2 : 1;
    assert.equal(cards.length, count);
    assert.equal(missed, 3 - count);
    assert.deepEqual(events, ['one']);
  }
});

test('a route change stops collection before the next click', async () => {
  const { events, task, address } = example();
  const pending = collectCards(task.signal, () => 3_000, () => {
    address.href = 'https://www.fanbox.cc/home/supporting';
  });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(events, []);
});

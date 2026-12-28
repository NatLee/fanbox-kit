import assert from 'node:assert/strict';
import { test } from 'node:test';
import { platformFor } from '../../src/shared/browser.ts';
import { openReply, receive, Unreachable, type Handlers } from '../../src/shared/messages.ts';

const handlers: Handlers<'workshop'> = {
  'blob.selfTest': async () => true,
  'blob.open': async () => '',
  'blob.close': async () => null,
  'archive.open': async () => ({ url: '' }),
  'kept.tidy': async () => null,
  'bench.wake': async () => null,
};
const anyone = () => true;
const message = { to: 'workshop', topic: 'blob.selfTest', data: null };

test('answers a message meant for this party', async () => {
  assert.deepEqual(await receive('workshop', handlers, anyone, message, {}), {
    ok: true,
    value: true,
  });
});

test('leaves messages for others and foreign messages alone', () => {
  for (const other of [{ ...message, to: 'worker' }, null, 'hello', { to: 'workshop' }]) {
    assert.equal(receive('workshop', handlers, anyone, other, {}), null);
  }
});

test('refuses untrusted senders without running the handler', async () => {
  let ran = false;
  const spy: Handlers<'workshop'> = {
    ...handlers,
    'blob.selfTest': async () => (ran = true),
  };
  const reply = await receive('workshop', spy, () => false, message, {});
  assert.equal(reply?.ok, false);
  assert.equal(ran, false);
});

test('refuses unknown topics, including inherited names', async () => {
  for (const topic of ['nope', 'toString', '__proto__']) {
    const reply = await receive('workshop', handlers, anyone, { ...message, topic }, {});
    assert.equal(reply?.ok, false);
  }
});

test('carries a handler failure back as a reason', async () => {
  const failing: Handlers<'workshop'> = {
    ...handlers,
    'blob.selfTest': async () => {
      throw new Error('disk full');
    },
  };
  const reply = await receive('workshop', failing, anyone, message, {});
  assert.deepEqual(reply, { ok: false, reason: 'disk full' });
  assert.throws(() => openReply(reply), /disk full/);
});

test('a missing answer is told apart from a failed one', () => {
  assert.throws(() => openReply(undefined), Unreachable);
  assert.equal(openReply({ ok: true, value: 3 }), 3);
});

test('one Firefox package serves desktop and Android', () => {
  assert.equal(platformFor('firefox', 'win'), 'firefox');
  assert.equal(platformFor('firefox', 'android'), 'firefox-android');
  assert.equal(platformFor('chrome', 'android'), 'chrome');
});

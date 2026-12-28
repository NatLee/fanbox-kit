import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileStatus, readInterrupt } from '../../src/core/pacing/interrupts.ts';
import { LIMITS, USUAL } from '../../src/core/pacing/limits.ts';
import {
  forgetRequests,
  FRESH_PERMIT,
  requestPermit,
  settlePermit,
  type PermitState,
} from '../../src/core/pacing/permit.ts';
import {
  chooseNext,
  FRESH_PACE,
  renewTask,
  settleTask,
  type Pace,
} from '../../src/core/pacing/shipment.ts';
import { newTask, type Task, type Trouble } from '../../src/core/plan/task.ts';

const START = 1_000_000_000;
const MINUTE = 60_000;

function granted(state: PermitState, request: string, ticket: string, now: number): PermitState {
  const { state: after, answer } = requestPermit(state, request, ticket, now);
  assert.equal(answer.kind, 'granted');
  return after;
}

test('the limits themselves match the specification', () => {
  assert.ok(LIMITS.leastApiIntervalMs >= 1_000);
  assert.ok(LIMITS.leastDownloadIntervalMs >= 500);
  assert.ok(USUAL.apiIntervalMs >= 3_000);
  assert.ok(USUAL.downloadIntervalMs >= 1_000);
  assert.ok(LIMITS.cooldownMs >= 5 * MINUTE);
  assert.ok(LIMITS.attempts <= 5);
  assert.ok(LIMITS.parallelDownloads <= 3);
  assert.ok(LIMITS.permitLifeMs > LIMITS.apiTimeoutMs);
});

test('chosen intervals are used, but never go below the floor', () => {
  const held = granted(FRESH_PERMIT, 'a', 't1', START);
  for (const [wanted, least] of [
    [0, 1_000],
    [-9, 1_000],
    [1_500, 1_500],
    [20_000, 20_000],
  ] as const) {
    const { state } = settlePermit(held, 't1', 'ok', START, 0, wanted);
    assert.equal(state.nextAt, START + least);
  }
  for (const [wanted, least] of [
    [0, 500],
    [700, 700],
    [9_000, 9_000],
  ] as const) {
    const choice = chooseNext([task()], FRESH_PACE, 'c', START, 0, wanted);
    assert.ok(choice.kind === 'start' && choice.pace.nextAt === START + least);
  }
  // A failure means the full cooldown, whatever was chosen.
  const { state } = settlePermit(held, 't1', 'failed', START, 0, 1_000);
  assert.ok(state.nextAt >= START + 5 * MINUTE);
});

test('only one request holds the permit', () => {
  const held = granted(FRESH_PERMIT, 'a', 't1', START);
  assert.equal(requestPermit(held, 'b', 't2', START + 5_000).answer.kind, 'wait');
});

test('the next request waits for the interval, a failure for the cooldown', () => {
  const held = granted(FRESH_PERMIT, 'a', 't1', START);
  for (const random of [0, 1]) {
    const good = settlePermit(held, 't1', 'ok', START + 500, random).state;
    const wait = requestPermit(good, 'b', 't2', START + 501).answer;
    assert.ok(wait.kind === 'wait' && wait.until >= START + 500 + USUAL.apiIntervalMs);

    for (const outcome of ['failed', 'login'] as const) {
      const bad = settlePermit(held, 't1', outcome, START + 500, random).state;
      const pause = requestPermit(bad, 'b', 't2', START + 501).answer;
      assert.ok(pause.kind === 'wait' && pause.until >= START + 500 + 5 * MINUTE);
    }
  }
});

test('a request is tried five times, however often it is asked for', () => {
  let state = FRESH_PERMIT;
  let now = START;
  for (let attempt = 1; attempt <= 5; attempt++) {
    state = granted(state, 'a', `t${attempt}`, now);
    const settled = settlePermit(state, `t${attempt}`, 'failed', now, 0);
    assert.equal(settled.verdict, attempt < 5 ? 'retry' : 'giveUp');
    state = settled.state;
    now += 6 * MINUTE;
  }
  assert.equal(requestPermit(state, 'a', 't6', now).answer.kind, 'exhausted');
  assert.equal(requestPermit(state, 'b', 't6', now).answer.kind, 'granted');
  assert.equal(requestPermit(forgetRequests(state, 'a'), 'a', 't6', now).answer.kind, 'granted');
});

test('a permit nobody returned counts as the latest possible failure', () => {
  const held = granted(FRESH_PERMIT, 'a', 't1', START);
  const expired = START + LIMITS.permitLifeMs;
  const { state, answer } = requestPermit(held, 'a', 't2', expired);
  const earliest = START + LIMITS.apiTimeoutMs + 5 * MINUTE;
  assert.ok(answer.kind === 'wait' && answer.until >= earliest);
  assert.equal(state.holder, null);
  assert.equal(granted(state, 'a', 't2', answer.until).attempts['a'], 2);
});

test('a page that leaves hands its permit on after the usual interval', () => {
  const held = granted(FRESH_PERMIT, 'a', 't1', START);
  const { state } = settlePermit(held, 't1', 'abandoned', START + 10, 0);
  granted(state, 'b', 't2', START + 10 + USUAL.apiIntervalMs);
});

test('a late failure still slows down everyone', () => {
  const second = granted({ ...FRESH_PERMIT }, 'b', 't2', START);
  const { state } = settlePermit(second, 't1', 'failed', START, 0);
  assert.equal(state.holder?.ticket, 't2');
  assert.ok(state.nextAt >= START + 5 * MINUTE);
});

test('a clock that was set back does not block requests for days', () => {
  const state = { ...FRESH_PERMIT, nextAt: START + 1_000 * MINUTE };
  const { answer } = requestPermit(state, 'a', 't1', START);
  assert.ok(answer.kind === 'wait' && answer.until <= START + 6 * MINUTE);
});

let nextId = 1;
function task(change: Partial<Task> = {}): Task {
  const facts = { assetKey: 'k', postId: '1', renamed: false, size: null, text: null };
  const file = { ...facts, kind: 'image' as const };
  return { ...newTask(1, { ...file, urls: ['u'], path: ['p'] }), id: nextId++, ...change };
}

const trouble: Trouble = { code: 'server', detail: '' };
const choose = (tasks: Task[], pace: Pace, now = START) => chooseNext(tasks, pace, 'c', now, 0);

test('at most three downloads run at once', () => {
  const active = [task({ state: 'starting' }), task({ state: 'moving' })];
  assert.equal(choose([...active, task()], FRESH_PACE).kind, 'start');
  assert.equal(choose([...active, task({ state: 'moving' }), task()], FRESH_PACE).kind, 'full');
  assert.equal(choose([], FRESH_PACE).kind, 'idle');
});

test('stopping downloads keep their place until they have ended', () => {
  const active = [1, 2, 3].map(() => task({ state: 'moving', stopping: true }));
  assert.equal(choose([...active, task()], FRESH_PACE).kind, 'full');
  for (const kind of ['lost', 'canceled'] as const) {
    assert.equal(settleTask(active[0]!, FRESH_PACE, { kind }, START, 0).task.state, 'canceled');
  }
});

test('downloads start one interval apart', () => {
  const first = choose([task(), task()], FRESH_PACE);
  assert.ok(first.kind === 'start');
  const second = choose([task()], first.pace, START + 1);
  assert.ok(second.kind === 'wait' && second.until >= START + USUAL.downloadIntervalMs);
});

test('waiting files go ahead of files that are cooling down', () => {
  const cooling = task({ state: 'retrying', retryAt: START + 5 * MINUTE });
  const fresh = task();
  const choice = choose([cooling, fresh], FRESH_PACE);
  assert.ok(choice.kind === 'start' && choice.task.id === fresh.id);
  const wait = choose([cooling], FRESH_PACE);
  assert.ok(wait.kind === 'wait' && wait.until === cooling.retryAt);
});

test('a failed file waits five minutes and gives up after five attempts', () => {
  let current = task();
  let now = START;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const choice = choose([current], FRESH_PACE, now);
    assert.ok(choice.kind === 'start');
    const outcome = { kind: 'failed', trouble } as const;
    current = settleTask(choice.task, FRESH_PACE, outcome, now, 0).task;
    assert.equal(current.state, attempt < 5 ? 'retrying' : 'failed');
    assert.ok(current.retryAt >= now + 5 * MINUTE);
    now = current.retryAt;
  }
  // A new round is possible, but not before the cooldown is over.
  const renewed = renewTask(current);
  assert.equal(choose([renewed], FRESH_PACE, now - 1).kind, 'wait');
  assert.equal(choose([renewed], FRESH_PACE, now).kind, 'start');
});

test('two failures in a row pause every download', () => {
  const outcome = { kind: 'failed', trouble } as const;
  const once = settleTask(task(), FRESH_PACE, outcome, START, 0).pace;
  assert.equal(once.cooling, false);
  const twice = settleTask(task(), once, outcome, START, 0).pace;
  assert.ok(twice.cooling && twice.nextAt >= START + 5 * MINUTE);

  const saved = { kind: 'saved', bytes: 1, confirmed: true } as const;
  const between = settleTask(task(), once, saved, START, 0).pace;
  assert.equal(settleTask(task(), between, outcome, START, 0).pace.cooling, false);
});

test('our own texts neither wait for servers nor hide their failures', () => {
  const pace: Pace = { nextAt: START + 5 * MINUTE, streak: 1, cooling: true };
  const text = choose([task({ kind: 'text' })], pace);
  assert.ok(text.kind === 'start');
  assert.deepEqual(text.pace, pace);
  for (const outcome of [
    { kind: 'saved', bytes: 1, confirmed: true },
    { kind: 'failed', trouble },
  ] as const) {
    assert.deepEqual(settleTask(text.task, pace, outcome, START, 0).pace, pace);
  }
  assert.equal(choose([task()], pace).kind, 'wait');
});

test('a missing cover falls back to the smaller version, once', () => {
  const missing = { kind: 'missing', detail: '404' } as const;
  const cover = task({ urls: ['big', 'small'], attempts: 1, state: 'moving' });
  const second = settleTask(cover, FRESH_PACE, missing, START, 0).task;
  assert.deepEqual([second.state, second.urlAt, second.attempts], ['waiting', 1, 0]);
  const end = settleTask({ ...second, state: 'moving' }, FRESH_PACE, missing, START, 0).task;
  assert.deepEqual([end.state, end.trouble?.code], ['failed', 'missing']);
});

test('what the user canceled is not tried again', () => {
  const end = settleTask(task(), FRESH_PACE, readInterrupt('USER_CANCELED'), START, 0).task;
  assert.equal(end.state, 'canceled');
});

test('sorts browser and server answers', () => {
  assert.equal(readInterrupt('SERVER_BAD_CONTENT').kind, 'missing');
  assert.equal(readInterrupt('SERVER_FORBIDDEN').kind, 'failed');
  assert.equal(readInterrupt('SERVER_UNAUTHORIZED').kind, 'refused');
  assert.equal(readInterrupt('FILE_NO_SPACE').kind, 'refused');
  assert.equal(readInterrupt('NETWORK_FAILED').kind, 'failed');
  assert.equal(readInterrupt('SOMETHING_NEW').kind, 'failed');
  assert.equal(readInterrupt('USER_SHUTDOWN').kind, 'lost');
  assert.equal(readInterrupt('CRASH').kind, 'lost');
  assert.equal(readFileStatus(200), null);
  assert.equal(readFileStatus(404)?.kind, 'missing');
  assert.equal(readFileStatus(401)?.kind, 'refused');
  for (const status of [403, 429, 500, 304]) assert.equal(readFileStatus(status)?.kind, 'failed');
});

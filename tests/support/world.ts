/** A simulated clock. Time only moves when everything else has settled. */
export interface World {
  now(): number;
  sleep(ms: number): Promise<void>;
  after(ms: number, work: () => void): () => void;
  every(ms: number, work: () => void): () => void;
  /** Lets time pass until the condition holds; fails when the limit is reached. */
  runUntil(done: () => boolean, limitMs?: number): Promise<void>;
  /** Lets this much time pass. */
  pass(ms: number): Promise<void>;
}

export function createWorld(start = Date.UTC(2026, 2, 4, 3)): World {
  let now = start;
  let timers: { at: number; work: () => void }[] = [];

  const after = (ms: number, work: () => void) => {
    const timer = { at: now + Math.max(ms, 0), work };
    timers.push(timer);
    return () => {
      timers = timers.filter((other) => other !== timer);
    };
  };

  const runUntil = async (done: () => boolean, limitMs = 24 * 3_600_000) => {
    const limit = now + limitMs;
    for (;;) {
      await settle();
      if (done()) return;
      const next = timers.reduce<(typeof timers)[number] | null>(
        (first, timer) => (first === null || timer.at < first.at ? timer : first),
        null,
      );
      if (!next || next.at > limit) throw new Error('nothing more happens within the limit');
      timers = timers.filter((timer) => timer !== next);
      now = Math.max(now, next.at);
      next.work();
    }
  };

  return {
    now: () => now,
    sleep: (ms) => new Promise((resolve) => void after(ms, resolve)),
    after,
    every(ms, work) {
      let cancel = () => {};
      const again = () => {
        cancel = after(ms, () => {
          again();
          work();
        });
      };
      again();
      return () => cancel();
    },
    runUntil,
    async pass(ms) {
      let over = false;
      after(ms, () => (over = true));
      await runUntil(() => over, ms);
    },
  };
}

/** Database transactions under way. Time must not move while there are any. */
export const activity = { transactions: 0 };

const QUIET_TURNS = 20;

/** Waits until nothing has happened for a number of turns. */
async function settle(): Promise<void> {
  for (let quiet = 0; quiet < QUIET_TURNS; quiet++) {
    await new Promise((resolve) => setImmediate(resolve));
    if (activity.transactions > 0) quiet = 0;
  }
}

/** Repeatable numbers between 0 and 1. */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

import type { Hold } from '../shared/jobs.ts';
import type { ClaimAnswer } from '../shared/messages.ts';
import { carry, type Sink, type Tools } from './carry.ts';

export interface Item {
  taskId: number;
  name: string;
  state: 'moving' | 'handed' | 'ended';
  received: number;
  total: number | null;
  /** The copy we still have, for saving it once more. */
  file: Blob | null;
}

export interface BenchView {
  items: Item[];
  /** When the next file may start, if that is what we are waiting for. */
  pausedUntil: number | null;
  /** Set while only the user can let saving go on. */
  hold: Hold | null;
}

export interface BenchTools extends Tools {
  sleep(ms: number): Promise<void>;
  show(view: BenchView): void;
}

/** How long a finished file can be saved again. */
const KEEP_MS = 10 * 60_000;
const LONGEST_NAP_MS = 15_000;
const IDLE_NAP_MS = 30_000;
/** Long enough to take over the files of a tab that crashed. */
const IDLE_ROUNDS = 3;

/**
 * Asks the worker for one file after another. How many may run at once, and
 * when, is decided there; this side never starts anything on its own.
 */
export function createBench(tools: BenchTools) {
  const view: BenchView = { items: [], pausedUntil: null, hold: null };
  let bell = Promise.withResolvers<void>();
  let leaving = new AbortController();

  const ring = () => {
    bell.resolve();
    bell = Promise.withResolvers<void>();
  };
  const show = () => tools.show({ ...view, items: [...view.items] });

  const start = async (next: Extract<ClaimAnswer, { kind: 'start' }>) => {
    const { task, claim, text } = next;
    const item: Item = {
      taskId: task.id,
      name: task.path.at(-1)!,
      state: 'moving',
      received: 0,
      total: task.size,
      file: null,
    };
    view.items = [item, ...view.items.filter((old) => old.taskId !== task.id)];
    show();
    const result = await carry(tools, task, claim, text, leaving.signal, (progress) => {
      Object.assign(item, progress);
      show();
    });
    item.state = result.outcome.kind === 'saved' ? 'handed' : 'ended';
    item.file = result.file;
    show();
    ring();
    if (result.file) void clearLater(item, result.sink);
  };

  const clearLater = async (item: Item, sink: Sink | null) => {
    await tools.sleep(KEEP_MS);
    item.file = null;
    await sink?.discard().catch(() => {});
    show();
  };

  return {
    ring,
    async continue() {
      await tools.askDispatch('saving.continue', null);
      ring();
    },
    /** The tab is closing: gives the unfinished files back right away. */
    leave() {
      leaving.abort();
      leaving = new AbortController();
    },
    async run(): Promise<never> {
      let idleRounds = 0;
      for (;;) {
        // Taken before asking, so that a ring during the question is not missed.
        const rung = bell.promise;
        let next: ClaimAnswer;
        try {
          next = await tools.askDispatch('task.claim', null);
        } catch {
          await tools.sleep(LONGEST_NAP_MS);
          continue;
        }
        view.pausedUntil = next.kind === 'wait' ? next.until : null;
        view.hold = next.kind === 'held' ? next.hold : null;
        idleRounds = next.kind === 'idle' ? idleRounds + 1 : 0;
        show();

        switch (next.kind) {
          case 'start':
            void start(next);
            break;
          case 'wait': {
            const nap = Math.min(Math.max(next.until - tools.now(), 100), LONGEST_NAP_MS);
            await Promise.race([rung, tools.sleep(nap)]);
            break;
          }
          case 'held':
            // Continuing rings the bell, wherever the user does it.
            await rung;
            break;
          case 'full':
            await Promise.race([rung, tools.sleep(LONGEST_NAP_MS)]);
            break;
          case 'idle':
            await (idleRounds > IDLE_ROUNDS
              ? rung
              : Promise.race([rung, tools.sleep(IDLE_NAP_MS)]));
        }
      }
    },
  };
}

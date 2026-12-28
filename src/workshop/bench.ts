import type { Hold } from '../shared/jobs.ts';
import type { ClaimAnswer } from '../shared/messages.ts';
import { flatName } from '../core/naming/render.ts';
import { carry, type Tools } from './carry.ts';

export interface Item {
  taskId: number;
  name: string;
  state: 'moving' | 'packed' | 'handed' | 'ended';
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
  /** Keeps packed contents until the returned function is called. */
  hold(taskIds: number[]): () => void;
  /** Removes packed contents that are no longer needed. */
  tidy(): Promise<void>;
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
    const { task, archive } = next;
    const release = tools.hold(archive?.map(({ taskId }) => taskId) ?? [task.id]);
    const item: Item = {
      taskId: task.id,
      name: task.mode === 'pack' ? task.path.at(-1)! : flatName(task.path),
      state: 'moving',
      received: 0,
      total: task.size,
      file: null,
    };
    view.items = [item, ...view.items.filter((old) => old.taskId !== task.id)];
    show();
    const result = await carry(tools, next, leaving.signal, (progress) => {
      Object.assign(item, progress);
      show();
    });
    const { kind } = result.outcome;
    item.state = kind === 'saved' ? 'handed' : kind === 'packed' ? 'packed' : 'ended';
    item.file = result.file;
    show();
    ring();
    if (!result.file) {
      release();
      return;
    }
    await tools.sleep(KEEP_MS);
    item.file = null;
    await result.sink?.discard().catch(() => {});
    show();
    release();
    if (archive) await tools.tidy().catch(() => {});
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
            if (idleRounds === 1) await tools.tidy().catch(() => {});
            await (idleRounds > IDLE_ROUNDS
              ? rung
              : Promise.race([rung, tools.sleep(IDLE_NAP_MS)]));
        }
      }
    },
  };
}

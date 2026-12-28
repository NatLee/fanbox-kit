import { ext } from '../shared/browser.ts';
import type { AskParty } from '../shared/messages.ts';
import type { BenchTools } from './bench.ts';
import type { Kept } from './kept.ts';
import { prepareSinks } from './sinks.ts';

/** The real surroundings of a bench, wherever it runs. */
export function createTools(
  askDispatch: AskParty<'dispatch'>,
  kept: Kept,
  outward: Pick<BenchTools, 'hand' | 'show'>,
): BenchTools {
  let sinks: ReturnType<typeof prepareSinks> | null = null;
  return {
    askDispatch,
    // The login cookie is needed, and the host permission allows sending it.
    fetchFile: (url, signal) => fetch(url, { credentials: 'include', signal }),
    async openSink(task) {
      if (task.mode === 'pack') return kept.keep(task.id);
      sinks ??= prepareSinks();
      return (await sinks)();
    },
    openArchive: kept.open,
    hold: kept.hold,
    tidy: kept.tidy,
    everySecond(work) {
      const timer = setInterval(() => {
        work();
        // Firefox suspends a background that does not use any browser API.
        if (BUILD_TARGET === 'firefox') void ext.runtime.getPlatformInfo();
      }, 1_000);
      return () => clearInterval(timer);
    },
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    ...outward,
  };
}

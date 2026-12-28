import type { Mode } from '../core/plan/task.ts';
import type { Handlers } from '../shared/messages.ts';
import type { SavingRules } from '../shared/settings.ts';
import { noteTidied, readArchive, readKept } from './packs.ts';
import {
  claimTask,
  finishTask,
  readText,
  reclaimSilentTasks,
  recordProgress,
  setHold,
} from './queue.ts';
import type { Saver } from './saver.ts';
import type { WorkshopLink } from './workshop-link.ts';

/**
 * Saves through a visible tab, because Firefox for Android has no downloads API.
 * The tab asks for work by itself; the worker only opens it.
 */
export function createTabSaver(workshop: WorkshopLink): Saver {
  return {
    async wake(asked) {
      // Never open a tab the user did not ask for, or closed on purpose. An open
      // tab notices stopped tasks with its next progress report.
      if (asked) await workshop.ask('bench.wake', null);
    },
    async refine(overview) {
      return overview;
    },
  };
}

/**
 * Gives work to whoever fetches files for us: the saving tab on Android, which
 * saves everything, or the workshop elsewhere, which only packs.
 */
export function dispatchDuties(
  rules: () => Promise<SavingRules>,
  lanes: () => Promise<readonly Mode[]>,
  /** An archive may be ready to be saved. */
  onFinish: () => void = () => {},
  /** Only the user can let saving go on now. */
  onHold: () => void = () => {},
): Handlers<'dispatch'> {
  return {
    async 'task.claim'() {
      const mine = await lanes();
      await reclaimSilentTasks(mine);
      const next = await claimTask(await rules(), mine);
      if (next.kind === 'held') onHold();
      if (next.kind !== 'start') return next;
      const { task } = next;
      const archive = task.kind === 'archive' ? await readArchive(task) : null;
      return { ...next, text: await readText(task), archive };
    },
    async 'task.progress'({ taskId, claim, received, total }) {
      return { keepGoing: await recordProgress(taskId, claim, { received, total }) };
    },
    async 'task.finish'({ taskId, claim, outcome, received }) {
      await finishTask(taskId, claim, outcome, received);
      onFinish();
      return null;
    },
    async 'kept.needed'() {
      return readKept();
    },
    async 'kept.tidied'() {
      await noteTidied();
      return null;
    },
    async 'saving.continue'() {
      await setHold(null);
      return null;
    },
  };
}

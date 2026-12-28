import type { Handlers } from '../shared/messages.ts';
import { claimTask, finishTask, readText, reclaimSilentTasks, recordProgress } from './queue.ts';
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

export const dispatchDuties: Handlers<'dispatch'> = {
  async 'task.claim'() {
    await reclaimSilentTasks();
    const next = await claimTask();
    return next.kind === 'start' ? { ...next, text: await readText(next.task) } : next;
  },
  async 'task.progress'({ taskId, claim, received, total }) {
    return { keepGoing: await recordProgress(taskId, claim, { received, total }) };
  },
  async 'task.finish'({ taskId, claim, outcome }) {
    await finishTask(taskId, claim, outcome);
    return null;
  },
};

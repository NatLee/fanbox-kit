import type { Platform } from '../shared/browser.ts';
import type { Handlers } from '../shared/messages.ts';
import {
  deliver,
  dismissJob,
  openJob,
  readOverview,
  requestForJob,
  retryFailed,
  settleRequest,
  stopJob,
} from './jobs.ts';
import type { Saver } from './saver.ts';
import type { WorkshopLink } from './workshop-link.ts';

export interface Equipment {
  platform: Platform;
  saver: Saver;
  workshop: WorkshopLink;
}

/** What the worker does for our script on a Fanbox page. */
export function workerDuties(
  version: () => string,
  equipment: () => Promise<Equipment>,
): Handlers<'worker'> {
  return {
    async 'status.check'() {
      const { platform, workshop } = await equipment();
      const workshopReady = await workshop.ask('blob.selfTest', null);
      return { version: version(), platform, workshopReady };
    },
    async 'jobs.view'() {
      const { platform, saver } = await equipment();
      return saver.refine(await readOverview(platform));
    },
    async 'job.open'({ scope }, sender) {
      return openJob(scope, sender.tab?.incognito ?? false);
    },
    async 'job.deliver'({ jobId, result }) {
      await deliver(jobId, result);
      await startSaving(equipment, jobId);
      return null;
    },
    async 'job.stop'({ jobId }) {
      await stopJob(jobId);
      await (await equipment()).saver.wake(false);
      return null;
    },
    async 'job.retry'({ jobId }) {
      await retryFailed(jobId);
      await startSaving(equipment, jobId);
      return null;
    },
    async 'job.dismiss'({ jobId }) {
      await dismissJob(jobId);
      return null;
    },
    async 'permit.request'({ jobId, request }) {
      return requestForJob(jobId, request);
    },
    async 'permit.settle'({ ticket, outcome }) {
      return settleRequest(ticket, outcome);
    },
    async 'saving.open'() {
      await (await equipment()).saver.wake(true);
      return null;
    },
  };
}

/** Does nothing for a job without files, so that no tab opens in vain. */
async function startSaving(equipment: () => Promise<Equipment>, jobId: number): Promise<void> {
  const { platform, saver } = await equipment();
  const job = (await readOverview(platform)).jobs.find(({ id }) => id === jobId);
  if (job && job.counts.waiting + job.counts.retrying > 0) await saver.wake(true);
}

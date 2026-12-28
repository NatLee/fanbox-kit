import type { Platform } from '../shared/browser.ts';
import type { Handlers } from '../shared/messages.ts';
import { layoutFor, parseNaming, type Settings } from '../shared/settings.ts';
import {
  beginSaving,
  deliver,
  dismissJob,
  openJob,
  readOverview,
  recallPost,
  requestForJob,
  retryFailed,
  settleRequest,
  stopJob,
  type Arrangement,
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
  settings: () => Promise<Settings>,
): Handlers<'worker'> {
  /** Does nothing for a job without files, so that no tab opens in vain. */
  const save = async (jobId: number) => {
    const { platform, saver } = await equipment();
    const job = (await readOverview(platform)).jobs.find(({ id }) => id === jobId);
    if (job && job.counts.waiting + job.counts.retrying > 0) await saver.wake(true);
  };
  const arrange = async ({ naming }: Settings): Promise<Arrangement> => ({
    naming: parseNaming(naming),
    layout: layoutFor((await equipment()).platform),
  });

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
      const { contents, filter } = await settings();
      return openJob(scope, sender.tab?.incognito ?? false, { contents, filter });
    },
    async 'job.deliver'({ jobId, result }) {
      const current = await settings();
      await deliver(jobId, result, await arrange(current), current.autoStart);
      await save(jobId);
      return null;
    },
    async 'job.start'({ jobId }) {
      await beginSaving(jobId, await arrange(await settings()));
      await save(jobId);
      return null;
    },
    async 'job.stop'({ jobId }) {
      await stopJob(jobId);
      await (await equipment()).saver.wake(false);
      return null;
    },
    async 'job.retry'({ jobId }) {
      await retryFailed(jobId);
      await save(jobId);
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
    async 'post.recall'({ postId }) {
      return recallPost(postId);
    },
  };
}

import type { Words } from '../core/document/words.ts';
import type { Arrangement } from '../core/plan/files.ts';
import type { Platform } from '../shared/browser.ts';
import type { Handlers } from '../shared/messages.ts';
import { layoutFor, parseNaming, type Settings } from '../shared/settings.ts';
import {
  beginSaving,
  deliver,
  nextStep,
  requestForJob,
  settleRequest,
} from './collecting.ts';
import {
  adoptJobs,
  dismissJob,
  hasWaitingFiles,
  leaveJobs,
  openJob,
  readOverview,
  recallPost,
  resumeJob,
  retryFailed,
  stopCollecting,
  stopJob,
} from './jobs.ts';
import type { Saver } from './saver.ts';
import type { Runner } from './store/database.ts';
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
  /** Stays the same until the browser is closed. */
  session: () => Promise<string>,
  /** For saved texts, in the language of the user. */
  words: () => Words,
): Handlers<'worker'> {
  /** Does nothing for a job without files, so that no tab opens in vain. */
  const save = async (jobId: number) => {
    if (await hasWaitingFiles(jobId)) await (await equipment()).saver.wake(true);
  };
  const runnerFor = async (id: string, sender: chrome.runtime.MessageSender): Promise<Runner> => ({
    id,
    tabId: sender.tab?.id ?? -1,
    session: await session(),
    left: false,
  });
  const arrange = async ({ naming }: Settings): Promise<Arrangement> => ({
    naming: parseNaming(naming),
    layout: layoutFor((await equipment()).platform),
    words: words(),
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
    async 'job.open'({ scope, mode, runner }, sender) {
      const { contents, filter } = await settings();
      const answer = await openJob({
        scope,
        mode,
        runner: await runnerFor(runner, sender),
        privateWindow: sender.tab?.incognito ?? false,
        selection: { contents, filter },
      });
      // Ends the transfers of jobs that were replaced.
      if (mode === 'replace') await (await equipment()).saver.wake(false);
      return answer;
    },
    async 'job.adopt'({ runner }, sender) {
      return { jobIds: await adoptJobs(await runnerFor(runner, sender)) };
    },
    async 'job.leave'({ runner }) {
      await leaveJobs(runner);
      return null;
    },
    async 'job.resume'({ jobId, runner }, sender) {
      return { going: await resumeJob(jobId, await runnerFor(runner, sender)) };
    },
    async 'job.next'({ jobId, runner }) {
      return nextStep(jobId, runner);
    },
    async 'job.deliver'({ jobId, runner, key, found }) {
      const current = await settings();
      const { autoStart } = current;
      const queued = await deliver(jobId, runner, key, found, await arrange(current), autoStart);
      if (queued) await save(jobId);
      return null;
    },
    async 'job.stopReading'({ jobId }) {
      await stopCollecting(jobId);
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
    async 'permit.request'({ jobId, runner, request }) {
      return requestForJob(jobId, runner, request);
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

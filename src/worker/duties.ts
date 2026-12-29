import type { Words } from '../core/document/words.ts';
import { NO_FILTER, validPublishedRange } from '../core/select/filter.ts';
import type { Platform } from '../shared/browser.ts';
import type { Hold } from '../shared/jobs.ts';
import type { Abilities, Handlers } from '../shared/messages.ts';
import {
  layoutFor,
  parseNaming,
  savingRules,
  usesZip,
  type Settings,
} from '../shared/settings.ts';
import {
  beginSaving,
  deliver,
  nextStep,
  readyPosts,
  requestForJob,
  settleRequest,
  type QueueOptions,
} from './collecting.ts';
import { readFailures } from './failures.ts';
import { addToHistory, clearHistory, readHistoryAfter } from './history.ts';
import {
  adoptJobs,
  choosePosts,
  dismissJob,
  hasWaitingFiles,
  leaveJobs,
  openJob,
  pauseCollecting,
  postOptions,
  readFilePage,
  readOverview,
  readPostQueue,
  recallPost,
  resumeJob,
  retryFailed,
  saveAgain,
  stopCollecting,
  stopJob,
} from './jobs.ts';
import { setHold } from './queue.ts';
import { editCreator } from './creators.ts';
import type { Saver } from './saver.ts';
import type { Runner } from './store/database.ts';
import type { WorkshopLink } from './workshop-link.ts';

export interface Equipment {
  platform: Platform;
  saver: Saver;
  workshop: WorkshopLink;
}

export interface Extras {
  abilities(): Promise<Abilities>;
  /** Something may have happened that the user wants to know. */
  onNews(): void;
}

const NO_EXTRAS: Extras = {
  abilities: async () => ({ notifications: false, shortcuts: null }),
  onNews() {},
};

/** What the worker does for our script on a Fanbox page. */
export function workerDuties(
  version: () => string,
  equipment: () => Promise<Equipment>,
  settings: () => Promise<Settings>,
  /** Stays the same until the browser is closed. */
  session: () => Promise<string>,
  /** For saved texts, in the language of the user. */
  words: (settings: Settings) => Words,
  { abilities, onNews }: Extras = NO_EXTRAS,
): Handlers<'worker'> {
  /** Does nothing for a job without files, so that no tab opens in vain. */
  const save = async (jobId: number) => {
    if (await hasWaitingFiles(jobId)) await (await equipment()).saver.wake(true);
    onNews();
  };
  const setSaving = async (hold: Hold | null) => {
    await setHold(hold);
    // Only going on is a reason to open the saving tab on Android.
    await (await equipment()).saver.wake(hold === null);
  };
  const runnerFor = async (id: string, sender: chrome.runtime.MessageSender): Promise<Runner> => ({
    id,
    tabId: sender.tab?.id ?? -1,
    session: await session(),
    left: false,
  });
  const arrange = async (current: Settings): Promise<QueueOptions> => {
    const { platform } = await equipment();
    const { saving, naming } = current;
    const limit = saving.singleZip ? Number.MAX_SAFE_INTEGER : saving.zipGibibytes * 1024 ** 3;
    return {
      skipSaved: saving.skipSaved,
      packLimit: usesZip(current, platform) ? limit : null,
      naming: parseNaming(naming),
      layout: layoutFor(current, platform),
      words: words(current),
    };
  };

  return {
    async 'status.check'() {
      const { platform, workshop } = await equipment();
      const workshopReady = await workshop.ask('blob.selfTest', null);
      return { version: version(), platform, workshopReady };
    },
    async 'jobs.view'() {
      const { platform, saver } = await equipment();
      const { dailyLimit } = savingRules(await settings());
      return saver.refine(await readOverview(platform, dailyLimit));
    },
    async 'job.files'({ jobId, page, failedOnly }) {
      const result = await readFilePage(jobId, page, failedOnly);
      if (result.files.some((file) => file.state === 'moving' || file.state === 'starting')) {
        const { saver } = await equipment();
        await saver.refineFiles?.(result.files);
      }
      return result;
    },
    async 'abilities.read'() {
      return abilities();
    },
    async 'creators.edit'({ creatorId, operation }) {
      await editCreator(creatorId, operation);
      return null;
    },
    async 'job.open'({ scope, creator, mode, runner, quick }, sender) {
      const current = await settings();
      const { contents, filter } = current;
      const batch = scope.kind === 'creator' ? creator : undefined;
      const published = batch?.published ?? filter.published;
      // Check before a replacement can stop any existing work.
      if (!validPublishedRange(published)) return { kind: 'invalidDates' };
      const all = batch?.allContents;
      const answer = await openJob({
        scope,
        mode,
        runner: await runnerFor(runner, sender),
        pickFirst: batch?.pickFirst === true,
        reviewFirst: batch?.reviewFirst === true,
        incremental: batch?.incremental === true,
        quick: scope.kind === 'post' && quick === true,
        privateWindow: sender.tab?.incognito ?? false,
        selection: {
          contents: all
            ? {
                images: 'original',
                attachments: true,
                cover: true,
                body: true,
                links: true,
                comments: true,
                textFormat: contents.textFormat,
              }
            : contents,
          filter: { ...(all ? NO_FILTER : filter), published },
        },
      });
      if (answer.kind === 'readyPost') {
        await beginSaving(answer.jobId, await arrange(current));
        await save(answer.jobId);
      }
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
    async 'job.pauseReading'({ jobId }) {
      await pauseCollecting(jobId);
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
      else onNews();
      return null;
    },
    async 'job.stopReading'({ jobId }) {
      await stopCollecting(jobId);
      return null;
    },
    async 'job.options'({ jobId }) {
      return postOptions(jobId);
    },
    async 'job.queue'({ jobId, page, pendingOnly }) {
      return readPostQueue(jobId, page, pendingOnly);
    },
    async 'job.choose'({ jobId, postIds, runner, reviewFirst }, sender) {
      const going = await choosePosts(jobId, postIds, await runnerFor(runner, sender), reviewFirst);
      return { going };
    },
    async 'job.posts'({ jobId }) {
      return readyPosts(jobId);
    },
    async 'job.start'({ jobId, postIds }) {
      await beginSaving(jobId, await arrange(await settings()), postIds);
      await save(jobId);
      return null;
    },
    async 'job.stop'({ jobId }) {
      await stopJob(jobId);
      await (await equipment()).saver.wake(false);
      return null;
    },
    async 'job.failures'({ jobId }) {
      return readFailures(jobId);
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
      const { protection } = await settings();
      return settleRequest(ticket, outcome, protection.apiSeconds * 1_000);
    },
    async 'saving.open'() {
      await (await equipment()).saver.wake(true);
      return null;
    },
    async 'saving.pause'() {
      await setSaving('user');
      return null;
    },
    async 'saving.continue'() {
      await setSaving(null);
      return null;
    },
    async 'files.again'({ jobId, taskIds }) {
      await saveAgain(jobId, taskIds);
      await save(jobId);
      return null;
    },
    async 'history.read'({ after }) {
      return readHistoryAfter(after);
    },
    async 'history.add'({ entries }) {
      return { added: await addToHistory(entries) };
    },
    async 'history.clear'() {
      await clearHistory();
      return null;
    },
    async 'post.recall'({ postId }) {
      return recallPost(postId);
    },
  };
}

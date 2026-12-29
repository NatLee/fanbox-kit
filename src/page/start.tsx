import { render } from 'preact';
import { isCardPage } from '../core/card/batch.ts';
import type { Post } from '../core/fanbox/post.ts';
import { readPlace, samePlace, type Place } from '../core/route/place.ts';
import { extensionAlive } from '../shared/browser.ts';
import { isWorking, type JobTarget, type OpenMode, type Overview } from '../shared/jobs.ts';
import { describeError, type Abilities, type AskParty } from '../shared/messages.ts';
import { ask, fromThisExtension, listen } from '../shared/post-office.ts';
import { watchAddress } from './address-watch.ts';
import { sendToFanbox, watchForLeaving, type Line } from './api-client.ts';
import { cardPicker } from './card.tsx';
import { collectJob } from './collect.ts';
import { readCreatorArt, type CreatorArt } from './creator-art.ts';
import { failureFile } from './failure-file.ts';
import { findFirstPost, type FirstPost } from './first-post.ts';
import { offerFile } from './history-file.ts';
import { editSettings } from './settings-editor.ts';
import { App, type Actions, type OpenQuestion } from './ui/app.tsx';
import { createIsland } from './ui/island.ts';
import type { Tab } from './ui/tabs.tsx';

const LOOK_OPEN_MS = 1_000;
const LOOK_WORKING_MS = 3_000;

const askWorker: AskParty<'worker'> = (topic, data) => ask('worker', topic, data);

const line: Line = {
  askWorker,
  runner: crypto.randomUUID(),
  send: sendToFanbox,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: Date.now,
};

export function startPage(): void {
  const { runner } = line;
  const island = createIsland();
  let place: Place = { kind: 'elsewhere' };
  let open = false;
  let tab: Tab = 'here';
  let overview: Overview | null = null;
  let abilities: Abilities | null = null;
  let creatorRun = 0;
  let known: Post | null = null;
  // Only retain artwork from creator pages in this tab, never in saved jobs.
  const artwork = new Map<string, CreatorArt>();
  // Reopening a creator panel need not repeat an index and its boundary pages.
  const dateCache = new Map<string, { at: number; result: FirstPost }>();
  let problem = '';
  let question: OpenQuestion | null = null;
  /** Keep the queue visible until the first overview after opening a job. */
  let starting = false;
  /** Jobs this page is collecting. */
  const collecting = new Map<number, AbortController>();

  const draw = () => {
    const { settings, round, results, t } = editor.snapshot();
    const onThisPage = place.kind === 'post' && known?.id === place.postId;
    const state = { place, open, tab, overview, abilities, settings, round, creatorRun };
    const view = { ...state, results, problem, question, starting, cardPage: isCardPage(location.href) };
    render(
      <App {...view} artwork={artwork} known={onThisPage ? known : null} t={t} actions={actions} />,
      island.root,
    );
  };

  /** Shows what the user will want to see next, without taking the focus away. */
  const goTo = (next: Tab) => {
    if (tab === next) return;
    tab = next;
    if (!open) return;
    const focused = island.holdsFocus();
    draw();
    if (focused) island.focusOn(`#tab-${next}`);
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = async () => {
    clearTimeout(timer);
    try {
      overview = await askWorker('jobs.view', null);
      if (open && place.kind === 'post' && known?.id !== place.postId) {
        known = (await askWorker('post.recall', { postId: place.postId })) ?? known;
      }
      if (open && 'creatorId' in place) {
        const { creatorId } = place;
        const observed = known?.creator.id === creatorId ? known.creator.number : undefined;
        const identity = observed || overview.jobs.flatMap((job) => job.files)
          .find((file) => file.creatorId === creatorId && file.creatorNumber)?.creatorNumber;
        const previous = artwork.get(creatorId);
        if (identity && previous && previous.number !== identity) artwork.delete(creatorId);
        const art = readCreatorArt(document, identity);
        // A page change can leave the previous creator's banner in the DOM for a moment.
        if (art && (identity || ![...artwork].some(([id, item]) => id !== creatorId && item.number === art.number))) {
          artwork.set(creatorId, previous?.number === art.number ? { ...previous, ...art } : art);
        }
      }
    } catch (error) {
      if (!extensionAlive()) {
        problem = editor.t('status.stale');
        draw();
        return;
      }
      problem = describeError(error);
    }
    draw();
    clearTimeout(timer);
    if (document.hidden) return;
    const working = overview?.jobs.some(isWorking) ?? false;
    if (open) timer = setTimeout(look, LOOK_OPEN_MS);
    else if (working || collecting.size > 0) timer = setTimeout(look, LOOK_WORKING_MS);
  };

  const showError = (error: unknown) => {
    problem = extensionAlive() ? describeError(error) : editor.t('status.stale');
  };

  /** Runs something the user asked for and shows the result right away. */
  const act = async (work: () => Promise<unknown>) => {
    problem = '';
    try {
      await work();
    } catch (error) {
      showError(error);
    }
    await look();
  };

  /** Works on a job in the background until it is over. */
  const collect = (jobId: number) => {
    const previous = collecting.get(jobId);
    if (previous) {
      // Resume can arrive just before the old loop exits. Restart once it has settled.
      previous.abort();
      return;
    }
    const loop = new AbortController();
    collecting.set(jobId, loop);
    collectJob(line, jobId, parseHtml, loop.signal)
      .catch((error: unknown) => {
        showError(error);
        // Shown as interrupted, so that the user can continue it.
        return askWorker('job.leave', { runner }).catch(() => {});
      })
      .finally(() => {
        collecting.delete(jobId);
        if (loop.signal.aborted) collect(jobId);
        void look();
      });
  };

  const adopt = async () => {
    const { jobIds } = await askWorker('job.adopt', { runner });
    jobIds.forEach(collect);
  };

  const openJob = async (target: JobTarget, mode: OpenMode) => {
    if (starting) return;
    const origin = place;
    starting = true;
    question = null;
    draw();
    try {
      await act(async () => {
        const answer = await askWorker('job.open', { ...target, mode, runner });
        if (answer.kind === 'unfinished') {
          if (open && place === origin) {
            question = { kind: 'unfinished', target };
            goTo('here');
          }
          return;
        }
        if (answer.kind === 'invalidDates') {
          problem = editor.t('range.invalid');
          open = true;
          goTo('here');
          return;
        }
        if (answer.kind === 'opened') {
          if (target.scope.kind === 'creator') creatorRun++;
          collect(answer.jobId);
        } else if (answer.kind === 'alreadyRunning') problem = editor.t('job.alreadyRunning');
        goTo('jobs');
      });
    } finally {
      starting = false;
      draw();
    }
  };

  const editor = editSettings(island.root, askWorker, draw, act, showError);
  const pickCard = cardPicker(
    island.root,
    () => editor.t,
    () => (editor.snapshot().settings?.protection.apiSeconds ?? 3) * 1_000,
  );

  const actions: Actions = {
    toggle() {
      const focused = island.holdsFocus();
      open = !open;
      problem = '';
      question = null;
      editor.clearResults();
      draw();
      if (open) island.focusOn(`#tab-${tab}`);
      else if (focused) island.focusOn('.capsule');
      if (!open) return;
      void look();
      askWorker('abilities.read', null).then(
        (answer) => {
          abilities = answer;
          draw();
        },
        // Without an answer, what depends on it is simply not offered.
        () => {},
      );
    },
    show: goTo,
    pickCard: () => pickCard(false),
    pickCards: () => pickCard('batch'),
    editCreator: (creatorId, operation) =>
      void act(() => askWorker('creators.edit', { creatorId, operation })),
    cachedDates(creatorId) {
      const cached = dateCache.get(creatorId);
      return cached && Date.now() - cached.at < 5 * 60_000 ? cached.result : null;
    },
    async firstPost(creatorId, signal) {
      const result = await findFirstPost(line, creatorId, signal);
      if (!signal.aborted && (result.kind === 'found' || result.kind === 'empty')) {
        dateCache.set(creatorId, { at: Date.now(), result });
      }
      return result;
    },
    save(target) {
      if (target.scope.kind === 'following') {
        // This can mean thousands of requests.
        question = { kind: 'following', target };
        draw();
      } else {
        void openJob(target, 'ask');
      }
    },
    answer(mode) {
      const target = question?.target;
      question = null;
      draw();
      if (target && mode) void openJob(target, mode);
    },
    resume: (jobId) =>
      void act(async () => {
        const { going } = await askWorker('job.resume', { jobId, runner });
        if (going) collect(jobId);
      }),
    pauseReading: (jobId) => void act(() => askWorker('job.pauseReading', { jobId })),
    stopReading: (jobId) => void act(() => askWorker('job.stopReading', { jobId })),
    readyPosts: (jobId) => askWorker('job.posts', { jobId }),
    postQueue: (jobId, page, pendingOnly) => askWorker('job.queue', { jobId, page, pendingOnly }),
    filePage: (jobId, page, failedOnly) => askWorker('job.files', { jobId, page, failedOnly }),
    postOptions: (jobId) => askWorker('job.options', { jobId }),
    choosePosts: (jobId, postIds, reviewFirst) =>
      act(async () => {
        const { going } = await askWorker('job.choose', { jobId, runner, postIds, reviewFirst });
        if (going) collect(jobId);
      }),
    start: (jobId, postIds) =>
      void act(() => askWorker('job.start', { jobId, ...(postIds && { postIds }) })),
    stop: (jobId) => void act(() => askWorker('job.stop', { jobId })),
    retry: (jobId) => void act(() => askWorker('job.retry', { jobId })),
    exportFailures: (jobId) =>
      void act(async () => {
        const rows = await askWorker('job.failures', { jobId });
        if (!rows.length) problem = editor.t('report.empty');
        else offerFile(failureFile(rows, editor.t), `fanboxkit-failures-${jobId}.json`);
      }),
    dismiss: (jobId) => void act(() => askWorker('job.dismiss', { jobId })),
    openSavingTab: () => void act(() => askWorker('saving.open', null)),
    pauseSaving: () => void act(() => askWorker('saving.pause', null)),
    continueSaving: () => void act(() => askWorker('saving.continue', null)),
    saveAgain: (jobId, taskId) =>
      void act(() =>
        askWorker('files.again', { jobId, taskIds: taskId === null ? null : [taskId] }),
      ),
    ...editor.actions,
  };

  watchForLeaving(line, () => void act(adopt));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && extensionAlive()) void look();
  });

  watchAddress((address) => {
    island.keepAfloat();
    const seen = readPlace(address);
    if (samePlace(place, seen)) return;
    place = seen;
    question = null;
    draw();
  });
  draw();
  void act(adopt);

  listen(
    'page',
    {
      async 'card.pick'() {
        pickCard(true);
        return null;
      },
      async 'panel.toggle'() {
        actions.toggle();
        return null;
      },
      async 'post.save'() {
        if (place.kind === 'post') void openJob({ scope: place, quick: true }, 'ask');
        else if (!open) actions.toggle();
        return null;
      },
    },
    fromThisExtension,
  );
}

/** Nothing in a parsed document runs or loads. */
function parseHtml(html: string): HTMLElement {
  return new DOMParser().parseFromString(html, 'text/html').body;
}

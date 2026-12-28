import { render } from 'preact';
import type { Post } from '../core/fanbox/post.ts';
import { UnreadableHistory } from '../core/history/format.ts';
import { formatDate } from '../core/naming/template.ts';
import { readPlace, samePlace, type Place, type Scope } from '../core/route/place.ts';
import { pickLanguage, translator } from '../locales/index.ts';
import { ext, extensionAlive } from '../shared/browser.ts';
import { isWorking, type OpenMode, type Overview } from '../shared/jobs.ts';
import { describeError, type AskParty } from '../shared/messages.ts';
import { ask, fromThisExtension, listen } from '../shared/post-office.ts';
import { readSettings, type Settings } from '../shared/settings.ts';
import { loadSettings, storeSettings, watchSettings } from '../shared/settings-store.ts';
import { watchAddress } from './address-watch.ts';
import { sendToFanbox, watchForLeaving, type Line } from './api-client.ts';
import { collectJob } from './collect.ts';
import { collectHistory, importHistory, offerFile } from './history-file.ts';
import { App, type Actions, type Question } from './ui/app.tsx';
import { createIsland } from './ui/island.ts';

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
  const t = translator(pickLanguage(ext.i18n.getUILanguage()));
  let place: Place = { kind: 'elsewhere' };
  let open = false;
  let overview: Overview | null = null;
  let settings: Settings | null = null;
  const ownChanges = new Set<string>();
  let known: Post | null = null;
  let historyResult = '';
  let problem = '';
  let question: Question | null = null;
  /** Between pressing the button and the first answer of the worker. */
  let starting = false;
  /** Jobs this page is collecting. */
  const collecting = new Set<number>();

  const draw = () => {
    const onThisPage = place.kind === 'post' && known?.id === place.postId;
    const state = { place, open, overview, settings };
    const view = { ...state, historyResult, problem, question, starting };
    render(
      <App {...view} known={onThisPage ? known : null} t={t} actions={actions} />,
      island.root,
    );
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = async () => {
    clearTimeout(timer);
    try {
      overview = await askWorker('jobs.view', null);
      if (open && place.kind === 'post' && known?.id !== place.postId) {
        known = (await askWorker('post.recall', { postId: place.postId })) ?? known;
      }
    } catch (error) {
      if (!extensionAlive()) {
        problem = t('status.stale');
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
    problem = extensionAlive() ? describeError(error) : t('status.stale');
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
    if (collecting.has(jobId)) return;
    collecting.add(jobId);
    collectJob(line, jobId, parseHtml)
      .catch((error: unknown) => {
        showError(error);
        // Shown as interrupted, so that the user can continue it.
        return askWorker('job.leave', { runner }).catch(() => {});
      })
      .finally(() => {
        collecting.delete(jobId);
        void look();
      });
  };

  const adopt = async () => {
    const { jobIds } = await askWorker('job.adopt', { runner });
    jobIds.forEach(collect);
  };

  const openJob = (scope: Scope, mode: OpenMode) =>
    act(async () => {
      if (starting) return;
      starting = true;
      question = null;
      draw();
      try {
        const answer = await askWorker('job.open', { scope, mode, runner });
        if (answer.kind === 'opened') collect(answer.jobId);
        else if (answer.kind === 'unfinished') question = { kind: 'unfinished', scope };
        else problem = t('job.alreadyRunning');
      } finally {
        starting = false;
      }
    });

  const actions: Actions = {
    toggle() {
      open = !open;
      problem = '';
      question = null;
      draw();
      if (open) void look();
    },
    save(scope) {
      if (scope.kind === 'following') {
        // This can mean thousands of requests.
        question = { kind: 'following', scope };
        draw();
      } else {
        void openJob(scope, 'ask');
      }
    },
    answer(mode) {
      const scope = question?.scope;
      question = null;
      draw();
      if (scope && mode) void openJob(scope, mode);
    },
    resume: (jobId) =>
      void act(async () => {
        const { going } = await askWorker('job.resume', { jobId, runner });
        if (going) collect(jobId);
      }),
    stopReading: (jobId) => void act(() => askWorker('job.stopReading', { jobId })),
    start: (jobId) => void act(() => askWorker('job.start', { jobId })),
    stop: (jobId) => void act(() => askWorker('job.stop', { jobId })),
    retry: (jobId) => void act(() => askWorker('job.retry', { jobId })),
    dismiss: (jobId) => void act(() => askWorker('job.dismiss', { jobId })),
    openSavingTab: () => void act(() => askWorker('saving.open', null)),
    pauseSaving: () => void act(() => askWorker('saving.pause', null)),
    continueSaving: () => void act(() => askWorker('saving.continue', null)),
    saveAgain: (jobId, taskId) =>
      void act(() =>
        askWorker('files.again', { jobId, taskIds: taskId === null ? null : [taskId] }),
      ),
    exportHistory: () =>
      void act(async () => {
        historyResult = '';
        const day = formatDate(new Date(), 'YYYY-MM-DD');
        offerFile(await collectHistory(askWorker), `fanboxkit-history-${day}.json`);
      }),
    importHistory: (file) =>
      void act(async () => {
        historyResult = '';
        try {
          const { added, known: same, broken } = await importHistory(askWorker, await file.text());
          const values = { added: String(added), known: String(same), broken: String(broken) };
          historyResult = t('history.imported', values);
        } catch (error) {
          if (!(error instanceof UnreadableHistory)) throw error;
          historyResult = t('history.unreadable');
        }
      }),
    clearHistory: () =>
      void act(async () => {
        historyResult = '';
        await askWorker('history.clear', null);
      }),
    changeSettings(next) {
      settings = readSettings(next);
      ownChanges.add(JSON.stringify(settings));
      draw();
      storeSettings(settings).catch((error: unknown) => {
        showError(error);
        draw();
      });
    },
  };

  const useSettings = (next: Settings) => {
    // Our own changes come back to us. By then the user may have typed more.
    if (ownChanges.delete(JSON.stringify(next))) return;
    settings = next;
    draw();
  };
  watchSettings(useSettings);
  loadSettings().then(useSettings, (error: unknown) => {
    showError(error);
    draw();
  });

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
      async 'panel.toggle'() {
        actions.toggle();
        return null;
      },
      async 'post.save'() {
        if (place.kind === 'post') void openJob(place, 'ask');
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

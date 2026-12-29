import { render } from 'preact';
import type { Post } from '../core/fanbox/post.ts';
import { UnreadableHistory } from '../core/history/format.ts';
import { formatDate } from '../core/naming/template.ts';
import { readPlace, samePlace, type Place } from '../core/route/place.ts';
import { pickLanguage, translator, type Translate } from '../locales/index.ts';
import { ext, extensionAlive } from '../shared/browser.ts';
import { isWorking, type JobTarget, type OpenMode, type Overview } from '../shared/jobs.ts';
import { describeError, type Abilities, type AskParty } from '../shared/messages.ts';
import { ask, fromThisExtension, listen } from '../shared/post-office.ts';
import {
  LARGEST_SETTINGS_FILE,
  readSettingsFile,
  UnreadableSettings,
  writeSettingsFile,
} from '../shared/settings-file.ts';
import {
  DEFAULT_SETTINGS,
  isLoosened,
  readSettings,
  type Settings,
} from '../shared/settings.ts';
import { loadSettings, storeSettings, watchSettings } from '../shared/settings-store.ts';
import { watchAddress } from './address-watch.ts';
import { sendToFanbox, watchForLeaving, type Line } from './api-client.ts';
import { collectJob } from './collect.ts';
import { findFirstPost } from './first-post.ts';
import { collectHistory, importHistory, offerFile } from './history-file.ts';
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
  const systemIsDark = matchMedia('(prefers-color-scheme: dark)');
  /** In the language of the settings, once these are known. */
  let t: Translate;
  let place: Place = { kind: 'elsewhere' };
  let open = false;
  let tab: Tab = 'here';
  let overview: Overview | null = null;
  let abilities: Abilities | null = null;
  let settings: Settings | null = null;
  const ownChanges = new Set<string>();
  let round = 0;
  let creatorRun = 0;
  let known: Post | null = null;
  let results = { settings: '', history: '' };
  let problem = '';
  let question: OpenQuestion | null = null;
  /** Keep the queue visible until the first overview after opening a job. */
  let starting = false;
  /** Jobs this page is collecting. */
  const collecting = new Map<number, AbortController>();

  const applyAppearance = () => {
    const { language: choice, theme } = (settings ?? DEFAULT_SETTINGS).appearance;
    const language = pickLanguage(ext.i18n.getUILanguage(), choice);
    t = translator(language);
    // Also decides which regional forms of Chinese characters are shown.
    island.root.lang = language;
    const dark = theme === 'auto' ? systemIsDark.matches : theme === 'dark';
    island.root.dataset['theme'] = dark ? 'dark' : 'light';
  };

  const draw = () => {
    applyAppearance();
    const onThisPage = place.kind === 'post' && known?.id === place.postId;
    const state = { place, open, tab, overview, abilities, settings, round, creatorRun };
    const view = { ...state, results, problem, question, starting };
    render(
      <App {...view} known={onThisPage ? known : null} t={t} actions={actions} />,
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
          problem = t('range.invalid');
          open = true;
          goTo('here');
          return;
        }
        if (answer.kind === 'opened') {
          if (target.scope.kind === 'creator') creatorRun++;
          collect(answer.jobId);
        } else problem = t('job.alreadyRunning');
        goTo('jobs');
      });
    } finally {
      starting = false;
      draw();
    }
  };

  const replaceSettings = (next: Settings) => {
    round++;
    actions.changeSettings(next);
  };

  const actions: Actions = {
    toggle() {
      const focused = island.holdsFocus();
      open = !open;
      problem = '';
      question = null;
      results = { settings: '', history: '' };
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
    firstPost: (creatorId, signal) => findFirstPost(line, creatorId, signal),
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
        results = { ...results, history: '' };
        offerFile(await collectHistory(askWorker), `fanboxkit-history-${today()}.json`);
      }),
    importHistory: (file) =>
      void act(async () => {
        results = { ...results, history: '' };
        try {
          const { added, known: same, broken } = await importHistory(askWorker, await file.text());
          const values = { added: String(added), known: String(same), broken: String(broken) };
          results = { ...results, history: t('history.imported', values) };
        } catch (error) {
          if (!(error instanceof UnreadableHistory)) throw error;
          results = { ...results, history: t('history.unreadable') };
        }
      }),
    clearHistory: () =>
      void act(async () => {
        results = { ...results, history: '' };
        await askWorker('history.clear', null);
      }),
    exportSettings() {
      results = { ...results, settings: '' };
      if (settings) offerFile(writeSettingsFile(settings), `fanboxkit-settings-${today()}.json`);
      draw();
    },
    importSettings: (file) =>
      void act(async () => {
        try {
          if (file.size > LARGEST_SETTINGS_FILE) throw new UnreadableSettings('too large');
          const { settings: next, unusable } = readSettingsFile(await file.text());
          replaceSettings(next);
          // Said in the language that was just imported.
          const parts = [t('settingsFile.imported')];
          if (unusable > 0) parts.push(t('settingsFile.unusable', { count: String(unusable) }));
          if (isLoosened(next)) parts.push(t('settingsFile.loosened'));
          results = { ...results, settings: parts.join(' ') };
        } catch (error) {
          if (!(error instanceof UnreadableSettings)) throw error;
          results = { ...results, settings: t('settingsFile.unreadable') };
        }
      }),
    resetSettings() {
      replaceSettings(DEFAULT_SETTINGS);
      results = { ...results, settings: t('settingsFile.wasReset') };
      draw();
    },
    changeSettings(next) {
      const before = JSON.stringify(settings);
      settings = readSettings(next);
      const after = JSON.stringify(settings);
      draw();
      // Nobody would report this change, so we must not wait for the report.
      if (after === before) return;
      ownChanges.add(after);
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
  systemIsDark.addEventListener('change', draw);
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
        if (place.kind === 'post') void openJob({ scope: place }, 'ask');
        else if (!open) actions.toggle();
        return null;
      },
    },
    fromThisExtension,
  );
}

function today(): string {
  return formatDate(new Date(), 'YYYY-MM-DD');
}

/** Nothing in a parsed document runs or loads. */
function parseHtml(html: string): HTMLElement {
  return new DOMParser().parseFromString(html, 'text/html').body;
}

import { render } from 'preact';
import type { Post } from '../core/fanbox/post.ts';
import { readPlace, samePlace, type Place } from '../core/route/place.ts';
import { pickLanguage, translator } from '../locales/index.ts';
import { ext, extensionAlive } from '../shared/browser.ts';
import { isWorking, type Overview } from '../shared/jobs.ts';
import { describeError, type AskParty } from '../shared/messages.ts';
import { ask, fromThisExtension, listen } from '../shared/post-office.ts';
import { readSettings, type Settings } from '../shared/settings.ts';
import { loadSettings, storeSettings, watchSettings } from '../shared/settings-store.ts';
import { watchAddress } from './address-watch.ts';
import { sendToFanbox, watchForLeaving, type Line } from './api-client.ts';
import { collectPost, type PostScope } from './collect.ts';
import { App, type Actions } from './ui/app.tsx';
import { createIsland } from './ui/island.ts';

const LOOK_OPEN_MS = 1_000;
const LOOK_WORKING_MS = 3_000;

const askWorker: AskParty<'worker'> = (topic, data) => ask('worker', topic, data);

const line: Line = {
  askWorker,
  send: sendToFanbox,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: Date.now,
};

export function startPage(): void {
  const island = createIsland();
  const t = translator(pickLanguage(ext.i18n.getUILanguage()));
  let place: Place = { kind: 'elsewhere' };
  let open = false;
  let overview: Overview | null = null;
  let settings: Settings | null = null;
  const ownChanges = new Set<string>();
  let known: Post | null = null;
  let problem = '';
  /** Between pressing the button and the first answer of the worker. */
  let starting = false;

  const draw = () => {
    const onThisPage = place.kind === 'post' && known?.id === place.postId;
    const view = { place, open, overview, settings, problem, starting };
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
    else if (working || starting) timer = setTimeout(look, LOOK_WORKING_MS);
  };

  /** Runs something the user asked for and shows the result right away. */
  const act = async (work: () => Promise<unknown>) => {
    problem = '';
    try {
      await work();
    } catch (error) {
      problem = extensionAlive() ? describeError(error) : t('status.stale');
    }
    await look();
  };

  const savePost = (scope: PostScope) =>
    act(async () => {
      if (starting) return;
      starting = true;
      draw();
      const collecting = collectPost(line, scope, parseHtml).finally(() => {
        starting = false;
      });
      setTimeout(look, 300);
      if ((await collecting) === 'alreadyRunning') problem = t('job.alreadyRunning');
    });

  const actions: Actions = {
    toggle() {
      open = !open;
      problem = '';
      draw();
      if (open) void look();
    },
    save: (scope) => void savePost(scope),
    start: (jobId) => void act(() => askWorker('job.start', { jobId })),
    stop: (jobId) => void act(() => askWorker('job.stop', { jobId })),
    retry: (jobId) => void act(() => askWorker('job.retry', { jobId })),
    dismiss: (jobId) => void act(() => askWorker('job.dismiss', { jobId })),
    openSavingTab: () => void act(() => askWorker('saving.open', null)),
    changeSettings(next) {
      settings = readSettings(next);
      ownChanges.add(JSON.stringify(settings));
      draw();
      storeSettings(settings).catch((error: unknown) => {
        problem = extensionAlive() ? describeError(error) : t('status.stale');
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
    problem = describeError(error);
    draw();
  });

  watchForLeaving(askWorker);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && extensionAlive()) void look();
  });

  watchAddress((address) => {
    island.keepAfloat();
    const seen = readPlace(address);
    if (samePlace(place, seen)) return;
    place = seen;
    draw();
  });
  draw();
  void look();

  listen(
    'page',
    {
      async 'panel.toggle'() {
        actions.toggle();
        return null;
      },
      async 'post.save'() {
        if (place.kind === 'post') void savePost(place);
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

import { outputWords, pickLanguage, translator } from '../locales/index.ts';
import { currentPlatform, ext } from '../shared/browser.ts';
import type { AskParty, Handlers } from '../shared/messages.ts';
import { askPage, fromFanboxPage, fromOwnPage, listen } from '../shared/post-office.ts';
import { savingRules } from '../shared/settings.ts';
import { loadSettings } from '../shared/settings-store.ts';
import { conflictOptions, createBrowserSaver } from './browser-saver.ts';
import { workerDuties, type Equipment } from './duties.ts';
import { isPrivateJob } from './jobs.ts';
import { createTabSaver, dispatchDuties } from './tab-saver.ts';
import { linkWorkshop } from './workshop-link.ts';

const FANBOX_HOME = 'https://www.fanbox.cc/';
const WAKE_ALARM = 'save-files';
/** The browser stops an idle worker after about this long. */
const TIMER_LIMIT_MS = 25_000;
const SHORTEST_ALARM_MS = 30_000;

/**
 * Listeners must be registered synchronously, otherwise the browser cannot wake
 * the worker for them.
 */
export function startWorker(
  createWorkshop: (askDispatch: AskParty<'dispatch'>) => Handlers<'workshop'>,
): void {
  let prepared: Promise<Equipment> | null = null;
  const equipment = () => (prepared ??= prepare());
  const resume = () => void equipment().then(({ saver }) => saver.wake(false));

  const version = () => ext.runtime.getManifest().version;
  const words = () => outputWords(translator(pickLanguage(ext.i18n.getUILanguage())));
  listen(
    'worker',
    workerDuties(version, equipment, loadSettings, readSession, words),
    fromFanboxPage,
  );
  const rules = async () => savingRules(await loadSettings());
  const dispatch = dispatchDuties(
    rules,
    // The saving tab does everything. Elsewhere the browser saves files, and
    // the workshop only fetches those that go into archives.
    async () =>
      (await equipment()).platform === 'firefox-android' ? ['direct', 'pack'] : ['pack'],
    resume,
  );
  listen('dispatch', dispatch, fromOwnPage);
  // A background cannot send messages to itself.
  const askDispatch: AskParty<'dispatch'> = (topic, data) => dispatch[topic](data, {});

  ext.runtime.onStartup.addListener(resume);
  ext.runtime.onInstalled.addListener(resume);
  ext.alarms.onAlarm.addListener(({ name }) => {
    if (name === WAKE_ALARM) resume();
  });
  // Firefox for Android has neither a downloads nor a commands API.
  ext.downloads?.onChanged.addListener(({ state }) => {
    if (state) resume();
  });
  ext.commands?.onCommand.addListener((command, tab) => {
    if (command === 'toggle-panel' && tab) void tellPage(tab, 'panel.toggle');
    if (command === 'save-post' && tab) void tellPage(tab, 'post.save');
  });
  ext.action.onClicked.addListener((tab) => void tellPage(tab, 'panel.toggle'));

  async function prepare(): Promise<Equipment> {
    const platform = await currentPlatform();
    const workshop = linkWorkshop(platform, createWorkshop(askDispatch));
    if (platform === 'firefox-android') {
      return { platform, workshop, saver: createTabSaver(workshop) };
    }
    const saver = createBrowserSaver(
      ext.downloads,
      wakeAt,
      async (task) => {
        const { saving } = await loadSettings();
        const options = conflictOptions(saving.conflict, platform);
        // Only Firefox can start a download on behalf of a private window.
        const hidden = platform === 'firefox' && (await isPrivateJob(task.jobId));
        return hidden ? { ...options, incognito: true } : options;
      },
      {
        open: (text) => workshop.ask('blob.open', text),
        openArchive: (entries) => workshop.ask('archive.open', { entries }),
        async close(url) {
          await workshop.ask('blob.close', { url });
        },
        async pack() {
          await workshop.ask('bench.wake', null);
        },
        async tidy() {
          await workshop.ask('kept.tidy', null);
        },
        rest: workshop.close,
      },
      rules,
    );
    return { platform, workshop, saver };
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  function wakeAt(time: number | null): void {
    clearTimeout(timer);
    if (time === null) {
      void ext.alarms.clear(WAKE_ALARM);
      return;
    }
    const delay = Math.max(time - Date.now(), 0);
    if (delay <= TIMER_LIMIT_MS) timer = setTimeout(resume, delay);
    // Takes over if the worker is stopped before the timer fires.
    void ext.alarms.create(WAKE_ALARM, { when: Date.now() + Math.max(delay, SHORTEST_ALARM_MS) });
  }
}

const SESSION = 'browser-session';
let session: Promise<string> | null = null;

/** Session storage is emptied when the browser closes, but not when we stop. */
function readSession(): Promise<string> {
  session ??= (async () => {
    const stored: unknown = (await ext.storage.session.get(SESSION))[SESSION];
    if (typeof stored === 'string') return stored;
    const fresh = crypto.randomUUID();
    await ext.storage.session.set({ [SESSION]: fresh });
    return fresh;
  })();
  return session;
}

async function tellPage(
  tab: chrome.tabs.Tab,
  topic: 'panel.toggle' | 'post.save',
): Promise<void> {
  try {
    if (tab.id === undefined) throw new Error('tab without id');
    await askPage(tab.id, topic, null);
  } catch {
    // Not a Fanbox page, or one opened before the extension was installed.
    await ext.tabs.create({ url: FANBOX_HOME });
  }
}

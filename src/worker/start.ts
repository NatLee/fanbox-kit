import { outputWords, pickLanguage, translator } from '../locales/index.ts';
import { currentPlatform, ext } from '../shared/browser.ts';
import type { Abilities, AskParty, Handlers } from '../shared/messages.ts';
import { askPage, fromFanboxPage, fromOwnPage, listen } from '../shared/post-office.ts';
import { savingRules, type Settings } from '../shared/settings.ts';
import { loadSettings } from '../shared/settings-store.ts';
import { conflictOptions, createBrowserSaver } from './browser-saver.ts';
import { registerCardMenu } from './card.ts';
import { workerDuties, type Equipment } from './duties.ts';
import { isPrivateJob } from './jobs.ts';
import { createTabSaver, dispatchDuties } from './tab-saver.ts';
import { canNotify, FANBOX_HOME, tellNews, watchNotifications } from './teller.ts';
import { linkWorkshop } from './workshop-link.ts';

/** Names of the commands in the manifest. */
const TOGGLE_PANEL = 'toggle-panel';
const SAVE_POST = 'save-post';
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
  const onNews = () => void tellNews(loadSettings);
  const resume = () =>
    void equipment()
      .then(({ saver }) => saver.wake(false))
      .then(onNews);

  const version = () => ext.runtime.getManifest().version;
  const words = ({ appearance }: Settings) =>
    outputWords(translator(pickLanguage(ext.i18n.getUILanguage(), appearance.language)));
  listen(
    'worker',
    workerDuties(version, equipment, loadSettings, readSession, words, {
      abilities: readAbilities,
      onNews,
    }),
    (sender) =>
      fromFanboxPage(sender) ||
      (fromOwnPage(sender) && sender.url === ext.runtime.getURL('options.html')),
  );
  const rules = async () => savingRules(await loadSettings());
  const dispatch = dispatchDuties(
    rules,
    // The saving tab does everything. Elsewhere the browser saves files, and
    // the workshop only fetches those that go into archives.
    async () =>
      (await equipment()).platform === 'firefox-android' ? ['direct', 'pack'] : ['pack'],
    resume,
    onNews,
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
    if (command === TOGGLE_PANEL && tab) void tellPage(tab, 'panel.toggle');
    if (command === SAVE_POST && tab) void tellPage(tab, 'post.save');
  });
  watchNotifications();
  registerCardMenu();
  ext.action.onClicked.addListener(() => void ext.runtime.openOptionsPage());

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

/** Asked for each time, because the user can change shortcuts at any moment. */
async function readAbilities(): Promise<Abilities> {
  const commands = await ext.commands?.getAll?.();
  const keys = (name: string) =>
    commands?.find((command) => command.name === name)?.shortcut ?? '';
  return {
    notifications: canNotify(),
    shortcuts: commands ? { panel: keys(TOGGLE_PANEL), post: keys(SAVE_POST) } : null,
  };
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

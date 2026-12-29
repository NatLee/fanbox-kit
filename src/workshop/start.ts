import { pickLanguage, translator, type Translate } from '../locales/index.ts';
import { currentPlatform } from '../shared/browser.ts';
import type { AskParty, Handlers } from '../shared/messages.ts';
import { ask, fromThisExtension, listen } from '../shared/post-office.ts';
import { DEFAULT_SETTINGS, type Settings } from '../shared/settings.ts';
import { loadSettings, watchSettings } from '../shared/settings-store.ts';
import { createWorkshop } from './duties.ts';
import { openSavingTab, type SavingTab } from './saving-tab.tsx';

/** Runs in workshop.html: hidden in Chrome, a visible tab on Android. */
export function startWorkshopPage(): void {
  const askDispatch: AskParty<'dispatch'> = (topic, data) => ask('dispatch', topic, data);
  const workshop = createWorkshop(askDispatch);
  let tab: SavingTab | null = null;
  const handlers: Handlers<'workshop'> =
    BUILD_TARGET === 'chrome'
      ? workshop
      : {
          ...workshop,
          async 'bench.wake'() {
            tab?.wake();
            return null;
          },
        };
  listen('workshop', handlers, (sender) => fromThisExtension(sender) && !sender.tab);

  // Nobody sees the offscreen document of Chrome.
  if (BUILD_TARGET === 'chrome') return;

  const root = document.documentElement;
  const systemIsDark = matchMedia('(prefers-color-scheme: dark)');
  let theme: Settings['appearance']['theme'];
  let t: Translate;
  const applyTheme = () => {
    const dark = theme === 'auto' ? systemIsDark.matches : theme === 'dark';
    root.dataset['theme'] = dark ? 'dark' : 'light';
  };
  const useSettings = ({ appearance }: Settings) => {
    theme = appearance.theme;
    applyTheme();
    const language = pickLanguage(navigator.language, appearance.language);
    t = translator(language);
    root.lang = language;
    document.title = t('workshop.title');
    tab?.redraw();
  };
  useSettings(DEFAULT_SETTINGS);
  systemIsDark.addEventListener('change', applyTheme);
  watchSettings(useSettings);
  void loadSettings()
    .then(useSettings, () => {})
    .then(currentPlatform)
    .then((platform) => {
      if (platform === 'firefox-android') {
        tab = openSavingTab(document.body, () => t, askDispatch);
      } else {
        document.body.textContent = t('workshop.unused');
      }
    });
}

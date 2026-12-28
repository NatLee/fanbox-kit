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

  let t = applyAppearance(DEFAULT_SETTINGS);
  const useSettings = (settings: Settings) => {
    t = applyAppearance(settings);
    tab?.redraw();
  };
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

function applyAppearance({ appearance }: Settings): Translate {
  const language = pickLanguage(navigator.language, appearance.language);
  const t = translator(language);
  const root = document.documentElement;
  root.lang = language;
  root.style.colorScheme = appearance.theme === 'auto' ? 'light dark' : appearance.theme;
  document.title = t('workshop.title');
  return t;
}

import { pickLanguage, translator } from '../locales/index.ts';
import { currentPlatform } from '../shared/browser.ts';
import type { AskParty, Handlers } from '../shared/messages.ts';
import { ask, fromThisExtension, listen } from '../shared/post-office.ts';
import { createWorkshop } from './duties.ts';
import { openSavingTab } from './saving-tab.tsx';

/** Runs in workshop.html: hidden in Chrome, a visible tab on Android. */
export function startWorkshopPage(): void {
  const askDispatch: AskParty<'dispatch'> = (topic, data) => ask('dispatch', topic, data);
  const workshop = createWorkshop(askDispatch);
  let wakeBench = () => {};
  const handlers: Handlers<'workshop'> =
    BUILD_TARGET === 'chrome'
      ? workshop
      : {
          ...workshop,
          async 'bench.wake'() {
            wakeBench();
            return null;
          },
        };
  listen('workshop', handlers, (sender) => fromThisExtension(sender) && !sender.tab);

  // Nobody sees the offscreen document of Chrome.
  if (BUILD_TARGET === 'chrome') return;

  const language = pickLanguage(navigator.language);
  const t = translator(language);
  document.documentElement.lang = language;
  document.title = t('workshop.title');
  void currentPlatform().then((platform) => {
    if (platform === 'firefox-android') {
      wakeBench = openSavingTab(document.body, t, askDispatch);
    }
    else document.body.textContent = t('workshop.unused');
  });
}

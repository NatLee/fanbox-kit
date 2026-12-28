import { pickLanguage, translator } from '../locales/index.ts';
import { currentPlatform } from '../shared/browser.ts';
import { fromThisExtension, listen } from '../shared/post-office.ts';
import { workshopDuties } from './duties.ts';
import { openSavingTab } from './saving-tab.tsx';

/** Runs in workshop.html: hidden in Chrome, a visible tab on Android. */
export function startWorkshopPage(): void {
  let wakeBench = () => {};
  listen(
    'workshop',
    {
      ...workshopDuties,
      async 'bench.wake'() {
        wakeBench();
        return null;
      },
    },
    (sender) => fromThisExtension(sender) && !sender.tab,
  );

  // Nobody sees the offscreen document of Chrome.
  if (BUILD_TARGET === 'chrome') return;

  const language = pickLanguage(navigator.language);
  const t = translator(language);
  document.documentElement.lang = language;
  document.title = t('workshop.title');
  void currentPlatform().then((platform) => {
    if (platform === 'firefox-android') wakeBench = openSavingTab(document.body, t);
    else document.body.textContent = t('workshop.unused');
  });
}

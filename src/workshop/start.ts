import { pickLanguage, translator } from '../locales/index.ts';
import { fromThisExtension, listen } from '../shared/post-office.ts';
import { workshopDuties } from './duties.ts';

/** Runs in workshop.html: hidden in Chrome, a visible tab on Android. */
export function startWorkshopPage(): void {
  listen('workshop', workshopDuties, (sender) => fromThisExtension(sender) && !sender.tab);

  // Offscreen documents have no i18n API, and nobody sees them anyway.
  const language = pickLanguage(navigator.language);
  const t = translator(language);
  document.documentElement.lang = language;
  document.title = t('workshop.title');
  const note = document.createElement('p');
  note.textContent = t('workshop.idle');
  document.body.append(note);
}

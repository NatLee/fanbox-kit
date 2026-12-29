import { UnreadableHistory } from '../core/history/format.ts';
import { formatDate } from '../core/naming/template.ts';
import { pickLanguage, translator } from '../locales/index.ts';
import { ext } from '../shared/browser.ts';
import type { AskParty } from '../shared/messages.ts';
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
import { collectHistory, importHistory, offerFile } from './history-file.ts';

export interface SettingsActions {
  exportHistory(): void;
  importHistory(file: File): void;
  clearHistory(): void;
  changeSettings(settings: Settings): void;
  exportSettings(): void;
  importSettings(file: File): void;
  resetSettings(): void;
}

/** Both settings surfaces use the same validation, file actions and storage events. */
export function editSettings(
  root: HTMLElement,
  askWorker: AskParty<'worker'>,
  draw: () => void,
  act: (work: () => Promise<unknown>) => Promise<void>,
  showError: (error: unknown) => void,
) {
  const systemIsDark = matchMedia('(prefers-color-scheme: dark)');
  const ownChanges = new Set<string>();
  let settings: Settings | null = null;
  let round = 0;
  let results = { settings: '', history: '' };
  let t = translator(pickLanguage(ext.i18n.getUILanguage(), 'auto'));

  const applyAppearance = () => {
    const { language: choice, theme } = (settings ?? DEFAULT_SETTINGS).appearance;
    const language = pickLanguage(ext.i18n.getUILanguage(), choice);
    t = translator(language);
    // Also decides which regional forms of Chinese characters are shown.
    root.lang = language;
    const dark = theme === 'auto' ? systemIsDark.matches : theme === 'dark';
    root.dataset['theme'] = dark ? 'dark' : 'light';
  };

  const replaceSettings = (next: Settings) => {
    round++;
    actions.changeSettings(next);
  };

  const actions: SettingsActions = {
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
        ownChanges.delete(after);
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
  loadSettings().then(
    (loaded) => {
      if (!settings) useSettings(loaded);
    },
    (error: unknown) => {
      showError(error);
      draw();
    },
  );

  return {
    actions,
    snapshot() {
      applyAppearance();
      return { settings, round, results, t };
    },
    clearResults() {
      results = { settings: '', history: '' };
    },
    get t() {
      return t;
    },
  };
}

function today(): string {
  return formatDate(new Date(), 'YYYY-MM-DD');
}

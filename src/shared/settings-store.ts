import { ext } from './browser.ts';
import { readSettings, type Settings } from './settings.ts';

const KEY = 'settings';

export async function loadSettings(): Promise<Settings> {
  return readSettings((await ext.storage.local.get(KEY))[KEY]);
}

export async function storeSettings(settings: Settings): Promise<void> {
  await ext.storage.local.set({ [KEY]: settings });
}

/** Also reports changes made by this page itself. */
export function watchSettings(onChange: (settings: Settings) => void): void {
  ext.storage.local.onChanged.addListener((changes) => {
    if (changes[KEY]) onChange(readSettings(changes[KEY].newValue));
  });
}

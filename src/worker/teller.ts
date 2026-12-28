import { pickLanguage, translator } from '../locales/index.ts';
import { ext } from '../shared/browser.ts';
import type { Settings } from '../shared/settings.ts';
import { noticeText, takeNotices } from './notices.ts';

export const FANBOX_HOME = 'https://www.fanbox.cc/';
const FANBOX_PAGES = 'https://*.fanbox.cc/*';

export function canNotify(): boolean {
  return typeof ext.notifications?.create === 'function';
}

/** Tells the user what has happened, if they want to know. */
export async function tellNews(settings: () => Promise<Settings>): Promise<void> {
  try {
    // Taken even when nobody wants to know, or old news would come up later.
    const notices = await takeNotices();
    const { notify, appearance } = await settings();
    if (!notify || notices.length === 0 || !canNotify()) return;
    const t = translator(pickLanguage(ext.i18n.getUILanguage(), appearance.language));
    // One notification for everything: Firefox may show none of several at once.
    await ext.notifications.create(notices[0]!.kind, {
      type: 'basic',
      iconUrl: ext.runtime.getURL('icons/128.png'),
      title: ext.runtime.getManifest().name,
      message: notices.map((notice) => noticeText(notice, t)).join('\n'),
    });
  } catch (error) {
    // Saving must not suffer from a notification that fails.
    console.warn('FanboxKit could not notify', error);
  }
}

/** Must run while the worker starts, so that a click can wake it. */
export function watchNotifications(): void {
  ext.notifications?.onClicked.addListener((id) => {
    void ext.notifications.clear(id);
    void showFanbox();
  });
}

async function showFanbox(): Promise<void> {
  const [tab] = await ext.tabs.query({ url: FANBOX_PAGES });
  if (tab?.id === undefined) {
    await ext.tabs.create({ url: FANBOX_HOME });
    return;
  }
  await ext.tabs.update(tab.id, { active: true });
  // Android has no windows.
  await ext.windows?.update(tab.windowId, { focused: true });
}

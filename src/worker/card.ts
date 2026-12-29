import { cardPixels, type Frame } from '../core/card/region.ts';
import { ext } from '../shared/browser.ts';
import { cardImage } from '../shared/card-image.ts';
import { askPage, fromFanboxPage, listen } from '../shared/post-office.ts';

const MENU = 'fanbox-card';

export function registerCardMenu(): void {
  // A content script can read an untainted canvas even without a desktop menu.
  if (!ext.contextMenus || !ext.tabs.captureVisibleTab) return;
  ext.runtime.onInstalled.addListener(() => {
    ext.contextMenus.create({
      id: MENU,
      title: ext.i18n.getMessage('saveCard'),
      contexts: ['page', 'image', 'link', 'selection'],
      documentUrlPatterns: ['https://*.fanbox.cc/*'],
    });
  });
  ext.contextMenus.onClicked.addListener((event, tab) => {
    if (event.menuItemId !== MENU || tab?.id === undefined || event.frameId) return;
    void askPage(tab.id, 'card.pick', null).catch(() => {});
  });
  listen('card', { 'card.crop': captureCard }, fromFanboxPage);
}

/** Capture only after an explicit selection. Never store or send the full tab image. */
async function captureCard(frame: Frame, sender: chrome.runtime.MessageSender): Promise<string> {
  const tab = sender.tab;
  if (!tab || tab.id === undefined || sender.frameId !== 0 || !sender.url) return '';
  const active = async () => {
    const [current] = await ext.tabs.query({ active: true, windowId: tab.windowId });
    return current?.id === tab.id && current?.url === sender.url;
  };
  if (!(await active())) return '';
  const png = await ext.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  if (!(await active())) return '';
  const bitmap = await cardImage(png);
  try {
    const area = cardPixels(frame, bitmap.width, bitmap.height);
    if (!area) return '';
    const { x, y, width, height } = area;
    const card = new OffscreenCanvas(width, height);
    const ctx = card.getContext('2d');
    if (!ctx) return '';
    ctx.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
    const bytes = new Uint8Array(await (await card.convertToBlob()).arrayBuffer());
    // Use chunks divisible by three so padding occurs only at the end.
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += 24576) {
      parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
    }
    return 'data:image/png;base64,' + parts.join('');
  } finally {
    bitmap.close();
  }
}

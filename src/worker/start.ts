import { currentPlatform, ext } from '../shared/browser.ts';
import type { Handlers } from '../shared/messages.ts';
import { askPage, fromFanboxPage, listen } from '../shared/post-office.ts';
import { linkWorkshop } from './workshop-link.ts';

const FANBOX_HOME = 'https://www.fanbox.cc/';

/**
 * Listeners must be registered synchronously, otherwise the browser cannot wake
 * the worker for them.
 */
export function startWorker(localWorkshop: Handlers<'workshop'>): void {
  listen(
    'worker',
    {
      async 'status.check'() {
        const platform = await currentPlatform();
        const workshop = linkWorkshop(platform, localWorkshop);
        return {
          version: ext.runtime.getManifest().version,
          platform,
          workshopReady: await workshop.ask('blob.selfTest', null),
        };
      },
    },
    fromFanboxPage,
  );

  ext.action.onClicked.addListener((tab) => void togglePanel(tab));

  // Firefox for Android has no commands API.
  ext.commands?.onCommand.addListener((command, tab) => {
    if (command === 'toggle-panel' && tab) void togglePanel(tab);
  });
}

async function togglePanel(tab: chrome.tabs.Tab): Promise<void> {
  try {
    if (tab.id === undefined) throw new Error('tab without id');
    await askPage(tab.id, 'panel.toggle', null);
  } catch {
    // Not a Fanbox page, or one opened before the extension was installed.
    await ext.tabs.create({ url: FANBOX_HOME });
  }
}

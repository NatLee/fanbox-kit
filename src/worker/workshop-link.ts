import { ext, type Platform } from '../shared/browser.ts';
import { Unreachable, type Answer, type Ask, type Handlers, type Topic } from '../shared/messages.ts';
import { ask } from '../shared/post-office.ts';

const WORKSHOP_PAGE = 'workshop.html';
const OPENING_LIMIT_MS = 10_000;
const RETRY_MS = 100;

export interface WorkshopLink {
  ask<T extends Topic<'workshop'>>(
    topic: T,
    data: Ask<'workshop', T>,
  ): Promise<Answer<'workshop', T>>;
  /** Gives back its memory. It is opened again when needed. */
  close(): Promise<void>;
}

/**
 * Desktop Firefox runs its background in a document, so the workshop is simply
 * called. Chrome needs an offscreen document, and Android a visible tab because
 * hidden extension pages are the first thing the system stops.
 */
export function linkWorkshop(platform: Platform, local: Handlers<'workshop'>): WorkshopLink {
  if (platform === 'firefox') {
    return { ask: (topic, data) => local[topic](data, {}), async close() {} };
  }
  const open = platform === 'chrome' ? openOffscreen : openTab;
  return {
    ask: (topic, data) => askRemote(open, topic, data),
    async close() {
      if (platform === 'chrome') await ext.offscreen.closeDocument();
    },
  };
}

let opening: Promise<void> | null = null;

async function askRemote<T extends Topic<'workshop'>>(
  open: () => Promise<void>,
  topic: T,
  data: Ask<'workshop', T>,
): Promise<Answer<'workshop', T>> {
  try {
    return await ask('workshop', topic, data);
  } catch (error) {
    if (!(error instanceof Unreachable)) throw error;
  }

  opening ??= open().finally(() => {
    opening = null;
  });
  await opening;

  const deadline = Date.now() + OPENING_LIMIT_MS;
  for (;;) {
    try {
      return await ask('workshop', topic, data);
    } catch (error) {
      if (!(error instanceof Unreachable) || Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

async function openOffscreen(): Promise<void> {
  await ext.offscreen.createDocument({
    url: WORKSHOP_PAGE,
    reasons: ['BLOBS'],
    justification: 'Prepares files for saving, which needs blob URLs.',
  });
}

async function openTab(): Promise<void> {
  await ext.tabs.create({ url: ext.runtime.getURL(WORKSHOP_PAGE) });
}

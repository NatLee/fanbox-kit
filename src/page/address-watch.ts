import { extensionAlive } from '../shared/browser.ts';

const LOOK_EVERY_MS = 500;

/**
 * Fanbox changes pages without reloading, and a content script cannot observe
 * that directly without extra permissions. Comparing a string is cheap.
 */
export function watchAddress(onLook: (address: string) => void): void {
  onLook(location.href);
  const timer = setInterval(() => {
    // A newer copy of this script takes over after an update.
    if (!extensionAlive()) clearInterval(timer);
    else onLook(location.href);
  }, LOOK_EVERY_MS);
}

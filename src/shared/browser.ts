/**
 * The only module that knows how the browsers differ in naming and platform.
 * Everything else uses `ext` and asks for a `Platform`.
 */

type ExtensionApi = typeof chrome;

const scope = globalThis as unknown as { browser: ExtensionApi; chrome: ExtensionApi };

/**
 * Chosen by build target rather than by probing: on a page containing an element
 * with id="browser", Chrome would find that element under the same name.
 */
export const ext: ExtensionApi =
  typeof BUILD_TARGET !== 'undefined' && BUILD_TARGET === 'firefox' ? scope.browser : scope.chrome;

export type Platform = 'chrome' | 'firefox' | 'firefox-android';

export function platformFor(target: 'chrome' | 'firefox', os: string): Platform {
  if (target === 'chrome') return 'chrome';
  return os === 'android' ? 'firefox-android' : 'firefox';
}

export async function currentPlatform(): Promise<Platform> {
  // Offscreen documents, which only exist in Chrome, cannot ask.
  if (BUILD_TARGET === 'chrome') return 'chrome';
  const { os } = await ext.runtime.getPlatformInfo();
  return platformFor(BUILD_TARGET, os);
}

/** False once the extension was updated or removed while this page stayed open. */
export function extensionAlive(): boolean {
  try {
    return Boolean(ext.runtime.id);
  } catch {
    return false;
  }
}

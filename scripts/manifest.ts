export type Target = 'chrome' | 'firefox';

export const TARGETS: readonly Target[] = ['chrome', 'firefox'];
export const ICON_SIZES = [16, 32, 48, 128] as const;

export const MINIMUM = { chrome: '120', firefox: '140.0', firefoxAndroid: '142.0' } as const;

/** Permissions are added by the milestone that first needs them. */
export function manifestFor(target: Target, version: string) {
  const common = {
    manifest_version: 3,
    name: '__MSG_extensionName__',
    description: '__MSG_extensionSummary__',
    version,
    default_locale: 'en',
    icons: Object.fromEntries(ICON_SIZES.map((size) => [size, `icons/${size}.png`])),
    action: { default_title: '__MSG_openSettings__' },
    options_ui: { page: 'options.html', open_in_tab: true },
    content_scripts: [
      {
        matches: ['https://*.fanbox.cc/*'],
        exclude_matches: ['https://api.fanbox.cc/*', 'https://downloads.fanbox.cc/*'],
        js: ['page.js'],
        run_at: 'document_idle',
      },
    ],
    commands: {
      'toggle-panel': {
        suggested_key: { default: 'Alt+Shift+K' },
        description: '__MSG_togglePanel__',
      },
      'save-post': {
        suggested_key: { default: 'Alt+Shift+S' },
        description: '__MSG_savePost__',
      },
    },
  };

  const permissions = [
    'alarms', 'downloads', 'notifications', 'storage', 'unlimitedStorage', 'activeTab', 'contextMenus',
  ];
  // For files the extension fetches itself: those in archives, and all on Android.
  const host_permissions = ['https://*.fanbox.cc/*', 'https://*.pximg.net/*'];

  if (target === 'chrome') {
    return {
      ...common,
      host_permissions,
      minimum_chrome_version: MINIMUM.chrome,
      background: { service_worker: 'worker.js' },
      permissions: [...permissions, 'offscreen'],
    };
  }
  return {
    ...common,
    background: { scripts: ['worker.js'] },
    permissions,
    host_permissions,
    browser_specific_settings: {
      gecko: {
        id: '@fanboxkit',
        strict_min_version: MINIMUM.firefox,
        data_collection_permissions: { required: ['none'] },
      },
      gecko_android: { strict_min_version: MINIMUM.firefoxAndroid },
    },
  };
}

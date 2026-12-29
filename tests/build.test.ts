import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildTarget } from '../scripts/build.ts';
import { manifestFor, TARGETS } from '../scripts/manifest.ts';

let folder = '';

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'fanboxkit-'));
  await Promise.all(TARGETS.map((target) => buildTarget(target, join(folder, target))));
});

after(() => rm(folder, { recursive: true, force: true }));

for (const target of TARGETS) {
  test(`${target}: every file named in the manifest exists`, async () => {
    const text = await readFile(join(folder, target, 'manifest.json'), 'utf8');
    const named = text.match(/[\w/.-]+\.(?:js|png|html)(?=")/g) ?? [];
    assert.ok(named.length >= 6);
    for (const file of [
      ...named,
      'workshop.html',
      'options.js',
      'theme.css',
      'workshop.js',
      'LICENSE',
      'THIRD-PARTY.txt',
    ]) {
      assert.ok((await stat(join(folder, target, file))).size > 0, file);
    }
  });

  test(`${target}: the toolbar opens the standalone settings tab`, async () => {
    const manifest = manifestFor(target, '1.0.0');
    assert.deepEqual(manifest.options_ui, { page: 'options.html', open_in_tab: true });
    assert.ok(!('default_popup' in manifest.action));
    const html = await readFile(join(folder, target, manifest.options_ui.page), 'utf8');
    assert.match(html, /<script src="options\.js" defer>/);
    const worker = await readFile(join(folder, target, 'worker.js'), 'utf8');
    const event = { addListener() {} };
    let opened = 0;
    const clicks: (() => void)[] = [];
    const api = {
      runtime: {
        onMessage: event,
        onStartup: event,
        onInstalled: event,
        async openOptionsPage() {
          opened++;
        },
      },
      alarms: { onAlarm: event },
      action: { onClicked: { addListener: (fn: () => void) => clicks.push(fn) } },
    };
    runInNewContext(worker, { [target === 'chrome' ? 'chrome' : 'browser']: api, TextEncoder, URL });
    assert.equal(opened, 0);
    assert.equal(clicks.length, 1);
    clicks[0]!();
    assert.equal(opened, 1);
  });

  test(`${target}: the Fan Card menu is scoped to Fanbox and only starts selection`, async () => {
    const worker = await readFile(join(folder, target, 'worker.js'), 'utf8');
    const install: (() => void)[] = [];
    const menus: chrome.contextMenus.CreateProperties[] = [];
    const clicks: ((event: { menuItemId: string; frameId: number }, tab: { id: number }) => void)[] = [];
    const sent: { tab: number; topic: string }[] = [];
    const event = { addListener() {} };
    const api = {
      runtime: {
        onMessage: event, onStartup: event,
        onInstalled: { addListener: (fn: () => void) => install.push(fn) },
      },
      alarms: { onAlarm: event },
      action: { onClicked: event },
      i18n: { getMessage: (key: string) => key },
      contextMenus: {
        create: (menu: chrome.contextMenus.CreateProperties) => menus.push(menu),
        onClicked: { addListener: (fn: (typeof clicks)[number]) => clicks.push(fn) },
      },
      tabs: {
        captureVisibleTab: () => assert.fail('no selection yet'),
        async sendMessage(tab: number, message: { topic: string }) {
          sent.push({ tab, topic: message.topic });
          return { ok: true, value: null };
        },
      },
    };
    runInNewContext(worker, { [target === 'chrome' ? 'chrome' : 'browser']: api, TextEncoder, URL });
    install.at(-1)!();
    assert.equal(menus.length, 1);
    const menu = menus[0]!;
    assert.deepEqual(Array.from(menu.documentUrlPatterns!), ['https://*.fanbox.cc/*']);
    assert.equal(menu.title, 'saveCard');
    clicks[0]!({ menuItemId: menu.id!, frameId: 1 }, { id: 5 });
    assert.deepEqual(sent, []);
    clicks[0]!({ menuItemId: menu.id!, frameId: 0 }, { id: 5 });
    assert.deepEqual(sent, [{ tab: 5, topic: 'card.pick' }]);
  });

  test(`${target}: the panel carries its portrait without a network request`, async () => {
    const page = await readFile(join(folder, target, 'page.js'), 'utf8');
    const portrait = await readFile(join(import.meta.dirname, '../src/page/ui/illustrator.webp'));
    assert.ok(page.includes(`data:image/webp;base64,${portrait.toString('base64')}`));
  });

  test(`${target}: every manifest text is translated`, async () => {
    const manifest = await readFile(join(folder, target, 'manifest.json'), 'utf8');
    const keys = [...manifest.matchAll(/__MSG_(\w+)__/g)].map((match) => match[1]!);
    for (const locale of ['en', 'zh_TW']) {
      const path = join(folder, target, '_locales', locale, 'messages.json');
      const messages = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
      for (const key of keys) assert.ok(messages[key], `${locale}: ${key}`);
    }
  });

  test(`${target}: icons have the declared size`, async () => {
    for (const size of [16, 32, 48, 128]) {
      const png = await readFile(join(folder, target, 'icons', `${size}.png`));
      assert.equal(png.readUInt32BE(16), size);
      assert.equal(png.readUInt32BE(20), size);
    }
  });
}

test('the manifests declare only what each browser needs', () => {
  const chrome = manifestFor('chrome', '1.2.3');
  const firefox = manifestFor('firefox', '1.2.3');
  const both = [
    'alarms', 'downloads', 'notifications', 'storage', 'unlimitedStorage', 'activeTab', 'contextMenus',
  ];
  assert.deepEqual([...chrome.permissions].sort(), [...both, 'offscreen'].sort());
  assert.deepEqual(chrome.host_permissions, ['https://*.fanbox.cc/*', 'https://*.pximg.net/*']);
  assert.deepEqual(firefox.host_permissions, chrome.host_permissions);
  assert.deepEqual(firefox.permissions, both);
  assert.ok('browser_specific_settings' in firefox);
  assert.equal(firefox.browser_specific_settings?.gecko_android.strict_min_version, '142.0');
});

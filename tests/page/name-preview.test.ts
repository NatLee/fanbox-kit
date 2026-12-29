import assert from 'node:assert/strict';
import { test } from 'node:test';
import { translator } from '../../src/locales/index.ts';
import { previewSample } from '../../src/page/ui/preview.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { makeOverview, openPanel } from '../support/panel.ts';

test('the preview groups each folder once and keeps the complete output path on each file', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    naming: {
      images: 'Studio/Images/<post.id>/<file.index:000>',
      others: 'Studio/Files/<post.id>/<file.index:000> <file.name>',
    },
  };
  const { visible } = openPanel({ tab: 'settings', settings });
  const folders = visible((node) => node.get('class') === 'name-folder');
  assert.deepEqual(folders.map((node) => node.get('title')), [
    'Studio', 'Studio/Images', 'Studio/Images/1234567', 'Studio/Files', 'Studio/Files/1234567',
  ]);
  const files = visible((node) => node.get('class') === 'name-file');
  const { paths } = previewSample(settings, 'chrome', Date.now(), translator('en'));
  assert.deepEqual(files.map((node) => node.get('title')), paths);
  assert.deepEqual(files.map((node) => node.textContent.trim()), paths.map((p) => p.split('/').at(-1)));
});

test('a flat download shows the actual file names without adding example folders', () => {
  const overview = makeOverview({ platform: 'firefox-android' });
  const settings = {
    ...DEFAULT_SETTINGS,
    saving: { ...DEFAULT_SETTINGS.saving, zip: false },
    naming: { images: 'Studio/<file.index>', others: 'Files/<file.index>' },
  };
  const { visible } = openPanel({ tab: 'settings', overview, settings }, 'zh-TW');
  assert.equal(visible((node) => node.get('class') === 'name-folder').length, 0);
  const files = visible((node) => node.get('class') === 'name-file');
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.equal(file.textContent.trim(), file.get('title'));
    assert.doesNotMatch(file.textContent, /\//);
  }
});

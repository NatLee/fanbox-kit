import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';

const SOURCE = join(import.meta.dirname, '../src');

const files = readdirSync(SOURCE, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
  .map((entry) => {
    const path = join(entry.parentPath, entry.name);
    return {
      name: relative(SOURCE, path).split(sep).join('/'),
      text: readFileSync(path, 'utf8'),
    };
  });

/** Which parts each part may import. Only entry files may combine them freely. */
const MAY_USE: Record<string, string[]> = {
  core: ['core'],
  locales: ['locales'],
  shared: ['shared', 'core'],
  page: ['page', 'core', 'shared', 'locales'],
  worker: ['worker', 'core', 'shared', 'locales'],
  workshop: ['workshop', 'core', 'shared', 'locales'],
};

/** Network access must go through the request permits, so it stays in few places. */
const MAY_CONNECT = ['page/api-client.ts', 'workshop/saving-tab.tsx'];

test('parts only import what the architecture allows', () => {
  for (const { name, text } of files) {
    const allowed = MAY_USE[name.split('/')[0]!];
    if (!allowed) continue;
    for (const [, target] of text.matchAll(/from '(\.[^']+)'/g)) {
      const path = join('/', name, '..', target!).split(sep).join('/');
      const part = path.split('/')[1]!;
      assert.ok(allowed.includes(part), `${name} must not import ${path}`);
    }
  }
});

test('the core never touches browser APIs', () => {
  for (const { name, text } of files) {
    if (!name.startsWith('core/')) continue;
    assert.doesNotMatch(text, /\b(chrome|browser|document|window|location)\./, name);
  }
});

test('nothing connects to the network outside the permitted modules', () => {
  for (const { name, text } of files) {
    if (MAY_CONNECT.includes(name)) continue;
    assert.doesNotMatch(text, /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket)\s*\(/, name);
  }
});

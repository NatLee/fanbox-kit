import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogs, pickLanguage, translator, type Phrase } from '../src/locales/index.ts';

const slots = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

test('translations keep the placeholders of the English text', () => {
  for (const phrase of Object.keys(catalogs.en) as Phrase[]) {
    assert.deepEqual(slots(catalogs['zh-TW'][phrase]), slots(catalogs.en[phrase]), phrase);
  }
});

test('follows the browser language', () => {
  assert.equal(pickLanguage('zh-TW'), 'zh-TW');
  assert.equal(pickLanguage('zh'), 'zh-TW');
  assert.equal(pickLanguage('en-GB'), 'en');
  assert.equal(pickLanguage('ja'), 'en');
  assert.equal(pickLanguage('zh-TW', 'en'), 'en');
  assert.equal(pickLanguage('en', 'zh-TW'), 'zh-TW');
});

test('fills values literally, even when they look like patterns', () => {
  const t = translator('en');
  assert.equal(t('scope.post', { post: '$& {post}' }), 'Post $& {post}');
  assert.equal(t('scope.post'), 'Post {post}');
});

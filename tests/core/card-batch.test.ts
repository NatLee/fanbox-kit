import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unzipSync } from 'fflate';
import { cardAction, cardArchive, isCardPage } from '../../src/core/card/batch.ts';

test('batch capture is confined to the actual supported creators page', () => {
  assert.ok(isCardPage('https://www.fanbox.cc/creators/supporting'));
  assert.ok(isCardPage('https://www.fanbox.cc/creators/supporting/?page=2#cards'));
  for (const url of [
    'http://www.fanbox.cc/creators/supporting',
    'https://www.fanbox.cc/home/supporting',
    'https://creator.fanbox.cc/creators/supporting',
    'https://www.fanbox.cc/creators/supporting/checkout',
    'https://www.fanbox.cc/creators/following',
    'invalid',
  ]) assert.equal(isCardPage(url), false, url);
});

test('recognises entire card labels, excluding management, edit and payment actions', () => {
  for (const label of ['View Fan Card', 'Fan\nCard', '查看粉絲卡', '會員卡', '粉丝卡', 'ファンカードを見る', '팬카드 보기']) {
    assert.equal(cardAction(label), 'open', label);
  }
  for (const label of ['Close', '×', '關閉', '閉じる', '닫기']) {
    assert.equal(cardAction(label), 'close', label);
  }
  for (const label of [
    '', 'Card', 'View credit card', 'Edit Fan Card', 'Manage Fan Card', 'Open Fan Card settings',
    'Cancel support', 'Close account', '管理會員卡', '信用卡', 'ファンカードを編集', '支援を停止する',
  ]) assert.equal(cardAction(label), null, label);
});

test('the ZIP contains only the selected PNG contents in order with anonymous names', async () => {
  const pngs = [new Blob(['masked A']), new Blob(['B'])];
  const zip = await cardArchive(pngs, new AbortController().signal);
  assert.equal(zip.type, 'application/zip');
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.deepEqual(Object.keys(files), ['FanCard-001.png', 'FanCard-002.png']);
  assert.deepEqual(Object.values(files).map((bytes) => new TextDecoder().decode(bytes)), ['masked A', 'B']);
});

test('an empty selection or cancellation during packing never returns an archive', async () => {
  const task = new AbortController();
  await assert.rejects(cardArchive([], task.signal), RangeError);
  const archive = cardArchive([new Blob(['card'])], task.signal);
  task.abort();
  await assert.rejects(archive, { name: 'AbortError' });
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { chooseFiles } from '../../src/core/plan/files.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { transact } from '../../src/worker/store/database.ts';
import { file, noHtml, postAnswer } from '../support/fanbox.ts';
import { createWorker, direct, idleSaver, resetWorker, stored } from '../support/worker.ts';
import { createWorld } from '../support/world.ts';

const posts = ['First', 'Already saved', 'Last', 'Set aside'].map((title, index) =>
  readPost(postAnswer({
    id: String(600 - index),
    title,
    coverImageUrl: '',
    type: 'file',
    body: { text: 'https://example.org/', files: index ? [] : [file('track', 'Music', 'mp3')] },
  }), noHtml),
);

async function collect(zip: boolean, textFormat: 'html' | 'text') {
  await resetWorker(createWorld());
  stored.settings = {
    ...DEFAULT_SETTINGS,
    autoStart: false,
    contents: { ...DEFAULT_SETTINGS.contents, textFormat },
    naming: { ...DEFAULT_SETTINGS.naming, others: '音 #1/<file.name>' },
    saving: { ...DEFAULT_SETTINGS.saving, zip, skipSaved: true },
  };
  const ask = direct(createWorker(idleSaver, 'firefox-android'));
  const runner = 'reader';
  const job = await ask('job.open', { scope: { kind: 'supporting' }, runner, mode: 'ask' });
  assert.equal(job.kind, 'opened');
  const { jobId } = job;
  const first = await ask('job.next', { runner, jobId });
  assert.ok('key' in first);
  const items = posts.map((post) => ({ ...post, pinned: false, restricted: false }));
  await ask('job.deliver', {
    runner, jobId, key: first.key, found: { kind: 'list', items, broken: 0, next: null },
  });
  for (const post of posts) {
    const key = { post: post.id };
    await ask('job.deliver', { runner, jobId, key, found: { kind: 'post', post } });
  }
  return { ask, jobId };
}

for (const zip of [true, false]) {
  test(`reader uses the final paths and skips omitted bodies (${zip ? 'ZIP' : 'flat files'})`, async () => {
    const { ask, jobId } = await collect(zip, 'html');
    const { assetKey } = chooseFiles(posts[1]!, stored.settings).files[0]!;
    await ask('history.add', {
      entries: [{ assetKey, postId: posts[1]!.id, confirmed: true, size: 10, savedAt: 100 }],
    });
    await ask('job.start', { jobId, postIds: ['598', '599', '600'] });
    const tasks = await transact(['tasks'], 'readonly', (tables) => tables.all('tasks'));
    assert.deepEqual(tasks.map(({ state }) => state), ['waiting', 'waiting', 'skipped', 'waiting']);
    const pages = await transact(['texts'], 'readonly', (tables) => tables.all('texts'));
    const [first, skipped, last] = pages.map(({ content }) => content);
    assert.ok(first && skipped && last);
    const prefix = zip ? './' : './%E9%9F%B3%20%231%20-%20';
    assert.ok(first.includes(`href="${prefix}Text%20(3).html" rel="next"`));
    assert.match(first, /<section id="contents">/);
    assert.match(first, /<audio controls preload="none"/);
    assert.doesNotMatch(first, /Already saved|Set aside|rel="prev"/);
    assert.doesNotMatch(skipped, /<nav>/);
    assert.ok(last.includes(`href="${prefix}Text.html#contents"`));
    assert.ok(last.includes(`href="${prefix}Text.html" rel="prev"`));
    assert.doesNotMatch(last, /rel="next"|<section|<audio/);
  });
}

test('plain text bodies do not acquire navigation or an extra file', async () => {
  const { ask, jobId } = await collect(true, 'text');
  await ask('job.start', { jobId });
  const pages = await transact(['texts'], 'readonly', (tables) => tables.all('texts'));
  assert.equal(pages.length, posts.length);
  assert.ok(pages.every((page) => page.type === 'text/plain' && !page.content.includes('<nav>')));
});

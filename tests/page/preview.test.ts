import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { NO_FILTER } from '../../src/core/select/filter.ts';
import { translator } from '../../src/locales/index.ts';
import { previewNames, previewSample } from '../../src/page/ui/preview.ts';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/settings.ts';
import { claimTask, finishTask } from '../../src/worker/queue.ts';
import { file, image, noHtml, postAnswer } from '../support/fanbox.ts';
import {
  createWorker,
  direct,
  idleSaver,
  openPost,
  resetWorker,
  stored,
} from '../support/worker.ts';
import { createWorld, type World } from '../support/world.ts';

const t = translator('en');
const post = readPost(
  postAnswer({
    title: 'What? A/B: "test"',
    commentCount: 0,
    body: {
      text: 'See https://example.com/',
      images: [image('one'), image('two')],
      files: [file('f1', 'Notes', 'pdf'), file('f2', 'notes', 'PDF')],
    },
  }),
  noHtml,
);

let world: World;
beforeEach(async () => {
  world = createWorld();
  await resetWorker(world);
});

/** Saves the post and returns the paths the queue really hands out. */
async function savedPaths(platform: 'chrome' | 'firefox-android'): Promise<string[]> {
  const askWorker = direct(createWorker(idleSaver, platform));
  const { jobId, deliver } = await openPost(askWorker, post.id);
  await deliver(post);
  if (!stored.settings.autoStart) await askWorker('job.start', { jobId });
  const paths: string[] = [];
  for (;;) {
    const rules = { skipSaved: false, dailyLimit: null, downloadIntervalMs: 1_000 };
    const next = await claimTask(rules, ['direct', 'pack']);
    if (next.kind !== 'start') {
      if (next.kind === 'idle') return paths;
      assert.ok(next.kind === 'wait');
      await world.pass(next.until - world.now());
      continue;
    }
    paths.push(next.task.path.join('/'));
    await finishTask(next.task.id, next.claim, { kind: 'saved', bytes: 1, confirmed: true });
  }
}

const variants: Record<string, Partial<Settings>> = {
  defaults: {},
  'same names': { naming: { images: '<post.title>', others: '<file.name>' } },
  'many folders': {
    naming: {
      images: '<creator.id>/<post.date:YYYY>/<post.tags>/<file.index:00> <file.name>',
      others: 'files/<grab.date> <file.name>.<file.ext>',
    },
  },
  'some contents': {
    contents: { ...DEFAULT_SETTINGS.contents, images: 'reduced', cover: false, links: true },
    filter: {
      ...NO_FILTER,
      attachmentName: { on: true, include: ['notes'], exclude: ['f9'] },
      fileType: { on: true, allowed: ['image'] },
    },
  },
  'started later': { autoStart: false },
  archives: { saving: { ...DEFAULT_SETTINGS.saving, zip: true } },
};

for (const [name, change] of Object.entries(variants)) {
  for (const platform of ['chrome', 'firefox-android'] as const) {
    test(`the preview shows the real names: ${name}, ${platform}`, async () => {
      const single = { ...DEFAULT_SETTINGS.saving, zip: false };
      const settings: Settings = { ...DEFAULT_SETTINGS, saving: single, ...change };
      stored.settings = settings;
      const preview = previewNames(post, settings, platform, world.now(), t);
      assert.ok(preview.paths.length > 0);
      assert.deepEqual(await savedPaths(platform), preview.paths);
      if (platform === 'firefox-android') {
        // Folders only exist inside archives there.
        assert.ok(preview.paths.every((path) => path.includes('/') === settings.saving.zip));
      }
    });
  }
}

test('card previews distinguish PNG attachments from post images with the same extension', () => {
  const source = readPost(postAnswer({
    body: { images: [image('one')], files: [file('f1', 'Scan', 'png')] },
    coverImageUrl: '',
  }), noHtml);
  const settings = {
    ...DEFAULT_SETTINGS,
    naming: { images: 'Pictures/Drawing', others: 'Downloads/Attachment' },
    contents: { ...DEFAULT_SETTINGS.contents, body: false },
  };
  const preview = previewNames(source, settings, 'chrome', world.now(), t);
  assert.deepEqual(preview.examples, { images: 'Drawing.png', others: 'Attachment.png' });
  const noAttachments = { ...settings, contents: { ...settings.contents, attachments: false } };
  assert.equal(previewNames(source, noAttachments, 'chrome', world.now(), t).examples.others, undefined);
});

test('warns when files of one post get the same name', () => {
  const clash = (images: string) =>
    previewNames(
      post,
      { ...DEFAULT_SETTINGS, naming: { ...DEFAULT_SETTINGS.naming, images } },
      'chrome',
      world.now(),
      t,
    ).clash;
  assert.equal(clash('<post.title>'), true);
  assert.equal(clash('<post.title> <file.index>'), false);
});

test('the example works in both languages and ignores the filter', () => {
  const settings = {
    ...DEFAULT_SETTINGS,
    contents: { ...DEFAULT_SETTINGS.contents, links: true, comments: true },
    filter: { ...NO_FILTER, fileType: { on: true, allowed: [] } },
  };
  for (const language of ['en', 'zh-TW'] as const) {
    const { paths, clash } = previewSample(settings, 'chrome', world.now(), translator(language));
    assert.equal(paths.length, 7);
    assert.equal(clash, false);
  }
});

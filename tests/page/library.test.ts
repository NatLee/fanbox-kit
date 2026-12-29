import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPost } from '../../src/core/fanbox/read-post.ts';
import { NO_FILTER } from '../../src/core/select/filter.ts';
import { translator } from '../../src/locales/index.ts';
import type { CreatorRecord, JobTarget } from '../../src/shared/jobs.ts';
import { noHtml, postAnswer } from '../support/fanbox.ts';
import { makeOverview, openPanel, redrawn } from '../support/panel.ts';
import { createWorker, direct, FILES_ONLY, idleSaver, resetWorker, stored } from '../support/worker.ts';
import { createWorld } from '../support/world.ts';

const en = translator('en');
const creator: CreatorRecord = {
  creatorId: 'miravale',
  pinned: false,
  savedAt: new Date(2026, 4, 9, 8, 10).getTime(),
  latestPostAt: new Date(2026, 4, 6, 0, 15).getTime(),
};

test('the creator tab pins the current creator or a typed ID and asks before removing', async () => {
  await resetWorker(createWorld());
  const ask = direct(createWorker(idleSaver));
  const { button, props, visible, update } = openPanel({ overview: await ask('jobs.view', null) });
  const edits: Promise<null>[] = [];
  props.actions.editCreator = (creatorId, operation) => {
    edits.push(ask('creators.edit', { creatorId, operation }));
  };
  const refresh = async () => {
    await Promise.all(edits);
    const overview = await ask('jobs.view', null);
    update({ overview });
    return overview.creators;
  };

  button(en('library.tab')).fire('click');
  assert.equal(props.tab, 'creators');
  assert.equal(button(en('library.tab')).get('aria-selected'), 'true');
  assert.ok(visible((node) => node.textContent === en('library.empty')).length);
  button(en('library.add', { id: 'miravale' })).fire('click');
  assert.deepEqual(await refresh(), [
    { creatorId: 'miravale', pinned: true, savedAt: null, latestPostAt: null },
  ]);
  assert.equal(visible((node) => node.textContent.trim() === en('library.update')).length, 0);
  const [unpin] = visible((node) => node.get('aria-label') === en('library.unpin'));
  assert.equal(unpin?.get('aria-pressed'), 'true');
  unpin.fire('click');
  assert.deepEqual(await refresh(), []);

  const [search] = visible((node) => node.get('aria-label') === en('library.search'));
  assert.ok(search);
  search.enter('  @noor-2  ');
  await redrawn();
  button(en('library.add', { id: 'noor-2' })).fire('click');
  assert.equal((await refresh())?.[0]?.creatorId, 'noor-2');
  button(en('library.remove')).fire('click');
  await redrawn();
  const [dialog] = visible((node) => node.get('role') === 'alertdialog');
  assert.equal(dialog?.get('aria-label'), en('library.confirm'));
  dialog.fire('keydown', { key: 'Escape' });
  await redrawn();
  assert.equal(props.open, true);
  assert.equal(edits.length, 3);
  button(en('library.remove')).fire('click');
  await redrawn();
  button(en('library.remove')).fire('click');
  assert.deepEqual(await refresh(), []);
});

test('search reaches hidden creators, resets the page size and rejects invalid IDs', async () => {
  const creators = Array.from({ length: 17 }, (_, i) => ({ ...creator, creatorId: `mira${i}` }));
  const { visible, button, update } = openPanel({
    tab: 'creators', overview: makeOverview({ creators }), place: { kind: 'home' },
  });
  const links = () => visible((node) => node.localName === 'a');
  const [search] = visible((node) => node.get('aria-label') === en('library.search'));
  assert.ok(search);
  assert.equal(links().length, 15);
  search.enter('@MIRA16');
  await redrawn();
  update({ overview: makeOverview({ creators: structuredClone(creators) }) });
  assert.equal(links().length, 1);
  assert.equal(links()[0]?.get('href'), 'https://www.fanbox.cc/@mira16');
  assert.equal(links()[0]?.get('target'), '_blank');
  assert.equal(visible((node) => node.get('class') === 'library-add').length, 0);
  search.enter('invalid/id');
  await redrawn();
  assert.equal(links().length, 0);
  assert.equal(visible((node) => node.get('class') === 'library-add').length, 0);
  assert.ok(visible((node) => node.textContent === en('library.noMatch')).length);
  search.enter('');
  await redrawn();
  button(en('library.more')).fire('click');
  await redrawn();
  assert.equal(links().length, 17);
  search.enter('mira');
  await redrawn();
  assert.equal(links().length, 15);
});

test('creator updates use the newest saved publication day and full scans wait for review', () => {
  const settings = {
    ...FILES_ONLY,
    filter: { ...NO_FILTER, published: { on: true, from: '2025-01-01', until: '2025-12-31' } },
    saving: { ...FILES_ONLY.saving, skipSaved: false },
  };
  const { button, props, update, text } = openPanel({
    tab: 'creators', settings, overview: makeOverview({ creators: [creator] }),
  });
  const targets: JobTarget[] = [];
  props.actions.save = (target) => void targets.push(target);
  assert.ok(text().includes('2026-05-09 08:10'));
  assert.ok(text().includes('2026-05-06'));
  button(en('library.update')).fire('click');
  button(en('library.all')).fire('click');
  const scope = { kind: 'creator', creatorId: 'miravale' };
  const incremental = { incremental: true, allContents: false };
  const published = { on: true, from: '2026-05-06', until: '' };
  assert.deepEqual(targets, [
    { scope, creator: { ...incremental, published, reviewFirst: false } },
    { scope, creator: { ...incremental, published: NO_FILTER.published, reviewFirst: true } },
  ]);
  assert.equal(props.settings, settings);
  update({ settings: { ...settings, autoStart: false } });
  button(en('library.update')).fire('click');
  assert.deepEqual(targets[2], { scope, creator: { ...incremental, published, reviewFirst: true } });
  update({ starting: true });
  assert.ok(button(en('library.update')).get('disabled') !== null);
  assert.ok(button(en('library.all')).get('disabled') !== null);
});

test('Download now queues just the current post while Scan only stays manual', async () => {
  await resetWorker(createWorld());
  const ask = direct(createWorker(idleSaver));
  stored.settings = { ...FILES_ONLY, autoStart: false };
  const { button, props, update, visible } = openPanel({ settings: stored.settings });
  const targets: JobTarget[] = [];
  props.actions.save = (target) => void targets.push(target);
  const first = { kind: 'post', creatorId: 'miravale', postId: '501' } as const;
  const next = { ...first, postId: '502' };
  button(en('post.quick')).fire('click');
  update({ place: next });
  button(en('creator.scan')).fire('click');
  assert.deepEqual(targets, [{ scope: first, quick: true }, { scope: next }]);

  const runner = 'page';
  for (const target of targets) {
    assert.equal(target.scope.kind, 'post');
    const opened = await ask('job.open', { ...target, runner, mode: 'ask' });
    assert.equal(opened.kind, 'opened');
    const { postId } = target.scope;
    const post = readPost(postAnswer({ id: postId }), noHtml);
    await ask('job.deliver', {
      runner, jobId: opened.jobId, key: { post: postId }, found: { kind: 'post', post },
    });
  }
  const [scanned, quick] = (await ask('jobs.view', null)).jobs;
  assert.equal(scanned?.ready, 3);
  assert.equal(scanned.counts.waiting, 0);
  assert.equal(quick?.ready, 0);
  assert.equal(quick.counts.waiting, 3);
  assert.equal(props.settings?.autoStart, false);

  const quickButtons = () => visible((node) =>
    node.localName === 'button' && node.textContent.trim() === en('post.quick'),
  );
  update({ starting: true });
  assert.ok(button(en('post.quick')).get('disabled') !== null);
  update({ starting: false, settings: FILES_ONLY });
  assert.equal(quickButtons().length, 0);
  update({ place: { kind: 'creator', creatorId: 'miravale' }, settings: stored.settings });
  assert.equal(quickButtons().length, 0);
});

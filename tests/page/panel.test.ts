import assert from 'node:assert/strict';
import { test } from 'node:test';
import { translator } from '../../src/locales/index.ts';
import type { FileView, JobTarget, JobView, NoteCode } from '../../src/shared/jobs.ts';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/settings.ts';
import { CONTROLS, makeOverview, NO_COUNTS, openPanel, redrawn } from '../support/panel.ts';
import type { TinyNode } from '../support/tiny-dom.ts';

const en = translator('en');
const PLATFORMS = ['chrome', 'firefox', 'firefox-android'] as const;

/** A job in which everything happens at once. */
function busyJob(change: Partial<JobView> = {}): JobView {
  const states = Object.keys(NO_COUNTS) as (keyof typeof NO_COUNTS)[];
  const files = states.map((state, id): FileView => ({
    id,
    name: `${id}.png`,
    postId: String(500 + id),
    kind: 'image',
    state,
    received: 5,
    total: 10,
    retryAt: Date.now() + 60_000,
    trouble: state === 'failed' || state === 'retrying' ? { code: 'server', detail: '' } : null,
  }));
  const codes: NoteCode[] = ['locked', 'empty', 'gaveUp', 'noComments', 'unreadable'];
  return {
    id: 1,
    scope: { kind: 'supporting' },
    published: DEFAULT_SETTINGS.filter.published,
    title: '',
    collect: 'paused',
    pause: { code: 'login', detail: '' },
    queued: false,
    progress: { read: 4, found: 9, lists: 1 },
    pendingPosts: [],
    notes: codes.map((code) => ({
      code,
      detail: '',
      subject: { creatorId: 'mira', postId: '7', title: '7' },
    })),
    noteCount: 99,
    filteredOut: 2,
    leftOut: 3,
    privateWindow: true,
    packing: true,
    counts: Object.fromEntries(states.map((state) => [state, 1])) as typeof NO_COUNTS,
    ready: 4,
    files,
    ...change,
  };
}

/** Everything switched on, so that every field shows. */
const EVERYTHING: Settings = {
  ...DEFAULT_SETTINGS,
  contents: { ...DEFAULT_SETTINGS.contents, comments: true },
  filter: {
    ...DEFAULT_SETTINGS.filter,
    fileType: { ...DEFAULT_SETTINGS.filter.fileType, on: true },
    fee: { ...DEFAULT_SETTINGS.filter.fee, on: true },
    published: { ...DEFAULT_SETTINGS.filter.published, on: true },
    postId: { ...DEFAULT_SETTINGS.filter.postId, on: true },
    title: { ...DEFAULT_SETTINGS.filter.title, on: true },
    attachmentName: { ...DEFAULT_SETTINGS.filter.attachmentName, on: true },
  },
  naming: { images: '<post.title>', others: '<post.title>' },
  saving: { ...DEFAULT_SETTINGS.saving, zip: true, conflict: 'ask' },
  protection: { apiSeconds: 1, downloadSeconds: 0.5 },
  notify: true,
};

function fullPanel(platform: (typeof PLATFORMS)[number], language: 'en' | 'zh-TW') {
  const jobs = [busyJob(), busyJob({ id: 2, collect: 'collecting', pause: null })];
  return openPanel(
    {
      settings: EVERYTHING,
      overview: makeOverview({ platform, jobs, hold: 'quota', dailyLimit: 1_000 }),
      question: { kind: 'unfinished', target: { scope: { kind: 'supporting' } } },
      place: { kind: 'home' },
    },
    language,
  );
}

for (const platform of PLATFORMS) {
  test(`${platform}: everything is shown in the chosen language`, () => {
    for (const language of ['en', 'zh-TW'] as const) {
      const text = fullPanel(platform, language).text();
      assert.doesNotMatch(text, /undefined|\[object|NaN|\{\w+\}/);
      if (language === 'en') {
        // The name of the other language is written in that language.
        assert.doesNotMatch(text.replace('繁體中文', ''), /\p{Script=Han}/u);
      } else {
        const rest = text.replaceAll('Firefox for Android', '');
        assert.doesNotMatch(rest, /[a-z]{2,} [a-z]{2,} [a-z]{2,}/i);
      }
    }
  });

  test(`${platform}: every control has a name`, () => {
    const { root } = fullPanel(platform, 'en');
    const controls = root.all((node) => [...CONTROLS, 'button'].includes(node.localName));
    assert.ok(controls.length > 50);
    for (const control of controls) {
      let label: TinyNode | null = control;
      while (label && label.localName !== 'label') label = label.parentNode;
      const named = control.localName === 'button' ? control.textContent.trim() : '';
      assert.ok(
        named || control.get('aria-label') || label?.textContent.trim(),
        `${control.localName} ${control.get('type')}`,
      );
    }
  });
}

test('the format selector preserves the creator draft, preferences and split limit', async () => {
  const { props, button, field, text } = openPanel({});
  const before = props.settings!;
  field(en('range.from')).enter('2026-03-01');
  await redrawn();
  button(en('method.one')).fire('click');
  await redrawn();
  assert.deepEqual(props.settings, {
    ...before, saving: { ...before.saving, zip: true, singleZip: true },
  });
  assert.equal(button(en('method.one')).get('aria-pressed'), 'true');
  button(en('method.split')).fire('click');
  await redrawn();
  assert.ok(text().includes(en('method.limit', { size: String(before.saving.zipGibibytes) })));
  button(en('saving.individual')).fire('click');
  await redrawn();
  assert.equal(props.settings?.saving.zip, false);
  assert.ok(text().includes('2026-03-01'));
});

test('review submits only the local request and displays known sizes before saving', async () => {
  const { props, button, visible, update, text } = openPanel({});
  const targets: JobTarget[] = [];
  props.actions.save = (target) => void targets.push(target);
  const submit = () => visible((node) => node.localName === 'form')[0]!;
  assert.ok(button(en('creator.scan')));
  submit().fire('submit', { submitter: { getAttribute: () => 'review' } });
  assert.equal(targets[0]?.creator?.reviewFirst, true);
  assert.equal(props.settings?.autoStart, true);
  const job = busyJob({
    counts: NO_COUNTS, collect: 'collected', files: [], pause: null, ready: 4,
    readyFiles: { known: 1, bytes: 1048576, groups: { image: 2, archive: 1, text: 1 } },
  });
  update({ tab: 'jobs', overview: makeOverview({ jobs: [job] }) });
  await redrawn();
  assert.ok(text().includes(en('scan.known', { size: '1.0 MiB' })));
  assert.ok(text().includes(en('scan.unknown', { count: '3' })));
  assert.ok(text().includes(en('scan.archive')));
  assert.ok(!text().includes(en('scan.history')));
  update({ settings: { ...DEFAULT_SETTINGS, saving: { ...DEFAULT_SETTINGS.saving, skipSaved: true } } });
  await redrawn();
  assert.ok(text().includes(en('scan.history')));
  const [one] = visible((node) => node.localName === 'button' && node.textContent.trim() === en('method.one'));
  assert.ok(one);
  one.fire('click');
  assert.equal(props.settings?.saving.singleZip, true);
});

test('post selection spans pages and collapsed rows still affect the save request', async () => {
  const job = busyJob({
    counts: NO_COUNTS, collect: 'stopped', files: [], pause: null, ready: 12,
    readyFiles: { known: 1, bytes: 1048576, groups: { image: 10, archive: 2 } },
  });
  const overview = makeOverview({ jobs: [job] });
  const { props, button, visible, text, update, field } = openPanel({ tab: 'jobs', overview });
  const saved: (string[] | undefined)[] = [];
  props.actions.start = (id, ids) => {
    assert.equal(id, job.id);
    saved.push(ids);
  };
  props.actions.readyPosts = async () => Array.from({ length: 11 }, (_, i) => ({
    postId: String(100 + i), creatorId: 'mira', title: `Post ${100 + i}`,
    publishedAt: '2026-02-27T12:00:00Z',
    count: i === 10 ? 2 : 1,
    files: i === 10
      ? { known: 1, bytes: 1048576, groups: { archive: 2 } }
      : { known: 0, bytes: 0, groups: { image: 1 } },
  }));
  button(en('pick.choose')).fire('click');
  await redrawn();
  assert.ok(text().includes(en('pick.selected', { count: '11', total: '11' })));
  assert.ok(text().includes('Post 100'));
  assert.ok(!text().includes('Post 110'));
  assert.ok(visible((node) => node.get('href') === 'https://www.fanbox.cc/@mira/posts/100').length);
  button(en('pick.none')).fire('click');
  await redrawn();
  assert.ok(button(en('pick.save', { count: '0' })).get('disabled') !== null);
  field('Post 100').fire('change');
  await redrawn();
  assert.ok(!text().includes(en('scan.known', { size: '1.0 MiB' })));
  button(en('pick.next')).fire('click');
  await redrawn();
  field('Post 110').fire('change');
  await redrawn();
  assert.ok(text().includes(en('scan.known', { size: '1.0 MiB' })));
  assert.ok(text().includes(en('scan.unknown', { count: '2' })));
  button(en('pick.invert')).fire('click');
  await redrawn();
  assert.ok(text().includes(en('pick.selected', { count: '9', total: '11' })));
  button(en('pick.invert')).fire('click');
  await redrawn();
  button(en('pick.collapse')).fire('click');
  await redrawn();
  update({ open: false });
  update({ open: true, overview: structuredClone(overview) });
  assert.ok(text().includes(en('pick.selected', { count: '2', total: '11' })));
  button(en('pick.save', { count: '3' })).fire('click');
  assert.deepEqual(saved, [['100', '110']]);
  button(en('pick.choose')).fire('click');
  await redrawn();
  button(en('pick.all')).fire('click');
  await redrawn();
  assert.ok(button(en('pick.save', { count: '12' })));
});

test('the one-ZIP shortcut keeps safeguards and closes the split size control', async () => {
  const { props, button, text } = openPanel({
    tab: 'settings',
    settings: { ...DEFAULT_SETTINGS, saving: { ...DEFAULT_SETTINGS.saving, singleZip: false } },
  });
  const before = props.settings!;
  button(en('saving.fewerPrompts')).fire('click');
  await redrawn();
  assert.deepEqual(props.settings, {
    ...before, saving: { ...before.saving, zip: true, singleZip: true, conflict: 'rename' },
  });
  assert.ok(text().includes(en('saving.singleHelp')));
  assert.ok(text().includes(en('saving.promptsReady')));
  assert.ok(!text().includes(en('saving.zipHelp')));
  assert.ok(!text().includes(en('saving.zipGibibytes')));
});

test('what a platform cannot do is not offered, its limits are explained', () => {
  const abilities = { notifications: false, shortcuts: null };
  const overview = makeOverview({ platform: 'firefox-android' });
  const android = openPanel({ overview, abilities }).text();
  const desktop = openPanel({}).text();
  for (const phrase of ['saving.conflict', 'saving.notify', 'shortcuts.title'] as const) {
    assert.ok(desktop.includes(en(phrase)), phrase);
    assert.ok(!android.includes(en(phrase)), phrase);
  }
  for (const limit of ['limits', 'folders', 'unconfirmed', 'sameName', 'noShortcuts'] as const) {
    assert.ok(android.includes(en(`android.${limit}`)), limit);
    assert.ok(!desktop.includes(en(`android.${limit}`)), limit);
  }
});

test('shortcuts show the keys in use', () => {
  const text = openPanel({}).text();
  assert.ok(text.includes('Alt+Shift+K'));
  assert.ok(text.includes(en('shortcuts.none')));
});

test('the arrow keys move between the parts, which keep what was typed', async () => {
  const { root, props, field, visible } = openPanel({});
  const tabs = root.all((node) => node.get('role') === 'tab');
  const shown = () => visible((node) => node.get('role') === 'tabpanel').map((n) => n.get('id'));
  assert.deepEqual(shown(), ['part-here']);

  root.all((node) => node.get('aria-label') === `${en('naming.images')} · ${en('naming.raw')}`)[0]!.fire('click');
  await redrawn();
  field(en('naming.images')).enter('<unfinished');
  await redrawn();
  tabs[0]!.fire('keydown', { key: 'ArrowRight' });
  assert.equal(props.tab, 'jobs');
  assert.deepEqual(shown(), ['part-jobs']);
  assert.equal(root.ownerDocument.activeElement, tabs[1]);
  tabs[1]!.fire('keydown', { key: 'End' });
  assert.deepEqual(shown(), ['part-settings']);
  tabs[3]!.fire('keydown', { key: 'ArrowRight' });
  assert.deepEqual(shown(), ['part-here']);
  tabs[0]!.fire('keydown', { key: 'x' });
  assert.equal(props.tab, 'here');
  assert.deepEqual(
    tabs.map((tab) => tab.get('tabindex')),
    ['0', '-1', '-1', '-1'],
  );
  assert.ok(root.textContent.includes(en('naming.notStored')));
});

test('Escape closes the panel, but not while composing text', () => {
  const { root, calls } = openPanel({});
  const [drawer] = root.all((node) => node.get('role') === 'dialog');
  drawer!.fire('keydown', { key: 'Escape', isComposing: true });
  assert.deepEqual(calls, []);
  drawer!.fire('keydown', { key: 'Escape', isComposing: false });
  assert.deepEqual(calls, ['toggle']);
  const [capsule] = root.all((node) => node.localName === 'button');
  assert.match(capsule!.get('aria-label')!, /Save this post/);
});

test('the queue does not flash an empty state while the first job opens', () => {
  const { button, visible } = openPanel({ open: false, starting: true });
  button(en('queue.starting')).fire('click');
  const [part] = visible((node) => node.get('role') === 'tabpanel');
  assert.equal(part!.get('id'), 'part-jobs');
  assert.ok(part!.textContent.includes(en('queue.starting')));
  assert.ok(!part!.textContent.includes(en('panel.emptyJobs')));
});

test('a progress capsule always opens the queue, including before any files exist', () => {
  const reading = busyJob({
    collect: 'collecting',
    pause: null,
    progress: { read: 0, found: 0, lists: 3 },
    ready: 0,
    counts: NO_COUNTS,
    files: [],
    notes: [],
    noteCount: 0,
    filteredOut: 0,
    leftOut: 0,
  });
  const waiting = { ...reading, id: 2, queued: true };
  for (const tab of ['here', 'settings'] as const) {
    const overview = makeOverview({ jobs: [waiting, reading] });
    const { button, visible, props, text, calls } = openPanel({ open: false, overview, tab });
    assert.equal(visible((node) => node.localName === 'img').length, 0);
    button('Lists to check · 3').fire('click');
    assert.equal(props.tab, 'jobs');
    assert.equal(props.open, true);
    assert.match(text(), /Queued jobs · 1/);
    const cards = visible((node) => node.localName === 'article');
    assert.deepEqual(cards.map((node) => node.get('data-phase')), ['reading', 'queued']);
    assert.match(cards[0]!.textContent, /Lists remaining · 3/);
    assert.match(cards[0]!.textContent, /Found 0 · Pending 0/);
    assert.doesNotMatch(cards[1]!.textContent, /Lists remaining/);
    button(en('job.stopReading')).fire('click');
    assert.deepEqual(calls, ['toggle', 'stopReading']);
  }
});

test('scan controls are per job and separate from the download controls', () => {
  const job = busyJob({ collect: 'collecting', pause: null });
  const { button, props, update, calls, visible } = openPanel({
    tab: 'jobs',
    overview: makeOverview({ jobs: [job] }),
  });
  props.actions.pauseReading = (id) => void calls.push(`pause-${id}`);
  button(en('job.pauseReading')).fire('click');
  job.collect = 'paused';
  job.pause = { code: 'user' };
  update({ overview: makeOverview({ jobs: [job] }) });
  button(en('job.resume')).fire('click');
  button(en('saving.pause')).fire('click');
  assert.deepEqual(calls, ['pause-1', 'resume', 'pauseSaving']);
  assert.ok(!visible((node) => node.localName === 'button').some(
    (node) => node.textContent.includes(en('job.pauseReading'))));
  update({ open: false, overview: makeOverview({ jobs: [{ ...job, counts: NO_COUNTS, files: [] }] }) });
  button(en('summary.scanPaused')).fire('click');
  assert.equal(props.tab, 'jobs');
});

test('pending posts appear before listing ends, then identify the current step', () => {
  const post = { creatorId: 'miravale', title: 'Afternoon', postId: '501', comments: false };
  const job = busyJob({
    collect: 'collecting',
    pause: null,
    progress: { read: 4, found: 90, lists: 2 },
    pendingPosts: [post, { ...post, title: '', postId: '502' }],
    counts: NO_COUNTS,
    files: [],
  });
  const { props, button, visible, update } = openPanel({ overview: makeOverview({ jobs: [job] }) });
  button('Finding posts · 90 found').fire('click');
  assert.equal(props.tab, 'jobs');
  const queue = () => visible((node) => node.get('class') === 'post-queue')[0]!;
  assert.equal(queue().all((node) => node.get('class') === 'queue-filters')[0]?.get('aria-label'),
    'Found 90 · Pending 86');
  const links = queue().all((node) => node.localName === 'a');
  assert.equal(links[0]?.get('href'), 'https://www.fanbox.cc/@miravale/posts/501');
  assert.match(links[1]?.textContent ?? '', /miravale.*502/);
  assert.equal(queue().textContent.match(/Pending/g)?.length, 2);
  job.progress.lists = 0;
  job.pendingPosts[0]!.comments = true;
  update({ overview: makeOverview({ jobs: [job] }) });
  assert.match(queue().textContent, /Reading comments/);
  update({ overview: makeOverview({ jobs: [job], apiPausedUntil: Date.now() + 60_000 }) });
  assert.doesNotMatch(queue().textContent, /Reading comments/);
  assert.equal(visible((node) => node.localName === 'progress').length, 0);
});

test('only the creator banner uses the portrait, and the idle button still opens the page', () => {
  const { visible, props, update } = openPanel({ open: false });
  const pictures = () => visible((node) => node.localName === 'img').length;
  assert.equal(pictures(), 0);
  visible((node) => node.localName === 'button')[0]!.fire('click');
  assert.equal(props.tab, 'here');
  assert.equal(pictures(), 1);
  update({ tab: 'jobs' });
  assert.equal(pictures(), 0);
  update({ tab: 'here', place: { kind: 'elsewhere' } });
  assert.equal(pictures(), 0);
});

test('less protection than recommended shows its risk next to the field', async () => {
  const { props, field, text } = openPanel({});
  const risks = ['protection.apiRisk', 'protection.downloadRisk'] as const;
  const usual = { usual: '1' };
  assert.ok(!text().includes(en('settings.loosened')));

  field('between requests').enter('1');
  assert.equal(props.settings?.protection.apiSeconds, 1);
  assert.ok(text().includes(en(risks[0], { usual: '3' })));
  assert.ok(text().includes(en('settings.loosened')));
  assert.ok(!text().includes(en(risks[1], usual)));
  field('between downloads').enter('0.5');
  assert.ok(text().includes(en(risks[1], usual)));

  // Values nobody may choose are not even stored.
  for (const value of ['0', '0.99', '-3', '61', '']) {
    field('between requests').enter(value);
    await redrawn();
    assert.equal(props.settings?.protection.apiSeconds, 1, value);
    assert.equal(field('between requests').get('aria-invalid'), 'true');
    assert.ok(text().includes(en('number.range', { least: '1', most: '60' })));
  }

  field('between requests').enter('3');
  field('between downloads').enter('2');
  await redrawn();
  assert.ok(!text().includes(en('settings.loosened')));
});

test('switching off or raising the daily limit shows its risk', () => {
  const { props, field, text } = openPanel({});
  const risk = en('saving.risk', { usual: '20' });
  assert.ok(!text().includes(risk));
  field(en('saving.gibibytes')).enter('21');
  assert.equal(props.settings?.saving.dailyLimit.gibibytes, 21);
  assert.ok(text().includes(risk));
  field(en('saving.gibibytes')).enter('20');
  assert.ok(!text().includes(risk));
  const toggle = field(en('saving.dailyLimit'));
  Object.assign(toggle, { checked: false });
  toggle.fire('change');
  assert.ok(text().includes(risk));
});

test('resetting asks first, and Escape only answers the question', async () => {
  const { root, calls, button, text } = openPanel({ tab: 'settings' });
  const question = en('settingsFile.resetQuestion');
  const reset = button(en('settingsFile.reset'));
  reset.focus();
  reset.fire('click');
  await redrawn();
  assert.ok(text().includes(question));
  assert.equal(root.ownerDocument.activeElement?.get('role'), 'alertdialog');
  root.ownerDocument.activeElement!.fire('keydown', { key: 'Escape', isComposing: false });
  await redrawn();
  assert.ok(!text().includes(question));
  assert.deepEqual(calls, []);
  assert.equal(root.ownerDocument.activeElement, reset, 'the focus returns');

  reset.fire('click');
  await redrawn();
  button(en('settingsFile.reset')).fire('click');
  assert.deepEqual(calls, ['resetSettings']);
});

test('replaced settings also replace unfinished templates', async () => {
  const { update, field, text, root } = openPanel({});
  root.all((node) => node.get('aria-label') === `${en('naming.images')} · ${en('naming.raw')}`)[0]!.fire('click');
  await redrawn();
  field(en('naming.images')).enter('<unfinished');
  await redrawn();
  assert.ok(text().includes(en('naming.notStored')));
  update({ round: 1 });
  assert.ok(!text().includes(en('naming.notStored')));
});

test('the language changes at once', () => {
  const { update, text } = openPanel({});
  assert.ok(text().includes('Account protection'));
  update({ t: translator('zh-TW') });
  assert.ok(text().includes('帳號保護'));
  assert.ok(!text().includes('Account protection'));
});

test('first post lookup only fills the local start day when explicitly applied', async () => {
  const { button, props, field, text, calls, visible } = openPanel({});
  props.actions.firstPost = async (id) => {
    assert.equal(id, 'miravale');
    return {
      kind: 'found', postId: '101', publishedAt: new Date(2019, 5, 2, 0, 15).getTime(),
      latest: { postId: '205', publishedAt: new Date(2025, 8, 10, 22).getTime() },
    };
  };
  field(en('range.until')).enter('2024-01-01');
  await redrawn();
  button(en('first.lookup')).fire('click');
  await redrawn();
  assert.match(text(), /First post\s+·\s+2019-06-02/);
  const [form] = visible((node) => node.localName === 'form');
  assert.ok(form);
  assert.ok(form.textContent.includes('2024-01-01'));
  assert.ok(!form.all((node) => node.get('type') === 'submit')[0]!.textContent.includes('2019'));
  button(en('first.apply')).fire('click');
  await redrawn();
  const submit = form.all((node) => node.get('type') === 'submit')[0]!;
  assert.match(submit.textContent, /2019-06-02.*2024-01-01/);
  assert.deepEqual(calls, []);
  assert.equal(props.settings?.filter.published.from, '');
});

test('a post can start its own creator batch with dates for this job alone', async () => {
  const { props, visible, field, button, update } = openPanel({});
  const targets: JobTarget[] = [];
  props.actions.save = (target) => void targets.push(target);
  const creator = { kind: 'creator', creatorId: 'miravale' };
  const submit = () => visible((node) => node.localName === 'form')[0]!.fire('submit');
  button(en('post.save')).fire('click');
  field(en('range.from')).enter('2026-01-31');
  await redrawn();
  field(en('range.until')).enter('2026-01-30');
  await redrawn();
  const [start] = visible((node) => node.get('type') === 'submit');
  assert.ok(start!.get('disabled') !== null);
  const [warning] = visible((node) => node.get('role') === 'alert');
  assert.equal(warning?.textContent, en('range.invalid'));
  assert.ok(warning.get('id'));
  const dates = [field(en('range.from')), field(en('range.until'))];
  for (const date of dates) {
    assert.equal(date.get('aria-invalid'), 'true');
    assert.equal(date.get('aria-describedby'), warning.get('id'));
  }
  submit();
  assert.deepEqual(targets, [{ scope: props.place }]);

  field(en('range.until')).enter('2026-01-31');
  const all = field(en('creator.allContents'));
  Object.assign(all, { checked: true });
  all.fire('change');
  await redrawn();
  assert.equal(start!.get('disabled'), null);
  for (const date of dates) {
    assert.equal(date.get('aria-invalid'), null);
    assert.equal(date.get('aria-describedby'), null);
  }
  submit();
  const published = { on: true, from: '2026-01-31', until: '2026-01-31' };
  assert.deepEqual(targets[1], { scope: creator, creator: { published, allContents: true } });
  assert.equal(props.settings, DEFAULT_SETTINGS);

  update({ creatorRun: 1 });
  submit();
  assert.deepEqual(targets[2], {
    scope: creator,
    creator: { published: DEFAULT_SETTINGS.filter.published, allContents: false },
  });
});

test('a tag offers a creator batch, with a one-time way to clear saved dates', async () => {
  const published = { on: true, from: '2025-10-31', until: '' };
  const settings = { ...DEFAULT_SETTINGS, filter: { ...DEFAULT_SETTINGS.filter, published } };
  const place = { kind: 'tag', tag: 'green', creatorId: 'meadow' } as const;
  const { props, update, visible, button, field } = openPanel({ settings, place });
  const targets: JobTarget[] = [];
  props.actions.save = (target) => void targets.push(target);
  const form = () => visible((node) => node.localName === 'form')[0]!;
  assert.match(form().textContent, /2025-10-31/);
  button(en('range.all')).fire('click');
  await redrawn();
  form().fire('submit');
  assert.deepEqual(targets[0], {
    scope: { kind: 'creator', creatorId: 'meadow' },
    creator: { published: DEFAULT_SETTINGS.filter.published, allContents: false },
  });
  button(en('posts.save')).fire('click');
  assert.deepEqual(targets[1], { scope: place });
  assert.deepEqual(props.settings?.filter.published, published);
  button(en('range.recent')).fire('click');
  await redrawn();
  form().fire('submit');
  const dates = targets[2]!.creator!.published;
  assert.equal(Date.parse(dates.until) - Date.parse(dates.from), 29 * 86_400_000);
  update({ place: { kind: 'creator', creatorId: 'river' } });
  assert.match(form().textContent, /2025-10-31/);
  const from = field(en('range.from'));
  Object.assign(from, { validity: { badInput: true } });
  from.enter('');
  await redrawn();
  assert.match(form().textContent, /2025-10-31/, 'a partially typed date is not a cleared date');
});

test('creator jobs show the selected dates and explain when no posts matched', () => {
  const job = busyJob({
    scope: { kind: 'creator', creatorId: 'meadow' },
    published: { on: true, from: '', until: '2025-01-03' },
    collect: 'collected',
    ready: 0, pause: null, counts: NO_COUNTS, files: [],
    progress: { read: 0, found: 0, lists: 0 },
    filteredOut: 0,
    notes: [],
    noteCount: 0,
  });
  const { visible } = openPanel({ tab: 'jobs', overview: makeOverview({ jobs: [job] }) }, 'zh-TW');
  const [card] = visible((node) => node.localName === 'article');
  assert.match(card!.textContent, /截至 2025-01-03/);
  assert.match(card!.textContent, /沒有符合日期/);
});

test('a chosen batch counts its output ZIP separately, even when found and filtered counts coincide', () => {
  const job = busyJob({
    scope: { kind: 'creator', creatorId: 'mira' },
    collect: 'collected', ready: 0, packing: true, pause: null,
    progress: { read: 2, found: 2, lists: 0 }, filteredOut: 2, notChosen: 21,
    savedArchives: 1, counts: { ...NO_COUNTS, done: 3 },
    notes: [], files: [], noteCount: 0,
  });
  const { text } = openPanel({ tab: 'jobs', overview: makeOverview({ jobs: [job] }) });
  assert.ok(text().includes(en('files.zipSaved', { files: '2', zips: '1' })));
  assert.ok(text().includes(en('before.leftOut', { count: '21' })));
  assert.ok(!text().includes(en('creator.noMatches')));
});

test('picking before reading is opt-in and preserves manual confirmation', () => {
  const { props, visible, update } = openPanel({});
  const targets: JobTarget[] = [];
  props.actions.save = (target) => void targets.push(target);
  const submit = (value: string) => visible((node) => node.localName === 'form')[0]!
    .fire('submit', { submitter: { getAttribute: () => value } });
  submit('pick');
  submit('');
  assert.equal(targets[0]?.creator?.pickFirst, true);
  assert.equal(targets[0]?.creator?.reviewFirst, undefined);
  assert.equal(targets[1]?.creator?.pickFirst, undefined);
  update({ settings: { ...props.settings!, autoStart: false } });
  submit('pick');
  assert.equal(targets[2]?.creator?.pickFirst, true);
  assert.equal(targets[2]?.creator?.reviewFirst, true);
});

test('a large job uses all counts, pauses globally and retries only its own failures', () => {
  const counts = { ...NO_COUNTS, done: 550, failed: 2, waiting: 447, moving: 1 };
  const job = busyJob({
    id: 42,
    collect: 'collected',
    pause: null,
    ready: 0,
    packing: false,
    counts,
    files: busyJob().files.filter((file) => counts[file.state] > 0),
  });
  const overview = makeOverview({ jobs: [job] });
  const { visible, props, calls, button, update } = openPanel({ tab: 'jobs', overview });
  const card = () => visible((node) => node.localName === 'article')[0]!.textContent;
  assert.ok(card().includes(en('phase.saving')));
  assert.match(card(), /\b55\s*%/);
  assert.ok(card().includes(en('files.processed', { settled: '552', total: '1000' })));
  assert.ok(card().includes(en('files.remaining', { count: '448' })));
  assert.ok(card().includes(en('files.failed', { count: '2' })));
  button(en('saving.pause')).fire('click');
  update({ overview: { ...overview, hold: 'user' } });
  assert.ok(card().includes(en('phase.paused')));
  button(en('saving.continue')).fire('click');
  props.actions.retry = (id) => void calls.push(`retry-${id}`);
  update({ overview });
  button(en('job.retry')).fire('click');
  assert.deepEqual(calls, ['pauseSaving', 'continueSaving', 'retry-42']);
});

test('same-named files have distinct visible posts and retry buttons in a batch', () => {
  const sample = busyJob().files.find((file) => file.state === 'failed')!;
  const files = ['501', '502'].map((postId, id) => ({ ...sample, postId, id, name: 'body.html' }));
  const job = busyJob({ files, counts: { ...NO_COUNTS, failed: 2 } });
  const { visible, props } = openPanel({ tab: 'jobs', overview: makeOverview({ jobs: [job] }) });
  const retries: (number | null)[] = [];
  props.actions.saveAgain = (_, id) => void retries.push(id);
  const rows = visible((node) => node.localName === 'li' && node.get('data-state') === 'failed');
  assert.equal(rows.length, 2);
  rows.forEach((row, i) => {
    const post = `Post #${501 + i}`;
    assert.ok(row.parentNode?.parentNode?.textContent.includes(post));
    const [retry] = row.all((node) => node.localName === 'button');
    assert.ok(retry);
    assert.ok(retry.get('aria-label')?.includes(`${post} · body.html`));
    retry.fire('click');
  });
  assert.deepEqual(retries, [0, 1]);
});

test('individual percentages require a known file size and never exceed 100%', () => {
  const moving = busyJob().files.find((file) => file.state === 'moving')!;
  for (const [total, percent] of [
    [12, '41%'],
    [3, '100%'],
    [0, ''],
    [null, ''],
  ] as const) {
    const job = busyJob({ files: [{ ...moving, total }], counts: { ...NO_COUNTS, moving: 1 } });
    const { visible } = openPanel({ tab: 'jobs', overview: makeOverview({ jobs: [job] }) });
    const row = visible(
      (node) => node.localName === 'li' && node.get('data-state') === 'moving',
    )[0]!;
    assert.equal(row.textContent.match(/\d+\s*%/)?.[0].replace(' ', '') ?? '', percent);
    assert.doesNotMatch(row.textContent, /Infinity|NaN/);
  }
});

test('a canceled archive can be saved again without expanding the packed items', () => {
  const sample = busyJob().files.find((file) => file.state === 'packed')!;
  const files = Array.from({ length: 10 }, (_, id) => ({ ...sample, id }));
  files.push({ ...sample, id: 10, name: 'batch.zip', postId: '', kind: 'archive', state: 'canceled' });
  const job = busyJob({
    files, collect: 'collected', pause: null, ready: 0,
    counts: { ...NO_COUNTS, packed: 10, canceled: 1 },
  });
  const { props, button } = openPanel({ tab: 'jobs', overview: makeOverview({ jobs: [job] }) });
  const retries: (number | null)[] = [];
  props.actions.saveAgain = (_, id) => void retries.push(id);
  button(en('file.again')).fire('click');
  assert.deepEqual(retries, [10]);
});

test('the file preview prioritizes transfers and failures, filters and expands', async () => {
  const examples = busyJob().files;
  const states = ['done', 'waiting', 'done', 'failed', 'moving', 'failed'] as const;
  const files = states.map((state, id) => ({
    ...examples.find((file) => file.state === state)!,
    id,
    name: `item-${id}.png`,
  }));
  const job = busyJob({
    collect: 'collected',
    pause: null,
    ready: 0,
    packing: false,
    counts: { ...NO_COUNTS, done: 2, waiting: 1, moving: 1, failed: 2 },
    files,
  });
  const { visible, button } = openPanel({ tab: 'jobs', overview: makeOverview({ jobs: [job] }) });
  const shown = () =>
    visible((node) => node.localName === 'p' && /^item-\d+\.png$/.test(node.textContent))
      .map((node) => node.textContent)
      .sort();
  const preview = ['item-3.png', 'item-4.png', 'item-5.png'];
  const failures = () => button(en('files.failedOnly'));
  assert.deepEqual(shown(), preview);
  assert.equal(failures().get('aria-pressed'), 'false');
  failures().fire('click');
  await redrawn();
  assert.equal(failures().get('aria-pressed'), 'true');
  assert.deepEqual(shown(), ['item-3.png', 'item-5.png']);
  failures().fire('click');
  await redrawn();
  assert.deepEqual(shown(), preview);
  button(en('files.expand')).fire('click');
  await redrawn();
  assert.deepEqual(
    shown(),
    files.map((file) => file.name),
  );
  button(en('files.collapse')).fire('click');
  await redrawn();
  assert.deepEqual(shown(), preview);
});

test('removing a resumable job or unsaved results requires confirmation', async () => {
  for (const collect of ['paused', 'interrupted', 'collected'] as const) {
    const job = busyJob({
      collect,
      pause: collect === 'paused' ? { code: 'login', detail: '' } : null,
      ready: collect === 'collected' ? 5 : 0,
      counts: NO_COUNTS,
      files: [],
    });
    const { visible, button, calls } = openPanel({
      tab: 'jobs',
      overview: makeOverview({ jobs: [job] }),
    });
    button(en('job.dismiss')).fire('click');
    await redrawn();
    const [question] = visible((node) => node.get('role') === 'alertdialog');
    assert.ok(question?.textContent.includes(en('job.dismissQuestion')), collect);
    assert.deepEqual(calls, []);
    button(en('job.dismiss')).fire('click');
    assert.deepEqual(calls, ['dismiss']);
  }
});

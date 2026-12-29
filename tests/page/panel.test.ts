import assert from 'node:assert/strict';
import { test } from 'node:test';
import { translator } from '../../src/locales/index.ts';
import type { FileView, JobTarget, JobView, NoteCode } from '../../src/shared/jobs.ts';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/settings.ts';
import {
  CONTROLS,
  makeOverview,
  NO_COUNTS,
  openPanel,
  redrawn,
} from '../support/panel.ts';
import type { TinyNode } from '../support/tiny-dom.ts';

const en = translator('en');
const PLATFORMS = ['chrome', 'firefox', 'firefox-android'] as const;

/** A job in which everything happens at once. */
function busyJob(change: Partial<JobView> = {}): JobView {
  const states = Object.keys(NO_COUNTS) as (keyof typeof NO_COUNTS)[];
  const files = states.map(
    (state, id): FileView => ({
      id,
      name: `${id}.png`,
      kind: 'image',
      state,
      received: 5,
      total: 10,
      retryAt: Date.now() + 60_000,
      trouble: state === 'failed' || state === 'retrying' ? { code: 'server', detail: '' } : null,
    }),
  );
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

  await redrawn();
  field(en('naming.images')).enter('<unfinished');
  await redrawn();
  tabs[0]!.fire('keydown', { key: 'ArrowRight' });
  assert.equal(props.tab, 'jobs');
  assert.deepEqual(shown(), ['part-jobs']);
  assert.equal(root.ownerDocument.activeElement, tabs[1]);
  tabs[1]!.fire('keydown', { key: 'End' });
  assert.deepEqual(shown(), ['part-settings']);
  tabs[2]!.fire('keydown', { key: 'ArrowRight' });
  assert.deepEqual(shown(), ['part-here']);
  tabs[0]!.fire('keydown', { key: 'x' });
  assert.equal(props.tab, 'here');
  assert.deepEqual(tabs.map((tab) => tab.get('tabindex')), ['0', '-1', '-1']);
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
  const risk = en('saving.risk', { usual: '10' });
  assert.ok(!text().includes(risk));
  field(en('saving.gibibytes')).enter('11');
  assert.equal(props.settings?.saving.dailyLimit.gibibytes, 11);
  assert.ok(text().includes(risk));
  field(en('saving.gibibytes')).enter('10');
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
  const { update, field, text } = openPanel({});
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
  assert.ok(visible((node) => node.get('role') === 'alert').length > 0);
  submit();
  assert.deepEqual(targets, [{ scope: props.place }]);

  field(en('range.until')).enter('2026-01-31');
  const all = field(en('creator.allContents'));
  Object.assign(all, { checked: true });
  all.fire('change');
  await redrawn();
  assert.equal(start!.get('disabled'), null);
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

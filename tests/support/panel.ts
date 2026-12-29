import { join } from 'node:path';
import { build } from 'esbuild';
import type { render } from 'preact';
import { translator, type Language } from '../../src/locales/index.ts';
import type { App, AppProps, Actions } from '../../src/page/ui/app.tsx';
import type { JobView, Overview } from '../../src/shared/jobs.ts';
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts';
import { TinyDocument, type TinyNode } from './tiny-dom.ts';

/** Node cannot read JSX, so the panel is bundled the way the build does it. */
async function loadPanel() {
  const contents = `
    import { h, render } from 'preact';
    import { App } from './app.tsx';
    export const draw = (props, root) => render(h(App, props), root);
  `;
  const { outputFiles } = await build({
    stdin: { contents, resolveDir: join(import.meta.dirname, '../../src/page/ui') },
    bundle: true,
    write: false,
    format: 'esm',
    jsx: 'automatic',
    jsxImportSource: 'preact',
    loader: { '.webp': 'dataurl' },
    define: { BUILD_TARGET: '"chrome"' },
  });
  const code = Buffer.from(outputFiles[0]!.contents).toString('base64');
  return (await import(`data:text/javascript;base64,${code}`)) as {
    draw: (props: Parameters<typeof App>[0], root: Parameters<typeof render>[1]) => void;
  };
}

const panel = await loadPanel();

export const NO_COUNTS: JobView['counts'] = {
  skipped: 0,
  packed: 0,
  waiting: 0,
  starting: 0,
  moving: 0,
  retrying: 0,
  done: 0,
  handed: 0,
  failed: 0,
  canceled: 0,
};

export function makeOverview(change: Partial<Overview> = {}): Overview {
  return {
    platform: 'chrome',
    jobs: [],
    apiPausedUntil: null,
    downloadsPausedUntil: null,
    hold: null,
    usedToday: 0,
    dailyLimit: null,
    historySize: 3,
    ...change,
  };
}

/** The panel with working tabs and settings. Everything else is written down. */
export function openPanel(change: Partial<AppProps> = {}, language: Language = 'en') {
  const { root } = new TinyDocument();
  const calls: string[] = [];
  const note = (name: string) => () => void calls.push(name);
  const update = (part: Partial<AppProps>) => {
    Object.assign(props, part);
    panel.draw({ ...props }, root as unknown as HTMLElement);
  };
  const names = [
    'pickCard',
    'pickCards',
    'editCreator',
    'save',
    'answer',
    'resume',
    'pauseReading',
    'stopReading',
    'start',
    'stop',
    'retry',
    'exportFailures',
    'dismiss',
    'openSavingTab',
    'pauseSaving',
    'continueSaving',
    'saveAgain',
    'exportHistory',
    'importHistory',
    'clearHistory',
    'exportSettings',
    'importSettings',
    'resetSettings',
  ] as const;
  const recorded = Object.fromEntries(names.map((name) => [name, note(name)])) as Record<
    (typeof names)[number],
    ReturnType<typeof note>
  >;
  const actions: Actions = {
    ...recorded,
    toggle() {
      calls.push('toggle');
      update({ open: !props.open });
    },
    show: (tab) => update({ tab }),
    cachedDates: () => null,
    firstPost: async () => ({ kind: 'empty' }),
    readyPosts: async () => [],
    postQueue: async () => ({ posts: [], page: 0, total: 0 }),
    filePage: async () => ({ files: [], total: 0, page: 0 }),
    postOptions: async () => [],
    choosePosts: async () => { calls.push('choosePosts'); },
    changeSettings: (settings) => update({ settings }),
  };

  const props: AppProps = {
    place: { kind: 'post', creatorId: 'miravale', postId: '501' },
    open: true,
    tab: 'here',
    overview: makeOverview(),
    settings: DEFAULT_SETTINGS,
    abilities: { notifications: true, shortcuts: { panel: 'Alt+Shift+K', post: '' } },
    known: null,
    round: 0,
    creatorRun: 0,
    results: { settings: '', history: '' },
    problem: '',
    question: null,
    starting: false,
    t: translator(language),
    actions,
    ...change,
  };
  update({});

  const visible = (wanted: (node: TinyNode) => boolean) =>
    root.all((node) => wanted(node) && !node.hiddenFromUser());
  /** The control inside the label with this text. */
  const field = (label: string): TinyNode => {
    const [found] = root.all(
      (node) => node.localName === 'label' && node.textContent.includes(label),
    );
    const [control] = found?.all((node) => CONTROLS.includes(node.localName)) ?? [];
    if (!control) throw new Error(`no field: ${label}`);
    return control;
  };
  const button = (text: string): TinyNode => {
    const found = root.all(
      (node) => node.localName === 'button' && node.textContent.trim() === text,
    );
    // Questions repeat the text of the button that opened them.
    if (found.length === 0) throw new Error(`no button: ${text}`);
    return found.at(-1)!;
  };
  return { root, props, calls, update, visible, field, button, text: () => root.textContent };
}

export const CONTROLS = ['input', 'select', 'textarea'];

/** Lets Preact draw what follows from a changed state. */
export const redrawn = () => new Promise((resolve) => setTimeout(resolve, 60));

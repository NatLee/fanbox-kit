import { render } from 'preact';
import { useState } from 'preact/hooks';
import type { Overview } from '../shared/jobs.ts';
import { describeError, type Abilities, type AskParty } from '../shared/messages.ts';
import { ask } from '../shared/post-office.ts';
import { editSettings } from './settings-editor.ts';
import { Artist } from './ui/art.tsx';
import { Brand, Icon, type SymbolName } from './ui/icon.tsx';
import { settingsGroups, type GroupProps } from './ui/settings-section.tsx';
import { StatusSection } from './ui/status-section.tsx';
import controls from './ui/island.css';
import naming from './ui/naming.css';
import tree from './ui/name-preview.css';
import layout from './ui/options.css';

/** A local extension page. It never adopts jobs or makes Fanbox requests. */
export function startOptions(): void {
  const style = document.createElement('style');
  style.textContent = controls + layout + naming + tree;
  document.head.append(style);
  const askWorker: AskParty<'worker'> = (topic, data) => ask('worker', topic, data);
  let overview: Overview | null = null;
  let abilities: Abilities | null = null;
  let problem = '';

  const showError = (error: unknown) => {
    problem = describeError(error);
  };
  const draw = () => {
    const { t, settings, round, results } = editor.snapshot();
    const { actions } = editor;
    document.documentElement.lang = document.body.lang;
    document.title = `${t('panel.title')} · ${t('settings.title')}`;
    render(
      <main>
        <header>
          <Brand />
          <h1>{t('panel.title')} <span>{t('settings.title')}</span></h1>
          <p class="note"><Icon name="check" size={16} />{t('settings.autoSave')}</p>
        </header>
        {problem && <p class="problem" role="alert">{problem}</p>}
        {settings && overview ? (
          <Options
            {...{ settings, overview, round, results, abilities, actions, t }}
            onChange={actions.changeSettings}
            known={null}
          />
        ) : !problem && <p role="status">{t('settings.loading')}</p>}
      </main>,
      document.body,
    );
  };

  const refresh = async () => {
    try {
      overview = await askWorker('jobs.view', null);
      abilities = await askWorker('abilities.read', null);
    } catch (error) {
      showError(error);
    }
    draw();
  };
  const act = async (work: () => Promise<unknown>) => {
    problem = '';
    try {
      await work();
    } catch (error) {
      showError(error);
    }
    await refresh();
  };
  const editor = editSettings(document.body, askWorker, draw, act, showError);
  draw();
  void refresh();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refresh();
  });
}

function Options(props: GroupProps) {
  const { t } = props;
  const [selected, select] = useState<SymbolName>('creator');
  const groups = settingsGroups(props);
  const all = groups.flatMap(({ sections }) => sections);
  const current = all.find(({ icon }) => icon === selected) ?? all[0]!;
  return (
    <div class="workspace">
      <aside>
        <nav aria-label={t('settings.title')}>
          {groups.map(({ label, sections }, index) => (
            <div key={index}>
              <h2>{label}</h2>
              {sections.map(({ icon, label }) => (
                <button
                  type="button"
                  key={icon}
                  aria-current={icon === current.icon ? 'page' : undefined}
                  onClick={() => select(icon)}
                >
                  <Icon name={icon} />
                  {label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <label class="field compact-nav">
          <span>{t('settings.title')}</span>
          <select
            value={current.icon}
            onChange={(event) => {
              const match = all.find(({ icon }) => icon === event.currentTarget.value);
              if (match) select(match.icon);
            }}
          >
            {groups.map(({ label, sections }) => (
              <optgroup key={label} label={label}>
                {sections.map(({ icon, label }) => <option key={icon} value={icon}>{label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
      </aside>
      <div class="preferences">
        <section class="sheet" aria-labelledby="current-section">
          <div class="batch-banner">
            <div>
              {current.summary && <span>{current.summary}</span>}
              <h2 id="current-section">{current.label}</h2>
            </div>
            <Artist />
          </div>
          {all.map(({ icon, fields }) => (
            <div key={icon} hidden={icon !== current.icon}>{fields}</div>
          ))}
        </section>
        <StatusSection t={t} />
      </div>
    </div>
  );
}

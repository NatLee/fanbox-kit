import { useState } from 'preact/hooks';
import type { Post } from '../../core/fanbox/post.ts';
import { scopesAt, type Place, type Scope } from '../../core/route/place.ts';
import type { Translate } from '../../locales/index.ts';
import { extensionAlive } from '../../shared/browser.ts';
import { openFiles, type OpenMode, type Overview } from '../../shared/jobs.ts';
import { describeError, type Abilities } from '../../shared/messages.ts';
import { ask } from '../../shared/post-office.ts';
import type { Settings } from '../../shared/settings.ts';
import { Question } from './fields.tsx';
import { JobCard } from './job-card.tsx';
import { SettingsSection, type GroupProps } from './settings-section.tsx';
import { Part, Tabs, type Tab } from './tabs.tsx';
import { byteText, placeLabel, scopeLabel, selectionText, summarize } from './wording.ts';

/** Something to confirm before a job begins. */
export interface OpenQuestion {
  /** following: many requests. unfinished: there are results not saved yet. */
  kind: 'following' | 'unfinished';
  scope: Scope;
}

export interface Actions {
  toggle(): void;
  show(tab: Tab): void;
  save(scope: Scope): void;
  /** Answers the open question. Null means no. */
  answer(mode: OpenMode | null): void;
  resume(jobId: number): void;
  stopReading(jobId: number): void;
  start(jobId: number): void;
  stop(jobId: number): void;
  retry(jobId: number): void;
  dismiss(jobId: number): void;
  openSavingTab(): void;
  pauseSaving(): void;
  continueSaving(): void;
  /** Null: all files of the job that were skipped. */
  saveAgain(jobId: number, taskId: number | null): void;
  exportHistory(): void;
  importHistory(file: File): void;
  clearHistory(): void;
  changeSettings(settings: Settings): void;
  exportSettings(): void;
  importSettings(file: File): void;
  resetSettings(): void;
}

export interface AppProps {
  place: Place;
  open: boolean;
  tab: Tab;
  overview: Overview | null;
  /** Null until they were loaded. */
  settings: Settings | null;
  abilities: Abilities | null;
  known: Post | null;
  round: number;
  results: GroupProps['results'];
  problem: string;
  question: OpenQuestion | null;
  starting: boolean;
  t: Translate;
  actions: Actions;
}

export function App(props: AppProps) {
  const { place, open, overview, starting, problem, t, actions } = props;
  const progress =
    (starting && !overview?.jobs.length ? t('summary.collecting') : null) ??
    summarize(overview, Date.now(), t);
  if (open) return <Drawer {...props} progress={progress} />;

  const label = (problem && t('summary.attention')) || progress || placeLabel(place, t);
  return (
    <button
      type="button"
      class="capsule"
      aria-expanded={false}
      aria-label={`${t('panel.open')} – ${label}`}
      onClick={actions.toggle}
    >
      <TrayIcon />
      <span>{label}</span>
    </button>
  );
}

function Drawer(props: AppProps & { progress: string | null }) {
  const { tab, overview, settings, problem, progress, t, actions } = props;
  const jobs = overview?.jobs ?? [];
  const names = {
    here: t('panel.here'),
    jobs: jobs.length > 0 ? `${t('panel.jobs')} (${jobs.length})` : t('panel.jobs'),
    settings: t('settings.title'),
  };
  return (
    <div
      class="drawer"
      role="dialog"
      aria-label={t('panel.title')}
      tabIndex={-1}
      onKeyDown={(event) => {
        // While composing, Escape belongs to the input method.
        if (event.key === 'Escape' && !event.isComposing) actions.toggle();
      }}
    >
      <header>
        <div>
          <h1>{t('panel.title')}</h1>
          {progress && <p class="note">{progress}</p>}
        </div>
        <button type="button" onClick={actions.toggle}>
          {t('panel.close')}
        </button>
      </header>
      <Tabs label={t('panel.sections')} current={tab} names={names} onChoose={actions.show} />
      {problem && (
        <p class="problem" role="alert">
          {problem}
        </p>
      )}
      <Part tab="here" current={tab}>
        <HereSection {...props} />
      </Part>
      <Part tab="jobs" current={tab}>
        <section>
          {overview && <SavingState overview={overview} t={t} actions={actions} />}
          {jobs.length === 0 && <p>{t('panel.noJobs')}</p>}
          {overview &&
            jobs.map((job) => <JobCard key={job.id} {...{ job, overview, t, actions }} />)}
        </section>
      </Part>
      <Part tab="settings" current={tab}>
        {settings && overview && (
          <SettingsSection
            {...{ settings, overview, t, actions }}
            abilities={props.abilities}
            known={props.known}
            round={props.round}
            results={props.results}
            onChange={actions.changeSettings}
          />
        )}
        <StatusSection t={t} />
      </Part>
    </div>
  );
}

function HereSection(props: AppProps) {
  const { place, overview, settings, question, starting, t, actions } = props;
  const scopes = scopesAt(place);
  const selection = settings && scopes.length > 0 ? selectionText(settings, t) : '';
  return (
    <section>
      {scopes.length === 0 && <p>{t('panel.nothingHere')}</p>}
      <ul>
        {scopes.map((scope) => (
          <ScopeRow key={scope.kind} {...{ scope, starting, t, actions }} />
        ))}
      </ul>
      {question && <StartQuestion question={question} t={t} actions={actions} />}
      {selection && <p class="note">{selection}</p>}
      {overview?.platform === 'firefox-android' && <AndroidLimits t={t} />}
    </section>
  );
}

function AndroidLimits({ t }: { t: Translate }) {
  const limits = ['limits', 'folders', 'unconfirmed', 'sameName', 'noShortcuts'] as const;
  return (
    <details>
      <summary>{t('android.title')}</summary>
      <ul>
        {limits.map((limit) => (
          <li key={limit}>{t(`android.${limit}`)}</li>
        ))}
      </ul>
    </details>
  );
}

/** What concerns the files of all jobs together. */
function SavingState(props: { overview: Overview; t: Translate; actions: Actions }) {
  const { overview, t, actions } = props;
  const { hold, usedToday, dailyLimit } = overview;
  const saving = overview.jobs.some((job) => openFiles(job) > 0);
  // Only transfers of the browser itself can be interrupted and continued.
  const finishes =
    hold === 'quota' ||
    overview.platform === 'firefox-android' ||
    overview.jobs.some((job) => job.packing && openFiles(job) > 0);
  const used = byteText(usedToday);
  return (
    <div class="saving-state">
      <p class="note">
        {dailyLimit === null
          ? t('quota.unlimited', { used })
          : t('quota.used', { used, limit: byteText(dailyLimit) })}
      </p>
      {saving && hold && (
        <p class="warning" role="status">
          {t(`hold.${hold}`)}
        </p>
      )}
      {saving && hold && finishes && <p class="note">{t('hold.finishing')}</p>}
      {saving && (
        <div class="buttons">
          {hold ? (
            <button type="button" class="primary" onClick={actions.continueSaving}>
              {t('saving.continue')}
            </button>
          ) : (
            <button type="button" onClick={actions.pauseSaving}>
              {t('saving.pause')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ScopeRow(props: { scope: Scope; starting: boolean; t: Translate; actions: Actions }) {
  const { scope, starting, t, actions } = props;
  const label = t(scope.kind === 'post' ? 'post.save' : 'posts.save');
  return (
    <li>
      <p>{scopeLabel(scope, t)}</p>
      <button
        type="button"
        class="primary"
        aria-label={`${label}: ${scopeLabel(scope, t)}`}
        disabled={starting}
        onClick={() => actions.save(scope)}
      >
        {label}
      </button>
    </li>
  );
}

function StartQuestion(props: { question: OpenQuestion; t: Translate; actions: Actions }) {
  const { question, t, actions } = props;
  return (
    <Question text={t(`question.${question.kind}`)} onCancel={() => actions.answer(null)}>
      {question.kind === 'following' ? (
        <button type="button" class="primary" onClick={() => actions.answer('ask')}>
          {t('question.go')}
        </button>
      ) : (
        <>
          <button type="button" class="primary" onClick={() => actions.answer('join')}>
            {t('question.join')}
          </button>
          <button type="button" onClick={() => actions.answer('replace')}>
            {t('question.replace')}
          </button>
        </>
      )}
      <button type="button" onClick={() => actions.answer(null)}>
        {t('question.cancel')}
      </button>
    </Question>
  );
}

function StatusSection({ t }: { t: Translate }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');

  const check = async () => {
    setBusy(true);
    setResult(t('status.checking'));
    setResult(await checkStatus(t));
    setBusy(false);
  };

  return (
    <section>
      <h2>{t('status.title')}</h2>
      <button type="button" disabled={busy} onClick={() => void check()}>
        {t('status.check')}
      </button>
      <p class="note" role="status">
        {result}
      </p>
    </section>
  );
}

async function checkStatus(t: Translate): Promise<string> {
  if (!extensionAlive()) return t('status.stale');
  try {
    const { version, platform, workshopReady } = await ask('worker', 'status.check', null);
    return workshopReady ? t('status.good', { version, platform }) : t('status.workshopBad');
  } catch (error) {
    return t('status.failed', { reason: describeError(error) });
  }
}

function TrayIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M9 2v8M5.5 7 9 10.5 12.5 7M2.5 11v4h13v-4"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

import { useState } from 'preact/hooks';
import type { Post } from '../../core/fanbox/post.ts';
import { scopesAt, type Place, type Scope } from '../../core/route/place.ts';
import type { Translate } from '../../locales/index.ts';
import { extensionAlive } from '../../shared/browser.ts';
import { openFiles, type OpenMode, type Overview } from '../../shared/jobs.ts';
import { describeError } from '../../shared/messages.ts';
import { ask } from '../../shared/post-office.ts';
import { usesZip, type Settings } from '../../shared/settings.ts';
import { JobCard } from './job-card.tsx';
import { SettingsSection } from './settings-section.tsx';
import { byteText, placeLabel, scopeLabel, selectionText, summarize } from './wording.ts';

/** Something to confirm before a job begins. */
export interface Question {
  /** following: many requests. unfinished: there are results not saved yet. */
  kind: 'following' | 'unfinished';
  scope: Scope;
}

export interface Actions {
  toggle(): void;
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
}

interface AppProps {
  place: Place;
  open: boolean;
  overview: Overview | null;
  /** Null until they were loaded. */
  settings: Settings | null;
  known: Post | null;
  historyResult: string;
  problem: string;
  question: Question | null;
  starting: boolean;
  t: Translate;
  actions: Actions;
}

export function App(props: AppProps) {
  const { place, open, overview, starting, problem, t, actions } = props;
  const summary = starting && !overview?.jobs.length ? t('summary.collecting') : null;
  const label =
    summary ??
    (problem && !open ? t('summary.attention') : null) ??
    summarize(overview, Date.now(), t) ??
    placeLabel(place, t);
  return (
    <div
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') actions.toggle();
      }}
    >
      {open && <Drawer {...props} />}
      <button
        type="button"
        class="capsule"
        aria-expanded={open}
        aria-label={`${t(open ? 'panel.close' : 'panel.open')} – ${label}`}
        onClick={actions.toggle}
      >
        <TrayIcon />
        <span>{label}</span>
      </button>
    </div>
  );
}

function Drawer(props: AppProps) {
  const { place, overview, settings, known, problem, question, starting, t, actions } = props;
  const scopes = scopesAt(place);
  const selection = settings && scopes.length > 0 ? selectionText(settings, t) : '';
  const android = overview?.platform === 'firefox-android';
  const jobs = overview?.jobs ?? [];
  return (
    <div class="drawer" role="dialog" aria-label={t('panel.title')}>
      <header>
        <h1>{t('panel.title')}</h1>
        <button type="button" onClick={actions.toggle}>
          {t('panel.close')}
        </button>
      </header>
      {problem && (
        <p class="problem" role="alert">
          {problem}
        </p>
      )}
      <section>
        <h2>{t('panel.here')}</h2>
        {scopes.length === 0 && <p class="note">{t('panel.nothingHere')}</p>}
        <ul>
          {scopes.map((scope) => (
            <ScopeRow key={scope.kind} {...{ scope, starting, t, actions }} />
          ))}
        </ul>
        {question && <QuestionBox question={question} t={t} actions={actions} />}
        {selection && <p class="note">{selection}</p>}
        {scopes.length > 0 && android && (
          <p class="note">
            {settings && !usesZip(settings, 'firefox-android') && `${t('naming.flat')} `}
            {t('android.limits')}
          </p>
        )}
      </section>
      {jobs.length > 0 && overview && (
        <section>
          <h2>{t('panel.jobs')}</h2>
          <SavingState overview={overview} t={t} actions={actions} />
          {jobs.map((job) => (
            <JobCard key={job.id} {...{ job, overview, t, actions }} />
          ))}
        </section>
      )}
      {settings && overview && (
        <SettingsSection
          settings={settings}
          overview={overview}
          historyResult={props.historyResult}
          actions={actions}
          platform={overview.platform}
          known={known}
          t={t}
          onChange={actions.changeSettings}
        />
      )}
      <StatusSection t={t} />
    </div>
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
  return (
    <li>
      <p>{scopeLabel(scope, t)}</p>
      <button
        type="button"
        class="primary"
        disabled={starting}
        onClick={() => actions.save(scope)}
      >
        {t(scope.kind === 'post' ? 'post.save' : 'posts.save')}
      </button>
    </li>
  );
}

function QuestionBox(props: { question: Question; t: Translate; actions: Actions }) {
  const { question, t, actions } = props;
  const following = question.kind === 'following';
  return (
    <div class="question" role="alertdialog" aria-label={t(`question.${question.kind}`)}>
      <p>{t(`question.${question.kind}`)}</p>
      <div class="buttons">
        {following ? (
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
      </div>
    </div>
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

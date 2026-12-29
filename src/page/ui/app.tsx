import { useState } from 'preact/hooks';
import type { Post } from '../../core/fanbox/post.ts';
import { formatDate } from '../../core/naming/template.ts';
import { scopesAt, type Place, type Scope } from '../../core/route/place.ts';
import { NO_FILTER, validPublishedRange, type Filter } from '../../core/select/filter.ts';
import type { Translate } from '../../locales/index.ts';
import { extensionAlive } from '../../shared/browser.ts';
import { openFiles, type JobTarget, type OpenMode, type Overview } from '../../shared/jobs.ts';
import { describeError, type Abilities } from '../../shared/messages.ts';
import { ask } from '../../shared/post-office.ts';
import type { Settings } from '../../shared/settings.ts';
import { PublicationDates, Question, Toggle } from './fields.tsx';
import { JobCard } from './job-card.tsx';
import { SettingsSection, type GroupProps } from './settings-section.tsx';
import { Part, Tabs, type Tab } from './tabs.tsx';
import {
  byteText,
  placeLabel,
  publicationText,
  scopeLabel,
  selectionText,
  summarize,
} from './wording.ts';

/** Something to confirm before a job begins. */
export interface OpenQuestion {
  /** following: many requests. unfinished: there are results not saved yet. */
  kind: 'following' | 'unfinished';
  target: JobTarget;
}

export interface Actions {
  toggle(): void;
  show(tab: Tab): void;
  save(target: JobTarget): void;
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
  /** A new creator job clears its one-time choices, even when the panel stays open. */
  creatorRun: number;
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
  const busy = starting || question !== null;
  return (
    <section>
      {scopes.length === 0 && <p>{t('panel.nothingHere')}</p>}
      <ul>
        {scopes.map((scope) =>
          scope.kind === 'creator' ? (
            settings && (
              <CreatorRow
                key={`${scope.creatorId}/${props.round}/${props.creatorRun}`}
                {...{ scope, settings, busy, t, actions }}
              />
            )
          ) : (
            <ScopeRow key={scope.kind} {...{ scope, selection, t, actions }} starting={busy} />
          ),
        )}
      </ul>
      {question && <StartQuestion question={question} t={t} actions={actions} />}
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

function ScopeRow(props: {
  scope: Scope;
  selection: string;
  starting: boolean;
  t: Translate;
  actions: Actions;
}) {
  const { scope, selection, starting, t, actions } = props;
  const label = t(scope.kind === 'post' ? 'post.save' : 'posts.save');
  return (
    <li>
      <p>{scopeLabel(scope, t)}</p>
      {selection && <p class="note">{selection}</p>}
      <button
        type="button"
        class="primary"
        aria-label={`${label}: ${scopeLabel(scope, t)}`}
        disabled={starting}
        onClick={() => actions.save({ scope })}
      >
        {label}
      </button>
    </li>
  );
}

/** The saved dates are only a starting point. Edits belong to this creator job. */
function CreatorRow(props: {
  scope: Extract<Scope, { kind: 'creator' }>;
  settings: Settings;
  busy: boolean;
  t: Translate;
  actions: Actions;
}) {
  const { scope, settings, busy, t, actions } = props;
  const [draft, setDraft] = useState<Filter['published'] | null>(null);
  const [reset, setReset] = useState(0);
  const [allContents, setAllContents] = useState(false);
  const { filter } = settings;
  const published = draft ?? (filter.published.on ? filter.published : NO_FILTER.published);
  const selection = selectionText(
    { ...settings, filter: { ...filter, published: NO_FILTER.published } },
    t,
  );
  const choose = ({ from, until }: Pick<Filter['published'], 'from' | 'until'>) =>
    setDraft({ on: Boolean(from || until), from, until });
  const recent = () => {
    const day = new Date();
    const until = formatDate(day, 'YYYY-MM-DD');
    day.setDate(day.getDate() - 29);
    choose({ from: formatDate(day, 'YYYY-MM-DD'), until });
  };
  const valid = validPublishedRange(published);
  return (
    <li>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (valid && !busy) actions.save({ scope, creator: { published, allContents } });
        }}
      >
        <fieldset class="creator" disabled={busy}>
          <legend>{scopeLabel(scope, t)}</legend>
          <div class="buttons">
            <button
              type="button"
              onClick={() => {
                // Discard any half-entered native date that has no value yet.
                setReset(reset + 1);
                setDraft(NO_FILTER.published);
              }}
            >
              {t('range.all')}
            </button>
            <button type="button" onClick={recent}>
              {t('range.recent')}
            </button>
          </div>
          <PublicationDates key={reset} value={published} onChange={choose} t={t} />
          <p class="note">{t('range.help')}</p>
          <Toggle label={t('creator.allContents')} checked={allContents} onChange={setAllContents} />
          <p class="note">
            {allContents ? t('creator.allHelp') : selection || t('creator.settings')}
          </p>
          <button type="submit" class="primary" disabled={busy || !valid}>
            {t('creator.save', { dates: publicationText(published, t) })}
          </button>
        </fieldset>
      </form>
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

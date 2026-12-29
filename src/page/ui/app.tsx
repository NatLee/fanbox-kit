import { useEffect, useRef, useState } from 'preact/hooks';
import type { Post } from '../../core/fanbox/post.ts';
import { formatDate } from '../../core/naming/template.ts';
import { scopesAt, type Place, type Scope } from '../../core/route/place.ts';
import { NO_FILTER, validPublishedRange, type Filter } from '../../core/select/filter.ts';
import type { Translate } from '../../locales/index.ts';
import { openFiles, type FilePage, type JobTarget, type OpenMode, type Overview, type PostOption } from '../../shared/jobs.ts';
import type { Abilities, ReadyPost } from '../../shared/messages.ts';
import { usesZip, type Settings } from '../../shared/settings.ts';
import type { FirstPost } from '../first-post.ts';
import type { SettingsActions } from '../settings-editor.ts';
import { Artist, SpeedLines } from './art.tsx';
import { CreatorBanner, type Artwork } from './creator-banner.tsx';
import { CreatorLibrary } from './creators.tsx';
import { PublicationDates, Question, Toggle } from './fields.tsx';
import { FirstPostDate } from './first-post-date.tsx';
import { Brand, Icon } from './icon.tsx';
import { JobCard } from './job-card.tsx';
import type { SelectionDrafts } from './post-selection.tsx';
import { SettingsSection, type GroupProps } from './settings-section.tsx';
import { StatusSection } from './status-section.tsx';
import { Part, Tabs, type Tab } from './tabs.tsx';
import {
  byteText,
  placeLabel,
  publicationText,
  queueOrder,
  scopeLabel,
  selectedParts,
  selectionText,
  summarize,
} from './wording.ts';

/** Something to confirm before a job begins. */
export interface OpenQuestion {
  /** following: many requests. unfinished: there are results not saved yet. */
  kind: 'following' | 'unfinished';
  target: JobTarget;
}

export interface Actions extends SettingsActions {
  toggle(): void;
  show(tab: Tab): void;
  pickCard(): void;
  pickCards(): void;
  editCreator(creatorId: string, operation: 'pin' | 'unpin' | 'remove'): void;
  firstPost(creatorId: string, signal: AbortSignal): Promise<FirstPost>;
  save(target: JobTarget): void;
  /** Answers the open question. Null means no. */
  answer(mode: OpenMode | null): void;
  resume(jobId: number): void;
  pauseReading(jobId: number): void;
  stopReading(jobId: number): void;
  filePage(jobId: number, page: number, failedOnly: boolean): Promise<FilePage>;
  readyPosts(jobId: number): Promise<ReadyPost[]>;
  postOptions(jobId: number): Promise<PostOption[]>;
  choosePosts(jobId: number, postIds: string[], reviewFirst: boolean): Promise<void>;
  start(jobId: number, postIds?: string[]): void;
  stop(jobId: number): void;
  retry(jobId: number): void;
  exportFailures(jobId: number): void;
  dismiss(jobId: number): void;
  openSavingTab(): void;
  pauseSaving(): void;
  continueSaving(): void;
  /** Null: all files of the job that were skipped. */
  saveAgain(jobId: number, taskId: number | null): void;
}

export interface AppProps {
  place: Place;
  cardPage?: boolean;
  artwork?: Artwork | undefined;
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
  const [drafts] = useState<SelectionDrafts>(() => new Map());
  const [picks] = useState(() => new Map<number, Set<string>>());
  useEffect(() => {
    if (!overview) return;
    for (const id of picks.keys()) {
      if (!overview.jobs.some((row) => row.id === id && row.choosing)) picks.delete(id);
    }
    for (const [id, draft] of drafts) {
      const job = overview.jobs.find((row) => row.id === id);
      if (!job || job.ready !== draft.count ||
          (job.collect !== 'collected' && job.collect !== 'stopped')) drafts.delete(id);
    }
  }, [overview, drafts, picks]);
  const progress = starting ? t('queue.starting') : summarize(overview, Date.now(), t);
  if (open) return <Drawer {...props} progress={progress} drafts={drafts} picks={picks} />;

  const primary = progress ? 'jobs' : 'here';
  const label = (problem && t('summary.attention')) || progress || placeLabel(place, t);
  const count = overview?.jobs.length ?? 0;
  return (
    <nav class="side-rail" aria-label={t('panel.title')}>
      {(['here', 'jobs', 'settings'] as const).map((item) => {
        const active = primary === item;
        const tip = active ? label : t(`rail.${item}`);
        return (
          <button
            key={item}
            type="button"
            class={active ? 'capsule' : 'rail-link'}
            aria-expanded={false}
            aria-label={`${t('panel.open')} – ${tip}`}
            data-tab={item}
            data-name={t(`rail.${item}`)}
            data-count={item === 'jobs' && count > 0 ? String(count) : undefined}
            onClick={() => {
              actions.show(item);
              actions.toggle();
            }}
          >
            <Icon name={item === 'jobs' ? 'queue' : item === 'here' ? 'jobs' : 'settings'} size={20} />
            <span class="rail-tip">{tip}</span>
          </button>
        );
      })}
    </nav>
  );
}

function Drawer(props: AppProps & {
  progress: string | null; drafts: SelectionDrafts; picks: Map<number, Set<string>>;
}) {
  const { tab, overview, settings, problem, progress, t, actions } = props;
  const jobs = queueOrder(overview?.jobs ?? []);
  const queued = jobs.filter((job) => job.queued).length;
  const choosing = jobs.some((job) => job.choosing);
  const savingRef = useRef<HTMLDetailsElement>(null);
  const editSaving = () => {
    actions.show('settings');
    const group = savingRef.current;
    if (group) {
      group.open = true;
      group.querySelector('summary')?.focus();
      group.scrollIntoView({ block: 'start' });
    }
  };
  const names = {
    here: t('panel.here'),
    jobs: t('panel.jobs'),
    creators: t('library.tab'),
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
        <Brand />
        <div class="brand-name">
          <h1>{t('panel.title')}</h1>
          {progress && tab !== 'jobs' && (
            <button class="show-progress" type="button" onClick={() => actions.show('jobs')}>
              {progress}
              <Icon name="next" size={14} />
            </button>
          )}
        </div>
        <button
          type="button"
          class="icon-button"
          aria-label={t('panel.close')}
          title={t('panel.close')}
          onClick={actions.toggle}
        >
          <Icon name="close" size={21} />
        </button>
      </header>
      <Tabs
        label={t('panel.sections')}
        current={tab}
        names={names}
        jobCount={jobs.length}
        onChoose={actions.show}
      />
      {problem && (
        <p class="problem" role="alert">
          {problem}
        </p>
      )}
      <Part tab="here" current={tab}>
        <HereSection {...props} editSaving={editSaving} />
      </Part>
      <Part tab="jobs" current={tab}>
        <section class="job-list">
          {overview && <SavingState overview={overview} t={t} actions={actions} />}
          {settings && overview && (choosing || jobs.some((job) => job.ready > 0 && job.collect !== 'collecting')) && (
            <SaveMethod compact={choosing} {...{ settings, overview, actions, editSaving, t }} />
          )}
          {(jobs.length > 1 || props.starting || (jobs.length === 1 && !choosing && !jobs[0]?.files.length)) && (
            <div class="between queue-head">
              <h2>
                <Icon name="queue" size={17} />
                {t('queue.title')}
              </h2>
              {queued > 0 && <span>{t('queue.waiting', { count: String(queued) })}</span>}
            </div>
          )}
          {props.starting && <p role="status">{t('queue.starting')}</p>}
          {jobs.length === 0 && overview && !props.starting && (
            <div class="empty">
              <span class="tile">
                <Icon name="jobs" size={24} />
              </span>
              <h2>{t('panel.emptyJobs')}</h2>
              <p class="note">{t('panel.noJobs')}</p>
              <button type="button" onClick={() => actions.show('here')}>
                {t('panel.here')} <Icon name="next" size={15} />
              </button>
            </div>
          )}
          {overview &&
            jobs.map((job) => (
              <JobCard
                key={job.id}
                artwork={props.artwork}
                drafts={props.drafts}
                picks={props.picks}
                showOptions={tab === 'jobs'}
                autoStart={settings?.autoStart === true}
                {...{ job, overview, t, actions }}
                skipSaved={settings?.saving.skipSaved ?? false}
                protection={settings?.protection}
              />
            ))}
        </section>
      </Part>
      <Part tab="creators" current={tab}>
        <CreatorLibrary {...props} />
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
            savingRef={savingRef}
          />
        )}
        <StatusSection t={t} />
      </Part>
    </div>
  );
}

function HereSection(props: AppProps & { editSaving: () => void }) {
  const { place, overview, settings, question, starting, t, actions } = props;
  const scopes = scopesAt(place);
  const selection = settings && scopes.length > 0 ? selectionText(settings, t) : '';
  const busy = starting || question !== null;
  return (
    <section class="current">
      {settings && overview && scopes.length > 0 && (
        <SaveMethod
          settings={settings}
          overview={overview}
          actions={actions}
          editSaving={props.editSaving}
          t={t}
        />
      )}
      {scopes.length === 0 && (
        <div class="empty">
          <span class="tile">
            <Icon name="here" size={24} />
          </span>
          <p>{t('panel.nothingHere')}</p>
        </div>
      )}
      <ul class="scopes">
        {scopes.map((scope) =>
          scope.kind === 'creator' ? (
            settings && (
              <CreatorRow
                key={`${scope.creatorId}/${props.round}/${props.creatorRun}`}
                artwork={props.artwork}
                {...{ scope, settings, busy, t, actions }}
              />
            )
          ) : (
            <ScopeRow
              key={scope.kind}
              {...{ scope, selection, t, actions }}
              starting={busy || !settings}
              autoStart={settings?.autoStart ?? false}
            />
          ),
        )}
      </ul>
      {question && <StartQuestion question={question} t={t} actions={actions} />}
      {['home', 'supporting', 'creator', 'elsewhere'].includes(place.kind) && (
        <details key={String(props.cardPage)} class="cards" open={props.cardPage}>
          <summary><Icon name="cover" />{t('card.title')}</summary>
          <p class="note">
            {props.cardPage ? t('card.batchHint')
              : t(overview?.platform === 'firefox-android' ? 'card.mobile' : 'card.hint')}
          </p>
          <div class="buttons">
            {props.cardPage && (
              <button type="button" class="primary batch-cards" onClick={actions.pickCards}>
                <Icon name="archive" size={16} />{t('card.batch')}
              </button>
            )}
            <button type="button" class="action" onClick={actions.pickCard}>{t('card.pick')}</button>
            {!props.cardPage && (
              <a href="https://www.fanbox.cc/creators/supporting" target="_blank" rel="noopener">
                {t('card.open')}
              </a>
            )}
          </div>
        </details>
      )}
      {overview?.platform === 'firefox-android' && <AndroidLimits t={t} />}
    </section>
  );
}

/** These are the same persistent choices as in Downloads. */
function SaveMethod({ settings, overview, t, actions, editSaving, compact }: {
  compact?: boolean;
  settings: Settings;
  overview: Overview;
  t: Translate;
  actions: Actions;
  editSaving: () => void;
}) {
  const { saving } = settings;
  const current = !usesZip(settings, overview.platform) ? 'files' : saving.singleZip ? 'one' : 'split';
  const options = [
    ['files', 'creator', t('saving.individual')],
    ['one', 'archive', t('method.one')],
    ['split', 'split', t('method.split')],
  ] as const;
  const controls = (
    <div class="save-method">
      <div class="between">
        <h3>{t('method.title')}</h3>
        <button type="button" class="save-prefs" onClick={editSaving} title={t('settings.saving')}>
          {saving.skipSaved && <span>{t('method.skip')}</span>}
          {t('method.more')} <Icon name="next" size={13} />
        </button>
      </div>
      <div class="method-choices" role="group" aria-label={t('method.title')}>
        {options.map(([id, icon, label]) => (
          <button
            type="button"
            key={id}
            aria-pressed={current === id}
            onClick={() => actions.changeSettings({
              ...settings,
              saving: { ...saving, zip: id !== 'files', singleZip: id === 'files' ? saving.singleZip : id === 'one' },
            })}
          >
            <Icon name={icon} size={17} />
            {label}
          </button>
        ))}
      </div>
      {current === 'split' && (
        <p class="note">{t('method.limit', { size: String(saving.zipGibibytes) })}</p>
      )}
    </div>
  );
  if (!compact) return controls;
  return (
    <details class="compact-method">
      <summary>{t('method.title')} <strong>{options.find(([id]) => id === current)?.[2]}</strong></summary>
      {controls}
    </details>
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
  const percent =
    dailyLimit === null ? null : Math.min(100, Math.floor((100 * usedToday) / dailyLimit));
  const label =
    dailyLimit === null
      ? t('quota.unlimited', { used })
      : t('quota.used', { used, limit: byteText(dailyLimit) });
  if (!saving && !hold && overview.jobs.some((job) => job.choosing)) {
    return <p class="note compact-quota">{label}</p>;
  }
  return (
    <div class="saving-state">
      <div class="quota" role="group" aria-label={label}>
        <SpeedLines />
        <div class="quota-gauge" aria-hidden="true">
          {percent === null ? (
            <Icon name="meter" size={26} />
          ) : (
            <>
              <svg width="58" height="58" viewBox="0 0 58 58" fill="none" stroke-width="5">
                <circle cx="29" cy="29" r="25" stroke="currentColor" opacity=".2" />
                {percent > 0 && (
                  <circle
                    cx="29"
                    cy="29"
                    r="25"
                    stroke="currentColor"
                    pathLength="100"
                    stroke-dasharray={`${percent} 100`}
                    stroke-linecap="round"
                    transform="rotate(-90 29 29)"
                  />
                )}
              </svg>
              <b>{percent}%</b>
            </>
          )}
        </div>
        <div class="quota-text">
          <span>{t('quota.today')}</span>
          <div>
            <strong>{used}</strong>
            <span> / {dailyLimit === null ? t('quota.none') : byteText(dailyLimit)}</span>
          </div>
        </div>
        {saving && (
          <button type="button" onClick={hold ? actions.continueSaving : actions.pauseSaving}>
            <Icon name={hold ? 'play' : 'pause'} size={16} />
            {t(hold ? 'saving.continue' : 'saving.pause')}
          </button>
        )}
      </div>
      {saving && hold && (
        <p class={hold === 'quota' ? 'warning' : 'note'} role="status">
          {t(`hold.${hold}`)}
        </p>
      )}
      {saving && hold && finishes && <p class="note">{t('hold.finishing')}</p>}
    </div>
  );
}

function ScopeRow(props: {
  scope: Scope;
  selection: string;
  autoStart: boolean;
  starting: boolean;
  t: Translate;
  actions: Actions;
}) {
  const { scope, selection, starting, t, actions } = props;
  const label = props.autoStart
    ? t(scope.kind === 'post' ? 'post.save' : 'posts.save')
    : t('creator.scan');
  return (
    <li class="scope-row">
      <span class="tile">
        <Icon name={scope.kind} size={20} />
      </span>
      <h3>{scopeLabel(scope, t)}</h3>
      {scope.kind === 'post' && !props.autoStart && (
        <button
          type="button"
          class="quick-post primary"
          disabled={starting}
          onClick={() => actions.save({ scope, quick: true })}
        >
          <Icon name="bolt" size={16} />{t('post.quick')}
        </button>
      )}
      <button
        type="button"
        class="action"
        aria-label={`${label}: ${scopeLabel(scope, t)}`}
        disabled={starting}
        onClick={() => actions.save({ scope })}
      >
        <Icon name="jobs" size={16} />
        {label}
      </button>
      {selection && <p class="note">{selection}</p>}
    </li>
  );
}

/** The saved dates are only a starting point. Edits belong to this creator job. */
function CreatorRow(props: {
  artwork: Artwork | undefined;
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
  const day = new Date();
  const until = formatDate(day, 'YYYY-MM-DD');
  day.setDate(day.getDate() - 29);
  const from = formatDate(day, 'YYYY-MM-DD');
  const anyDate = !published.from && !published.until;
  const valid = validPublishedRange(published);
  return (
    <li class="batch">
      {props.artwork?.has(scope.creatorId) ? (
        <CreatorBanner creatorId={scope.creatorId} art={props.artwork.get(scope.creatorId)} t={t}>
          <span class="creator-tag">{t('creator.batch')}</span>
        </CreatorBanner>
      ) : (
        <div class="batch-banner">
          <div>
            <span>{t('creator.batch')}</span>
            <h2>@{scope.creatorId}</h2>
          </div>
          <Artist />
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid || busy) return;
          const mode = event.submitter?.getAttribute('value');
          const review = !settings.autoStart || mode === 'review';
          const creator = {
            published, allContents,
            ...(review && { reviewFirst: true }),
            ...(mode === 'pick' && { pickFirst: true }),
          };
          actions.save({ scope, creator });
        }}
      >
        <fieldset class="creator" disabled={busy} aria-label={scopeLabel(scope, t)}>
          <div class="date-head">
            <h3>
              <Icon name="calendar" size={17} />
              {t('filter.published')}
            </h3>
            <div class="presets">
              <button
                type="button"
                aria-pressed={anyDate}
                onClick={() => {
                  // Discard any half-entered native date that has no value yet.
                  setReset(reset + 1);
                  setDraft(NO_FILTER.published);
                }}
              >
                {t('range.all')}
              </button>
              <button
                type="button"
                onClick={() => choose({ from, until })}
                aria-pressed={published.from === from && published.until === until}
              >
                {t('range.recent')}
              </button>
            </div>
          </div>
          <PublicationDates key={reset} value={published} onChange={choose} t={t} />
          <FirstPostDate
            creatorId={scope.creatorId}
            lookup={actions.firstPost}
            t={t}
            useDate={(from) => choose({ from, until: published.until })}
          />
          <p class="note">{t('range.help')}</p>
          <div class="content-options">
            <Toggle
              label={t('creator.allContents')}
              checked={allContents}
              onChange={setAllContents}
            />
            <ContentList settings={settings} all={allContents} t={t} />
            {(allContents || selection) && (
              <p class="note">{allContents ? t('creator.allHelp') : selection}</p>
            )}
          </div>
          <div class="batch-actions">
            <button type="submit" class="primary" disabled={busy || !valid}>
              <Icon name={settings.autoStart ? 'jobs' : 'scan'} />
              <span>
                {t(settings.autoStart ? 'creator.save' : 'creator.scanRange')}
                <small>{publicationText(published, t)}</small>
              </span>
            </button>
            {settings.autoStart && (
              <button type="submit" value="review" disabled={busy || !valid} title={t('creator.reviewHint')}>
                <Icon name="scan" size={17} />
                {t('creator.scan')}
              </button>
            )}
          </div>
          <button type="submit" class="pick-first" value="pick" disabled={busy || !valid}>
            <Icon name="queue" size={18} />
            <span>{t('before.choose')}<small>{t('before.reason')}</small></span>
            <Icon name="next" size={15} />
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

const contentIcons = {
  images: 'image',
  attachments: 'file',
  cover: 'cover',
  body: 'post',
  links: 'link',
  comments: 'comment',
} as const;

function ContentList({ settings, all, t }: { settings: Settings; all: boolean; t: Translate }) {
  const { contents } = settings;
  const parts = selectedParts(contents, all);
  return (
    <ul class="content-list" aria-label={t('settings.contents')}>
      {parts.map((key) => (
        <li key={key}>
          <Icon name={contentIcons[key]} size={14} />
          {key === 'images'
            ? t(all || contents.images === 'original' ? 'creator.original' : 'creator.reduced')
            : key === 'links'
              ? t('output.links')
              : t(`contents.${key}`)}
        </li>
      ))}
    </ul>
  );
}

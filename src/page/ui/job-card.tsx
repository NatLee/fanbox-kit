import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Settings } from '../../shared/settings.ts';
import { estimateLive, estimateReading, estimateScan, estimateTransfer, REFERENCE_RATE, sampleProgress, type Sample } from './timing.ts';
import type { TaskState } from '../../core/plan/task.ts';
import { FILE_TYPES } from '../../core/select/file-type.ts';
import type { Translate } from '../../locales/index.ts';
import {
  isExpected,
  isReadFailure,
  openFiles,
  type FileView,
  type JobView,
  type Note,
  type NoteCode,
  type Overview,
  type PostOption,
  type ReadyFiles,
} from '../../shared/jobs.ts';
import type { Actions } from './app.tsx';
import { ConfirmedButton } from './fields.tsx';
import { Icon } from './icon.tsx';
import { PostChecklist, PostSelection, type SelectionDrafts } from './post-selection.tsx';
import {
  byteText,
  clock,
  fileStatus,
  jobProgress,
  noteText,
  postLink,
  publicationText,
  readingText,
  scopeLabel,
} from './wording.ts';

interface JobCardProps {
  job: JobView;
  drafts: SelectionDrafts;
  picks: Map<number, Set<string>>;
  showOptions: boolean;
  autoStart: boolean;
  protection: Settings['protection'] | undefined;
  skipSaved: boolean;
  overview: Overview;
  t: Translate;
  actions: Actions;
}

export function JobCard(props: JobCardProps) {
  const { job, overview, t, actions, skipSaved, protection, drafts } = props;
  const now = Date.now();
  const single = job.scope.kind === 'post';
  const collecting = job.collect === 'collecting';
  const waits = job.collect === 'paused' || job.collect === 'interrupted';
  const saving = openFiles(job) > 0;
  const android = overview.platform === 'firefox-android';
  const pausedUntil = collecting
    ? overview.apiPausedUntil
    : saving && !overview.hold
      ? overview.downloadsPausedUntil
      : null;
  const { skipped } = job.counts;
  const { phase, total, settled, remaining, percent, failed } = jobProgress(job, overview);
  const { found, lists, read } = job.progress;
  const reading = phase === 'reading';
  const sample = useRef<Sample | null>(null);
  const running = (phase === 'saving' || phase === 'packing') && !job.counts.retrying;
  sample.current = running ? sampleProgress(sample.current, remaining, now) : null;
  const eta = sample.current
    ? estimateLive(job, sample.current, overview.transferRate ?? 0, protection)
    : reading ? estimateScan(job, protection?.apiSeconds) : 0;
  const selectable = !single && (job.collect === 'collected' || job.collect === 'stopped');
  const summary = (files: ReadyFiles | undefined, count: number) =>
    files ? (
      <ScanSummary files={files} total={count} skipSaved={skipSaved || !!job.incremental} t={t}
        overview={overview} protection={protection} />
    ) : (
      <p>{t('job.ready', { count: String(count) })}</p>
    );
  const showQueue = !single && !job.pickFirst && !job.choosing &&
    (waits || collecting) && (!job.queued || found > 0);
  const canDismiss = !collecting && !saving;
  const unsaved = waits || job.ready > 0 || job.counts.packed > 0;
  const unread = job.collect === 'collected' && job.notes.some((note) => note.code === 'gaveUp');
  const report = failed > 0 || (job.pause && job.pause.code !== 'user') ||
    job.notes.some((note) => isReadFailure(note.code));

  return (
    <article class="job" data-phase={phase}>
      <div class="job-head">
        <span class="tile">
          <Icon name={job.scope.kind} size={20} />
        </span>
        <div>
          <h3>{job.title || scopeLabel(job.scope, t)}</h3>
          {job.scope.kind === 'creator' && <p class="note">{publicationText(job.published, t)}</p>}
        </div>
        <span class="phase">{t(`phase.${phase}`)}</span>
      </div>
      {job.scope.kind === 'creator' &&
        job.collect === 'collected' &&
        total === 0 && job.ready === 0 && job.progress.found === job.filteredOut &&
        job.noteCount === 0 && <p>{t('creator.noMatches')}</p>}
      {job.queued && <p class="note">{readingText(job, t)}</p>}
      {job.choosing && props.showOptions && <BeforeScan {...props} />}
      {(reading || (showQueue && !job.queued)) && (
        <div class="progress-block">
          <div class="between">
            {(reading || (found > 0 && lists === 0)) && <span>{readingText(job, t)}</span>}
            {!single && lists > 0 && (
              <span class="list-count">{t('job.openLists', { count: String(lists) })}</span>
            )}
          </div>
          {reading &&
            (single || lists > 0 || found === 0 ? (
              <progress aria-label={t('phase.reading')} />
            ) : (
              <progress aria-label={t('phase.reading')} max={found} value={read} />
            ))}
        </div>
      )}
      {eta > 0 && (
        <div class="time-tip">
          <Icon name="clock" size={15} />
          {t(reading ? 'time.reading' : 'time.left', { time: duration(eta, t) })}
        </div>
      )}
      {showQueue && <PostQueue job={job} running={reading} t={t} />}
      {total > 0 && (
        <div class="progress-block">
          <div class="between">
            <span>{t(job.packing ? 'files.packSteps' : 'files.processed', {
              settled: String(settled), total: String(total),
            })}</span>
            <strong>{percent}%</strong>
          </div>
          <progress aria-label={t('files.progress')} max={total} value={settled} />
          <div class="stats">
            <span>
              <Icon name="clock" size={14} />
              {t('files.remaining', { count: String(remaining) })}
            </span>
            {job.counts.done > 0 && (
              <span class="saved">
                <Icon name="check" size={15} />
                {job.savedArchives
                  ? t('files.zipSaved', {
                      files: String(job.counts.done - job.savedArchives),
                      zips: String(job.savedArchives),
                    })
                  : t('files.saved', { count: String(job.counts.done) })}
              </span>
            )}
            {failed > 0 && (
              <span class="warning">
                <Icon name="error" size={14} />
                {t('files.failed', { count: String(failed) })}
              </span>
            )}
            {job.counts.canceled > 0 && (
              <span>{t('files.stopped', { count: String(job.counts.canceled) })}</span>
            )}
          </div>
        </div>
      )}
      {collecting && !job.queued && (
        <p class="note">{t(job.pickFirst ? 'before.listing' : job.reviewFirst ? 'scan.keepOpen' : 'job.keepOpen')}</p>
      )}
      {job.collect === 'interrupted' && <p class="warning">{t('job.interrupted')}</p>}
      {job.pause && !job.choosing && (
        <p class={job.pause.code === 'user' ? 'note' : 'warning'}>{t(`pause.${job.pause.code}`)}</p>
      )}
      {job.collect === 'stopped' && <p>{t('job.stopped')}</p>}
      {pausedUntil !== null && (
        <p class="warning">{t('job.paused', { time: clock(pausedUntil - now) })}</p>
      )}

      {job.filteredOut > 0 && (
        <p class="note">{t('job.filteredOut', { count: String(job.filteredOut) })}</p>
      )}
      {!!job.notChosen && <p class="note">{t('before.leftOut', { count: String(job.notChosen) })}</p>}
      {job.leftOut > 0 && <p class="note">{t('job.leftOut', { count: String(job.leftOut) })}</p>}
      {job.privateWindow && <p class="warning">{t('job.privateWindow')}</p>}

      {skipped > 0 && <p class="note">{t('job.skipped', { count: String(skipped) })}</p>}
      {job.counts.packed > 0 && (
        <p class={saving ? 'note' : 'warning'}>
          {t(saving ? 'job.packed' : 'job.packedUnsaved', { count: String(job.counts.packed) })}
        </p>
      )}
      {job.counts.handed > 0 && <p class="note">{t('android.unconfirmed')}</p>}
      {job.ready > 0 && (selectable ? (
        <PostSelection key={job.ready} job={job} drafts={drafts} actions={actions} summary={summary} t={t} />
      ) : summary(job.readyFiles, job.ready))}

      <div class="buttons job-controls">
        {collecting && (
          <button type="button" class="action pause-scan" onClick={() => actions.pauseReading(job.id)}>
            <Icon name="pause" size={15} />
            {t('job.pauseReading')}
          </button>
        )}
        {waits && !job.choosing && (
          <button type="button" class="primary" onClick={() => actions.resume(job.id)}>
            <Icon name="play" size={15} />
            {t('job.resume')}
          </button>
        )}
        {job.ready > 0 && !selectable && (
          <button
            type="button"
            class={waits ? '' : 'primary'}
            onClick={() => actions.start(job.id)}
          >
            <Icon name="jobs" size={15} />
            {t(collecting || waits ? 'job.startEarly' : 'job.start')}
          </button>
        )}
        {(collecting || waits) && !job.choosing && (
          <button type="button" class="stop" onClick={() => actions.stopReading(job.id)}>
            <Icon name="stop" size={15} />
            {t('job.stopReading')}
          </button>
        )}
        {saving && (
          <button type="button" class="stop" onClick={() => actions.stop(job.id)}>
            <Icon name="stop" size={15} />
            {t(collecting || waits ? 'job.stopAll' : 'job.stop')}
          </button>
        )}
        {android && saving && (
          <button type="button" onClick={actions.openSavingTab}>
            {t('android.openTab')}
          </button>
        )}
        {unread && (
          <button type="button" onClick={() => actions.resume(job.id)}>
            {t('job.readAgain')}
          </button>
        )}
        {report && (
          <button type="button" onClick={() => actions.exportFailures(job.id)} title={t('report.help')}>
            <Icon name="file" size={16} />
            {t('report.export')}
          </button>
        )}
        {job.counts.failed > 0 && (
          <button type="button" class="action" onClick={() => actions.retry(job.id)}>
            <Icon name="retry" size={16} />
            {t('job.retry')}
          </button>
        )}
      </div>
      <Files job={job} total={total} now={now} t={t} actions={actions} />
      <Notes job={job} t={t} />
      {(skipped > 0 || canDismiss) && (
        <div class="job-footer">
          {skipped > 0 && (
            <button type="button" onClick={() => actions.saveAgain(job.id, null)}>
              {t('job.saveSkipped')}
            </button>
          )}
          {canDismiss &&
            (unsaved ? (
              <ConfirmedButton
                label={t('job.dismiss')}
                question={t('job.dismissQuestion')}
                t={t}
                onConfirm={() => actions.dismiss(job.id)}
              />
            ) : (
              <button type="button" onClick={() => actions.dismiss(job.id)}>
                {t('job.dismiss')}
              </button>
            ))}
        </div>
      )}
    </article>
  );
}

const groupIcon = {
  image: 'image', video: 'play', audio: 'audio', archive: 'archive',
  design: 'naming', other: 'file', cover: 'cover', text: 'post',
} as const;

/** Load only list metadata. The worker remains idle until an explicit, nonempty choice. */
function BeforeScan({ job, actions, t, picks, autoStart, protection }: JobCardProps) {
  const { id } = job;
  const [rows, setRows] = useState<PostOption[] | null>(null);
  const [excluded, exclude] = useState(() => new Set<string>());
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    let live = true;
    void actions.postOptions(id).then((posts) => {
      if (!live) return;
      const previous = picks.get(id);
      // Start empty so opening a large list cannot trigger a full download by accident.
      exclude(new Set(posts.filter((p) => !previous?.has(p.postId)).map((p) => p.postId)));
      setRows(posts);
    }).catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [actions, id, picks, attempt]);
  const selected = useMemo(
    () => (rows ?? []).filter((row) => !excluded.has(row.postId)).map((row) => row.postId),
    [rows, excluded],
  );
  if (!rows) return <p role="status">{t('pick.loading')}</p>;
  if (!rows.length) return (
    <div class="buttons">
      <p role="alert">{t('before.failed')}</p>
      <button type="button" onClick={() => { setRows(null); setAttempt(attempt + 1); }}>
        {t('before.retry')}
      </button>
    </div>
  );
  const setExcluded = (next: Set<string>) => {
    exclude(next);
    picks.set(id, new Set(rows.filter((p) => !next.has(p.postId)).map((p) => p.postId)));
  };
  const review = !!job.reviewFirst || !autoStart;
  const blocked = sending || !selected.length;
  const choose = async (wait: boolean) => {
    if (blocked) return;
    setSending(true);
    try {
      await actions.choosePosts(id, selected, wait);
    } finally {
      setSending(false);
    }
  };
  const count = String(selected.length);
  const ms = estimateReading(selected.length, protection?.apiSeconds);
  return (
    <div class="post-selection before-scan">
      <p class="note">{t('before.hint')}</p>
      <PostChecklist posts={rows} excluded={excluded} setExcluded={setExcluded} t={t} disabled={sending} />
      <div class="before-actions">
        <div class="between">
          <strong role="status">{t('pick.selected', { count, total: String(rows.length) })}</strong>
          {ms > 0 && <span class="note">{t('before.duration', { time: duration(ms, t) })}</span>}
        </div>
        <div class="buttons">
          <button type="button" class="primary" disabled={blocked} onClick={() => void choose(review)}>
            <Icon name={review ? 'scan' : 'jobs'} size={16} />
            {selected.length ? t(review ? 'before.scan' : 'before.download', { count }) : t('before.empty')}
          </button>
          {!review && (
            <button type="button" disabled={blocked} onClick={() => void choose(true)}>
              {t('creator.scan')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function duration(ms: number, t: Translate) {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return t('time.seconds', { n: String(seconds) });
  if (seconds < 3600) return t('time.minutes', { n: String(Math.ceil(seconds / 60)) });
  return t('time.hours', { n: (seconds / 3600).toFixed(1) });
}

function ScanSummary({ files, total, skipSaved, t, overview, protection }: {
  protection: Settings['protection'] | undefined;
  overview: Overview;
  files: ReadyFiles;
  total: number;
  skipSaved: boolean;
  t: Translate;
}) {
  const unknown = total - files.known;
  const rate = overview.transferRate ?? 0;
  const durationMs = estimateTransfer(files, rate, protection?.downloadSeconds);
  const quota = overview.dailyLimit;
  return (
    <div class="scan-summary">
      <div class="between">
        <h4>{t('scan.files', { count: String(total) })}</h4>
        {files.known > 0 && <strong>{t('scan.known', { size: byteText(files.bytes) })}</strong>}
      </div>
      <ul>
        {([...FILE_TYPES, 'cover', 'text'] as const).map((type) =>
          files.groups[type] ? (
            <li key={type}>
              <Icon name={groupIcon[type]} size={15} />
              {t(`scan.${type}`)}
              <b>{files.groups[type]}</b>
            </li>
          ) : null,
        )}
      </ul>
      {(unknown > 0 || skipSaved) && (
        <p class="note">
          {unknown > 0 && t('scan.unknown', { count: String(unknown) })} {skipSaved && t('scan.history')}
        </p>
      )}
      {durationMs > 0 && (
        <div class="time-plan">
          <div class="time-tip">
            <Icon name="clock" size={15} />
            {t('time.estimate', { time: duration(durationMs, t) })}
          </div>
          <p class="note">
            {files.bytes > 0
              ? t(rate ? 'time.recent' : 'time.reference', { speed: byteText(rate || REFERENCE_RATE) })
              : t('time.spacing')}
          </p>
          {quota !== null && files.bytes > Math.max(0, quota - overview.usedToday) && (
            <p class="warning">{t('time.quota')}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** Posts are known before any file tasks exist. More lists can still arrive. */
function PostQueue({ job, running, t }: { job: JobView; running: boolean; t: Translate }) {
  const { found, read, lists } = job.progress;
  return (
    <div class="post-queue">
      <div class="between">
        <h4>{t('queue.posts')}</h4>
        <span class="note">
          {t('queue.counts', { found: String(found), pending: String(found - read) })}
        </span>
      </div>
      {job.pendingPosts.length > 0 && (
        <ul>
          {job.pendingPosts.map((post, index) => {
            const first = running && lists === 0 && index === 0;
            const step = post.comments ? 'queue.comments' : 'phase.reading';
            return (
              <li key={post.postId} class={first ? 'reading' : undefined}>
                <Icon name={post.comments ? 'comment' : 'post'} size={16} />
                <SubjectLink subject={post} />
                <span>{t(first ? step : 'queue.pending')}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** One line for a single post, and one list per reason for many posts. */
function Notes({ job, t }: { job: JobView; t: Translate }) {
  const general = job.notes.filter((note) => note.subject === null);
  const byReason = new Map<NoteCode, Note[]>();
  for (const note of job.notes) {
    if (note.subject) byReason.set(note.code, [...(byReason.get(note.code) ?? []), note]);
  }
  return (
    <>
      {general.map((note, index) => (
        <p class="warning" key={index}>
          {note.code === 'unreadable' && job.scope.kind !== 'post'
            ? t('notes.unreadable', { count: note.detail })
            : noteText(note, t)}
        </p>
      ))}
      {[...byReason].map(([code, notes]) => (
        <details key={code}>
          <summary class={isExpected(notes[0]!, job.scope) ? '' : 'warning'}>
            {t(`notes.${code}`, { count: String(notes.length) })}
          </summary>
          <ul>
            {notes.map((note, index) => (
              <li key={index}>
                <SubjectLink subject={note.subject!} />
                {code !== 'locked' && note.detail && <span class="note"> {note.detail}</span>}
              </li>
            ))}
          </ul>
        </details>
      ))}
      {job.noteCount > job.notes.length && (
        <p class="note">{t('notes.more', { count: String(job.notes.length) })}</p>
      )}
    </>
  );
}

/** Opens in a new tab, because this one may still be reading. */
function SubjectLink({ subject }: { subject: NonNullable<Note['subject']> }) {
  const { label, address } = postLink(subject);
  return (
    <a href={address} title={label} target="_blank" rel="noopener">
      {label}
    </a>
  );
}

const PREVIEW_COUNT = 3;

function filePriority({ state, kind }: FileView): number {
  if (kind === 'archive' && state === 'canceled') return -1;
  if (state === 'moving' || state === 'starting') return 0;
  if (state === 'failed') return 1;
  if (state === 'retrying') return 2;
  if (state === 'waiting') return 3;
  return 4;
}

function Files(props: {
  job: JobView;
  total: number;
  now: number;
  t: Translate;
  actions: Actions;
}) {
  const { job, total, now, t, actions } = props;
  const [expanded, setExpanded] = useState(false);
  const [failedOnly, setFailedOnly] = useState(false);
  if (job.files.length === 0) return null;
  const failures = job.counts.failed;
  const filter = failures > 0 && failedOnly;
  const files = filter
    ? job.files.filter((file) => file.state === 'failed')
    : [...job.files].sort((a, b) => filePriority(a) - filePriority(b));
  const available = filter ? failures : total;
  return (
    <div class="files">
      <div class="between">
        <h4>
          {t('files.title')} · {available}
        </h4>
        {failures > 0 && (
          <button
            type="button"
            aria-pressed={filter}
            class="small"
            onClick={() => {
              setFailedOnly(!filter);
              setExpanded(false);
            }}
          >
            <Icon name="filter" size={14} />
            {t('files.failedOnly')}
          </button>
        )}
      </div>
      <ul>
        {(expanded ? files : files.slice(0, PREVIEW_COUNT)).map((file) => (
          <FileRow
            key={file.id}
            file={file}
            now={now}
            t={t}
            onAgain={() => actions.saveAgain(job.id, file.id)}
          />
        ))}
      </ul>
      {files.length > PREVIEW_COUNT && (
        <button
          type="button"
          class="expand"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {t(expanded ? 'files.collapse' : 'files.expand')}
          <Icon name="next" size={14} />
        </button>
      )}
      {files.length < available && (expanded || files.length <= PREVIEW_COUNT) && (
        <p class="note">{t('files.limited', { count: String(files.length) })}</p>
      )}
    </div>
  );
}

const ENDED = new Set<TaskState>(['skipped', 'done', 'handed', 'failed', 'canceled']);

interface FileRowProps {
  file: FileView;
  now: number;
  t: Translate;
  onAgain: () => void;
}

function FileRow({ file, now, t, onAgain }: FileRowProps) {
  const kind = file.kind === 'cover' ? 'image' : file.kind === 'text' ? 'post' : file.kind;
  const post = file.postId ? t('files.post', { id: file.postId }) : '';
  const label = post ? `${post} · ${file.name}` : file.name;
  const moving = file.state === 'moving' || file.state === 'starting';
  const retryArchive = kind === 'archive' && file.state === 'canceled';
  const { total, received } = file;
  const bounded = moving && total !== null && total > 0;
  return (
    <li class="file-row" data-state={file.state}>
      <span class="file-icon" data-kind={kind}>
        <Icon name={kind} size={17} />
      </span>
      <div>
        <div class="file-heading">
          {post && <span>{post}</span>}
          <p class="filename" title={label}>{file.name}</p>
        </div>
        <p class={file.state === 'failed' || file.state === 'retrying' ? 'warning' : 'note'}>
          {fileStatus(file, now, t) || t('phase.attention')}
          {bounded && (
            <b aria-hidden="true">{Math.min(100, Math.floor((100 * received) / total))}%</b>
          )}
        </p>
        {moving &&
          (bounded ? (
            <progress aria-label={label} max={total} value={Math.min(received, total)} />
          ) : (
            <progress aria-label={label} />
          ))}
      </div>
      {ENDED.has(file.state) && (
        <button
          type="button"
          class={retryArchive ? 'small action' : 'icon-button'}
          title={t('file.again')}
          aria-label={`${t('file.again')}: ${label}`}
          onClick={onAgain}
        >
          {retryArchive ? t('file.again') : <Icon name="retry" size={16} />}
        </button>
      )}
    </li>
  );
}

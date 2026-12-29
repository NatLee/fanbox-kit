import { useState } from 'preact/hooks';
import type { TaskState } from '../../core/plan/task.ts';
import type { Translate } from '../../locales/index.ts';
import {
  isExpected,
  openFiles,
  type FileView,
  type JobView,
  type Note,
  type NoteCode,
  type Overview,
} from '../../shared/jobs.ts';
import type { Actions } from './app.tsx';
import { ConfirmedButton } from './fields.tsx';
import { Icon } from './icon.tsx';
import {
  clock,
  fileStatus,
  jobProgress,
  noteSubject,
  noteText,
  publicationText,
  readingText,
  scopeLabel,
} from './wording.ts';

interface JobCardProps {
  job: JobView;
  overview: Overview;
  t: Translate;
  actions: Actions;
}

export function JobCard({ job, overview, t, actions }: JobCardProps) {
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
  const showReading = (collecting || waits) && !job.queued;
  const canDismiss = !collecting && !saving;
  const unsaved = waits || job.ready > 0 || job.counts.packed > 0;
  const unread = job.collect === 'collected' && job.notes.some((note) => note.code === 'gaveUp');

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
        job.progress.found === job.filteredOut &&
        job.noteCount === 0 && <p>{t('creator.noMatches')}</p>}
      {job.queued && <p class="note">{readingText(job, t)}</p>}
      {showReading && (
        <div class="progress-block">
          <span>{readingText(job, t)}</span>
          {collecting &&
            (single || lists > 0 || found === 0 ? (
              <progress aria-label={t('phase.reading')} />
            ) : (
              <progress aria-label={t('phase.reading')} max={found} value={read} />
            ))}
        </div>
      )}
      {total > 0 && (
        <div class="progress-block">
          <div class="between">
            <span>{t('files.processed', { settled: String(settled), total: String(total) })}</span>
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
                {t('files.saved', { count: String(job.counts.done) })}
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
      {collecting && !job.queued && <p class="note">{t('job.keepOpen')}</p>}
      {job.collect === 'interrupted' && <p class="warning">{t('job.interrupted')}</p>}
      {job.pause && <p class="warning">{t(`pause.${job.pause.code}`)}</p>}
      {job.collect === 'stopped' && <p>{t('job.stopped')}</p>}
      {pausedUntil !== null && (
        <p class="warning">{t('job.paused', { time: clock(pausedUntil - now) })}</p>
      )}

      {job.filteredOut > 0 && (
        <p class="note">{t('job.filteredOut', { count: String(job.filteredOut) })}</p>
      )}
      {job.leftOut > 0 && <p class="note">{t('job.leftOut', { count: String(job.leftOut) })}</p>}
      {job.privateWindow && <p class="warning">{t('job.privateWindow')}</p>}

      {skipped > 0 && <p class="note">{t('job.skipped', { count: String(skipped) })}</p>}
      {job.counts.packed > 0 && (
        <p class={saving ? 'note' : 'warning'}>
          {t(saving ? 'job.packed' : 'job.packedUnsaved', { count: String(job.counts.packed) })}
        </p>
      )}
      {job.counts.handed > 0 && <p class="note">{t('android.unconfirmed')}</p>}
      {job.ready > 0 && <p>{t('job.ready', { count: String(job.ready) })}</p>}

      <div class="buttons job-controls">
        {waits && (
          <button type="button" class="primary" onClick={() => actions.resume(job.id)}>
            <Icon name="play" size={15} />
            {t('job.resume')}
          </button>
        )}
        {job.ready > 0 && (
          <button
            type="button"
            class={waits ? '' : 'primary'}
            onClick={() => actions.start(job.id)}
          >
            <Icon name="jobs" size={15} />
            {t(collecting || waits ? 'job.startEarly' : 'job.start')}
          </button>
        )}
        {(collecting || waits) && (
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
                <NoteLink note={note} />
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
function NoteLink({ note }: { note: Note }) {
  const { label, address } = noteSubject(note);
  return (
    <a href={address} target="_blank" rel="noopener">
      {label}
    </a>
  );
}

const PREVIEW_COUNT = 3;

function filePriority({ state }: FileView): number {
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
  const moving = file.state === 'moving' || file.state === 'starting';
  const { total, received } = file;
  const bounded = moving && total !== null && total > 0;
  return (
    <li class="file-row" data-state={file.state}>
      <span class="file-icon" data-kind={kind}>
        <Icon name={kind} size={17} />
      </span>
      <div>
        <p class="filename" title={file.name}>
          {file.name}
        </p>
        <p class={file.state === 'failed' || file.state === 'retrying' ? 'warning' : 'note'}>
          {fileStatus(file, now, t) || t('phase.attention')}
          {bounded && (
            <b aria-hidden="true">{Math.min(100, Math.floor((100 * received) / total))}%</b>
          )}
        </p>
        {moving &&
          (bounded ? (
            <progress aria-label={file.name} max={total} value={Math.min(received, total)} />
          ) : (
            <progress aria-label={file.name} />
          ))}
      </div>
      {ENDED.has(file.state) && (
        <button
          type="button"
          class="icon-button"
          title={t('file.again')}
          aria-label={`${t('file.again')}: ${file.name}`}
          onClick={onAgain}
        >
          <Icon name="retry" size={16} />
        </button>
      )}
    </li>
  );
}

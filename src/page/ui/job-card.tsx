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
import {
  clock,
  filesSummary,
  fileStatus,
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
  const unread = job.collect === 'collected' && job.notes.some((note) => note.code === 'gaveUp');

  return (
    <article class="job">
      <h3>{job.title || scopeLabel(job.scope, t)}</h3>
      {job.scope.kind === 'creator' && <p class="note">{publicationText(job.published, t)}</p>}
      {job.scope.kind === 'creator' &&
        job.collect === 'collected' &&
        job.progress.found === job.filteredOut &&
        job.noteCount === 0 && <p>{t('creator.noMatches')}</p>}
      {(collecting || waits) && <p>{readingText(job, t)}</p>}
      {collecting && !single && job.progress.found > 0 && (
        <progress max={job.progress.found} value={job.progress.read} />
      )}
      {collecting && <p class="note">{t('job.keepOpen')}</p>}
      {job.collect === 'interrupted' && <p class="warning">{t('job.interrupted')}</p>}
      {job.pause && <p class="warning">{t(`pause.${job.pause.code}`)}</p>}
      {job.collect === 'stopped' && <p>{t('job.stopped')}</p>}
      {pausedUntil !== null && (
        <p class="warning">{t('job.paused', { time: clock(pausedUntil - now) })}</p>
      )}

      <Notes job={job} t={t} />
      {job.filteredOut > 0 && (
        <p class="note">{t('job.filteredOut', { count: String(job.filteredOut) })}</p>
      )}
      {job.leftOut > 0 && (
        <p class="note">{t('job.leftOut', { count: String(job.leftOut) })}</p>
      )}
      {job.privateWindow && <p class="warning">{t('job.privateWindow')}</p>}

      {skipped > 0 && <p class="note">{t('job.skipped', { count: String(skipped) })}</p>}
      <Files job={job} now={now} t={t} actions={actions} />
      {job.counts.packed > 0 && (
        <p class={saving ? 'note' : 'warning'}>
          {t(saving ? 'job.packed' : 'job.packedUnsaved', { count: String(job.counts.packed) })}
        </p>
      )}
      {job.counts.handed > 0 && <p class="note">{t('android.unconfirmed')}</p>}
      {job.ready > 0 && <p>{t('job.ready', { count: String(job.ready) })}</p>}

      <div class="buttons">
        {waits && (
          <button type="button" class="primary" onClick={() => actions.resume(job.id)}>
            {t('job.resume')}
          </button>
        )}
        {job.ready > 0 && (
          <button
            type="button"
            class={waits ? '' : 'primary'}
            onClick={() => actions.start(job.id)}
          >
            {t(collecting || waits ? 'job.startEarly' : 'job.start')}
          </button>
        )}
        {(collecting || waits) && (
          <button type="button" onClick={() => actions.stopReading(job.id)}>
            {t('job.stopReading')}
          </button>
        )}
        {saving && (
          <button type="button" onClick={() => actions.stop(job.id)}>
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
        {skipped > 0 && (
          <button type="button" onClick={() => actions.saveAgain(job.id, null)}>
            {t('job.saveSkipped')}
          </button>
        )}
        {job.counts.failed > 0 && (
          <button type="button" onClick={() => actions.retry(job.id)}>
            {t('job.retry')}
          </button>
        )}
        {!collecting && !saving && (
          <button type="button" onClick={() => actions.dismiss(job.id)}>
            {t('job.dismiss')}
          </button>
        )}
      </div>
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

function Files(props: { job: JobView; now: number; t: Translate; actions: Actions }) {
  const { job, now, t, actions } = props;
  if (job.files.length === 0) return null;
  const list = (
    <ul>
      {job.files.map((file) => (
        <FileRow
          key={file.id}
          file={file}
          now={now}
          t={t}
          onAgain={() => actions.saveAgain(job.id, file.id)}
        />
      ))}
    </ul>
  );
  if (job.scope.kind === 'post') return list;
  return (
    <details>
      <summary>{filesSummary(job, t)}</summary>
      {list}
    </details>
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
  const moving = file.state === 'moving' && file.total !== null && file.total > 0;
  return (
    <li>
      <span>{file.name}</span>
      {moving && (
        <progress max={file.total!} value={Math.min(file.received, file.total!)}>
          {fileStatus(file, now, t)}
        </progress>
      )}
      <div class="file-end">
        <span class={file.state === 'failed' ? 'warning' : 'note'}>{fileStatus(file, now, t)}</span>
        {ENDED.has(file.state) && (
          <button
            type="button"
            class="small"
            aria-label={`${t('file.again')}: ${file.name}`}
            onClick={onAgain}
          >
            {t('file.again')}
          </button>
        )}
      </div>
    </li>
  );
}

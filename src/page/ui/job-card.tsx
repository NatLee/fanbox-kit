import type { Translate } from '../../locales/index.ts';
import { isWorking, type FileView, type JobView, type Overview } from '../../shared/jobs.ts';
import type { Actions } from './app.tsx';
import { clock, fileStatus, noteText, scopeLabel } from './wording.ts';

interface JobCardProps {
  job: JobView;
  overview: Overview;
  t: Translate;
  actions: Actions;
}

export function JobCard({ job, overview, t, actions }: JobCardProps) {
  const now = Date.now();
  const { counts } = job;
  const working = isWorking(job);
  const collecting = job.collect === 'collecting';
  const pausedUntil = collecting ? overview.apiPausedUntil : overview.downloadsPausedUntil;
  const unsaved = counts.waiting + counts.retrying + counts.starting + counts.moving;
  const android = overview.platform === 'firefox-android';

  return (
    <article class="job">
      <h3>{job.title || scopeLabel(job.scope, t)}</h3>
      {collecting && <p>{t('job.collecting')}</p>}
      {job.collect === 'interrupted' && <p class="warning">{t('job.interrupted')}</p>}
      {job.collect === 'stopped' && <p>{t('job.stopped')}</p>}
      {working && pausedUntil !== null && (
        <p class="warning">{t('job.paused', { time: clock(pausedUntil - now) })}</p>
      )}
      {job.notes.map((note) => (
        <p class={note.code === 'leftOut' ? 'note' : 'warning'} key={note.code}>
          {noteText(note, t)}
        </p>
      ))}
      {job.privateWindow && <p class="warning">{t('job.privateWindow')}</p>}

      {job.files.length > 0 && (
        <ul>
          {job.files.map((file) => (
            <FileRow key={file.id} file={file} now={now} t={t} />
          ))}
        </ul>
      )}
      {counts.handed > 0 && <p class="note">{t('android.unconfirmed')}</p>}
      {job.ready > 0 && <p>{t('job.ready', { count: String(job.ready) })}</p>}

      <div class="buttons">
        {job.ready > 0 && (
          <button type="button" class="primary" onClick={() => actions.start(job.id)}>
            {t('job.start')}
          </button>
        )}
        {working && (
          <button type="button" onClick={() => actions.stop(job.id)}>
            {t('job.stop')}
          </button>
        )}
        {android && unsaved > 0 && (
          <button type="button" onClick={actions.openSavingTab}>
            {t('android.openTab')}
          </button>
        )}
        {counts.failed > 0 && (
          <button type="button" onClick={() => actions.retry(job.id)}>
            {t('job.retry')}
          </button>
        )}
        {!working && (
          <button type="button" onClick={() => actions.dismiss(job.id)}>
            {t('job.dismiss')}
          </button>
        )}
      </div>
    </article>
  );
}

function FileRow({ file, now, t }: { file: FileView; now: number; t: Translate }) {
  const moving = file.state === 'moving' && file.total !== null && file.total > 0;
  return (
    <li>
      <span>{file.name}</span>
      {moving && (
        <progress max={file.total!} value={Math.min(file.received, file.total!)}>
          {fileStatus(file, now, t)}
        </progress>
      )}
      <span class={file.state === 'failed' ? 'warning' : 'note'}>{fileStatus(file, now, t)}</span>
    </li>
  );
}

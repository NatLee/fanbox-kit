import type { TaskState } from '../../core/plan/task.ts';
import type { Place, Scope } from '../../core/route/place.ts';
import type { Translate } from '../../locales/index.ts';
import {
  isWorking,
  needsAttention,
  type FileView,
  type JobView,
  type Note,
  type Overview,
} from '../../shared/jobs.ts';

export function placeLabel(place: Place, t: Translate): string {
  switch (place.kind) {
    case 'creator':
      return t('place.creator', { creator: place.creatorId });
    case 'tag':
      return t('place.tag', { tag: place.tag });
    default:
      return t(`place.${place.kind}`);
  }
}

export function scopeLabel(scope: Scope, t: Translate): string {
  switch (scope.kind) {
    case 'post':
      return t('scope.post', { post: scope.postId });
    case 'creator':
      return t('scope.creator', { creator: scope.creatorId });
    case 'tag':
      return t('scope.tag', { creator: scope.creatorId, tag: scope.tag });
    default:
      return t(`scope.${scope.kind}`);
  }
}

/** What the capsule says about running work, or null when there is none. */
export function summarize(overview: Overview | null, now: number, t: Translate): string | null {
  if (!overview) return null;
  const working = overview.jobs.filter(isWorking);
  const [current] = working;
  if (!current) return overview.jobs.some(needsAttention) ? t('summary.attention') : null;

  const pausedUntil =
    current.collect === 'collecting' ? overview.apiPausedUntil : overview.downloadsPausedUntil;
  if (pausedUntil !== null) return t('summary.paused', { time: clock(pausedUntil - now) });
  if (current.collect === 'collecting') return t('summary.collecting');

  const total = sum(working, () => true);
  const settled = sum(working, (state) => FINISHED.has(state));
  return t('summary.saving', { settled: String(settled), total: String(total) });
}

const FINISHED = new Set<TaskState>(['done', 'handed', 'failed', 'canceled']);

function sum(jobs: JobView[], wanted: (state: TaskState) => boolean): number {
  return jobs
    .flatMap((job) => Object.entries(job.counts) as [TaskState, number][])
    .reduce((total, [state, count]) => total + (wanted(state) ? count : 0), 0);
}

export function noteText(note: Note, t: Translate): string {
  const text = t(`note.${note.code}`, { fee: note.detail });
  const showDetail = note.detail !== '' && note.code !== 'locked';
  return showDetail ? `${text} (${note.detail})` : text;
}

export function fileStatus(file: FileView, now: number, t: Translate): string {
  if (file.state === 'moving' || file.state === 'starting') {
    const received = byteText(file.received);
    return file.total === null ? received : `${received} / ${byteText(file.total)}`;
  }
  if (file.state === 'retrying') {
    const time = clock(file.retryAt - now);
    return `${t('file.retrying', { time })} ${troubleText(file, t)}`.trim();
  }
  if (file.state === 'failed') return troubleText(file, t);
  return t(`file.${file.state}`);
}

function troubleText({ trouble }: FileView, t: Translate): string {
  if (!trouble) return '';
  const text = t(`trouble.${trouble.code}`);
  return trouble.detail === '' ? text : `${text} (${trouble.detail})`;
}

export function byteText(bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB'];
  let amount = Math.max(bytes, 0);
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024;
    unit++;
  }
  return `${unit === 0 ? amount : amount.toFixed(1)} ${units[unit]}`;
}

/** Minutes and seconds, rounded up so that it never shows zero too early. */
export function clock(ms: number): string {
  const seconds = Math.max(Math.ceil(ms / 1000), 0);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

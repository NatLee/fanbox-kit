import type { TaskState } from '../../core/plan/task.ts';
import type { Place, Scope } from '../../core/route/place.ts';
import type { Filter, PostCondition } from '../../core/select/filter.ts';
import type { Translate } from '../../locales/index.ts';
import {
  isWorking,
  needsAttention,
  type FileView,
  type JobView,
  type Note,
  type Overview,
} from '../../shared/jobs.ts';
import type { Settings } from '../../shared/settings.ts';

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
  const reading = working.find((job) => job.collect === 'collecting' && !job.queued);
  const current = reading ?? working[0];
  if (!current) {
    const ready = overview.jobs.reduce((total, job) => total + job.ready, 0);
    if (ready > 0) return t('summary.ready', { count: String(ready) });
    return overview.jobs.some(needsAttention) ? t('summary.attention') : null;
  }

  if (current.collect !== 'collecting' && overview.hold) return t(`summary.hold.${overview.hold}`);
  const pausedUntil =
    current.collect === 'collecting' ? overview.apiPausedUntil : overview.downloadsPausedUntil;
  if (pausedUntil !== null) return t('summary.paused', { time: clock(pausedUntil - now) });
  if (current.collect === 'collecting') {
    const { read, found } = current.progress;
    if (current.scope.kind === 'post' || found === 0) return t('summary.collecting');
    return t('summary.reading', { read: String(read), found: String(found) });
  }

  const total = sum(working, () => true);
  const settled = sum(working, (state) => FINISHED.has(state));
  return t('summary.saving', { settled: String(settled), total: String(total) });
}

/** How far reading has got. */
export function readingText(job: JobView, t: Translate): string {
  const { read, found, lists } = job.progress;
  if (job.queued) return t('job.queued');
  if (job.scope.kind === 'post') return t('job.collecting');
  const posts = t('job.reading', { read: String(read), found: String(found) });
  return lists > 0 ? `${posts} ${t('job.openLists', { count: String(lists) })}` : posts;
}

export function filesSummary(job: JobView, t: Translate): string {
  const total = String(sum([job], () => true));
  const settled = String(sum([job], (state) => FINISHED.has(state)));
  return t('job.files', { settled, total, shown: String(job.files.length) });
}

export function noteSubject({ subject }: Note): { label: string; address: string } {
  const { creatorId, postId, title } = subject!;
  const creator = `https://www.fanbox.cc/@${encodeURIComponent(creatorId)}`;
  return {
    label: title || postId || creatorId,
    address: postId === null ? creator : `${creator}/posts/${postId}`,
  };
}

const FINISHED = new Set<TaskState>([
  'skipped',
  'packed',
  'done',
  'handed',
  'failed',
  'canceled',
]);

function sum(jobs: JobView[], wanted: (state: TaskState) => boolean): number {
  return jobs
    .flatMap((job) => Object.entries(job.counts) as [TaskState, number][])
    .reduce((total, [state, count]) => total + (wanted(state) ? count : 0), 0);
}

export function noteText({ code, detail }: Note, t: Translate): string {
  switch (code) {
    case 'locked':
      return t('note.locked', { fee: detail });
    case 'filtered':
      return t('note.filtered', { condition: t(`filter.${detail as PostCondition}`) });
    default:
      return detail === '' ? t(`note.${code}`) : `${t(`note.${code}`)} (${detail})`;
  }
}

export function publicationText({ on, from, until }: Filter['published'], t: Translate): string {
  if (!on || (!from && !until)) return t('range.all');
  if (!from) return t('range.through', { until });
  if (!until) return t('range.since', { from });
  return t('range.between', { from, until });
}

/** Names what will not be saved, so that a forgotten setting is noticed. */
export function selectionText({ contents, filter }: Settings, t: Translate): string {
  const active = (Object.keys(filter) as (keyof Filter)[]).filter((key) => filter[key].on);
  const lines: string[] = [];
  if (active.length > 0) {
    const names = active
      .map((key) =>
        key === 'published' ? publicationText(filter.published, t) : t(`filter.${key}`),
      )
      .join(t('list.joint'));
    lines.push(t('selection.filter', { names }));
  }
  const missing: string[] = [];
  if (contents.images === 'none') missing.push(t('contents.images'));
  if (!contents.attachments) missing.push(t('contents.attachments'));
  if (!contents.cover) missing.push(t('contents.cover'));
  if (!contents.body) missing.push(t('contents.body'));
  if (missing.length > 0) {
    lines.push(t('selection.without', { names: missing.join(t('list.joint')) }));
  }
  return lines.join(' ');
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

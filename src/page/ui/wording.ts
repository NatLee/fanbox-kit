import type { Place, Scope } from '../../core/route/place.ts';
import type { Filter, PostCondition } from '../../core/select/filter.ts';
import type { Translate } from '../../locales/index.ts';
import {
  isWorking,
  needsAttention,
  openFiles,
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
    if (overview.jobs.some((job) => job.choosing)) return t('before.ready');
    if (overview.jobs.some((job) => job.pause?.code === 'user')) return t('summary.scanPaused');
    const ready = overview.jobs.reduce((total, job) => total + job.ready, 0);
    if (ready > 0) return t('summary.ready', { count: String(ready) });
    return overview.jobs.some(needsAttention) ? t('summary.attention') : null;
  }

  if (current.collect !== 'collecting' && overview.hold) return t(`summary.hold.${overview.hold}`);
  const pausedUntil =
    current.collect === 'collecting' ? overview.apiPausedUntil : overview.downloadsPausedUntil;
  if (pausedUntil !== null) return t('summary.paused', { time: clock(pausedUntil - now) });
  if (current.collect === 'collecting') {
    const { read, found, lists } = current.progress;
    if (current.scope.kind === 'post') return t('summary.collecting');
    if (lists > 0) {
      return found > 0
        ? t('summary.found', { count: String(found) })
        : t('summary.listing', { count: String(lists) });
    }
    if (!found) return t('job.listing');
    return t('summary.reading', { read: String(read), found: String(found) });
  }

  const { total, settled } = fileCounts(working);
  return t('summary.saving', { settled: String(settled), total: String(total) });
}

/** How far reading has got. */
export function readingText(job: JobView, t: Translate): string {
  const { read, found, lists } = job.progress;
  if (job.queued) return t('job.queued');
  if (job.scope.kind === 'post') return t('job.collecting');
  if (job.pickFirst && lists > 0 && found > 0) return t('summary.found', { count: String(found) });
  if (lists > 0 || !found) return t('job.listing');
  return t('job.reading', { read: String(read), found: String(found) });
}

/** Show the running job first, followed by batches in the order they will run. */
export function queueOrder(jobs: JobView[]): JobView[] {
  const rank = (job: JobView) => job.choosing ? -1 : job.queued ? 1 : isWorking(job) ? 0 : 2;
  return jobs.toSorted((a, b) => rank(a) - rank(b) || (a.queued ? a.id - b.id : 0));
}

export function postLink({ creatorId, postId, title }: NonNullable<Note['subject']>) {
  const creator = `https://www.fanbox.cc/@${encodeURIComponent(creatorId)}`;
  return {
    label: title || postId || creatorId,
    address: postId === null ? creator : `${creator}/posts/${postId}`,
  };
}

/** Count every file task, including archives, even when the visible list is capped. */
function fileCounts(jobs: JobView[]) {
  let total = 0;
  let remaining = 0;
  for (const job of jobs) {
    for (const count of Object.values(job.counts)) total += count;
    remaining += openFiles(job);
  }
  return { total, settled: total - remaining, remaining };
}

type JobPhase =
  | 'choosing'
  | 'reading'
  | 'queued'
  | 'ready'
  | 'saving'
  | 'paused'
  | 'attention'
  | 'done'
  | 'stopped'
  | 'handed'
  | 'packing'
  | 'empty';

/** The percentage measures tasks processed. The phase describes their outcome. */
export function jobProgress(job: JobView, overview: Overview) {
  const { total, settled, remaining } = fileCounts([job]);
  const percent = total === 0 ? 0 : Math.floor((settled * 100) / total);
  const phase = jobPhase(job, overview, remaining);
  return { phase, total, settled, remaining, percent, failed: job.counts.failed };
}

function jobPhase(job: JobView, overview: Overview, remaining: number): JobPhase {
  const { collect, counts } = job;
  if (job.choosing) return 'choosing';
  if (collect === 'collecting') {
    if (job.queued) return 'queued';
    return overview.apiPausedUntil === null ? 'reading' : 'paused';
  }
  if (collect === 'paused') return 'paused';
  if (collect === 'interrupted' || collect === 'failed') return 'attention';
  if (remaining > 0) {
    if (overview.hold || overview.downloadsPausedUntil !== null) return 'paused';
    return job.packing ? 'packing' : 'saving';
  }
  // Files already read can still be saved after the user stopped collecting.
  if (job.ready > 0) return 'ready';
  // Packed files with no open task are still waiting for an unsaved archive.
  if (counts.packed > 0 || needsAttention(job)) return 'attention';
  if (collect === 'stopped' || counts.canceled > 0) return 'stopped';
  if (counts.handed > 0) return 'handed';
  return counts.done + counts.skipped > 0 ? 'done' : 'empty';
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
  if (from === until) return from;
  return t('range.between', { from, until });
}

/** Content switches in the order shown in the settings. */
export function selectedParts(contents: Settings['contents'], all = false) {
  return (['images', 'attachments', 'cover', 'body', 'links', 'comments'] as const).filter(
    (key) => all || (key === 'images' ? contents.images !== 'none' : contents[key]),
  );
}

/** A content switch can be on while the file type filter still excludes those files. */
export function fileTypeNotice(
  { contents, filter }: Pick<Settings, 'contents' | 'filter'>,
  t: Translate,
): string {
  const { on, allowed } = filter.fileType;
  if (!on) return '';
  const lines: string[] = [];
  if (contents.attachments && !allowed.includes('archive')) lines.push(t('filter.noArchives'));
  if ((contents.attachments || contents.images !== 'none') && !allowed.includes('image')) {
    lines.push(t('filter.noImages'));
  }
  return lines.join(' ');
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
  const notice = fileTypeNotice({ contents, filter }, t);
  if (notice) lines.push(notice);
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

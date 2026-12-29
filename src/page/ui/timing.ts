import { downloadInterval, apiInterval, USUAL } from '../../core/pacing/limits.ts';
import type { ReadyFiles, JobView } from '../../shared/jobs.ts';
import type { Settings } from '../../shared/settings.ts';

export const REFERENCE_RATE = 10 * 1024 ** 2;

export function estimateTransfer(files: ReadyFiles, rate: number, seconds?: number): number {
  const remote = Object.entries(files.groups).reduce(
    (n, [kind, count]) => n + (kind === 'text' ? 0 : count), 0,
  );
  return transferMs(remote, files.bytes, rate, seconds);
}

function transferMs(remote: number, bytes: number, rate: number, seconds?: number): number {
  if (remote === 0 || (remote === 1 && bytes === 0)) return 0;
  const interval = downloadInterval(seconds === undefined ? USUAL.downloadIntervalMs : seconds * 1000, .5);
  // Transfers may overlap. The pace and the byte budget are independent constraints.
  return Math.max(Math.max(0, remote - 1) * interval, 1000 * bytes / (rate || REFERENCE_RATE));
}

export function estimateScan(job: Pick<JobView, 'progress' | 'collect' | 'queued'>, seconds?: number): number {
  const { read, found, lists } = job.progress;
  if (lists > 0 || job.queued || found <= read || job.collect !== 'collecting') return 0;
  return estimateReading(found - read, seconds);
}

export function estimateReading(count: number, seconds?: number): number {
  return count * apiInterval(seconds === undefined ? USUAL.apiIntervalMs : 1000 * seconds, .5);
}

export interface Sample {
  pending: number;
  at: number;
  cadence?: number;
}

/** Discard samples across a pause, tab suspension or a new group of downloads. */
export function sampleProgress(last: Sample | null, pending: number, now: number): Sample {
  if (!last || last.pending < pending || now < last.at || now - last.at > 120_000) {
    return { pending, at: now };
  }
  if (pending === last.pending || now - last.at < 1000) return last;
  const cadence = (now - last.at) / (last.pending - pending);
  return { pending, at: now, cadence: last.cadence ? last.cadence * .55 + cadence * .45 : cadence };
}

export function estimateLive(
  job: Pick<JobView, 'files'>, sample: Sample, rate: number, protection?: Settings['protection'],
): number {
  const active = job.files.filter((f) => ['waiting', 'starting', 'moving', 'retrying'].includes(f.state));
  const visible = active.filter((f) => f.kind !== 'archive' && f.kind !== 'text');
  const bytes = visible.reduce((sum, f) => sum + Math.max(0, (f.total ?? 0) - f.received), 0);
  // The overview lists at most 100 tasks. Project only the share that uses the network.
  const unseen = Math.max(0, sample.pending - active.length);
  const pending = visible.length + Math.round(unseen * visible.length / Math.max(1, active.length));
  const pace = transferMs(pending, bytes, rate, protection?.downloadSeconds);
  return Math.max(pace, sample.cadence ? sample.cadence * sample.pending : 0);
}

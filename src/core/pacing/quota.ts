import { formatDate } from '../naming/template.ts';

/** What was received on one day of the user's calendar. */
export interface Quota {
  day: string;
  used: number;
}

export const FRESH_QUOTA: Quota = { day: '', used: 0 };

export function quotaOn(before: Quota, now: number): Quota {
  const day = formatDate(new Date(now), 'YYYY-MM-DD');
  return before.day === day ? before : { day, used: 0 };
}

export interface Transfer {
  size: number | null;
  received: number;
  /** The part of `received` that `used` already contains. */
  counted: number;
}

/**
 * Whether one more file may start. Files under way count with everything they
 * will still bring, as far as that is known.
 */
export function allowsFile(
  { used }: Quota,
  running: Transfer[],
  size: number | null,
  limit: number,
): boolean {
  const expected = running.reduce(
    (sum, file) => sum + Math.max((file.size ?? file.received) - file.counted, 0),
    used,
  );
  if (expected >= limit) return false;
  // A file larger than the limit could otherwise never be saved at all.
  if (expected === 0 && running.length === 0) return true;
  return expected + (size ?? 0) <= limit;
}

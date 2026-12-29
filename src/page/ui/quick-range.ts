import { formatDate } from '../../core/naming/template.ts';
import type { Filter } from '../../core/select/filter.ts';

export const QUICK_DAYS = [
  [1, 'range.one'], [7, 'range.week'], [30, 'range.recent'],
  [90, 'range.quarter'], [365, 'range.year'],
] as const;

/** Calendar days in the user's zone, including the final day even across a DST transition. */
export function quickRange(days: number, end: Date): Filter['published'] {
  const first = new Date(end);
  first.setDate(first.getDate() - days + 1);
  return { on: true, from: formatDate(first, 'YYYY-MM-DD'), until: formatDate(end, 'YYYY-MM-DD') };
}

import { publishedRange, type Filter } from '../select/filter.ts';
import type { ListedPost } from './lists.ts';

/** A request for a list of posts. */
export interface PageStep {
  kind: 'list';
  request: string;
  /** The original pages, when this request asks for several of them at once. */
  pages: string[];
  /** How many entries would cover every joined page in full. */
  atLeast: number;
}

type Published = Filter['published'];

const LIST_LIMIT = 300;
const PAGE_SIZE = /([?&]limit=)(\d+)/;

/** Zero means the request has no known page size. */
export function pageSize(request: string): number {
  return Number(PAGE_SIZE.exec(request)?.[2] ?? 0);
}

/** A pinned post may predate the last page, regardless of the page cursor. */
export function includesPinned(request: string): boolean {
  return /[?&]withPinned=(?:true|1)(&|$)/.test(request);
}

/**
 * Chooses which pages of a creator to ask for. Pages that lie completely
 * outside the publication dates are left out, the others are joined into few
 * large requests.
 */
export function planPages(requests: string[], published: Published): PageStep[] {
  const { start, end } = publishedRange(published);
  const times = requests.map(newestOf);
  const wanted = times.map((newest, index) => {
    const request = requests[index]!;
    // A pinned post can be much older than the other posts on the first page.
    // Keep this page separate because pinned posts may also affect its length.
    if (includesPinned(request) && (newest === null || newest >= start)) return { request, size: 0 };
    // Pages run from new to old, and each address names its newest post.
    const nextNewest = times[index + 1] ?? -Infinity;
    if (newest !== null && (newest < start || nextNewest >= end)) return null;
    // Keep unknown dates as separate requests, preserving gaps between pages.
    return { request, size: newest === null ? 0 : pageSize(request) };
  });

  const steps: PageStep[] = [];
  for (let at = 0; at < wanted.length; ) {
    const entry = wanted[at++];
    if (!entry) continue;
    const { request: first, size } = entry;
    const pages = [first];
    while (size > 0 && wanted[at]?.size === size && (pages.length + 1) * size <= LIST_LIMIT) {
      pages.push(wanted[at++]!.request);
    }
    if (pages.length === 1) {
      steps.push({ kind: 'list', request: first, pages: [], atLeast: 0 });
      continue;
    }
    steps.push({
      kind: 'list',
      request: first.replace(PAGE_SIZE, `$1${size * pages.length}`),
      pages,
      atLeast: size * pages.length,
    });
  }
  return steps;
}

/** Whether everything on the next page is older than the user wants. */
export function isPastRange(next: string, items: ListedPost[], published: Published): boolean {
  const { start } = publishedRange(published);
  const last = items.findLast((item) => !item.pinned);
  const newest = newestOf(next) ?? Date.parse(last?.publishedAt ?? '');
  return newest < start;
}

/** The time in these addresses has no zone; it is Japanese time. */
export function newestOf(request: string): number | null {
  const query = new URLSearchParams(request.split('?')[1] ?? '');
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(
    query.get('firstPublishedDatetime') ?? query.get('maxPublishedDatetime') ?? '',
  );
  if (!match) return null;
  // Check for invalid dates and calendar overflow before applying the JST offset.
  const stamp = `${match[1]}T${match[2]}`;
  const date = new Date(`${stamp}Z`);
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(stamp)) return null;
  return date.getTime() - 9 * 60 * 60 * 1_000;
}

import { publishedRange, type Filter } from '../select/filter.ts';
import type { ListedPost } from './lists.ts';

/** A request for a list of posts. */
export interface PageStep {
  kind: 'list';
  request: string;
  /** The original pages, when this request asks for several of them at once. */
  pages: string[];
  /** Fewer entries than this mean that the larger page size was not accepted. */
  atLeast: number;
}

type Published = Filter['published'];

const LIST_LIMIT = 300;
const PAGE_SIZE = /([?&]limit=)(\d+)/;

/**
 * Chooses which pages of a creator to ask for. Pages that lie completely
 * outside the publication dates are left out, the others are joined into few
 * large requests.
 */
export function planPages(requests: string[], published: Published): PageStep[] {
  const { start, end } = publishedRange(published);
  const wanted = requests.filter((request, index) => {
    // Pages run from new to old, and each address names its newest post.
    const newest = newestOf(request) ?? start;
    const following = requests[index + 1];
    const nextNewest = (following === undefined ? null : newestOf(following)) ?? -Infinity;
    return newest >= start && nextNewest < end;
  });

  const steps: PageStep[] = [];
  for (let at = 0; at < wanted.length; ) {
    const first = wanted[at]!;
    const size = Number(PAGE_SIZE.exec(first)?.[2] ?? 0);
    const together = size > 0 ? Math.max(Math.floor(LIST_LIMIT / size), 1) : 1;
    const pages = wanted.slice(at, at + together);
    at += pages.length;
    if (pages.length === 1) {
      steps.push({ kind: 'list', request: first, pages: [], atLeast: 0 });
      continue;
    }
    steps.push({
      kind: 'list',
      request: first.replace(PAGE_SIZE, `$1${size * pages.length}`),
      pages,
      // Only the last page may be partly empty.
      atLeast: size * (pages.length - 1) + 1,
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
    query.get('maxPublishedDatetime') ?? '',
  );
  return match ? Date.parse(`${match[1]}T${match[2]}+09:00`) : null;
}

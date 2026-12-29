import { readPageRequests, readPostList } from '../core/collect/lists.ts';
import { includesPinned } from '../core/collect/pages.ts';
import { requestOf } from '../core/collect/steps.ts';
import { startOfDay } from '../core/select/filter.ts';
import { callApi, type Line } from './api-client.ts';

interface PostDate {
  postId: string;
  publishedAt: number;
}

export type FirstPost =
  | (PostDate & { kind: 'found'; latest: PostDate })
  | { kind: 'empty' | 'unavailable' | 'login' };

/** Use actual publication dates, since pinned posts can appear out of order. */
export async function findFirstPost(
  line: Line,
  creatorId: string,
  signal: AbortSignal,
): Promise<FirstPost> {
  const unavailable = { kind: 'unavailable' } as const;
  try {
    const index = requestOf({ kind: 'pages', creatorId });
    const answer = await callApi(line, null, index, signal);
    if (signal.aborted) return unavailable;
    if (answer.kind === 'login') return { kind: 'login' };
    if (answer.kind !== 'ok') return unavailable;
    const pages = readPageRequests(answer.json);
    const head = pages[0];
    const tail = pages.at(-1);
    if (!head || !tail) return { kind: 'empty' };

    // The first page often includes pinned posts. Read each original page only once.
    const targets = new Set([tail, head, ...pages.filter(includesPinned)]);
    let first: PostDate | undefined;
    let latest: PostDate | undefined;
    for (const request of targets) {
      const query = new URLSearchParams(request.split('?')[1]);
      const target = query.get('creatorId');
      if (!request.startsWith('post.listCreator?') || (target && target !== creatorId)) {
        return unavailable;
      }
      const result = await callApi(line, null, request, signal);
      if (signal.aborted) return unavailable;
      if (result.kind === 'login') return { kind: 'login' };
      if (result.kind !== 'ok') return unavailable;
      const { items, broken } = readPostList(result.json);
      if (broken || !items.length) return unavailable;
      for (const item of items) {
        const publishedAt = Date.parse(item.publishedAt);
        if (item.creator.id && item.creator.id !== creatorId) return unavailable;
        // Date.parse alone silently normalizes impossible dates such as February 30.
        if (!Number.isFinite(publishedAt) || startOfDay(item.publishedAt.slice(0, 10), 0) === null) {
          return unavailable;
        }
        const entry = { postId: item.id, publishedAt };
        if (!first || publishedAt < first.publishedAt) first = entry;
        if (!latest || publishedAt > latest.publishedAt) latest = entry;
      }
    }
    return first && latest ? { kind: 'found', ...first, latest } : unavailable;
  } catch {
    return unavailable;
  }
}

import { readPageRequests, readPostList } from '../core/collect/lists.ts';
import { includesPinned } from '../core/collect/pages.ts';
import { requestOf } from '../core/collect/steps.ts';
import { callApi, type Line } from './api-client.ts';

export type FirstPost =
  | { kind: 'found'; postId: string; publishedAt: number }
  | { kind: 'empty' | 'unavailable' | 'login' };

/** The cursor describes the newest post of a page. Only its items tell us the oldest. */
export async function findFirstPost(
  line: Line,
  creatorId: string,
  signal: AbortSignal,
): Promise<FirstPost> {
  const unavailable = { kind: 'unavailable' } as const;
  try {
    const index = requestOf({ kind: 'pages', creatorId });
    const answer = await callApi(line, null, index, signal);
    if (answer.kind === 'login') return { kind: 'login' };
    if (answer.kind !== 'ok') return unavailable;
    const pages = readPageRequests(answer.json);
    const last = pages.at(-1);
    if (!last) return { kind: 'empty' };

    // Pinned entries can be older than everything on the last page.
    const targets = new Set([last, ...pages.filter(includesPinned)]);
    let first: FirstPost = unavailable;
    for (const request of targets) {
      const query = new URLSearchParams(request.split('?')[1]);
      const target = query.get('creatorId');
      if (!request.startsWith('post.listCreator?') || (target && target !== creatorId)) {
        return unavailable;
      }
      const result = await callApi(line, null, request, signal);
      if (result.kind === 'login') return { kind: 'login' };
      if (result.kind !== 'ok') return unavailable;
      const { items, broken } = readPostList(result.json);
      if (broken || !items.length) return unavailable;
      for (const item of items) {
        const publishedAt = Date.parse(item.publishedAt);
        if (!Number.isFinite(publishedAt) || (item.creator.id && item.creator.id !== creatorId)) {
          return unavailable;
        }
        if (first.kind !== 'found' || publishedAt < first.publishedAt) {
          first = { kind: 'found', publishedAt, postId: item.id };
        }
      }
    }
    return first;
  } catch {
    return unavailable;
  }
}

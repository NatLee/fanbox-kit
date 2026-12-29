import { readComments, type CommentPage } from '../fanbox/comments.ts';
import type { HtmlNode } from '../fanbox/legacy-html.ts';
import type { Post } from '../fanbox/post.ts';
import { readPost } from '../fanbox/read-post.ts';
import type { Scope } from '../route/place.ts';
import type { Filter } from '../select/filter.ts';
import {
  readCreatorNumber,
  readFollowing,
  readPageRequests,
  readPostList,
  type PostList,
} from './lists.ts';
import { isPastRange, pageSize, planPages, type PageStep } from './pages.ts';

/**
 * Collecting is a list of steps, each answered by one API request. An answer
 * can lead to further steps. Because the open steps are stored, any page can
 * continue where another one ended.
 */
export type Step =
  | { kind: 'following' }
  /** Looks up the number of a creator, which lists of tagged posts need. */
  | { kind: 'creator'; creatorId: string; tag: string }
  | { kind: 'pages'; creatorId: string }
  /** Previous links travel with the step so a resumed list cannot loop. */
  | (PageStep & { previous?: string[] })
  | { kind: 'post'; postId: string }
  /** One page of the comments of a post that was read before. */
  | { kind: 'comments'; postId: string; request: string };

export type Answer =
  | ({ kind: 'comments' } & CommentPage)
  | { kind: 'following'; creatorIds: string[] }
  | { kind: 'creator'; number: string }
  | { kind: 'pages'; requests: string[] }
  | ({ kind: 'list' } & PostList)
  | { kind: 'post'; post: Post };

/** The most posts one list request can return. */
const LIST_LIMIT = 300;
/** Larger pages may work, but that is not known. */
const COMMENTS_PER_PAGE = 10;

export function firstStep(scope: Scope): Step {
  switch (scope.kind) {
    case 'post':
      return { kind: 'post', postId: scope.postId };
    case 'creator':
      return { kind: 'pages', creatorId: scope.creatorId };
    case 'tag':
      return { kind: 'creator', creatorId: scope.creatorId, tag: scope.tag };
    case 'supporting':
      return listStep(`post.listSupporting?limit=${LIST_LIMIT}`);
    case 'following':
      return { kind: 'following' };
  }
}

export function requestOf(step: Step): string {
  switch (step.kind) {
    case 'following':
      return 'creator.listFollowing';
    case 'creator':
      return `creator.get?creatorId=${encodeURIComponent(step.creatorId)}`;
    case 'pages':
      return `post.paginateCreator?creatorId=${encodeURIComponent(step.creatorId)}`;
    case 'list':
    case 'comments':
      return step.request;
    case 'post':
      return `post.info?postId=${encodeURIComponent(step.postId)}`;
  }
}

/** Throws when the answer does not have the expected shape. */
export function readAnswer(
  step: Step,
  json: unknown,
  parseHtml: (html: string) => HtmlNode,
): Answer {
  switch (step.kind) {
    case 'following':
      return { kind: 'following', creatorIds: readFollowing(json) };
    case 'creator':
      return { kind: 'creator', number: readCreatorNumber(json) };
    case 'pages':
      return { kind: 'pages', requests: readPageRequests(json) };
    case 'list':
      return { kind: 'list', ...readPostList(json) };
    case 'post':
      return { kind: 'post', post: readPost(json, parseHtml) };
    case 'comments':
      return { kind: 'comments', ...readComments(json) };
  }
}

/** The first page of comments, or null when it is known that there are none. */
export function firstComments(post: Post): string | null {
  if (!post.accessible || post.commentCount === 0) return null;
  const postId = encodeURIComponent(post.id);
  return `post.getComments?postId=${postId}&offset=0&limit=${COMMENTS_PER_PAGE}`;
}

export function nextComments(request: string, page: CommentPage): string | null {
  // A page without comments, or one that leads to itself, would never end.
  return page.comments.length === 0 || page.next === request ? null : page.next;
}

/** The further list requests an answer leads to. Posts are handled separately. */
export function stepsAfter(step: Step, answer: Answer, filter: Filter): Step[] {
  if (step.kind === 'following' && answer.kind === 'following') {
    return answer.creatorIds.map((creatorId) => ({ kind: 'pages', creatorId }));
  }
  if (step.kind === 'creator' && answer.kind === 'creator') {
    const { number } = answer;
    const tag = encodeURIComponent(step.tag);
    return [listStep(`post.listTagged?userId=${encodeURIComponent(number)}&tag=${tag}`)];
  }
  if (answer.kind === 'pages') return planPages(answer.requests, filter.published);
  if (step.kind === 'list' && answer.kind === 'list') {
    if (step.pages.length > 0) {
      // A short last page and a server cap look alike. Check every incomplete page.
      // Stored steps may count only the first entry on the last page in atLeast.
      const expected = Math.max(step.atLeast, pageSize(step.request));
      const received = answer.items.length + answer.broken;
      if (received < expected) {
        const covered = Math.floor(received / (expected / step.pages.length));
        return singlePages(step, covered);
      }
    }
    const { next, items, broken } = answer;
    // Unreadable entries still count as a page. Later pages may be fine.
    if (next === null || (items.length === 0 && broken === 0)) return [];
    const previous = step.previous ?? [];
    if (next === step.request || previous.includes(next)) return [];
    if (isPastRange(next, items, filter.published)) return [];
    return [{ ...listStep(next), previous: [...previous, step.request] }];
  }
  return [];
}

/** Original pages that were not fully covered by a larger request. */
export function singlePages(step: PageStep, covered = 0): Step[] {
  return step.pages.slice(covered).map(listStep);
}

function listStep(request: string): PageStep {
  return { kind: 'list', request, pages: [], atLeast: 0 };
}

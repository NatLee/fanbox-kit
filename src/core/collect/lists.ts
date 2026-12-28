import { readSummary, type PostSummary } from '../fanbox/read-post.ts';
import { fields, records, text } from '../fanbox/values.ts';

export interface ListedPost extends PostSummary {
  /** The user may not see it, so asking for its content is pointless. */
  restricted: boolean;
  /** Shown first regardless of its date. */
  pinned: boolean;
}

export interface PostList {
  items: ListedPost[];
  /** Entries that could not be read. */
  broken: number;
  next: string | null;
}

export class UnreadableList extends Error {
  override name = 'UnreadableList';
}

const API = 'https://api.fanbox.cc/';
const REQUEST = /^(post|creator)\.[A-Za-z]+(\?|$)/;

/** Turns an address given by the API into a request, if it stays on the API. */
export function toRequest(address: string): string | null {
  if (!address.startsWith(API)) return null;
  const request = address.slice(API.length);
  return REQUEST.test(request) ? request : null;
}

export function readPostList(json: unknown): PostList {
  const body = bodyOf(json);
  const entries = body['posts'] ?? body['items'];
  if (!Array.isArray(entries)) throw new UnreadableList('no list of posts in the answer');

  const items: ListedPost[] = [];
  for (const entry of records(entries)) {
    try {
      items.push({
        ...readSummary(entry),
        restricted: entry['isRestricted'] === true,
        pinned: entry['isPinned'] === true,
      });
    } catch {
      // Counted below.
    }
  }

  const address = text(body['nextUrl']);
  const next = toRequest(address);
  if (address !== '' && next === null) throw new UnreadableList('unknown address of the next page');
  return { items, broken: entries.length - items.length, next };
}

export function readPageRequests(json: unknown): string[] {
  const addresses = bodyOf(json)['pageUrls'];
  if (!Array.isArray(addresses)) throw new UnreadableList('no pages in the answer');
  return addresses.map((address) => {
    const request = toRequest(text(address));
    if (request === null) throw new UnreadableList('unknown address of a page');
    return request;
  });
}

export function readFollowing(json: unknown): string[] {
  const creators = bodyOf(json)['creators'];
  if (!Array.isArray(creators)) throw new UnreadableList('no creators in the answer');
  const ids = records(creators).map((creator) => text(creator['creatorId']));
  return [...new Set(ids.filter((id) => id !== ''))];
}

export function readCreatorNumber(json: unknown): string {
  const number = text(fields(bodyOf(json)['user'])?.['userId']);
  if (number === '') throw new UnreadableList('no creator number in the answer');
  return number;
}

function bodyOf(json: unknown): Record<string, unknown> {
  const body = fields(fields(json)?.['body']);
  if (!body) throw new UnreadableList('empty answer');
  return body;
}

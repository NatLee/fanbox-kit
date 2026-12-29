import type { RawAnswer } from '../../src/page/api-client.ts';
import { image } from './fanbox.ts';
import type { World } from './world.ts';

export interface SitePost {
  id: number;
  creatorId: string;
  at: number;
  title: string;
  fee: number;
  restricted: boolean;
  tags: string[];
}

export interface LoggedRequest {
  request: string;
  start: number;
  end: number;
  /** Answered in a way that does not call for a cooldown. */
  good: boolean;
}

const HOUR = 3_600_000;
const NUMBERS: Record<string, string> = { mira: '77', noor: '88' };

/** A small imitation of the Fanbox API that writes down what it is asked. */
export class Site {
  posts: SitePost[] = [];
  following = ['mira', 'noor'];
  /** Number of comments by post ID. */
  comments: Record<number, number> = {};
  log: LoggedRequest[] = [];
  /** The most posts one answer contains, whatever is asked for. */
  mostPerList = 300;
  /** Lets chosen requests fail. */
  trouble: (request: string, attempt: number) => RawAnswer | null = () => null;
  readonly #world: World;

  constructor(world: World) {
    this.#world = world;
  }

  /** One post per hour, the newest at the current time. */
  fill(creatorId: string, count: number, firstId: number): void {
    for (let i = 0; i < count; i++) {
      this.posts.push({
        id: firstId + i,
        creatorId,
        at: this.#world.now() - (count - i) * HOUR,
        title: `${creatorId} ${i}`,
        fee: 0,
        restricted: false,
        tags: i % 2 === 0 ? ['even'] : [],
      });
    }
  }

  send = async (request: string): Promise<RawAnswer> => {
    const attempt = this.log.filter((entry) => entry.request === request).length + 1;
    const entry = { request, start: this.#world.now(), end: Infinity, good: false };
    this.log.push(entry);
    await this.#world.sleep(400);
    entry.end = this.#world.now();
    const failure = this.trouble(request, attempt);
    entry.good = failure?.outcome !== 'failed' && failure?.outcome !== 'login';
    if (failure) return failure;
    const body = this.#answer(request);
    return body
      ? { outcome: 'ok', json: { body }, detail: 'HTTP 200' }
      : { outcome: 'missing', json: null, detail: 'HTTP 404' };
  };

  /** How often posts themselves were asked for, by ID. */
  readPosts(): number[] {
    return this.log
      .filter(({ request, good }) => good && request.startsWith('post.info'))
      .map(({ request }) => Number(new URLSearchParams(request.split('?')[1]).get('postId')));
  }

  requests(name: string): string[] {
    return this.log.map(({ request }) => request).filter((request) => request.startsWith(name));
  }

  #answer(request: string): unknown {
    const [name, query] = request.split('?') as [string, string?];
    const values = new URLSearchParams(query);
    const creatorId = values.get('creatorId');
    switch (name) {
      case 'creator.listFollowing':
        return { creators: this.following.map((id) => ({ creatorId: id })) };
      case 'creator.get':
        return creatorId && NUMBERS[creatorId]
          ? { creatorId, user: { userId: NUMBERS[creatorId] } }
          : null;
      case 'post.paginateCreator': {
        const all = this.#newest((post) => post.creatorId === creatorId);
        if (all.length === 0) return creatorId === 'nobody' ? null : { pageUrls: [] };
        const pageUrls = [];
        for (let at = 0; at < all.length; at += 10) {
          pageUrls.push(this.#pageUrl(name, `creatorId=${creatorId}&`, all[at]!, 10));
        }
        return { pageUrls };
      }
      case 'post.listCreator':
        return { posts: this.#page(values, (post) => post.creatorId === creatorId).items };
      case 'post.listSupporting':
        return this.#chain(name, '', values, () => true);
      case 'post.listTagged': {
        const [tag, userId] = [values.get('tag')!, values.get('userId')!];
        const same = (post: SitePost) =>
          NUMBERS[post.creatorId] === userId && post.tags.includes(tag);
        const fixed = `userId=${userId}&tag=${encodeURIComponent(tag)}&`;
        return this.#chain(name, fixed, values, same);
      }
      case 'post.info': {
        const post = this.posts.find(({ id }) => id === Number(values.get('postId')));
        if (!post) return null;
        const body = post.restricted ? null : { text: '', images: [image(`i${post.id}`)] };
        return { post: { ...this.#listed(post), body } };
      }
      case 'post.getComments': {
        const postId = Number(values.get('postId'));
        const from = Number(values.get('offset'));
        const total = this.comments[postId] ?? 0;
        const items = Array.from({ length: Math.min(10, total - from) }, (_, i) => ({
          id: String(postId * 1_000 + from + i),
          parentCommentId: '0',
          body: `comment ${from + i}`,
          user: { name: 'reader' },
          replies: [],
        }));
        const next = `https://api.fanbox.cc/${name}?postId=${postId}&offset=${from + 10}&limit=10`;
        return { commentList: { items, nextUrl: from + 10 < total ? next : null } };
      }
      default:
        throw new Error(`unexpected request: ${request}`);
    }
  }

  #newest(wanted: (post: SitePost) => boolean): SitePost[] {
    return this.posts.filter(wanted).sort((a, b) => b.at - a.at || b.id - a.id);
  }

  #page(values: URLSearchParams, wanted: (post: SitePost) => boolean) {
    const limit = Math.min(Number(values.get('limit') ?? 10), this.mostPerList);
    const newest = values.get('firstPublishedDatetime') ?? values.get('maxPublishedDatetime');
    const from = newest ? Date.parse(`${newest.replace(' ', 'T')}+09:00`) : Infinity;
    const maxId = Number(values.get('firstId') ?? values.get('maxId') ?? Infinity);
    const rest = this.#newest(wanted).filter(
      ({ at, id }) => at < from || (at === from && id <= maxId),
    );
    const items = rest.slice(0, limit).map((post) => this.#listed(post));
    return { items, next: rest[limit] ?? null, limit };
  }

  #chain(
    name: string,
    fixed: string,
    values: URLSearchParams,
    wanted: (post: SitePost) => boolean,
  ) {
    const { items, next, limit } = this.#page(values, wanted);
    return { items, nextUrl: next && this.#pageUrl(name, fixed, next, limit) };
  }

  #pageUrl(name: string, fixed: string, first: SitePost, limit: number): string {
    const time = new Date(first.at + 9 * HOUR).toISOString().slice(0, 19).replace('T', ' ');
    const list = name === 'post.paginateCreator' ? 'post.listCreator' : name;
    const prefix = list === 'post.listCreator' ? 'first' : 'max';
    const cursor = `${prefix}PublishedDatetime=${encodeURIComponent(time)}&${prefix}Id=${first.id}`;
    return `https://api.fanbox.cc/${list}?${fixed}${cursor}&limit=${limit}`;
  }

  #listed(post: SitePost) {
    return {
      id: String(post.id),
      title: post.title,
      feeRequired: post.fee,
      publishedDatetime: new Date(post.at).toISOString(),
      tags: post.tags,
      isRestricted: post.restricted,
      user: { userId: NUMBERS[post.creatorId], name: post.creatorId },
      creatorId: post.creatorId,
      commentCount: this.comments[post.id] ?? 0,
      coverImageUrl: `https://pixiv.pximg.net/c/1200x630/fanbox/${post.id}.jpeg`,
    };
  }
}

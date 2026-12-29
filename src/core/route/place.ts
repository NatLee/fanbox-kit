/** What the user is looking at, derived from the address alone. */
export type Place =
  | { kind: 'post'; creatorId: string; postId: string }
  | { kind: 'creator'; creatorId: string }
  | { kind: 'tag'; creatorId: string; tag: string }
  | { kind: 'home' }
  | { kind: 'supporting' }
  | { kind: 'following' }
  | { kind: 'elsewhere' };

/** What can be collected from a place. */
export type Scope =
  | { kind: 'post'; creatorId: string; postId: string }
  | { kind: 'creator'; creatorId: string }
  | { kind: 'tag'; creatorId: string; tag: string }
  | { kind: 'supporting' }
  | { kind: 'following' };

const ELSEWHERE: Place = { kind: 'elsewhere' };
const CREATOR_ID = /^[a-z0-9][a-z0-9_-]*$/i;
const NOT_CREATORS = new Set(['www', 'api', 'downloads']);

export function readPlace(address: string): Place {
  if (!URL.canParse(address)) return ELSEWHERE;
  const url = new URL(address);
  if (url.protocol !== 'https:') return ELSEWHERE;

  const path = splitPath(url.pathname);

  if (url.hostname === 'www.fanbox.cc' || url.hostname === 'fanbox.cc') {
    const [first, ...rest] = path;
    if (first?.startsWith('@')) return withinCreator(first.slice(1), rest);
    return readFeed(path);
  }

  const labels = url.hostname.split('.');
  const [creatorId, ...domain] = labels;
  if (!creatorId || domain.join('.') !== 'fanbox.cc' || NOT_CREATORS.has(creatorId)) {
    return ELSEWHERE;
  }
  return withinCreator(creatorId, path);
}

export function scopesAt(place: Place): Scope[] {
  switch (place.kind) {
    case 'home':
      return [{ kind: 'supporting' }, { kind: 'following' }];
    case 'post':
    case 'tag':
      return [place, { kind: 'creator', creatorId: place.creatorId }];
    case 'elsewhere':
      return [];
    default:
      return [place];
  }
}

export function samePlace(a: Place, b: Place): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function withinCreator(creatorId: string, path: string[]): Place {
  if (!CREATOR_ID.test(creatorId)) return ELSEWHERE;
  const [section, value] = path;
  if (section === 'posts' && value && /^\d+$/.test(value)) {
    return { kind: 'post', creatorId, postId: value };
  }
  if (section === 'tags' && value) return { kind: 'tag', creatorId, tag: value };
  return { kind: 'creator', creatorId };
}

function readFeed(path: string[]): Place {
  const [section, list] = path;
  if (section === undefined) return { kind: 'home' };
  if (section !== 'home' && section !== 'creators') return ELSEWHERE;
  if (list === 'supporting' || list === 'following') return { kind: list };
  return section === 'home' && list === undefined ? { kind: 'home' } : ELSEWHERE;
}

function splitPath(pathname: string): string[] {
  return pathname.split('/').filter(Boolean).map(decode);
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

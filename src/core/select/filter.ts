import type { Asset } from '../fanbox/post.ts';
import { fileTypeOf, type FileType } from './file-type.ts';

/** Every condition can be switched on by itself; those that are must all hold. */
export interface Filter {
  fileType: { on: boolean; allowed: FileType[] };
  /** The range only concerns paid posts. */
  fee: { on: boolean; free: boolean; paid: boolean; min: number | null; max: number | null };
  /** Whole days in the user's time zone, as YYYY-MM-DD, both included. */
  published: { on: boolean; from: string; until: string };
  postId: { on: boolean; from: string; until: string };
  title: TextCondition;
  /** Only concerns attachments, since images have no name of their own. */
  attachmentName: TextCondition;
}

/** At least one of `include`, unless it is empty, and none of `exclude`. */
export interface TextCondition {
  on: boolean;
  include: string[];
  exclude: string[];
}

export const NO_FILTER: Filter = {
  fileType: { on: false, allowed: ['image', 'video', 'audio', 'archive', 'design', 'other'] },
  fee: { on: false, free: true, paid: true, min: null, max: null },
  published: { on: false, from: '', until: '' },
  postId: { on: false, from: '', until: '' },
  title: { on: false, include: [], exclude: [] },
  attachmentName: { on: false, include: [], exclude: [] },
};

export type PostCondition = 'fee' | 'published' | 'postId' | 'title';

/** What a list of posts already tells about each of them. */
export interface PostFacts {
  id: string;
  title: string;
  fee: number;
  publishedAt: string;
}

/** The first condition a post fails, or null when it should be saved. */
export function rejectPost(filter: Filter, post: PostFacts): PostCondition | null {
  const { fee, published, postId, title } = filter;
  if (fee.on && !allowsFee(fee, post.fee)) return 'fee';
  if (published.on && !isWithinDays(published, post.publishedAt)) return 'published';
  if (postId.on && !isWithinIds(postId, post.id)) return 'postId';
  if (title.on && !allowsText(title, post.title)) return 'title';
  return null;
}

export function allowsAsset(filter: Filter, asset: Asset): boolean {
  const { fileType, attachmentName } = filter;
  if (fileType.on) {
    const type = asset.kind === 'image' ? 'image' : fileTypeOf(asset.extension);
    if (!fileType.allowed.includes(type)) return false;
  }
  if (attachmentName.on && asset.kind === 'file') {
    const suffix = asset.extension === '' ? '' : `.${asset.extension}`;
    return allowsText(attachmentName, asset.name + suffix);
  }
  return true;
}

function allowsFee(condition: Filter['fee'], fee: number): boolean {
  if (fee === 0) return condition.free;
  const { min, max } = condition;
  return condition.paid && (min === null || fee >= min) && (max === null || fee <= max);
}

/** A post without a readable date cannot be shown to be within the range. */
function isWithinDays(condition: Filter['published'], publishedAt: string): boolean {
  const time = Date.parse(publishedAt);
  if (Number.isNaN(time)) return condition.from === '' && condition.until === '';
  const { start, end } = publishedRange(condition);
  return time >= start && time < end;
}

/** From `start` up to, but not including, `end`. Infinite where nothing is set. */
export function publishedRange({ on, from, until }: Filter['published']): {
  start: number;
  end: number;
} {
  return {
    start: (on ? startOfDay(from, 0) : null) ?? -Infinity,
    end: (on ? startOfDay(until, 1) : null) ?? Infinity,
  };
}

/** Local midnight, `later` days after the given one. */
export function startOfDay(day: string, later: number): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [year, month, date] = match.slice(1).map(Number) as [number, number, number];
  return new Date(year, month - 1, date + later).getTime();
}

function isWithinIds({ from, until }: Filter['postId'], id: string): boolean {
  if (!/^\d+$/.test(id)) return false;
  const number = BigInt(id);
  return (
    (!/^\d+$/.test(from) || number >= BigInt(from)) &&
    (!/^\d+$/.test(until) || number <= BigInt(until))
  );
}

function allowsText({ include, exclude }: TextCondition, text: string): boolean {
  const whole = comparable(text);
  const contains = (part: string) => whole.includes(comparable(part));
  const wanted = include.filter((part) => part.trim() !== '');
  const unwanted = exclude.filter((part) => part.trim() !== '');
  return (wanted.length === 0 || wanted.some(contains)) && !unwanted.some(contains);
}

/** Also treats full-width and half-width characters as the same. */
function comparable(text: string): string {
  return text.normalize('NFKC').toLowerCase();
}

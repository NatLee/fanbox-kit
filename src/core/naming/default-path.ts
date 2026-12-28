import type { Post } from '../fanbox/post.ts';
import { cleanName } from './clean.ts';

/**
 * The default names of docs/architecture.md, section 6, until templates exist:
 * creator / date title / index, plus the original name for attachments.
 */
export function defaultPath(
  post: Post,
  index: number,
  file: { name: string; extension: string },
): string[] {
  const creator = cleanName(post.creator.name, { characters: 40, bytes: 120 });
  const folder = cleanName(`${localDate(post.publishedAt)} ${post.title}`, {
    characters: 66,
    bytes: 180,
  });
  const number = String(index).padStart(3, '0');
  const name = cleanName(`${number} ${file.name}`, { characters: 55, bytes: 160 });
  const suffix = file.extension === '' ? '' : `.${file.extension}`;
  return [creator || 'fanbox', folder || post.id, `${name}${suffix}`];
}

/** For browsers that cannot create folders. */
export function flatName(path: string[]): string {
  return path.join(' - ');
}

function localDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const two = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

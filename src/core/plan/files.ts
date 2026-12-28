import { fileNameOf, isFanboxFile } from '../fanbox/addresses.ts';
import type { Post } from '../fanbox/post.ts';
import { defaultPath } from '../naming/default-path.ts';
import type { PlannedFile } from './task.ts';

/** Everything of a post that is saved as a file, cover first. */
export function planFiles(post: Post): PlannedFile[] {
  const files: PlannedFile[] = [];

  if (post.cover) {
    const { original, reduced } = post.cover;
    const { extension } = fileNameOf(original);
    files.push({
      assetKey: `cover:${post.id}:${new URL(original).pathname}`,
      kind: 'cover',
      urls: original === reduced ? [original] : [original, reduced],
      path: defaultPath(post, 0, { name: '', extension }),
      size: null,
    });
  }

  post.assets.forEach((asset, at) => {
    files.push({
      assetKey: `${asset.kind}:${asset.id}`,
      kind: asset.kind,
      urls: [asset.url],
      path: defaultPath(post, at + 1, {
        name: asset.kind === 'file' ? asset.name : '',
        extension: asset.extension,
      }),
      size: asset.size,
    });
  });

  // Posts arrive from a content script, so the addresses are checked once more.
  return files
    .filter((file) => file.urls.every(isFanboxFile))
    // The browser reports addresses in this form, and we look them up by it.
    .map((file) => ({ ...file, urls: file.urls.map((url) => new URL(url).href) }));
}

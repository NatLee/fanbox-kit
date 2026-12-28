import { fileNameOf, isFanboxFile } from '../fanbox/addresses.ts';
import type { Asset, Post } from '../fanbox/post.ts';
import { makeUnique, renderPath, type Layout } from '../naming/render.ts';
import type { Template } from '../naming/template.ts';
import { allowsAsset, type Filter } from '../select/filter.ts';
import type { PlannedFile } from './task.ts';

/** Which parts of a post are saved. */
export interface Contents {
  images: 'original' | 'reduced' | 'none';
  attachments: boolean;
  cover: boolean;
}

export interface PlanOptions {
  contents: Contents;
  filter: Filter;
  naming: { images: Template; others: Template };
  layout: Layout;
  grabbedAt: number;
}

export interface Plan {
  files: PlannedFile[];
  /** Files of the post that the filter or the chosen contents leave out. */
  leftOut: number;
}

/**
 * Everything of a post that is saved as a file, cover first. The preview uses
 * this too, so it cannot show anything else than what will be saved.
 *
 * `taken` holds the paths used so far, across all posts of a job.
 */
export function planFiles(post: Post, options: PlanOptions, taken: Set<string>): Plan {
  const { contents, filter, naming, layout, grabbedAt } = options;
  const files: PlannedFile[] = [];

  const add = (
    file: Pick<PlannedFile, 'assetKey' | 'kind' | 'urls' | 'size'>,
    facts: { index: number; name: string; extension: string },
  ) => {
    // Posts arrive from a content script, so the addresses are checked once more.
    if (!file.urls.every(isFanboxFile)) return;
    const template = file.kind === 'file' ? naming.others : naming.images;
    const path = renderPath(
      template,
      {
        creator: post.creator,
        post: { ...post, date: new Date(post.publishedAt) },
        grabbedAt: new Date(grabbedAt),
        file: facts,
      },
      layout,
    );
    const unique = makeUnique(path, facts.extension, taken);
    files.push({
      ...file,
      // The browser reports addresses in this form, and we look them up by it.
      urls: file.urls.map((url) => new URL(url).href),
      path: unique,
      renamed: unique !== path,
    });
  };

  if (post.cover && contents.cover) {
    const { original, reduced } = post.cover;
    const { name, extension } = fileNameOf(original);
    const assetKey = `cover:${post.id}:${new URL(original).pathname}`;
    const urls = original === reduced ? [original] : [original, reduced];
    add({ assetKey, kind: 'cover', urls, size: null }, { index: 0, name, extension });
  }

  let leftOut = 0;
  // Numbered before anything is left out, so that a filter never moves numbers.
  post.assets.forEach((asset, at) => {
    if (!isWanted(asset, contents) || !allowsAsset(filter, asset)) {
      leftOut++;
      return;
    }
    const reduced = asset.kind === 'image' && contents.images === 'reduced' && asset.reducedUrl;
    const url = reduced || asset.url;
    const extension = (reduced && fileNameOf(reduced).extension) || asset.extension;
    add(
      {
        assetKey: `${reduced ? 'reduced' : asset.kind}:${asset.id}`,
        kind: asset.kind,
        urls: [url],
        size: asset.size,
      },
      { index: at + 1, name: asset.name, extension },
    );
  });

  return { files, leftOut };
}

function isWanted(asset: Asset, contents: Contents): boolean {
  return asset.kind === 'image' ? contents.images !== 'none' : contents.attachments;
}

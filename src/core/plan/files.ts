import { fingerprint } from '../document/fingerprint.ts';
import { bodyAsHtml, commentsAsHtml, mediaPlayerFor, type ReadingOrder } from '../document/html.ts';
import { collectLinks } from '../document/links.ts';
import { bodyAsText, commentsAsText, linksAsText, type SavedPaths } from '../document/plain.ts';
import type { Words } from '../document/words.ts';
import { fileNameOf, isFanboxFile } from '../fanbox/addresses.ts';
import { assetReference, type Asset, type Block, type Post } from '../fanbox/post.ts';
import { makeUnique, renderPath, type Layout } from '../naming/render.ts';
import type { Template } from '../naming/template.ts';
import { allowsAsset, type Filter } from '../select/filter.ts';
import type { PlannedFile, TextContent } from './task.ts';

/** Which parts of a post are saved. */
export interface Contents {
  images: 'original' | 'reduced' | 'none';
  attachments: boolean;
  cover: boolean;
  body: boolean;
  links: boolean;
  comments: boolean;
  /** For the body and the comments. */
  textFormat: 'html' | 'text';
}

/** What to save, which is fixed when a job begins. */
export interface Selection {
  contents: Contents;
  filter: Filter;
}

/** How files are named and arranged, which is decided when saving begins. */
export interface Arrangement {
  naming: { images: Template; others: Template };
  layout: Layout;
  words: Words;
}

export type PlanOptions = Selection & Arrangement & { grabbedAt: number };

type TextPart = 'body' | 'links' | 'comments';

/** A file that will be saved, before it has a name. */
interface Chosen {
  assetKey: string;
  kind: PlannedFile['kind'];
  urls: string[];
  size: number | null;
  index: number;
  name: string;
  extension: string;
  asset: Asset | null;
  text: TextPart | null;
}

export interface Choice {
  files: Chosen[];
  /** Files of the post that the filter or the chosen contents leave out. */
  leftOut: number;
}

/** Everything of a post that is saved as a file, cover first. */
export function chooseFiles(post: Post, { contents, filter }: Selection): Choice {
  const files: Chosen[] = [];
  const add = (file: Partial<Chosen> & Pick<Chosen, 'assetKey' | 'kind' | 'index'>) => {
    const urls = file.urls ?? [];
    // Posts arrive from a content script, so the addresses are checked once more.
    if (!urls.every(isFanboxFile)) return;
    files.push({ name: '', extension: '', size: null, asset: null, text: null, ...file, urls });
  };

  if (post.cover && contents.cover) {
    const { original, reduced } = post.cover;
    add({
      assetKey: `cover:${post.id}:${new URL(original).pathname}`,
      kind: 'cover',
      index: 0,
      urls: original === reduced ? [original] : [original, reduced],
      ...fileNameOf(original),
    });
  }

  let leftOut = 0;
  // Numbered before anything is left out, so that a filter never moves numbers.
  post.assets.forEach((asset, at) => {
    if (!isWanted(asset, contents) || !allowsAsset(filter, asset)) {
      leftOut++;
      return;
    }
    const reduced = asset.kind === 'image' && contents.images === 'reduced' && asset.reducedUrl;
    add({
      assetKey: `${reduced ? 'reduced' : asset.kind}:${asset.id}`,
      kind: asset.kind,
      index: at + 1,
      urls: [reduced || asset.url],
      name: asset.name,
      extension: (reduced && fileNameOf(reduced).extension) || asset.extension,
      size: asset.size,
      asset,
    });
  });

  const extension = contents.textFormat === 'html' ? 'html' : 'txt';
  const addText = (text: TextPart, place: number, source: unknown, extension: string) => {
    const assetKey = `${text}:${post.id}:${extension}:${fingerprint(JSON.stringify(source))}`;
    add({ assetKey, kind: 'text', index: post.assets.length + place, text, extension });
  };
  const playable = contents.textFormat === 'html' && files.some(
    (file) => file.kind === 'file' && mediaPlayerFor(file.extension) !== null,
  );
  if (contents.body && (playable || post.blocks.some(saysSomething))) {
    const identity = [post.title, bodyForHistory(post)];
    // A previously saved text with plain links is different from a page with players.
    if (playable) identity.push('media');
    addText('body', 1, identity, extension);
  }
  const links = contents.links ? collectLinks(post.blocks) : [];
  if (links.length > 0) addText('links', 2, links, 'txt');
  if (contents.comments && post.comments.length > 0) {
    addText('comments', 3, post.comments, extension);
  }
  return { files, leftOut };
}

/**
 * Gives the chosen files their names and writes the texts. The preview uses
 * this too, so it cannot show anything else than what will be saved.
 *
 * `taken` holds the paths used so far, across all posts of a job.
 * `omitted` names files left out of an archive by the download history. They
 * keep their paths for the queue, but the body cannot link to them.
 */
export function planFiles(
  post: Post,
  options: PlanOptions,
  taken: Set<string>,
  files = chooseFiles(post, options).files,
  omitted?: ReadonlySet<string>,
): PlannedFile[] {
  return prepareFiles(post, options, taken, files).write(omitted);
}

/** Reserve paths first so a page may link to a later post after duplicate names are resolved. */
export function prepareFiles(post: Post, options: PlanOptions, taken: Set<string>, files: Chosen[]) {
  const { naming, layout, words, grabbedAt, contents } = options;
  const facts = {
    creator: post.creator,
    post: { ...post, date: new Date(post.publishedAt) },
    grabbedAt: new Date(grabbedAt),
  };

  const named = files.map((file) => {
    const { index, extension, text } = file;
    const name = text ? words[text] : file.name;
    const template = file.kind === 'image' || file.kind === 'cover' ? naming.images : naming.others;
    const path = renderPath(template, { ...facts, file: { index, name, extension } }, layout);
    const unique = makeUnique(path, extension, taken);
    return { file, path: unique, renamed: unique !== path };
  });

  const body = named.find(({ file }) => file.text === 'body' && file.extension === 'html');
  return {
    body,
    write(omitted?: ReadonlySet<string>, order?: ReadingOrder): PlannedFile[] {
      const saved: SavedPaths = new Map();
      for (const { file, path } of named) {
        if (file.asset && !omitted?.has(file.assetKey)) saved.set(assetReference(file.asset), path);
      }
      return named.map(({ file, path, renamed }) => ({
        assetKey: file.assetKey,
        postId: post.id,
        kind: file.kind,
        // The browser reports addresses in this form, and we look them up by it.
        urls: file.urls.map((url) => new URL(url).href),
        size: file.size,
        path,
        renamed,
        text: file.text && writeText(file.text, post, saved, path, words, contents.textFormat, order),
      }));
    },
  };
}

function writeText(
  part: TextPart,
  post: Post,
  saved: SavedPaths,
  path: string[],
  words: Words,
  format: Contents['textFormat'],
  order?: ReadingOrder,
): TextContent {
  if (part === 'links') return { type: 'text/plain', content: linksAsText(post) };
  if (format === 'text') {
    const content =
      part === 'body' ? bodyAsText(post, saved, words) : commentsAsText(post, words);
    return { type: 'text/plain', content };
  }
  const content =
    part === 'body' ? bodyAsHtml(post, saved, path, words, order) : commentsAsHtml(post, words);
  return { type: 'text/html', content };
}

function isWanted(asset: Asset, contents: Contents): boolean {
  return asset.kind === 'image' ? contents.images !== 'none' : contents.attachments;
}

/** Keep existing body fingerprints unless the kind resolves an ambiguous ID. */
function bodyForHistory({ assets, blocks }: Post): Block[] {
  const images = new Set(assets.filter(({ kind }) => kind === 'image').map(({ id }) => id));
  if (assets.some(({ kind, id }) => kind === 'file' && images.has(id))) return blocks;
  return blocks.map((block) =>
    block.kind === 'asset' ? { kind: block.kind, assetId: block.assetId } : block,
  );
}

/** A post of nothing but pictures needs no text file. */
function saysSomething(block: Block): boolean {
  if (block.kind === 'link') return true;
  if (block.kind !== 'paragraph' && block.kind !== 'heading') return false;
  return block.runs.some((run) => run.text.trim() !== '');
}

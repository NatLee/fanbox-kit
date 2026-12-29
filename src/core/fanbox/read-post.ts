import {
  fileNameOf,
  fullSizeCover,
  isFanboxFile,
  isWebLink,
  plainExtension,
} from './addresses.ts';
import { readLegacyHtml, type HtmlNode } from './legacy-html.ts';
import { assetReference, type Asset, type Block, type Post, type Run } from './post.ts';
import { count, fields, records, text, type Fields } from './values.ts';

/** The response does not look like a post at all. */
export class UnreadablePost extends Error {
  override name = 'UnreadablePost';
}

/**
 * Reads the answer of post.info. The declared type of a post is ignored: what
 * matters is which contents are present, and that also covers unknown types.
 */
export function readPost(response: unknown, parseHtml: (html: string) => HtmlNode): Post {
  const post = fields(fields(fields(response)?.['body'])?.['post']);
  if (!post) throw new UnreadablePost('no post in the response');
  const body = fields(post['body']);
  return {
    ...readSummary(post),
    accessible: body !== null,
    comments: [],
    ...(body ? readBody(body, parseHtml) : { blocks: [], assets: [] }),
  };
}

export type PostSummary = Omit<Post, 'accessible' | 'blocks' | 'assets' | 'comments'>;

/** The facts that lists of posts contain as well. */
export function readSummary(post: Fields): PostSummary {
  const id = text(post['id']);
  if (!/^\d+$/.test(id)) throw new UnreadablePost('no post id');
  const user = fields(post['user']);
  const creatorId = text(post['creatorId']);
  const cover = text(post['coverImageUrl']);
  return {
    id,
    title: text(post['title']),
    creator: {
      id: creatorId,
      name: text(user?.['name']) || creatorId,
      number: text(user?.['userId']),
    },
    fee: count(post['feeRequired']) ?? 0,
    publishedAt: text(post['publishedDatetime']),
    tags: Array.isArray(post['tags']) ? post['tags'].map(text).filter(Boolean) : [],
    cover: isFanboxFile(cover) ? { original: fullSizeCover(cover), reduced: cover } : null,
    commentCount: count(post['commentCount']),
  };
}

const KNOWN_CONTENT = ['text', 'images', 'files', 'video', 'blocks', 'html'];

function readBody(
  body: Fields,
  parseHtml: (html: string) => HtmlNode,
): { blocks: Block[]; assets: Asset[] } {
  if (!KNOWN_CONTENT.some((key) => key in body)) {
    throw new UnreadablePost(`unknown content: ${Object.keys(body).join(', ') || 'empty'}`);
  }
  if (Array.isArray(body['blocks'])) return readArticle(body);
  if (typeof body['html'] === 'string') return readLegacyHtml(parseHtml(body['html']));

  const blocks: Block[] = [];
  const assets: Asset[] = [];
  const add = (asset: Asset | null, fallback: string) => {
    if (asset) assets.push(asset);
    blocks.push(asset ? assetBlock(asset) : unresolved(fallback));
  };
  for (const image of records(body['images'])) add(readImage(image), 'image');
  for (const file of records(body['files'])) add(readFile(file), 'file');
  const video = fields(body['video']);
  if (video) blocks.push(readEmbed(text(video['serviceProvider']), text(video['videoId'])));
  for (const line of text(body['text']).split(/\r?\n/)) {
    blocks.push({ kind: 'paragraph', runs: line === '' ? [] : [{ text: line }] });
  }
  return { blocks, assets };
}

function assetBlock(asset: Asset): Block {
  return { kind: 'asset', assetId: asset.id, assetKind: asset.kind };
}

function readArticle(body: Fields): { blocks: Block[]; assets: Asset[] } {
  const images = fields(body['imageMap']) ?? {};
  const files = fields(body['fileMap']) ?? {};
  const embeds = fields(body['embedMap']) ?? {};
  const urlEmbeds = fields(body['urlEmbedMap']) ?? {};
  const assets = new Map<string, Asset>();
  const blocks: Block[] = [];

  const place = (asset: Asset | null, label: string) => {
    if (!asset) {
      blocks.push(unresolved(label));
      return;
    }
    assets.set(assetReference(asset), asset);
    blocks.push(assetBlock(asset));
  };

  for (const block of records(body['blocks'])) {
    const kind = text(block['type']);
    if (kind === 'image') {
      const id = text(block['imageId']);
      place(readImage(own(images, id)), `image ${id}`);
    } else if (kind === 'file') {
      const id = text(block['fileId']);
      place(readFile(own(files, id)), `file ${id}`);
    } else if (kind === 'embed') {
      const embed = own(embeds, text(block['embedId']));
      blocks.push(readEmbed(text(embed?.['serviceProvider']), text(embed?.['contentId'])));
    } else if (kind === 'url_embed') {
      blocks.push(readUrlEmbed(own(urlEmbeds, text(block['urlEmbedId']))));
    } else if (typeof block['text'] === 'string') {
      blocks.push({
        kind: kind === 'header' ? 'heading' : 'paragraph',
        runs: readRuns(block['text'], records(block['styles']), records(block['links'])),
      });
    } else {
      blocks.push(unresolved(kind || 'block'));
    }
  }

  // Files the text does not mention would otherwise be lost silently.
  for (const image of Object.values(images)) keepUnplaced(readImage(fields(image)));
  for (const file of Object.values(files)) keepUnplaced(readFile(fields(file)));
  function keepUnplaced(asset: Asset | null) {
    if (asset && !assets.has(assetReference(asset))) place(asset, '');
  }

  return { blocks, assets: [...assets.values()] };
}

function readImage(image: Fields | null): Asset | null {
  const url = text(image?.['originalUrl']);
  if (!image || !isFanboxFile(url)) return null;
  const fromUrl = fileNameOf(url);
  const id = text(image['id']) || fromUrl.name;
  const reduced = text(image['thumbnailUrl']);
  return {
    id,
    kind: 'image',
    url,
    reducedUrl: isFanboxFile(reduced) ? reduced : null,
    name: id,
    extension: plainExtension(text(image['extension'])) || fromUrl.extension,
    size: null,
  };
}

function readFile(file: Fields | null): Asset | null {
  const url = text(file?.['url']);
  if (!file || !isFanboxFile(url)) return null;
  const fromUrl = fileNameOf(url);
  const id = text(file['id']) || fromUrl.name;
  return {
    id,
    kind: 'file',
    url,
    reducedUrl: null,
    name: text(file['name']) || id,
    extension: plainExtension(text(file['extension'])) || fromUrl.extension,
    size: count(file['size']),
  };
}

const EMBED_ADDRESS: Record<string, (id: string) => string> = {
  youtube: (id) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
  vimeo: (id) => `https://vimeo.com/${encodeURI(id)}`,
  soundcloud: (id) => `https://soundcloud.com/${encodeURI(id)}`,
  twitter: (id) => `https://twitter.com/i/status/${encodeURIComponent(id)}`,
  google_forms: (id) => `https://docs.google.com/forms/d/e/${encodeURIComponent(id)}/viewform`,
};

function readEmbed(provider: string, id: string): Block {
  const address = Object.hasOwn(EMBED_ADDRESS, provider) ? EMBED_ADDRESS[provider] : undefined;
  if (!address || id === '') return unresolved(`${provider || 'embed'} ${id}`.trim());
  return { kind: 'link', url: address(id), label: provider };
}

function readUrlEmbed(embed: Fields | null): Block {
  const url = text(embed?.['url']);
  if (isWebLink(url)) return { kind: 'link', url, label: '' };

  const post = fields(embed?.['postInfo']);
  const postId = text(post?.['id']);
  const creatorId = text(post?.['creatorId']);
  if (postId && creatorId) {
    const address = `https://www.fanbox.cc/@${encodeURIComponent(creatorId)}/posts/${postId}`;
    return { kind: 'link', url: address, label: text(post?.['title']) };
  }

  const source = /\b(?:src|href)="(https?:\/\/[^"]+)"/.exec(text(embed?.['html']))?.[1];
  if (source) return { kind: 'link', url: source.replaceAll('&amp;', '&'), label: '' };
  return unresolved(text(embed?.['type']) || 'embed');
}

/** Splits text wherever a style or link begins or ends. */
function readRuns(whole: string, styles: Fields[], links: Fields[]): Run[] {
  const range = (item: Fields) => {
    const from = count(item['offset']) ?? 0;
    return { from, to: from + (count(item['length']) ?? 0) };
  };
  const bold = styles.filter((style) => style['type'] === 'bold').map(range);
  const linked = links
    .map((link) => ({ ...range(link), url: text(link['url']) }))
    .filter((link) => isWebLink(link.url));

  const cuts = [0, whole.length, ...[...bold, ...linked].flatMap(({ from, to }) => [from, to])]
    .filter((at) => at <= whole.length)
    .sort((a, b) => a - b);

  const runs: Run[] = [];
  for (let i = 1; i < cuts.length; i++) {
    const from = cuts[i - 1]!;
    const to = cuts[i]!;
    if (from === to) continue;
    const covers = (item: { from: number; to: number }) => item.from <= from && to <= item.to;
    const href = linked.find(covers)?.url;
    runs.push({
      text: whole.slice(from, to),
      ...(bold.some(covers) && { bold: true as const }),
      ...(href !== undefined && { href }),
    });
  }
  return runs;
}

function own(map: Fields, id: string): Fields | null {
  return Object.hasOwn(map, id) ? fields(map[id]) : null;
}

function unresolved(label: string): Block {
  return { kind: 'unresolved', label };
}

import { isWebLink } from '../fanbox/addresses.ts';
import { fileTypeOf } from '../select/file-type.ts';
import { nestComments, type CommentNode } from '../fanbox/comments.ts';
import { assetReference, findAsset, type Block, type Post, type Run } from '../fanbox/post.ts';
import { splitAddresses } from './links.ts';
import { assetLabel, authorText, postAddress, timeText, type SavedPaths } from './plain.ts';
import { PAGE_STYLE, READER_STYLE } from './style.ts';
import type { Words } from './words.ts';

/**
 * Saved pages are opened as local files, where a script could do harm. So all
 * markup comes from the constants below, everything else passes `escape`, and a
 * policy forbids scripts and frames in case we ever miss something.
 */
const POLICY =
  "script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; " +
  "base-uri 'none'; default-src 'none'; style-src 'unsafe-inline'; img-src file:; media-src file:";

export interface Chapter {
  post: Post;
  path: string[];
}

/** Only HTML bodies actually included in this batch, in collection order. */
export interface ReadingOrder {
  chapters: readonly Chapter[];
  index: number;
}

/** Only common browser formats get a player. The file link remains available for other codecs. */
export function mediaPlayerFor(extension: string): 'audio' | 'video' | null {
  if (/^(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i.test(extension)) return 'audio';
  if (/^(mp4|m4v|webm|ogv)$/i.test(extension)) return 'video';
  return null;
}

/** `path` is where the page itself is saved, for the way to its images and files. */
export function bodyAsHtml(
  post: Post,
  saved: SavedPaths,
  path: string[],
  words: Words,
  order?: ReadingOrder,
): string {
  const blocks = post.blocks.map((block) => blockHtml(block, post, saved, path, words));
  return page(post, words, blocks.join('\n'), order, saved.size > 0);
}

export function commentsAsHtml(post: Post, words: Words): string {
  const list = (nodes: CommentNode[]): string =>
    nodes.length === 0 ? '' : `<ul>\n${nodes.map(item).join('\n')}\n</ul>`;
  const item = ({ comment, replies }: CommentNode): string => {
    const author = escape(authorText(comment, words));
    const time = escape(timeText(comment.createdAt));
    const text = runHtml({ text: comment.text });
    return `<li><strong>${author}</strong> <small>${time}</small><p>${text}</p>${list(replies)}</li>`;
  };
  return page(post, words, list(nestComments(post.comments)));
}

/** The first chapter holds the only copy of the contents, even for very large jobs. */
function navigation({ chapters, index }: ReadingOrder, words: Words) {
  const here = chapters[index]!.path;
  const address = (chapter: Chapter) => escape(relativeAddress(here, chapter.path));
  const previous = chapters[index - 1];
  const next = chapters[index + 1];
  const back = previous
    ? `<a href="${address(previous)}" rel="prev">← ${escape(words.previous)}</a>`
    : '<span></span>';
  const ahead = next
    ? `<a href="${address(next)}" rel="next">${escape(words.next)} →</a>`
    : '<span></span>';
  const list = index === 0 ? '#contents' : `${address(chapters[0]!)}#contents`;
  const label = escape(words.contents);
  const count = `${index + 1} / ${chapters.length}`;
  const bar = `<nav>${back}<a href="${list}">${label} · ${count}</a>${ahead}</nav>`;
  if (index !== 0) return { bar, contents: '' };

  const entries = chapters.map((chapter, at) => {
    const { title, id, creator, publishedAt } = chapter.post;
    const href = at === 0 ? '#read' : address(chapter);
    const facts = escape(`${creator.name}  ${timeText(publishedAt)}`.trimEnd());
    return `<li><a href="${href}">${escape(title.trim() || id)}<small>${facts}</small></a></li>`;
  });
  const contents = `<section id="contents">
<a href="#read">${escape(words.closeContents)} ↑</a>
<h2>${label}</h2>
<ol>${entries.join('\n')}</ol>
</section>`;
  return { bar, contents };
}

function page(post: Post, words: Words, content: string, order?: ReadingOrder, hasFiles = false): string {
  const title = escape(post.title);
  const facts = escape(`${post.creator.name}  ${timeText(post.publishedAt)}`.trimEnd());
  const { bar, contents } = order ? navigation(order, words) : { bar: '', contents: '' };
  const hint = order || hasFiles ? `<p><small>${escape(words.missingFiles)}</small></p>` : '';
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escape(POLICY)}">
<meta http-equiv="x-dns-prefetch-control" content="off">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${PAGE_STYLE}${order ? READER_STYLE : ''}</style>
</head>
<body>
${bar}${contents}
<header${order ? ' id="read"' : ''}>
<h1>${title}</h1>
<p>${facts} · ${linkHtml(postAddress(post), escape(words.originalPost))}</p>
<p><small>${escape(words.online)}</small></p>
</header>
<main>
${content}
</main>
${bar}
${hint}
</body>
</html>
`;
}

function blockHtml(
  block: Block,
  post: Post,
  saved: SavedPaths,
  path: string[],
  words: Words,
): string {
  switch (block.kind) {
    case 'paragraph':
      return `<p>${block.runs.map(runHtml).join('')}</p>`;
    case 'heading':
      return `<h2>${block.runs.map(runHtml).join('')}</h2>`;
    case 'link':
      return `<p>${linkHtml(block.url, escape(block.label || block.url))}</p>`;
    case 'unresolved':
      return `<p>[${escape(words.missing)}: ${escape(block.label)}]</p>`;
    case 'asset': {
      const asset = findAsset(post, block);
      if (!asset) return `<p>[${escape(words.missing)}: ${escape(block.assetId)}]</p>`;
      const target = saved.get(assetReference(asset));
      const label = escape(assetLabel(asset));
      if (!target) {
        const kind = escape(asset.kind === 'image' ? words.image : words.file);
        return `<p>[${kind}: ${label} (${escape(words.notSaved)})]</p>`;
      }
      const address = escape(relativeAddress(path, target));
      if (asset.kind === 'image') {
        return `<p><a href="${address}"><img src="${address}" alt="${label}"></a></p>`;
      }
      const tag = mediaPlayerFor(asset.extension);
      const player = tag
        ? `<${tag} controls preload="none" src="${address}" aria-label="${label}"></${tag}>`
        : '';
      const type = fileTypeOf(asset.extension);
      const hint = type === 'audio' || type === 'video'
        ? ` <small>${escape(tag ? words.playback : words.externalPlayer)}</small>`
        : '';
      return `<p>${player}<a href="${address}">${label}</a>${hint}</p>`;
    }
  }
}

function runHtml({ text, bold, href }: Run): string {
  const inner =
    href === undefined
      ? splitAddresses(text)
          .map((part) => (part.url ? linkHtml(part.url, lines(part.text)) : lines(part.text)))
          .join('')
      : linkHtml(href, lines(text));
  return bold ? `<strong>${inner}</strong>` : inner;
}

/** `label` must be escaped already. */
function linkHtml(url: string, label: string): string {
  if (!isWebLink(url)) return label;
  return `<a href="${escape(url)}" rel="noopener noreferrer">${label}</a>`;
}

function lines(text: string): string {
  return escape(text).replace(/\r?\n/g, '<br>');
}

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ENTITIES[character]!);
}

/** The way from one saved file to another. */
export function relativeAddress(from: string[], to: string[]): string {
  const folder = from.slice(0, -1);
  let shared = 0;
  while (shared < folder.length && shared < to.length - 1 && folder[shared] === to[shared]) {
    shared++;
  }
  const up = folder.slice(shared).map(() => '..');
  // The dot keeps a name with a colon from looking like a scheme.
  return ['.', ...up, ...to.slice(shared).map(encodeURIComponent)].join('/');
}

import { isWebLink } from '../fanbox/addresses.ts';
import { nestComments, type CommentNode } from '../fanbox/comments.ts';
import { assetReference, findAsset, type Block, type Post, type Run } from '../fanbox/post.ts';
import { splitAddresses } from './links.ts';
import { assetLabel, authorText, postAddress, timeText, type SavedPaths } from './plain.ts';
import type { Words } from './words.ts';

/**
 * Saved pages are opened as local files, where a script could do harm. So all
 * markup comes from the constants below, everything else passes `escape`, and a
 * policy forbids scripts and frames in case we ever miss something.
 */
const POLICY =
  "script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'; " +
  "base-uri 'none'; media-src file:";

const STYLE = `
:root { color-scheme: light dark; }
body { max-width: 46em; margin: 2em auto; padding: 0 1em; font: 1rem/1.7 system-ui, sans-serif; }
body, a { overflow-wrap: anywhere; }
img { max-width: 100%; height: auto; }
audio, video { display: block; width: 100%; margin-top: 0.75em; }
video { max-height: 80vh; }
header { border-bottom: 1px solid #8886; }
p { min-height: 1.7em; margin: 0; }
ul { padding-left: 1.5em; list-style: none; }
li { margin: 1em 0; }
small { opacity: 0.75; }
`;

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
): string {
  const blocks = post.blocks.map((block) => blockHtml(block, post, saved, path, words));
  return page(post, words, blocks.join('\n'));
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

function page(post: Post, words: Words, content: string): string {
  const title = escape(post.title);
  const facts = escape(`${post.creator.name}  ${timeText(post.publishedAt)}`.trimEnd());
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escape(POLICY)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>${title}</h1>
<p>${facts} · ${linkHtml(postAddress(post), escape(words.originalPost))}</p>
</header>
<main>
${content}
</main>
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
      return `<p>${player}<a href="${address}">${label}</a></p>`;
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

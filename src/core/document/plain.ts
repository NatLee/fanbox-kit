import { nestComments, type Comment, type CommentNode } from '../fanbox/comments.ts';
import { assetReference, findAsset, type Asset, type Post, type Run } from '../fanbox/post.ts';
import { formatDate } from '../naming/template.ts';
import { collectLinks } from './links.ts';
import type { Words } from './words.ts';

/** Where a file of the post was saved, by asset reference. Missing: not saved. */
export type SavedPaths = Map<string, string[]>;

export function postAddress(post: Post): string {
  return `https://www.fanbox.cc/@${encodeURIComponent(post.creator.id)}/posts/${post.id}`;
}

export function assetLabel({ name, extension }: Asset): string {
  return extension === '' ? name : `${name}.${extension}`;
}

export function timeText(iso: string): string {
  return formatDate(new Date(iso), 'YYYY-MM-DD hh:mm');
}

export function bodyAsText(post: Post, saved: SavedPaths, words: Words): string {
  const lines = post.blocks.map((block): string => {
    switch (block.kind) {
      case 'paragraph':
        return runsText(block.runs);
      case 'heading':
        return `# ${runsText(block.runs)}`;
      case 'link':
        return block.label === '' ? block.url : `${block.label}: ${block.url}`;
      case 'unresolved':
        return `[${words.missing}: ${block.label}]`;
      case 'asset': {
        const asset = findAsset(post, block);
        if (!asset) return `[${words.missing}: ${block.assetId}]`;
        const kind = asset.kind === 'image' ? words.image : words.file;
        const path = saved.get(assetReference(asset));
        const name = path?.at(-1) ?? assetLabel(asset);
        return path ? `[${kind}: ${name}]` : `[${kind}: ${name} (${words.notSaved})]`;
      }
    }
  });
  return finish([...heading(post), ...lines]);
}

export function linksAsText(post: Post): string {
  const lines = collectLinks(post.blocks).map(({ url, label }) =>
    label === '' ? url : `${label}\n${url}`,
  );
  return finish([...heading(post), lines.join('\n\n')]);
}

export function commentsAsText(post: Post, words: Words): string {
  const write = ({ comment, replies }: CommentNode, depth: number): string[] => {
    const indent = '    '.repeat(depth);
    const own = [`${authorText(comment, words)}  ${timeText(comment.createdAt)}`.trimEnd()];
    own.push(...comment.text.split(/\r?\n/).map((line) => `  ${line}`.trimEnd()));
    return [
      ...own.map((line) => (line === '' ? '' : indent + line)),
      '',
      ...replies.flatMap((reply) => write(reply, depth + 1)),
    ];
  };
  const lines = nestComments(post.comments).flatMap((node) => write(node, 0));
  return finish([...heading(post), ...lines]);
}

export function authorText({ author }: Comment, words: Words): string {
  return author ?? `(${words.deletedUser})`;
}

function heading(post: Post): string[] {
  return [
    post.title,
    `${post.creator.name}  ${timeText(post.publishedAt)}`.trimEnd(),
    postAddress(post),
    '',
  ];
}

function runsText(runs: Run[]): string {
  return runs
    .map(({ text, href }) =>
      href === undefined || href === text.trim() ? text : `${text} (${href})`,
    )
    .join('');
}

function finish(lines: string[]): string {
  return `${lines.join('\n').trimEnd()}\n`;
}

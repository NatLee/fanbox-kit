import { isWebLink } from '../fanbox/addresses.ts';
import type { Block, Run } from '../fanbox/post.ts';

export interface Link {
  url: string;
  /** What the post calls it, or empty. */
  label: string;
}

const ADDRESS = /https?:\/\/[^\s<>"'`「」『』【】（）《》〈〉、。，！？　]+/g;
/** Punctuation that belongs to the sentence rather than to the address. */
const SENTENCE_END = /[.,;:!?…]+$/;

/** Cuts text into addresses written out in it and everything between them. */
export function splitAddresses(text: string): { text: string; url: string | null }[] {
  const parts: { text: string; url: string | null }[] = [];
  let at = 0;
  for (const match of text.matchAll(ADDRESS)) {
    const url = trimAddress(match[0]);
    if (!isWebLink(url)) continue;
    if (match.index > at) parts.push({ text: text.slice(at, match.index), url: null });
    parts.push({ text: url, url });
    at = match.index + url.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), url: null });
  return parts;
}

/** All links of a post in reading order, each address once. */
export function collectLinks(blocks: Block[]): Link[] {
  const links = new Map<string, Link>();
  const add = (url: string, label: string) => {
    const known = links.get(url);
    const name = label.trim() === url ? '' : label.trim();
    if (!known) links.set(url, { url, label: name });
    else if (known.label === '') known.label = name;
  };
  for (const block of blocks) {
    if (block.kind === 'link') add(block.url, block.label);
    if (block.kind !== 'paragraph' && block.kind !== 'heading') continue;
    for (const run of joinLinked(block.runs)) {
      if (run.href) add(run.href, run.text);
      else for (const { url } of splitAddresses(run.text)) if (url) add(url, '');
    }
  }
  return [...links.values()];
}

/** A link that is partly bold consists of several runs but is one link. */
function joinLinked(runs: Run[]): Run[] {
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last && last.href === run.href) last.text += run.text;
    else joined.push({ ...run });
  }
  return joined;
}

/** Keeps a closing bracket only when it was opened inside the address. */
function trimAddress(address: string): string {
  let url = address;
  for (;;) {
    let shorter = url.replace(SENTENCE_END, '');
    if (shorter.endsWith(')') && count(shorter, ')') > count(shorter, '(')) {
      shorter = shorter.slice(0, -1);
    }
    if (shorter === url) return url;
    url = shorter;
  }
}

function count(text: string, character: string): number {
  return text.split(character).length - 1;
}

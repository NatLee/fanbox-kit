import { fileTypeOf } from '../select/file-type.ts';
import {
  fileNameOf,
  fullSizeImage,
  isFanboxFile,
  isWebLink,
} from './addresses.ts';
import type { Asset, Block, Run } from './post.ts';

/** The part of a DOM node we need, so that tests can build trees by hand. */
export interface HtmlNode {
  readonly nodeType: number;
  readonly nodeName: string;
  readonly textContent: string | null;
  readonly childNodes: ArrayLike<HtmlNode>;
  getAttribute?(name: string): string | null;
}

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
const HEADINGS = /^H[1-6]$/;
const STARTS_LINE = /^(P|DIV|UL|OL|LI|BLOCKQUOTE|SECTION|ARTICLE|FIGURE|TABLE|TR|HR|PRE)$/;
const NEVER_SHOWN = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|HEAD)$/;
const FRAMES = /^(IFRAME|VIDEO|AUDIO|EMBED|SOURCE)$/;

interface Style {
  bold: boolean;
  href: string;
}

/**
 * Old posts are a piece of HTML. It is translated into blocks rather than kept,
 * so nothing executable can survive.
 */
export function readLegacyHtml(root: HtmlNode): { blocks: Block[]; assets: Asset[] } {
  const blocks: Block[] = [];
  const assets: Asset[] = [];
  let runs: Run[] = [];

  const flush = (kind: 'paragraph' | 'heading' = 'paragraph') => {
    if (runs.some((run) => run.text.trim() !== '')) blocks.push({ kind, runs });
    runs = [];
  };

  const addImage = (source: string, href: string) => {
    if (!isFanboxFile(source)) {
      if (isWebLink(source)) blocks.push({ kind: 'link', url: source, label: '' });
      return;
    }
    const linksToImage = isFanboxFile(href) && fileTypeOf(fileNameOf(href).extension) === 'image';
    const url = linksToImage ? href : fullSizeImage(source);
    const { name, extension } = fileNameOf(url);
    if (!assets.some((asset) => asset.id === name)) {
      assets.push({ id: name, kind: 'image', url, reducedUrl: source, name, extension, size: null });
    }
    blocks.push({ kind: 'asset', assetId: name });
  };

  const walk = (node: HtmlNode, style: Style) => {
    if (node.nodeType === TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/\s+/g, ' ');
      if (text !== '') {
        runs.push({
          text,
          ...(style.bold && { bold: true as const }),
          ...(style.href && { href: style.href }),
        });
      }
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;

    const tag = node.nodeName.toUpperCase();
    const attribute = (name: string) => node.getAttribute?.(name) ?? '';
    if (NEVER_SHOWN.test(tag)) return;
    if (tag === 'BR') {
      runs.push({ text: '\n' });
      return;
    }
    if (tag === 'IMG') {
      flush();
      addImage(attribute('src'), style.href);
      return;
    }
    if (FRAMES.test(tag) && isWebLink(attribute('src'))) {
      flush();
      blocks.push({ kind: 'link', url: attribute('src'), label: '' });
      return;
    }

    const inner = { ...style };
    if (tag === 'B' || tag === 'STRONG') inner.bold = true;
    if (tag === 'A') inner.href = isWebLink(attribute('href')) ? attribute('href') : '';

    const heading = HEADINGS.test(tag);
    const ownLine = heading || STARTS_LINE.test(tag);
    if (ownLine) flush();
    for (const child of Array.from(node.childNodes)) walk(child, inner);
    if (ownLine) flush(heading ? 'heading' : 'paragraph');
  };

  walk(root, { bold: false, href: '' });
  flush();
  return { blocks, assets };
}

export interface CreatorArt {
  number: string;
  cover?: string;
  icon?: string;
}

const origin = 'https://pixiv.pximg.net/c/';
const background = /^url\(\s*(["']?)([^"'\s()]+)\1\s*\)$/;
const path = /^\d+x\d+_\d+_a\d+_g\d+\/fanbox\/public\/images\/(creator|user)\/([1-9]\d*)\/(cover|icon)\/[\w-]+\.jpeg$/;

/** Read the rendered page's inline URLs. Class names and the order of avatars can change. */
export function readCreatorArt(document: Document, creatorNumber?: string): CreatorArt | null {
  const icons = new Map<string, string>();
  let cover: string | undefined;
  let owner: string | undefined;
  const images = document.querySelectorAll<HTMLDivElement>('div[style*="/fanbox/public/images/"]');
  for (const node of images) {
    // CSSOM has already decoded the quotes in the HTML style attribute.
    const url = background.exec(node.style.backgroundImage)?.[2];
    if (!url?.startsWith(origin)) continue;
    const match = path.exec(url.slice(origin.length));
    if (!match) continue;
    const [, source, number, kind] = match;
    if (!number || (creatorNumber !== undefined && number !== creatorNumber)) continue;
    if (!node.checkVisibility({ checkVisibilityCSS: true })) continue;
    if (source === 'creator' && kind === 'cover') {
      // During navigation there can be two different covers in the document.
      if (creatorNumber === undefined && cover && cover !== url) return null;
      cover ??= url;
      owner = number;
    } else if (source === 'user' && kind === 'icon' && !icons.has(number)) {
      icons.set(number, url);
    }
  }

  const number = creatorNumber ?? owner;
  if (!number) return null;
  const icon = icons.get(number);
  if (!cover && !icon) return null;
  return { number, ...(cover && { cover }), ...(icon && { icon }) };
}

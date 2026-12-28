import type { HtmlNode } from '../../src/core/fanbox/legacy-html.ts';

/** Invented posts in the shape of post.info answers. */
export function postAnswer(change: Record<string, unknown> = {}): unknown {
  return {
    body: {
      post: {
        id: '501',
        title: 'Harbour sketches',
        feeRequired: 0,
        publishedDatetime: '2026-05-06T12:00:00+09:00',
        tags: ['boats', 'ink'],
        isRestricted: false,
        user: { userId: '77', name: 'Mira Vale' },
        creatorId: 'miravale',
        coverImageUrl:
          'https://pixiv.pximg.net/c/1200x630_90_a2_g5/fanbox/public/images/post/501/cover/c1.jpeg',
        type: 'image',
        body: { text: 'First line\n\nThird line', images: [image('one'), image('two')] },
        ...change,
      },
    },
  };
}

export function image(id: string): Record<string, unknown> {
  return {
    id,
    extension: 'png',
    originalUrl: `https://downloads.fanbox.cc/images/post/501/${id}.png`,
    thumbnailUrl: `https://downloads.fanbox.cc/images/post/501/w/1200/${id}.jpeg`,
  };
}

export function file(id: string, name: string, extension: string): Record<string, unknown> {
  const url = `https://downloads.fanbox.cc/files/post/501/${id}.${extension}`;
  return { id, name, extension, size: 2_000, url };
}

/** For tests of posts that contain no HTML. */
export function noHtml(): HtmlNode {
  throw new Error('no HTML expected');
}

type Child = HtmlNode | string;

/** Builds the part of a DOM tree that our reader looks at. */
export function element(
  nodeName: string,
  attributes: Record<string, string>,
  ...children: Child[]
): HtmlNode {
  const childNodes = children.map((child) =>
    typeof child === 'string'
      ? { nodeType: 3, nodeName: '#text', textContent: child, childNodes: [] }
      : child,
  );
  return {
    nodeType: 1,
    nodeName: nodeName.toUpperCase(),
    textContent: childNodes.map((child) => child.textContent).join(''),
    childNodes,
    getAttribute: (name) => attributes[name] ?? null,
  };
}

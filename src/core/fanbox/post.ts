import type { Comment } from './comments.ts';

/** Our own model of a post. Every Fanbox format is converted into it. */
export interface Post {
  id: string;
  title: string;
  creator: { id: string; name: string; number: string };
  fee: number;
  /** As given by Fanbox, including its time zone. Empty when absent. */
  publishedAt: string;
  tags: string[];
  /** False when the user may not see the content. */
  accessible: boolean;
  cover: { original: string; reduced: string } | null;
  blocks: Block[];
  /** In the order in which they appear in the post. */
  assets: Asset[];
  /** Null when Fanbox does not tell. */
  commentCount: number | null;
  /** Empty until they were read, which takes requests of their own. */
  comments: Comment[];
}

export interface Asset {
  id: string;
  kind: 'image' | 'file';
  url: string;
  reducedUrl: string | null;
  /** Without extension. Images have no name of their own. */
  name: string;
  extension: string;
  size: number | null;
}

export interface Run {
  text: string;
  bold?: true;
  href?: string;
}

export type Block =
  | { kind: 'paragraph'; runs: Run[] }
  | { kind: 'heading'; runs: Run[] }
  | { kind: 'asset'; assetId: string }
  | { kind: 'link'; url: string; label: string }
  /** Something the post refers to but we cannot resolve. */
  | { kind: 'unresolved'; label: string };

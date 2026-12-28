import { toRequest, UnreadableList } from '../collect/lists.ts';
import { fields, records, text, type Fields } from './values.ts';

export interface Comment {
  id: string;
  /** The comment this one answers, or empty. */
  parentId: string;
  /** Null when the account was deleted. */
  author: string | null;
  createdAt: string;
  text: string;
}

export interface CommentNode {
  comment: Comment;
  replies: CommentNode[];
}

export interface CommentPage {
  /** Answers follow the comment they belong to. */
  comments: Comment[];
  next: string | null;
}

export function readComments(json: unknown): CommentPage {
  const list = fields(fields(fields(json)?.['body'])?.['commentList']);
  if (!Array.isArray(list?.['items'])) throw new UnreadableList('no comments in the answer');

  const comments: Comment[] = [];
  const add = (entry: Fields, container: string) => {
    const id = text(entry['id']);
    if (id === '') return;
    const user = fields(entry['user']);
    const parent = text(entry['parentCommentId']);
    comments.push({
      id,
      parentId: parent === '' || parent === '0' ? container : parent,
      author: user ? text(user['name']) : null,
      createdAt: text(entry['createdDatetime']),
      text: text(entry['body']),
    });
    for (const reply of records(entry['replies'])) add(reply, id);
  };
  for (const entry of records(list['items'])) add(entry, '');

  const address = text(list['nextUrl']);
  const next = toRequest(address);
  if (address !== '' && next === null) throw new UnreadableList('unknown address of the next page');
  return { comments, next };
}

/** Puts every answer below the comment it answers, keeping the given order. */
export function nestComments(comments: Comment[]): CommentNode[] {
  const nodes = new Map<string, CommentNode>();
  // Pages can overlap when somebody comments in the meantime.
  for (const comment of comments) {
    if (!nodes.has(comment.id)) nodes.set(comment.id, { comment, replies: [] });
  }

  const top: CommentNode[] = [];
  for (const node of nodes.values()) {
    const parent = nodes.get(node.comment.parentId);
    // An answer to something missing must not disappear, nor form a circle.
    if (parent && !leadsTo(parent, node, nodes)) parent.replies.push(node);
    else top.push(node);
  }
  return top;
}

function leadsTo(from: CommentNode, to: CommentNode, nodes: Map<string, CommentNode>): boolean {
  const seen = new Set<CommentNode>();
  for (let at: CommentNode | undefined = from; at && !seen.has(at); ) {
    if (at === to) return true;
    seen.add(at);
    at = nodes.get(at.comment.parentId);
  }
  return false;
}

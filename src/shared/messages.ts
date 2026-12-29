import type { Post } from '../core/fanbox/post.ts';
import type { HistoryEntry } from '../core/history/format.ts';
import type { ApiOutcome, PermitAnswer, Verdict } from '../core/pacing/permit.ts';
import type { SaveOutcome } from '../core/pacing/shipment.ts';
import type { Task, TextContent } from '../core/plan/task.ts';
import type { ArchiveEntry } from './archive.ts';
import type { Platform } from './browser.ts';
import type { Frame } from '../core/card/region.ts';
import type {
  FilePage, Finding, Hold, JobFailure, JobTarget, OpenAnswer, OpenMode, OpenStep, Overview, PostOption,
  PostQueuePage, ReadyFiles,
} from './jobs.ts';

/** Only the information needed to choose between posts, before checking history. */
export interface ReadyPost extends PostOption {
  count: number;
  files: ReadyFiles;
}

/**
 * Every message is a question with one answer. An extension message reaches all
 * extension contexts at once, so each one names the party it is meant for.
 */
export interface Contract {
  /** The background, as seen by our script on a Fanbox page. */
  worker: {
    'status.check': { ask: null; answer: StatusReport };
    'jobs.view': { ask: null; answer: Overview };
    'creators.edit': { ask: { creatorId: string; operation: 'pin' | 'unpin' | 'remove' }; answer: null };
    'abilities.read': { ask: null; answer: Abilities };
    'job.open': { ask: JobTarget & { mode: OpenMode; runner: string }; answer: OpenAnswer };
    /** Continues what the previous page in this tab was collecting. */
    'job.adopt': { ask: { runner: string }; answer: { jobIds: number[] } };
    'job.leave': { ask: { runner: string }; answer: null };
    'job.pauseReading': { ask: { jobId: number }; answer: null };
    'job.resume': { ask: { jobId: number; runner: string }; answer: { going: boolean } };
    'job.next': { ask: { jobId: number; runner: string }; answer: OpenStep | { kind: 'ended' } };
    'job.deliver': {
      ask: { jobId: number; runner: string; key: OpenStep['key']; found: Finding };
      answer: null;
    };
    /** Ends reading only. */
    'job.stopReading': { ask: { jobId: number }; answer: null };
    'job.options': { ask: { jobId: number }; answer: PostOption[] };
    'job.choose': {
      ask: { jobId: number; postIds: string[]; runner: string; reviewFirst?: boolean };
      answer: { going: boolean };
    };
    'job.posts': { ask: { jobId: number }; answer: ReadyPost[] };
    'job.queue': { ask: { jobId: number; page: number; pendingOnly: boolean }; answer: PostQueuePage };
    'job.files': { ask: { jobId: number; page: number; failedOnly: boolean }; answer: FilePage };
    /** Omit postIds to queue everything ready. An empty list queues nothing. */
    'job.start': { ask: { jobId: number; postIds?: string[] }; answer: null };
    'job.stop': { ask: { jobId: number }; answer: null };
    'job.retry': { ask: { jobId: number }; answer: null };
    'job.failures': { ask: { jobId: number }; answer: JobFailure[] };
    'job.dismiss': { ask: { jobId: number }; answer: null };
    'permit.request': {
      /** Null for a one-off first-post lookup, which has no download job. */
      ask: { jobId: number | null; runner: string; request: string };
      answer: PermitAnswer | { kind: 'ended' };
    };
    'permit.settle': { ask: { ticket: string; outcome: ApiOutcome }; answer: Verdict };
    'saving.open': { ask: null; answer: null };
    'saving.pause': { ask: null; answer: null };
    'saving.continue': { ask: null; answer: null };
    /** Saves files that have ended once more. Null: all that were skipped. */
    'files.again': { ask: { jobId: number; taskIds: number[] | null }; answer: null };
    /** Entries after the given one, in a fixed order. */
    'history.read': { ask: { after: string | null }; answer: HistoryEntry[] };
    'history.add': { ask: { entries: HistoryEntry[] }; answer: { added: number } };
    'history.clear': { ask: null; answer: null };
    /** Gives a post that was read before, without asking Fanbox. */
    'post.recall': { ask: { postId: string }; answer: Post | null };
  };
  /** The background, as seen by the saving tab on Android. */
  dispatch: {
    'task.claim': { ask: null; answer: ClaimAnswer };
    'task.progress': {
      ask: { taskId: number; claim: string; received: number; total: number | null };
      answer: { keepGoing: boolean };
    };
    'task.finish': {
      ask: { taskId: number; claim: string; outcome: SaveOutcome; received: number };
      answer: null;
    };
    'saving.continue': { ask: null; answer: null };
    /** Contents still needed, or null when there is nothing to tidy up. */
    'kept.needed': { ask: null; answer: { ids: number[]; before: number } | null };
    'kept.tidied': { ask: null; answer: null };
  };
  workshop: {
    'blob.selfTest': { ask: null; answer: boolean };
    /** Blobs cannot be sent, so text goes in and an address comes out. */
    'blob.open': { ask: TextContent; answer: string };
    'blob.close': { ask: { url: string }; answer: null };
    /** Gives an address, or the contents that have disappeared. */
    'archive.open': {
      ask: { entries: ArchiveEntry[] };
      answer: { url: string } | { missing: number[] };
    };
    'kept.tidy': { ask: null; answer: null };
    /** Tells whoever fetches files that there may be something to do. */
    'bench.wake': { ask: null; answer: null };
  };
  card: {
    'card.crop': { ask: Frame; answer: string };
  };
  page: {
    'card.pick': { ask: null; answer: null };
    'panel.toggle': { ask: null; answer: null };
    'post.save': { ask: null; answer: null };
  };
}

export interface StatusReport {
  version: string;
  platform: Platform;
  workshopReady: boolean;
}

/** What this browser offers beyond the platform itself. */
export interface Abilities {
  notifications: boolean;
  /** The keys in use, empty where none is assigned. Null without shortcuts. */
  shortcuts: { panel: string; post: string } | null;
}

export type ClaimAnswer =
  | {
      kind: 'start';
      task: Task;
      claim: string;
      /** The content itself, for files that are not fetched. */
      text: TextContent | null;
      /** What to put together, for archives. */
      archive: ArchiveEntry[] | null;
      /** Files above this size are saved by themselves. */
      packLimit: number;
    }
  | { kind: 'wait'; until: number }
  | { kind: 'held'; hold: Hold }
  | { kind: 'full' }
  | { kind: 'idle' };

export type Party = keyof Contract;
export type Topic<P extends Party> = keyof Contract[P] & string;
export type Ask<P extends Party, T extends Topic<P>> = Contract[P][T] extends { ask: infer A }
  ? A
  : never;
export type Answer<P extends Party, T extends Topic<P>> = Contract[P][T] extends {
  answer: infer A;
}
  ? A
  : never;

export type Handlers<P extends Party> = {
  [T in Topic<P>]: (
    data: Ask<P, T>,
    sender: chrome.runtime.MessageSender,
  ) => Promise<Answer<P, T>>;
};

/** How one party asks another; tests replace it with direct calls. */
export type AskParty<P extends Party> = <T extends Topic<P>>(
  topic: T,
  data: Ask<P, T>,
) => Promise<Answer<P, T>>;

export interface Envelope {
  to: Party;
  topic: string;
  data: unknown;
}

export type Reply = { ok: true; value: unknown } | { ok: false; reason: string };

/** Nobody received the message, as opposed to somebody answering with an error. */
export class Unreachable extends Error {
  override name = 'Unreachable';
}

/** Returns null when the message is not for this party, so others may answer it. */
export function receive<P extends Party>(
  me: P,
  handlers: Handlers<P>,
  trusted: (sender: chrome.runtime.MessageSender) => boolean,
  message: unknown,
  sender: chrome.runtime.MessageSender,
): Promise<Reply> | null {
  if (!isEnvelope(message) || message.to !== me) return null;
  if (!trusted(sender)) return Promise.resolve({ ok: false, reason: 'untrusted sender' });
  if (!Object.hasOwn(handlers, message.topic)) {
    return Promise.resolve({ ok: false, reason: `unknown topic: ${message.topic}` });
  }
  const handler = handlers[message.topic as Topic<P>] as (
    data: unknown,
    sender: chrome.runtime.MessageSender,
  ) => Promise<unknown>;
  return handler(message.data, sender).then(
    (value) => ({ ok: true, value }),
    (error: unknown) => ({ ok: false, reason: describeError(error) }),
  );
}

export function openReply(reply: unknown): unknown {
  if (typeof reply !== 'object' || reply === null || !('ok' in reply)) {
    throw new Unreachable('no answer');
  }
  const known = reply as Reply;
  if (!known.ok) throw new Error(known.reason);
  return known.value;
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isEnvelope(message: unknown): message is Envelope {
  return (
    typeof message === 'object' &&
    message !== null &&
    'to' in message &&
    'topic' in message &&
    typeof message.topic === 'string'
  );
}

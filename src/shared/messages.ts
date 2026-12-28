import type { Platform } from './browser.ts';

/**
 * Every message is a question with one answer. An extension message reaches all
 * extension contexts at once, so each one names the party it is meant for.
 */
export interface Contract {
  worker: {
    'status.check': { ask: null; answer: StatusReport };
  };
  workshop: {
    'blob.selfTest': { ask: null; answer: boolean };
  };
  page: {
    'panel.toggle': { ask: null; answer: null };
  };
}

export interface StatusReport {
  version: string;
  platform: Platform;
  workshopReady: boolean;
}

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

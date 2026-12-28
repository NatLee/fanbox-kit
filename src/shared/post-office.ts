import { ext } from './browser.ts';
import {
  describeError,
  openReply,
  receive,
  Unreachable,
  type Answer,
  type Ask,
  type Envelope,
  type Handlers,
  type Party,
  type Topic,
} from './messages.ts';

type Sender = chrome.runtime.MessageSender;

export function listen<P extends Party>(
  me: P,
  handlers: Handlers<P>,
  trusted: (sender: Sender) => boolean,
): void {
  ext.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    const reply = receive(me, handlers, trusted, message, sender);
    if (!reply) return false;
    void reply.then(sendResponse);
    return true;
  });
}

/** Asks another extension context. */
export function ask<P extends Exclude<Party, 'page'>, T extends Topic<P>>(
  to: P,
  topic: T,
  data: Ask<P, T>,
): Promise<Answer<P, T>> {
  const envelope: Envelope = { to, topic, data };
  return deliver(() => ext.runtime.sendMessage(envelope)) as Promise<Answer<P, T>>;
}

/** Asks the content script of one tab. */
export function askPage<T extends Topic<'page'>>(
  tabId: number,
  topic: T,
  data: Ask<'page', T>,
): Promise<Answer<'page', T>> {
  const envelope: Envelope = { to: 'page', topic, data };
  return deliver(() => ext.tabs.sendMessage(tabId, envelope)) as Promise<Answer<'page', T>>;
}

export function fromThisExtension(sender: Sender): boolean {
  return sender.id === ext.runtime.id;
}

/** True for pages that belong to the extension, such as the saving tab. */
export function fromOwnPage(sender: Sender): boolean {
  return fromThisExtension(sender) && Boolean(sender.url?.startsWith(ext.runtime.getURL('')));
}

/** True for our own content scripts running on a Fanbox page. */
export function fromFanboxPage(sender: Sender): boolean {
  if (!fromThisExtension(sender) || !sender.tab || !sender.url) return false;
  if (!URL.canParse(sender.url)) return false;
  const { protocol, hostname } = new URL(sender.url);
  return protocol === 'https:' && (hostname === 'fanbox.cc' || hostname.endsWith('.fanbox.cc'));
}

async function deliver(send: () => Promise<unknown>): Promise<unknown> {
  let reply: unknown;
  try {
    reply = await send();
  } catch (error) {
    throw new Unreachable(describeError(error));
  }
  return openReply(reply);
}

import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import type { Post } from '../../src/core/fanbox/post.ts';
import { outputWords, translator } from '../../src/locales/index.ts';
import type { AskParty, Handlers, Party } from '../../src/shared/messages.ts';
import type { Finding, OpenStep, Overview } from '../../src/shared/jobs.ts';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/settings.ts';
import { workerDuties, type Equipment } from '../../src/worker/duties.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { surroundings } from '../../src/worker/surroundings.ts';
import type { Saver } from '../../src/worker/saver.ts';
import { activity, seededRandom, type World } from './world.ts';

const begin = IDBDatabase.prototype.transaction;
IDBDatabase.prototype.transaction = function (...options) {
  const transaction = begin.apply(this, options);
  activity.transactions++;
  const end = () => void activity.transactions--;
  transaction.addEventListener('complete', end);
  transaction.addEventListener('abort', end);
  return transaction;
};

/** Without texts and archives, which most tests are not about. */
export const FILES_ONLY: Settings = {
  ...DEFAULT_SETTINGS,
  contents: { ...DEFAULT_SETTINGS.contents, body: false },
  saving: { ...DEFAULT_SETTINGS.saving, zip: false },
};

export const WORDS = outputWords(translator('en'));

/** An empty database and a worker that lives in the simulated world. */
export async function resetWorker(world: World, seed = 1): Promise<void> {
  await disconnect();
  globalThis.indexedDB = new IDBFactory();
  stored.settings = FILES_ONLY;
  stored.session = 'first';
  let tokens = 0;
  surroundings.now = world.now;
  surroundings.random = seededRandom(seed);
  surroundings.token = () => `token-${++tokens}`;
}

/** Calls handlers directly, copying data the way extension messages do. */
export function direct<P extends Party>(
  handlers: Handlers<P>,
  tab: { id?: number; incognito?: boolean } = {},
): AskParty<P> {
  const sender = { tab: { id: 1, incognito: false, ...tab } } as chrome.runtime.MessageSender;
  return async (topic, data) => structuredClone(await handlers[topic](structuredClone(data), sender));
}

/** What the simulated worker finds in its storage; tests may replace it. */
export const stored: { settings: Settings; session: string } = {
  settings: FILES_ONLY,
  session: 'first',
};

export function createWorker(saver: Saver, platform: Equipment['platform'] = 'chrome') {
  const workshop: Equipment['workshop'] = {
    ask: () => Promise.reject(new Error('no workshop in this test')),
    async close() {},
  };
  return workerDuties(
    () => '0.0.0',
    async () => ({ platform, saver, workshop }),
    async () => stored.settings,
    async () => stored.session,
    () => WORDS,
  );
}

export const idleSaver: Saver = {
  async wake() {},
  async refine(overview: Overview) {
    return overview;
  },
};

/** Opens a job for one post and returns how to deliver what was found. */
export async function openPost(
  askWorker: AskParty<'worker'>,
  postId = '501',
): Promise<{ jobId: number; deliver: (found: Post | Finding) => Promise<null> }> {
  const scope = { kind: 'post', creatorId: 'miravale', postId } as const;
  const runner = 'page';
  const opened = await askWorker('job.open', { scope, mode: 'ask', runner });
  assert.ok(opened.kind === 'opened');
  const { jobId } = opened;
  const { key } = (await askWorker('job.next', { jobId, runner })) as OpenStep;
  return {
    jobId,
    deliver(found) {
      const finding: Finding = 'kind' in found ? found : { kind: 'post', post: found };
      return askWorker('job.deliver', { jobId, runner, key, found: finding });
    },
  };
}

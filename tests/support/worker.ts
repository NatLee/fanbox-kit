import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import type { AskParty, Handlers, Party } from '../../src/shared/messages.ts';
import type { Overview } from '../../src/shared/jobs.ts';
import { workerDuties, type Equipment } from '../../src/worker/duties.ts';
import { disconnect } from '../../src/worker/store/database.ts';
import { surroundings } from '../../src/worker/surroundings.ts';
import type { Saver } from '../../src/worker/saver.ts';
import { seededRandom, type World } from './world.ts';

/** An empty database and a worker that lives in the simulated world. */
export async function resetWorker(world: World, seed = 1): Promise<void> {
  await disconnect();
  globalThis.indexedDB = new IDBFactory();
  let tokens = 0;
  surroundings.now = world.now;
  surroundings.random = seededRandom(seed);
  surroundings.token = () => `token-${++tokens}`;
}

/** Calls handlers directly, copying data the way extension messages do. */
export function direct<P extends Party>(handlers: Handlers<P>, incognito = false): AskParty<P> {
  const sender = { tab: { incognito } } as chrome.runtime.MessageSender;
  return async (topic, data) => structuredClone(await handlers[topic](structuredClone(data), sender));
}

export function createWorker(saver: Saver, platform: Equipment['platform'] = 'chrome') {
  const workshop: Equipment['workshop'] = {
    ask: () => Promise.reject(new Error('no workshop in this test')),
  };
  return workerDuties(
    () => '0.0.0',
    async () => ({ platform, saver, workshop }),
  );
}

export const idleSaver: Saver = {
  async wake() {},
  async refine(overview: Overview) {
    return overview;
  },
};

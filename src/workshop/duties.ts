import type { AskParty, Handlers } from '../shared/messages.ts';
import { createBench } from './bench.ts';
import { createKept } from './kept.ts';
import { textBlob } from './text-blob.ts';
import { createTools } from './tools.ts';

/** Work that needs a document. The saving tab on Android has its own bench. */
export function createWorkshop(askDispatch: AskParty<'dispatch'>): Handlers<'workshop'> {
  const kept = createKept(askDispatch);
  let ring: (() => void) | null = null;
  return {
    async 'blob.selfTest'() {
      const url = URL.createObjectURL(new Blob(['ready'], { type: 'text/plain' }));
      URL.revokeObjectURL(url);
      return url.startsWith('blob:');
    },
    async 'blob.open'(text) {
      return URL.createObjectURL(textBlob(text));
    },
    async 'blob.close'({ url }) {
      URL.revokeObjectURL(url);
      return null;
    },
    async 'archive.open'({ entries }) {
      const opened = await kept.open(entries);
      return opened instanceof Blob ? { url: URL.createObjectURL(opened) } : opened;
    },
    async 'kept.tidy'() {
      await kept.tidy();
      return null;
    },
    async 'bench.wake'() {
      if (ring) {
        ring();
        return null;
      }
      // Here it only packs files; the browser saves the archives.
      const hand = () => {
        throw new Error('only the saving tab can hand over files');
      };
      const bench = createBench(createTools(askDispatch, kept, { hand, show() {} }));
      ring = bench.ring;
      void bench.run();
      return null;
    },
  };
}

import type { Handlers } from '../shared/messages.ts';

/** Work that needs a document: blob URLs now, archives later. */
export const workshopDuties: Handlers<'workshop'> = {
  async 'blob.selfTest'() {
    const url = URL.createObjectURL(new Blob(['ready'], { type: 'text/plain' }));
    URL.revokeObjectURL(url);
    return url.startsWith('blob:');
  },
  // Only the saving tab has a bench; it replaces this.
  async 'bench.wake'() {
    return null;
  },
};

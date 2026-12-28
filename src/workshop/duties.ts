import type { TextContent } from '../core/plan/task.ts';
import type { Handlers } from '../shared/messages.ts';

export function textBlob({ type, content }: TextContent): Blob {
  return new Blob([content], { type: `${type};charset=utf-8` });
}

/** Work that needs a document: blob URLs now, archives later. */
export const workshopDuties: Handlers<'workshop'> = {
  async 'blob.selfTest'() {
    const url = URL.createObjectURL(new Blob(['ready'], { type: 'text/plain' }));
    URL.revokeObjectURL(url);
    return url.startsWith('blob:');
  },
  async 'blob.open'({ type, content }) {
    return URL.createObjectURL(textBlob({ type, content }));
  },
  async 'blob.close'({ url }) {
    URL.revokeObjectURL(url);
    return null;
  },
  // Only the saving tab has a bench; it replaces this.
  async 'bench.wake'() {
    return null;
  },
};

import type { FileView, Overview } from '../shared/jobs.ts';

/** How files reach the disk. The queue decides what is saved and when. */
export interface Saver {
  /**
   * There may be files to start or to stop. `asked` is true when the user just
   * did something, which is the only time a new tab may be opened.
   */
  wake(asked: boolean): Promise<void>;
  /** Adds progress only the browser knows. */
  refine(overview: Overview): Promise<Overview>;
  /** Desktop browser progress for a single page of the queue. */
  refineFiles?(files: FileView[]): Promise<void>;
}

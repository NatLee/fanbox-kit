import { readInterrupt } from '../core/pacing/interrupts.ts';
import type { SaveOutcome } from '../core/pacing/shipment.ts';
import { isLocal, sourceOf, type Task, type TextContent } from '../core/plan/task.ts';
import type { ArchiveEntry } from '../shared/archive.ts';
import type { Platform } from '../shared/browser.ts';
import type { FileView } from '../shared/jobs.ts';
import { describeError } from '../shared/messages.ts';
import type { SavingRules, Settings } from '../shared/settings.ts';
import { hasPackWork, readArchive, readKept } from './packs.ts';
import {
  claimTask,
  finishTask,
  hasOpenTasks,
  readActiveTasks,
  readHold,
  readText,
  recordProgress,
  takeTurn,
} from './queue.ts';
import type { Saver } from './saver.ts';
import { surroundings } from './surroundings.ts';

type Item = chrome.downloads.DownloadItem;

/** The parts of the downloads API in use. */
export interface DownloadsApi {
  download(options: chrome.downloads.DownloadOptions): Promise<number>;
  search(query: chrome.downloads.DownloadQuery): Promise<Item[]>;
  cancel(id: number): Promise<void>;
  pause(id: number): Promise<void>;
  resume(id: number): Promise<void>;
  erase(query: chrome.downloads.DownloadQuery): Promise<unknown>;
}

/** `incognito` exists only in Firefox, so the Chrome types do not know it. */
export type ExtraOptions = Pick<
  chrome.downloads.DownloadOptions,
  'conflictAction' | 'saveAs'
> & { incognito?: boolean };

/** What to do when a file of the same name exists already. */
export function conflictOptions(
  conflict: Settings['saving']['conflict'],
  platform: Platform,
): ExtraOptions {
  if (conflict === 'overwrite') return { conflictAction: 'overwrite', saveAs: false };
  if (conflict === 'rename') return { conflictAction: 'uniquify', saveAs: false };
  // Firefox cannot ask only when it matters, so there the user chooses always.
  return platform === 'firefox'
    ? { conflictAction: 'uniquify', saveAs: true }
    : { conflictAction: 'prompt', saveAs: false };
}

/** The workshop turns what we make into something the browser can download. */
export interface Blobs {
  open(text: TextContent): Promise<string>;
  openArchive(entries: ArchiveEntry[]): Promise<{ url: string } | { missing: number[] }>;
  close(url: string): Promise<void>;
  /** Lets the workshop fetch files for archives, unless it does already. */
  pack(): Promise<void>;
  /** Removes contents of archives that are saved. */
  tidy(): Promise<void>;
  /** Nothing is being saved any more. */
  rest(): Promise<void>;
}

const RECHECK_MS = 60_000;

/** Saves through the browser's own download manager. */
export function createBrowserSaver(
  downloads: DownloadsApi,
  /** Calls `wake` at the given time, even if the worker is stopped meanwhile. */
  wakeAt: (time: number | null) => void,
  optionsFor: (task: Task) => Promise<ExtraOptions>,
  blobs: Blobs,
  rules: () => Promise<SavingRules>,
): Saver {
  let running = Promise.resolve();

  const step = async () => {
    const pause = (await readHold()) === 'user';
    let nextTurn = Infinity;
    for (const task of await readActiveTasks()) {
      // The workshop reports about files it packs by itself.
      if (task.mode === 'direct') nextTurn = Math.min(nextTurn, await catchUp(task, pause));
    }
    for (;;) {
      // Transfers that were paused go on before anything new begins.
      const next: Awaited<ReturnType<typeof claimTask>> =
        nextTurn < Infinity
          ? { kind: 'wait', until: nextTurn }
          : await claimTask(await rules(), ['direct']);
      if (next.kind === 'start') {
        await launch(next.task, next.claim);
        continue;
      }
      const packing = await hasPackWork();
      if (packing && next.kind !== 'held') await blobs.pack().catch(() => {});
      const recheck = surroundings.now() + RECHECK_MS;
      const active = packing || (await readActiveTasks()).length > 0;
      if (next.kind === 'wait') wakeAt(active ? Math.min(next.until, recheck) : next.until);
      else wakeAt(active ? recheck : null);
      if (!(await hasOpenTasks())) {
        if ((await readKept()) !== null) await blobs.tidy().catch(() => {});
        await blobs.rest().catch(() => {});
      }
      return;
    }
  };

  /** Returns null when a text or archive cannot be saved now. */
  const openOwn = async (task: Task, claim: string): Promise<string | null> => {
    try {
      let blobUrl: string;
      if (task.kind === 'archive') {
        const opened = await blobs.openArchive(await readArchive(task));
        if ('missing' in opened) {
          await finishTask(task.id, claim, { kind: 'incomplete', missing: opened.missing });
          return null;
        }
        blobUrl = opened.url;
      } else {
        blobUrl = await blobs.open((await readText(task))!);
      }
      // Noted first, so that the download can be recognized after a restart.
      if (await recordProgress(task.id, claim, { blobUrl })) return blobUrl;
      await blobs.close(blobUrl).catch(() => {});
      await finishTask(task.id, claim, { kind: 'canceled' });
    } catch (error) {
      const trouble = { code: 'refused', detail: describeError(error) } as const;
      await finishTask(task.id, claim, { kind: 'failed', trouble });
    }
    return null;
  };

  const launch = async (task: Task, claim: string) => {
    const url = isLocal(task) ? await openOwn(task, claim) : sourceOf(task);
    if (url === null) return;
    try {
      const downloadId = await downloads.download({
        ...(await optionsFor(task)),
        url,
        filename: task.path.join('/'),
      });
      const wanted = await recordProgress(task.id, claim, { downloadId });
      if (!wanted) await stop(task.id, claim, downloadId);
    } catch (error) {
      await finishTask(task.id, claim, readRefusal(describeError(error)));
    }
  };

  /**
   * Compares our record of a task with what the browser knows about it. Returns
   * when a paused transfer may continue, or infinity if it does not wait.
   */
  const catchUp = async (task: Task, pause: boolean): Promise<number> => {
    const claim = task.claim!;
    const item = await findItem(task);
    if (!item) {
      await finishTask(task.id, claim, { kind: 'lost' });
      return Infinity;
    }
    const received = Math.max(item.bytesReceived, 0);
    if (item.state === 'in_progress') {
      if (task.stopping) {
        await stop(task.id, claim, item.id, received);
        return Infinity;
      }
      const total = item.totalBytes > 0 ? item.totalBytes : task.total;
      await recordProgress(task.id, claim, { downloadId: item.id, received, total });
      return pause ? hold(task, item) : release(task, item);
    }
    if (task.blobUrl) await blobs.close(task.blobUrl).catch(() => {});
    if (item.state === 'complete') {
      const bytes = Math.max(item.fileSize, received);
      await finishTask(task.id, claim, { kind: 'saved', bytes, confirmed: true });
      return Infinity;
    }
    await finishTask(task.id, claim, readInterrupt(item.error ?? 'NETWORK_FAILED'), received);
    // Removes the partial file; the next attempt starts over.
    await downloads.erase({ id: item.id }).catch(() => {});
    return Infinity;
  };

  const hold = async (task: Task, item: Item): Promise<number> => {
    // One the user paused in the browser stays theirs to continue.
    if (!item.paused) {
      await recordProgress(task.id, task.claim!, { onHold: true });
      await downloads.pause(item.id).catch(() => {});
    }
    return Infinity;
  };

  const release = async (task: Task, item: Item): Promise<number> => {
    if (!task.onHold) return Infinity;
    if (item.paused) {
      const until = await takeTurn(await rules());
      if (until !== null) return until;
      await downloads.resume(item.id).catch(() => {});
    }
    await recordProgress(task.id, task.claim!, { onHold: false });
    return Infinity;
  };

  const stop = async (taskId: number, claim: string, downloadId: number, received = 0) => {
    await downloads.cancel(downloadId).catch(() => {});
    await finishTask(taskId, claim, { kind: 'canceled' }, received);
  };

  const findItem = async (task: Task): Promise<Item | undefined> => {
    const url = sourceOf(task);
    // A text that was not prepared yet. Searching for nothing finds everything.
    if (url === '') return undefined;
    if (task.downloadId !== null) {
      const [item] = await downloads.search({ id: task.downloadId });
      return item?.url === url ? item : undefined;
    }
    // The worker stopped before it could note the id.
    const items = await downloads.search({ url });
    return items.find((item) => Date.parse(item.startTime) >= task.claimedAt - 1_000);
  };

  const refineFiles = async (files: FileView[]) => {
    const ids = new Map<number, number>();
    for (const task of await readActiveTasks()) {
      if (task.downloadId !== null) ids.set(task.id, task.downloadId);
    }
    for (const file of files) {
      const id = ids.get(file.id);
      if (id === undefined) continue;
      const [item] = await downloads.search({ id });
      if (!item) continue;
      file.received = item.bytesReceived;
      if (item.totalBytes > 0) file.total = item.totalBytes;
    }
  };

  return {
    wake() {
      // One at a time, so that no task is mistaken for lost while it starts.
      running = running.then(step, step);
      return running;
    },

    refineFiles,
    async refine(overview) {
      await refineFiles(overview.jobs.flatMap((job) => job.files));
      return overview;
    },
  };
}

/** The browser did not even begin, so repeating the same call is pointless. */
function readRefusal(detail: string): SaveOutcome {
  if (/cancel/i.test(detail)) return { kind: 'canceled' };
  return { kind: 'refused', trouble: { code: 'refused', detail } };
}

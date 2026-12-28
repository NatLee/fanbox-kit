import { readFileStatus } from '../core/pacing/interrupts.ts';
import type { SaveOutcome } from '../core/pacing/shipment.ts';
import { crc32, entryBytes } from '../core/archive/zip.ts';
import { flatName } from '../core/naming/render.ts';
import type { Task } from '../core/plan/task.ts';
import type { ArchiveEntry } from '../shared/archive.ts';
import { describeError, type AskParty, type ClaimAnswer } from '../shared/messages.ts';
import { textBlob } from './text-blob.ts';

/** Collects a file while it arrives. */
export interface Sink {
  write(chunk: Uint8Array): Promise<void>;
  close(): Promise<Blob>;
  discard(): Promise<void>;
}

/** The surroundings of the saving tab, replaced in tests. */
export interface Tools {
  askDispatch: AskParty<'dispatch'>;
  fetchFile(url: string, signal: AbortSignal): Promise<Response>;
  /** Where a file is collected depends on whether it goes into an archive. */
  openSink(task: Task): Promise<Sink>;
  openArchive(entries: ArchiveEntry[]): Promise<Blob | { missing: number[] }>;
  /** Gives the finished file to the browser. */
  hand(file: Blob, name: string): void;
  /** Runs something about every second until the returned function is called. */
  everySecond(work: () => void): () => void;
  now(): number;
}

export interface Progress {
  received: number;
  total: number | null;
}

export type CarryResult = { outcome: SaveOutcome; file: Blob | null; sink: Sink | null };

/** No data for this long means the connection is dead. */
const STALL_MS = 60_000;
/** Shorter than the time after which the worker gives the task to someone else. */
const SILENCE_MS = 45_000;

/**
 * Fetches one file, keeps it for an archive or hands it to the browser, and
 * reports the result.
 */
export async function carry(
  tools: Tools,
  { task, claim, text, archive, packLimit }: Extract<ClaimAnswer, { kind: 'start' }>,
  leaving: AbortSignal,
  onProgress: (progress: Progress) => void,
): Promise<CarryResult> {
  const packing = task.mode === 'pack';
  const fits = (bytes: number) => !packing || entryBytes(task.path, bytes) <= packLimit;
  const abort = new AbortController();
  const signal = AbortSignal.any([abort.signal, leaving]);
  const progress: Progress = { received: 0, total: task.size };
  let lastData = tools.now();
  let lastBeat = tools.now();
  let stopped = false;

  const beat = async () => {
    const { keepGoing } = await tools.askDispatch('task.progress', {
      taskId: task.id,
      claim,
      ...progress,
    });
    lastBeat = tools.now();
    if (!keepGoing) {
      stopped = true;
      abort.abort(new Error('stopped'));
    }
  };
  const endBeats = tools.everySecond(() => {
    const now = tools.now();
    if (now - lastData > STALL_MS) abort.abort(new Error('no data received'));
    // Without contact the worker may already have replaced us.
    if (now - lastBeat > SILENCE_MS) abort.abort(new Error('no contact with the background'));
    beat().catch(() => {});
  });

  let sink: Sink | null = null;
  let file: Blob | null = null;
  let crc = 0;
  /** Asks once more, so that nothing is handed over after a stop. */
  const deliver = async (make: () => Promise<Blob>): Promise<SaveOutcome> => {
    await beat();
    signal.throwIfAborted();
    try {
      file = await make();
    } catch (error) {
      // A full disk can show only when the file is closed.
      return diskTrouble(error);
    }
    if (packing) return { kind: 'packed', bytes: file.size, crc };
    tools.hand(file, flatName(task.path));
    return { kind: 'saved', bytes: file.size, confirmed: false };
  };
  const work = async (): Promise<SaveOutcome> => {
    if (archive) {
      const opened = await tools.openArchive(archive);
      if (!(opened instanceof Blob)) return { kind: 'incomplete', missing: opened.missing };
      return deliver(async () => opened);
    }
    if (text) {
      const blob = textBlob(text);
      if (!packing) return deliver(async () => blob);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      crc = crc32(bytes);
      try {
        sink = await tools.openSink(task);
        await sink.write(bytes);
      } catch (error) {
        return diskTrouble(error);
      }
      return deliver(sink.close);
    }
    const response = await tools.fetchFile(task.urls[task.urlAt]!, signal);
    const refusal = readFileStatus(response.status);
    if (refusal || !response.body) {
      await response.body?.cancel().catch(() => {});
      return refusal ?? networkTrouble('empty answer');
    }
    const length = Number(response.headers.get('Content-Length'));
    const exact = length > 0 && !response.headers.get('Content-Encoding');
    if (exact) progress.total = length;
    if (exact && !fits(length)) {
      await response.body.cancel().catch(() => {});
      return { kind: 'tooLarge' };
    }

    try {
      sink = await tools.openSink(task);
    } catch (error) {
      await response.body.cancel().catch(() => {});
      return diskTrouble(error);
    }
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      try {
        await sink.write(value);
      } catch (error) {
        await reader.cancel().catch(() => {});
        return diskTrouble(error);
      }
      if (packing) crc = crc32(value, crc);
      progress.received += value.byteLength;
      lastData = tools.now();
      onProgress({ ...progress });
      if (!fits(progress.received)) {
        await reader.cancel().catch(() => {});
        return { kind: 'tooLarge' };
      }
    }
    if (exact && progress.received !== length) return networkTrouble('incomplete file');
    return deliver(sink.close);
  };

  let outcome: SaveOutcome;
  try {
    outcome = await work();
  } catch (error) {
    if (leaving.aborted) outcome = { kind: 'lost' };
    else if (stopped) outcome = { kind: 'canceled' };
    else outcome = networkTrouble(describeError(abort.signal.reason ?? error));
  }
  endBeats();
  const kept = sink as Sink | null;
  const useful = outcome.kind === 'saved' || outcome.kind === 'packed';
  if (!useful) await kept?.discard().catch(() => {});
  const { received } = progress;
  const report = { taskId: task.id, claim, outcome, received };
  await tools.askDispatch('task.finish', report).catch(() => {});
  return outcome.kind === 'saved'
    ? { outcome, file, sink: kept }
    : { outcome, file: null, sink: null };
}

function networkTrouble(detail: string): SaveOutcome {
  return { kind: 'failed', trouble: { code: 'network', detail } };
}

function diskTrouble(error: unknown): SaveOutcome {
  return { kind: 'refused', trouble: { code: 'disk', detail: describeError(error) } };
}

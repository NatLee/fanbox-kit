import { readFileStatus } from '../core/pacing/interrupts.ts';
import type { SaveOutcome } from '../core/pacing/shipment.ts';
import type { Task, TextContent } from '../core/plan/task.ts';
import { describeError, type AskParty } from '../shared/messages.ts';
import { textBlob } from './duties.ts';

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
  openSink(name: string): Promise<Sink>;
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

/** Fetches one file, hands it to the browser and reports the result. */
export async function carry(
  tools: Tools,
  task: Task,
  claim: string,
  text: TextContent | null,
  leaving: AbortSignal,
  onProgress: (progress: Progress) => void,
): Promise<CarryResult> {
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
  // On Android the path was planned as a single name.
  const name = task.path.at(-1)!;
  const work = async (): Promise<SaveOutcome> => {
    if (text) {
      file = textBlob(text);
      await beat();
      signal.throwIfAborted();
      tools.hand(file, name);
      return { kind: 'saved', bytes: file.size, confirmed: false };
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

    try {
      sink = await tools.openSink(name);
    } catch (error) {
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
      progress.received += value.byteLength;
      lastData = tools.now();
      onProgress({ ...progress });
    }
    if (exact && progress.received !== length) return networkTrouble('incomplete file');

    // One last question, so that nothing is handed over after a stop.
    await beat();
    signal.throwIfAborted();
    file = await sink.close();
    tools.hand(file, name);
    return { kind: 'saved', bytes: progress.received, confirmed: false };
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
  if (outcome.kind !== 'saved') await kept?.discard().catch(() => {});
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

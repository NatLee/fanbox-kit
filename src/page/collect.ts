import { readAnswer, requestOf, type Step } from '../core/collect/steps.ts';
import type { HtmlNode } from '../core/fanbox/legacy-html.ts';
import type { Finding } from '../shared/jobs.ts';
import { describeError } from '../shared/messages.ts';
import { callApi, type ApiResult, type Line } from './api-client.ts';

/**
 * Works through the open steps of a job until none is left, or until the worker
 * says that it is over. All progress is stored by the worker, so this page may
 * disappear at any moment.
 */
export async function collectJob(
  line: Line,
  jobId: number,
  parseHtml: (html: string) => HtmlNode,
  restart?: AbortSignal,
): Promise<void> {
  const { askWorker, runner } = line;
  while (!restart?.aborted) {
    const next = await askWorker('job.next', { jobId, runner });
    if ('kind' in next) return;
    const answer = await callApi(line, jobId, requestOf(next.step), restart);
    if (answer.kind === 'ended') return;
    const found = interpret(next.step, answer, parseHtml);
    await askWorker('job.deliver', { jobId, runner, key: next.key, found });
  }
}

function interpret(
  step: Step,
  answer: Exclude<ApiResult, { kind: 'ended' }>,
  parseHtml: (html: string) => HtmlNode,
): Finding {
  switch (answer.kind) {
    case 'missing':
      return { kind: 'problem', code: 'gone', detail: answer.detail };
    case 'login':
    case 'gaveUp':
      return { kind: 'problem', code: answer.kind, detail: answer.detail };
    case 'ok':
      try {
        return readAnswer(step, answer.json, parseHtml);
      } catch (error) {
        return { kind: 'problem', code: 'unreadable', detail: describeError(error) };
      }
  }
}

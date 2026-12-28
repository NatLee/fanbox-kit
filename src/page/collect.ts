import type { HtmlNode } from '../core/fanbox/legacy-html.ts';
import { readPost } from '../core/fanbox/read-post.ts';
import type { Scope } from '../core/route/place.ts';
import type { Collected } from '../shared/jobs.ts';
import { describeError } from '../shared/messages.ts';
import { callApi, type ApiResult, type Line } from './api-client.ts';

export type PostScope = Extract<Scope, { kind: 'post' }>;

/** Collects one post and hands it to the worker, which saves the files. */
export async function collectPost(
  line: Line,
  scope: PostScope,
  parseHtml: (html: string) => HtmlNode,
): Promise<'collected' | 'alreadyRunning' | 'stopped'> {
  const { jobId, fresh } = await line.askWorker('job.open', { scope });
  if (!fresh) return 'alreadyRunning';

  const request = `post.info?postId=${encodeURIComponent(scope.postId)}`;
  const answer = await callApi(line, jobId, request);
  if (answer.kind === 'stopped') return 'stopped';
  const result = interpret(answer, parseHtml);
  await line.askWorker('job.deliver', { jobId, result });
  return 'collected';
}

function interpret(
  answer: Exclude<ApiResult, { kind: 'stopped' }>,
  parseHtml: (html: string) => HtmlNode,
): Collected {
  switch (answer.kind) {
    case 'missing':
      return { kind: 'problem', code: 'gone', detail: answer.detail };
    case 'login':
    case 'gaveUp':
      return { kind: 'problem', code: answer.kind, detail: answer.detail };
    case 'ok':
      try {
        return { kind: 'post', post: readPost(answer.json, parseHtml) };
      } catch (error) {
        return { kind: 'problem', code: 'unreadable', detail: describeError(error) };
      }
  }
}

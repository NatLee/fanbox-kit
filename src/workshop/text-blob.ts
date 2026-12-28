import type { TextContent } from '../core/plan/task.ts';

export function textBlob({ type, content }: TextContent): Blob {
  return new Blob([content], { type: `${type};charset=utf-8` });
}

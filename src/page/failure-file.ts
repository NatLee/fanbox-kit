import type { Translate } from '../locales/index.ts';
import type { JobFailure } from '../shared/jobs.ts';
import { postLink } from './ui/wording.ts';

function reason(row: JobFailure, t: Translate): string {
  switch (row.kind) {
    case 'file':
      return row.code ? t(`trouble.${row.code}`) : t('report.unknown');
    case 'pause':
      return t(`pause.${row.code}`);
    case 'read':
      return row.count
        ? t('notes.unreadable', { count: String(row.count) })
        : t(`note.${row.code}`);
  }
}

/** Stable JSON fields and a human-readable reason in the current interface language. */
export function failureFile(rows: JobFailure[], t: Translate): string {
  const failures = rows.map((row) => ({
    kind: row.kind,
    code: row.code,
    reason: reason(row, t),
    ...(row.kind === 'file' && { fileName: row.name }),
    ...(row.kind === 'read' && row.count && { count: row.count }),
    links: row.sources.map((source) => postLink({ ...source, title: '' }).address),
  }));
  return JSON.stringify({ version: 1, failures }, null, 2);
}

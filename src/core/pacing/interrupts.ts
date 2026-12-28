import type { SaveOutcome } from './shipment.ts';

/** Translates why the browser stopped a download into what to do next. */
export function readInterrupt(reason: string): SaveOutcome {
  switch (reason) {
    case 'USER_CANCELED':
      return { kind: 'canceled' };
    // The browser was closed, which is nobody's failure.
    case 'USER_SHUTDOWN':
    case 'CRASH':
      return { kind: 'lost' };
    // The browser reports a missing file this way.
    case 'SERVER_BAD_CONTENT':
      return { kind: 'missing', detail: reason };
    // Without a login, asking again gives the same answer.
    case 'SERVER_UNAUTHORIZED':
      return { kind: 'refused', trouble: { code: 'login', detail: reason } };
    case 'SERVER_FORBIDDEN':
      return { kind: 'failed', trouble: { code: 'forbidden', detail: reason } };
    case 'FILE_TRANSIENT_ERROR':
    case 'FILE_TOO_SHORT':
      return { kind: 'failed', trouble: { code: 'disk', detail: reason } };
  }
  if (reason.startsWith('FILE_')) {
    return { kind: 'refused', trouble: { code: 'disk', detail: reason } };
  }
  const code = reason.startsWith('SERVER_') ? 'server' : 'network';
  return { kind: 'failed', trouble: { code, detail: reason } };
}

/** The same decision for a file we fetch ourselves. Null means success. */
export function readFileStatus(status: number): SaveOutcome | null {
  if (status >= 200 && status < 300) return null;
  const detail = `HTTP ${status}`;
  if (status === 404 || status === 410) return { kind: 'missing', detail };
  if (status === 401) return { kind: 'refused', trouble: { code: 'login', detail } };
  const code = status === 403 ? 'forbidden' : 'server';
  return { kind: 'failed', trouble: { code, detail } };
}

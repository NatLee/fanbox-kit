import { OPEN_STATES } from '../core/plan/task.ts';
import type { Translate } from '../locales/index.ts';
import type { Hold } from '../shared/jobs.ts';
import { HOLD, HOLD_TOLD } from './queue.ts';
import { transact, type Job, type Tables, type Told } from './store/database.ts';

/**
 * finished: nothing is left to do. ready: files wait for the user to start.
 * attention: reading failed or an archive remains unsaved. quota: the daily limit.
 */
export type Notice =
  | { kind: 'finished'; saved: number; archives?: number; handed: number; failed: number }
  | { kind: 'ready'; count: number }
  | { kind: 'attention' }
  | { kind: 'quota' };

/**
 * What has happened since the last call. This is remembered in the database, so
 * nothing is told twice, not even after the worker was stopped.
 */
export function takeNotices(): Promise<Notice[]> {
  return transact(['jobs', 'tasks', 'meta'], 'readwrite', async (tables) => {
    const notices: Notice[] = [];
    for (const job of await tables.all('jobs')) {
      if (job.told === 'user' || job.dropped) continue;
      const state = await stateOf(tables, job);
      if (state === (job.told ?? null)) continue;
      await tables.put('jobs', { ...job, told: state });
      if (state === 'ready') notices.push({ kind: 'ready', count: job.ready });
      if (state === 'attention') notices.push({ kind: 'attention' });
      if (state === 'finished') {
        const [saved, handed, failed] = [
          await tables.countTasks(job.id, 'done'),
          await tables.countTasks(job.id, 'handed'),
          await tables.countTasks(job.id, 'failed'),
        ];
        const archives = job.savedArchives ?? 0;
        notices.push({
          kind: 'finished', saved: saved - archives, ...(archives > 0 && { archives }), handed, failed,
        });
      }
    }

    const hold = await tables.single<Hold | null>(HOLD, null);
    if (hold === 'quota' && (await tables.single(HOLD_TOLD, null)) === null) {
      await tables.setSingle(HOLD_TOLD, hold);
      notices.push({ kind: 'quota' });
    }
    return notices;
  });
}

async function stateOf(tables: Tables, job: Job): Promise<Told> {
  if (job.collect === 'collecting' || job.pause?.code === 'user') return null;
  if (job.collect === 'paused' || job.collect === 'failed') return 'attention';
  for (const state of OPEN_STATES) {
    if ((await tables.countTasks(job.id, state)) > 0) return null;
  }
  if ((await tables.countTasks(job.id, 'packed')) > 0) return 'attention';
  return job.ready > 0 ? 'ready' : 'finished';
}

/**
 * Titles and creators are left out, because notifications also appear on locked
 * and shared screens.
 */
export function noticeText(notice: Notice, t: Translate): string {
  if (notice.kind !== 'finished') {
    return t(`notice.${notice.kind}`, notice.kind === 'ready' ? { count: `${notice.count}` } : {});
  }
  const parts = (['saved', 'archives', 'handed', 'failed'] as const)
    .filter((key) => (notice[key] ?? 0) > 0)
    .map((key) => t(`notice.${key}`, { count: String(notice[key]) }));
  return parts.length > 0 ? parts.join(' ') : t('notice.nothing');
}

import { useEffect, useState } from 'preact/hooks';
import type { Translate } from '../../locales/index.ts';
import { POST_QUEUE_SIZE, type JobView, type PostQueuePage, type QueuePost } from '../../shared/jobs.ts';
import type { Actions } from './app.tsx';
import { Icon } from './icon.tsx';
import { PagePicker } from './page-picker.tsx';
import { postLink } from './wording.ts';

interface Props {
  job: JobView;
  running: boolean;
  visible: boolean;
  query: Actions['postQueue'];
  t: Translate;
}

/** The pending window follows the scanner. All posts stay in discovery order. */
export function PostQueue({ job, running, visible, query, t }: Props) {
  const { found, read, lists } = job.progress;
  const total = job.queueTotal ?? found;
  const pending = Math.max(0, found - read);
  const active = ['collecting', 'paused', 'interrupted'].includes(job.collect);
  const [open, setOpen] = useState<boolean | null>(null);
  const [all, setAll] = useState(false);
  const [page, setPage] = useState(0);
  const [attempt, retry] = useState(0);
  const [answer, setAnswer] = useState<{ key: string; result: PostQueuePage | null } | null>(null);
  const expanded = open ?? active;
  const pendingOnly = !all && active && pending > 0;
  const count = pendingOnly ? pending : total;
  const pages = Math.ceil(count / POST_QUEUE_SIZE);
  const current = Math.max(0, Math.min(page, pages - 1));
  const pageSize = Math.min(POST_QUEUE_SIZE, count - current * POST_QUEUE_SIZE);
  const key = `${job.id}/${pendingOnly}/${current}`;
  const first = job.pendingPosts[0];
  const preview = pendingOnly && current === 0;
  const remote = expanded && visible && count > 0 && (!preview || count > job.pendingPosts.length);
  const data = remote && answer?.key === key ? answer.result : undefined;
  const rows: QueuePost[] = data?.posts ?? (preview ? job.pendingPosts.map((post, index) => ({
    ...post, order: index, state: post.comments ? 'comments' : 'open',
  })) : []);

  useEffect(() => {
    if (current !== page) setPage(current);
  }, [page, current]);
  // Do not read the list on each progress tick or while the drawer is hidden.
  useEffect(() => {
    if (!remote) return;
    let ignored = false;
    const finish = (result: PostQueuePage | null) => {
      if (!ignored) setAnswer({ key, result });
    };
    query(job.id, current, pendingOnly).then(finish, () => finish(null));
    return () => { ignored = true; };
  }, [remote, query, key, job.id, current, pendingOnly, pending, total, first?.postId, first?.comments, attempt]);

  const counts = t('queue.counts', { found: String(total), pending: String(pending) });
  const multi = !('creatorId' in job.scope);
  // Preserve deliberate navigation when the same job changes from scanning to review.
  const browse = (next: number) => {
    setOpen(true);
    setPage(next);
  };
  return (
    <div class="post-queue">
      <div class="queue-bar">
        <button type="button" class="queue-toggle" aria-expanded={expanded}
          onClick={() => setOpen(!expanded)}>
          <Icon name="next" size={14} />{t('queue.posts')}
        </button>
        {expanded && active && pending > 0 ? (
          <div class="queue-filters" role="group" aria-label={counts}>
            <button type="button" aria-pressed={pendingOnly} onClick={() => { browse(0); setAll(false); }}>
              {t('queue.waitList', { count: String(pending) })}
            </button>
            <button type="button" aria-pressed={!pendingOnly} onClick={() => { browse(0); setAll(true); }}>
              {t('queue.all', { count: String(total) })}
            </button>
          </div>
        ) : (
          <span class="note">{active ? counts : t('queue.total', { count: String(total) })}</span>
        )}
      </div>
      <div class="queue-body" aria-hidden={!expanded}>
        <div class="queue-window">
          {lists > 0 && active && !count && <p class="queue-discovery">{t('queue.discovering')}</p>}
          {data === null && (
            <div class="between">
              <p class="warning" role="alert">{t('queue.refresh')}</p>
              <button type="button" class="small" onClick={() => retry(attempt + 1)}>{t('files.try')}</button>
            </div>
          )}
          {pageSize > 0 && data !== null && (
            <div class="queue-page" style={`--rows: ${pageSize}`} aria-busy={remote && data === undefined}>
              {!rows.length && remote && data === undefined && <p class="note" role="status">{t('queue.loading')}</p>}
              {expanded && !!rows.length && <ul key={key}>
                {rows.map((post, index) => {
                  const reading = running && !job.pickFirst && lists === 0 && first?.postId === post.postId;
                  const state = post.skipped ? 'queue.omitted' : post.state === 'read' ? 'queue.processed'
                    : reading ? post.state === 'comments' ? 'queue.comments' : 'phase.reading' : 'queue.pending';
                  const { address, label } = postLink(post);
                  const number = pendingOnly ? current * POST_QUEUE_SIZE + index + 1 : post.order + 1;
                  return (
                    <li key={post.postId} data-state={reading ? 'reading' : post.skipped ? 'skipped' : post.state}>
                      <span class="queue-number">{number}</span>
                      <a href={address} title={`@${post.creatorId} · ${label} · #${post.postId}`}
                        target="_blank" rel="noopener">
                        {multi && <bdi>@{post.creatorId}</bdi>}
                        <span>{label}</span>
                      </a>
                      <span class="queue-status">{t(state)}</span>
                    </li>
                  );
                })}
              </ul>}
            </div>
          )}
          {expanded && pages > 1 && (
            <PagePicker {...{ current, pages, t }} setPage={browse} label={t('queue.page')} />
          )}
        </div>
      </div>
    </div>
  );
}

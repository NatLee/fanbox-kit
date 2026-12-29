import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { formatDate } from '../../core/naming/template.ts';
import { FILE_TYPES } from '../../core/select/file-type.ts';
import type { Translate } from '../../locales/index.ts';
import type { JobView, ReadyFiles } from '../../shared/jobs.ts';
import type { ReadyPost } from '../../shared/messages.ts';
import type { Actions } from './app.tsx';
import { Icon } from './icon.tsx';
import { postLink } from './wording.ts';

const PAGE_SIZE = 10;
const GROUPS = [...FILE_TYPES, 'cover', 'text'] as const;

/** A draft belongs to this page and is discarded when the ready files change. */
export type SelectionDrafts = Map<number, { count: number; posts: ReadyPost[]; excluded: Set<string> }>;

interface Props {
  job: JobView;
  drafts: SelectionDrafts;
  actions: Actions;
  summary(files: ReadyFiles | undefined, count: number): ComponentChildren;
  t: Translate;
}

/** Use the same selection for the file estimate and the worker's explicit list. */
function chosenPosts(posts: ReadyPost[], excluded: Set<string>) {
  const ids: string[] = [];
  const files: ReadyFiles = { groups: {}, known: 0, bytes: 0 };
  let count = 0;
  for (const post of posts) {
    if (excluded.has(post.postId)) continue;
    ids.push(post.postId);
    count += post.count;
    files.known += post.files.known;
    files.bytes += post.files.bytes;
    for (const type of GROUPS) {
      const n = post.files.groups[type];
      if (n) files.groups[type] = (files.groups[type] ?? 0) + n;
    }
  }
  return { ids, files, count };
}

/** Only load a completed scan's post summaries when the user asks to choose. */
export function PostSelection({ job, drafts, actions, summary, t }: Props) {
  const previous = drafts.get(job.id);
  const draft = previous?.count === job.ready ? previous : null;
  const [posts, setPosts] = useState<ReadyPost[] | null>(draft?.posts ?? null);
  const [excluded, setSelection] = useState(draft?.excluded ?? new Set<string>());
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [page, setPage] = useState(0);
  const selected = useMemo(() => posts && chosenPosts(posts, excluded), [posts, excluded]);
  const pages = posts ? Math.ceil(posts.length / PAGE_SIZE) : 0;
  const saveLabel = selected
    ? t('pick.save', { count: String(selected.count) })
    : Object.values(job.counts).some(Boolean)
      ? t('pick.remaining', { count: String(job.ready) })
      : t('job.start');

  async function toggle() {
    if (posts) {
      setExpanded(!expanded);
      return;
    }
    setLoading(true);
    setError(false);
    try {
      const rows = await actions.readyPosts(job.id);
      if (rows.length === 0) {
        setError(true);
        return;
      }
      setPosts(rows);
      setExpanded(true);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  function setExcluded(next: Set<string>) {
    if (posts && next.size > 0) drafts.set(job.id, { count: job.ready, posts, excluded: next });
    else drafts.delete(job.id);
    setSelection(next);
  }

  function change(id: string) {
    const next = new Set(excluded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExcluded(next);
  }

  return (
    <>
      <div class="post-selection">
        <div class="between">
          <button
            type="button"
            class="action"
            aria-expanded={expanded}
            disabled={loading}
            onClick={toggle}
          >
            <Icon name="queue" size={16} />
            {t(loading ? 'pick.loading' : expanded ? 'pick.collapse' : 'pick.choose')}
          </button>
          {posts && selected && (
            <strong role="status">
              {t('pick.selected', { count: String(selected.ids.length), total: String(posts.length) })}
            </strong>
          )}
        </div>
        {error && <p class="warning" role="alert">{t('pick.failed')}</p>}
        {expanded && posts && selected && (
          <>
            <div class="buttons">
              <button type="button" class="small" onClick={() => setExcluded(new Set())}>
                {t('pick.all')}
              </button>
              <button type="button" class="small" onClick={() => setExcluded(new Set(selected.ids))}>
                {t('pick.invert')}
              </button>
              <button
                type="button"
                class="small"
                onClick={() => setExcluded(new Set(posts.map((p) => p.postId)))}
              >
                {t('pick.none')}
              </button>
            </div>
            <ul key={page}>
              {posts.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((post) => {
                const { label, address } = postLink(post);
                const date = formatDate(new Date(post.publishedAt), 'YYYY-MM-DD');
                return (
                  <li key={post.postId}>
                    <label>
                      <input
                        type="checkbox"
                        checked={!excluded.has(post.postId)}
                        onChange={() => change(post.postId)}
                      />
                      <span>
                        <b title={label}>{label}</b>
                        <span class="note">
                          {date && <time dateTime={post.publishedAt}>{date} · </time>}
                          {t('pick.files', { count: String(post.count) })}
                        </span>
                      </span>
                    </label>
                    <a
                      href={address}
                      target="_blank"
                      rel="noopener"
                      title={t('output.originalPost')}
                      aria-label={`${t('output.originalPost')} · ${label}`}
                    >
                      <Icon name="link" size={17} />
                    </a>
                  </li>
                );
              })}
            </ul>
            {pages > 1 && (
              <div class="between">
                <button
                  type="button"
                  class="small"
                  disabled={page === 0}
                  onClick={() => setPage(page - 1)}
                >
                  {t('pick.previous')}
                </button>
                <span role="status">{page + 1} / {pages}</span>
                <button
                  type="button"
                  class="small"
                  disabled={page + 1 === pages}
                  onClick={() => setPage(page + 1)}
                >
                  {t('pick.next')}
                </button>
              </div>
            )}
          </>
        )}
        {selected && <p class="note">{t('pick.help')}</p>}
      </div>
      {selected ? summary(selected.files, selected.count) : summary(job.readyFiles, job.ready)}
      <div class="buttons job-controls">
        <button
          type="button"
          class="primary"
          disabled={loading || error || selected?.count === 0}
          onClick={() => actions.start(job.id, selected?.ids)}
        >
          <Icon name="jobs" size={15} />
          {saveLabel}
        </button>
      </div>
    </>
  );
}

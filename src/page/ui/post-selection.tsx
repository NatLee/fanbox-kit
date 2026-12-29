import type { ComponentChildren } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { formatDate } from '../../core/naming/template.ts';
import { FILE_TYPES } from '../../core/select/file-type.ts';
import type { Translate } from '../../locales/index.ts';
import type { JobView, PostOption, ReadyFiles } from '../../shared/jobs.ts';
import type { ReadyPost } from '../../shared/messages.ts';
import type { Actions } from './app.tsx';
import { Icon } from './icon.tsx';
import { byteText, postLink } from './wording.ts';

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
  const selected = useMemo(() => posts && chosenPosts(posts, excluded), [posts, excluded]);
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
        {expanded && posts && (
          <PostChecklist posts={posts} excluded={excluded} setExcluded={setExcluded} t={t} />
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

interface ChecklistProps {
  posts: (PostOption | ReadyPost)[];
  excluded: Set<string>;
  setExcluded(next: Set<string>): void;
  t: Translate;
  disabled?: boolean;
}

/** The filter changes the scope of the buttons, never the selection itself. */
export function PostChecklist({ posts, excluded, setExcluded, t, disabled = false }: ChecklistProps) {
  const [input, setInput] = useState('');
  const [page, setPage] = useState(0);
  const query = input.trim().toLowerCase();
  const matches = useMemo(
    () => query
      ? posts.filter((post) => post.title.toLowerCase().includes(query) || post.postId.includes(query))
      : posts,
    [posts, query],
  );
  const pages = Math.ceil(matches.length / PAGE_SIZE);
  const current = Math.max(0, Math.min(page, pages - 1));
  const start = current * PAGE_SIZE;
  const displayed = matches.slice(start, start + PAGE_SIZE);

  function change(rows: PostOption[], action: 'all' | 'none' | 'invert') {
    const next = new Set(excluded);
    for (const { postId } of rows) {
      if (action === 'all' || (action === 'invert' && excluded.has(postId))) next.delete(postId);
      else next.add(postId);
    }
    setExcluded(next);
  }

  return (
    <>
      <input
        type="search"
        placeholder={t('checklist.search')}
        aria-label={t('checklist.search')}
        disabled={disabled}
        value={input}
        onInput={(event) => {
          setInput(event.currentTarget.value);
          setPage(0);
        }}
      />
      <div class="buttons">
        {(['all', 'invert', 'none'] as const).map((action) => (
          <button
            key={action}
            type="button"
            class="small"
            disabled={disabled || !matches.length}
            onClick={() => change(matches, action)}
          >
            {t(`pick.${action}`)}
          </button>
        ))}
      </div>
      <p class="note" role="status">
        {!matches.length
          ? t('checklist.empty')
          : query
            ? t('checklist.matches', { count: String(matches.length) })
            : t('checklist.allPages')}
      </p>
      {matches.length > 0 && (
        <ul key={`${current}/${query}`}>
          {displayed.map((post) => {
            const { label, address } = postLink(post);
            const date = formatDate(new Date(post.publishedAt), 'YYYY-MM-DD');
            return (
              <li key={post.postId}>
                <label>
                  <input
                    type="checkbox"
                    disabled={disabled}
                    checked={!excluded.has(post.postId)}
                    onChange={() => change([post], 'invert')}
                  />
                  <span>
                    {post.creatorId && <span class="selection-owner">@{post.creatorId}</span>}
                    <b title={label}>{label}</b>
                    <span class="note">
                      {date && <time dateTime={post.publishedAt}>{date} · </time>}
                      {'count' in post
                        ? t('pick.files', { count: String(post.count) })
                        : t('files.post', { id: post.postId })}
                      {'files' in post && ' · ' + (post.files.known === 0
                        ? t('files.sizeMissing')
                        : post.files.known === post.count ? byteText(post.files.bytes)
                        : t('files.knownSize', { size: byteText(post.files.bytes) }))}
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
      )}
      {pages > 1 && (
        <div class="between">
          <button
            type="button"
            class="small"
            disabled={disabled || current === 0}
            onClick={() => setPage(current - 1)}
          >
            {t('pick.previous')}
          </button>
          <span role="status">{current + 1} / {pages}</span>
          <button
            type="button"
            class="small"
            disabled={disabled || current + 1 === pages}
            onClick={() => setPage(current + 1)}
          >
            {t('pick.next')}
          </button>
        </div>
      )}
    </>
  );
}

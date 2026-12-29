import { useEffect, useState } from 'preact/hooks';
import type { TaskState } from '../../core/plan/task.ts';
import { fileTypeOf } from '../../core/select/file-type.ts';
import type { Translate } from '../../locales/index.ts';
import { FILE_PAGE_SIZE, type FilePage, type FileView, type JobView } from '../../shared/jobs.ts';
import type { Actions } from './app.tsx';
import { CreatorBanner, type Artwork } from './creator-banner.tsx';
import { Icon } from './icon.tsx';
import { byteText, fileStatus, postLink } from './wording.ts';

const PREVIEW_COUNT = 3;

function filePriority({ state, kind }: FileView): number {
  if (kind === 'archive' && state === 'canceled') return -1;
  if (state === 'moving' || state === 'starting') return 0;
  if (state === 'failed') return 1;
  if (state === 'retrying') return 2;
  if (state === 'waiting') return 3;
  return 4;
}

interface Props {
  job: JobView;
  total: number;
  now: number;
  t: Translate;
  actions: Actions;
  visible: boolean;
  artwork: Artwork | undefined;
}

/** The overview prioritizes active and failed tasks. Paging instead follows stable task IDs. */
export function DownloadFiles(props: Props) {
  const { job, total, t, actions, visible } = props;
  const [expanded, setExpanded] = useState<boolean | null>(null);
  const [failedOnly, setFailedOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const [attempt, retry] = useState(0);
  const [answer, setAnswer] = useState<{ key: string; result: FilePage | null } | null>(null);
  const failures = job.counts.failed;
  const filter = failures > 0 && failedOnly;
  const available = filter ? failures : total;
  const pages = Math.ceil(available / FILE_PAGE_SIZE);
  const current = Math.max(0, Math.min(page, pages - 1));
  const priority = job.files.some((file) => file.kind === 'archive' && file.state === 'canceled');
  const detailed = (expanded ?? (pages > 1 && !priority)) || available <= PREVIEW_COUNT;
  const local = filter ? job.files.filter((file) => file.state === 'failed') : job.files;
  const remote = local.length < available && (detailed || local.length < PREVIEW_COUNT);
  const key = `${job.id}/${filter}/${current}`;
  const snapshot = Object.values(job.counts).join(',');
  const pageData = answer?.key === key ? answer.result : undefined;

  useEffect(() => {
    if (!failures) setFailedOnly(false);
    if (current !== page) setPage(current);
  }, [failures, page, current]);
  useEffect(() => {
    if (!visible || !remote) return;
    let ignore = false;
    const finish = (result: FilePage | null) => {
      if (!ignore) setAnswer({ key, result });
    };
    actions.filePage(job.id, current, filter).then(finish, () => finish(null));
    return () => { ignore = true; };
  }, [visible, remote, key, snapshot, job.id, current, filter, attempt, actions.filePage]);

  const from = current * FILE_PAGE_SIZE;
  const rows = remote
    ? (pageData?.files ?? []).map((file) => job.files.find((fresh) => fresh.id === file.id) ?? file)
    : detailed
      ? local.slice(from, from + FILE_PAGE_SIZE)
      : local.toSorted((a, b) => filePriority(a) - filePriority(b)).slice(0, PREVIEW_COUNT);
  const files = detailed ? rows : rows.slice(0, PREVIEW_COUNT);
  const sources = files.filter((file) => file.kind !== 'archive');
  const bytes = sources.reduce((sum, file) => sum + (file.total ?? 0), 0);
  const missing = sources.filter((file) => file.total === null).length;
  const jump = t('files.jump', { page: String(current + 1), total: String(pages) });
  return (
    <div class="files">
      <div class="between">
        <h4>{t('files.title')} · {available}</h4>
        {failures > 0 && (
          <button type="button" class="small" aria-pressed={filter}
            onClick={() => { setPage(0); setExpanded(null); setFailedOnly(!filter); }}>
            <Icon name="filter" size={14} />{t('files.failedOnly')}
          </button>
        )}
      </div>
      {detailed && pages > 1 && (
        <div class="file-pager">
          <button type="button" aria-label={t('pick.previous')} disabled={current === 0}
            onClick={() => setPage(current - 1)}><Icon name="previous" size={15} /></button>
          <label title={jump}>
            <input type="number" min={1} max={pages} value={draft ?? current + 1}
              aria-label={t('files.page')}
              onInput={(event) => setDraft(event.currentTarget.value)}
              onChange={(event) => {
                const next = event.currentTarget.valueAsNumber;
                setDraft(null);
                if (Number.isInteger(next)) setPage(Math.max(0, Math.min(next - 1, pages - 1)));
                else event.currentTarget.value = String(current + 1);
              }} />
            <span> / {pages}</span>
          </label>
          <button type="button" aria-label={t('pick.next')} disabled={current + 1 >= pages}
            onClick={() => setPage(current + 1)}><Icon name="next" size={15} /></button>
        </div>
      )}
      {remote && pageData === undefined && <p class="note" role="status">{t('files.loading')}</p>}
      {remote && pageData === null && (
        <div class="between"><p class="warning" role="alert">{t('files.listError')}</p>
          <button type="button" onClick={() => retry(attempt + 1)}>{t('files.try')}</button>
        </div>
      )}
      {detailed && sources.length > 0 && (
        <p class="page-size">
          {missing === sources.length ? t('files.sizeMissing')
            : t(missing ? 'files.knownSize' : 'files.subtotal', { size: byteText(bytes) })}
          {missing > 0 && missing < sources.length && ' · ' + t('files.partial', { count: String(missing) })}
        </p>
      )}
      {files.length > 0 && <FileGroups key={key} {...props} files={files} />}
      {available > PREVIEW_COUNT && (
        <button type="button" class="expand" aria-expanded={detailed}
          onClick={() => { setPage(0); setExpanded(!detailed); }}>
          {t(detailed ? 'files.collapse' : 'files.expand')}<Icon name="next" size={14} />
        </button>
      )}
    </div>
  );
}

/** The generated archive is an output of the whole job, independent of the posts on this page. */
function FileGroups({ job, artwork, files, now, t, actions }: Props & { files: FileView[] }) {
  const scoped = 'creatorId' in job.scope ? job.scope.creatorId : '';
  const singlePost = job.scope.kind === 'post' ? job.scope.postId : '';
  const row = (file: FileView) => (
    <FileRow key={file.id} file={file} now={now} t={t} onAgain={() => actions.saveAgain(job.id, file.id)} />
  );
  const creators = new Map<string, Map<string, FileView[]>>();
  const outputs: FileView[] = [];
  for (const file of files) {
    if (file.kind === 'archive') {
      outputs.push(file);
      continue;
    }
    const creator = file.creatorId || scoped;
    const post = file.postId || singlePost;
    if (!creators.has(creator)) creators.set(creator, new Map());
    const posts = creators.get(creator)!;
    if (!posts.has(post)) posts.set(post, []);
    posts.get(post)!.push(file);
  }
  return (
    <div class="file-groups">
      {outputs.length > 0 && (
        <div class="file-output"><h4>{t('files.output')}</h4><ul>{outputs.map(row)}</ul></div>
      )}
      {[...creators].map(([creatorId, posts]) => {
        const sample = posts.values().next().value?.[0];
        const art = artwork?.get(creatorId);
        return (
          <div key={creatorId} class="file-author">
            {creatorId !== scoped && (
              <CreatorBanner creatorId={creatorId} name={sample?.creatorName} compact t={t}
                art={!sample?.creatorNumber || art?.number === sample.creatorNumber ? art : undefined} />
            )}
            {!creatorId && <h4>{t('files.untitled')}</h4>}
            {[...posts].map(([postId, entries]) => {
              const title = entries[0]?.postTitle;
              const post = postId ? t('files.post', { id: postId }) : '';
              const link = creatorId && postId && postLink({ creatorId, postId, title: title ?? '' });
              return (
                <div class="file-post" key={postId}>
                  <details open>
                    <summary>
                      <Icon name="post" size={15} />
                      <span>{title && <strong title={title}>{title}</strong>}{post}</span>
                      <b title={t('files.pageSummary', { count: String(entries.length) })}>{entries.length}</b>
                    </summary>
                    <ul>{entries.map(row)}</ul>
                  </details>
                  {link && <a href={link.address} target="_blank" rel="noopener" title={t('output.originalPost')}
                    aria-label={`${t('output.originalPost')} · ${link.label}`}><Icon name="link" size={15} /></a>}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

const ENDED = new Set<TaskState>(['skipped', 'done', 'handed', 'failed', 'canceled']);

interface FileRowProps {
  file: FileView;
  now: number;
  t: Translate;
  onAgain: () => void;
}

function FileRow({ file, now, t, onAgain }: FileRowProps) {
  const type = fileTypeOf(file.name.split('.').at(-1) ?? '');
  const kind = file.kind === 'cover' ? 'image' : file.kind === 'text' ? 'post'
    : file.kind === 'file' && (type === 'audio' || type === 'archive' || type === 'image') ? type : file.kind;
  const post = file.postId ? t('files.post', { id: file.postId }) : '';
  const label = post ? `${post} · ${file.name}` : file.name;
  const moving = file.state === 'moving' || file.state === 'starting';
  const retryArchive = kind === 'archive' && file.state === 'canceled';
  const { total, received } = file;
  const bounded = moving && total !== null && total > 0;
  return (
    <li class="file-row" data-state={file.state}>
      <span class="file-icon" data-kind={kind}>
        <Icon name={kind} size={17} />
      </span>
      <div>
        <div class="file-heading">
          <p class="filename" title={label}>{file.name}</p>
          {!moving && <span class="file-size">{total === null ? t('files.sizeMissing') : byteText(total)}</span>}
        </div>
        <p class={file.state === 'failed' || file.state === 'retrying' ? 'warning' : 'note'}>
          {fileStatus(file, now, t) || t('phase.attention')}
          {moving && total === null && ' · ' + t('files.sizeMissing')}
          {bounded && (
            <b aria-hidden="true">{Math.min(100, Math.floor((100 * received) / total))}%</b>
          )}
        </p>
        {moving &&
          (bounded ? (
            <progress aria-label={label} max={total} value={Math.min(received, total)} />
          ) : (
            <progress aria-label={label} />
          ))}
      </div>
      {ENDED.has(file.state) && (
        <button
          type="button"
          class={retryArchive ? 'small action' : 'icon-button'}
          title={t('file.again')}
          aria-label={`${t('file.again')}: ${label}`}
          onClick={onAgain}
        >
          {retryArchive ? t('file.again') : <Icon name="retry" size={16} />}
        </button>
      )}
    </li>
  );
}

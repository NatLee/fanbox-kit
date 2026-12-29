import { useState } from 'preact/hooks';
import { formatDate } from '../../core/naming/template.ts';
import { NO_FILTER } from '../../core/select/filter.ts';
import type { CreatorRecord } from '../../shared/jobs.ts';
import type { AppProps } from './app.tsx';
import { ConfirmedButton } from './fields.tsx';
import { Icon } from './icon.tsx';
import { postLink } from './wording.ts';

const PAGE = 15;

export function CreatorLibrary(props: AppProps) {
  const { t, overview, place, actions, starting, settings } = props;
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const records = overview?.creators ?? [];
  const id = query.trim().replace(/^@/, '') || ('creatorId' in place ? place.creatorId : '');
  const filter = query.trim().replace(/^@/, '').toLowerCase();
  const visible = records.filter((r) => r.creatorId.toLowerCase().includes(filter));
  const canAdd = /^[a-z0-9][a-z0-9_-]{0,127}$/i.test(id) &&
    !records.some((r) => r.creatorId.toLowerCase() === id.toLowerCase());

  const start = (record: CreatorRecord, all: boolean) => {
    const from = !all && record.latestPostAt ? formatDate(new Date(record.latestPostAt), 'YYYY-MM-DD') : '';
    const published = from ? { on: true, from, until: '' } : NO_FILTER.published;
    actions.save({
      scope: { kind: 'creator', creatorId: record.creatorId },
      creator: { published, allContents: false, incremental: true, reviewFirst: all || !settings?.autoStart },
    });
  };

  return (
    <section class="library">
      <div class="between">
        <h2><Icon name="creators" /> {t('library.title')}</h2>
        <b>{visible.length} / {records.length}</b>
      </div>
      <label class="library-search">
        <Icon name="scan" size={17} />
        <input type="search" value={query} placeholder={t('library.search')}
          aria-label={t('library.search')}
          onInput={(event) => { setQuery(event.currentTarget.value); setLimit(PAGE); }} />
      </label>
      {canAdd && (
        <button type="button" class="library-add" onClick={() => {
          actions.editCreator(id, 'pin');
          setQuery('');
          setLimit(PAGE);
        }}><Icon name="star" size={16} />{t('library.add', { id })}</button>
      )}
      <p class="note">{t('library.help')}</p>
      {visible.length === 0 && (
        <div class="empty">
          <span class="tile"><Icon name="creators" size={24} /></span>
          <h3>{t(filter ? 'library.noMatch' : 'library.empty')}</h3>
          <p class="note">{t('library.hint')}</p>
        </div>
      )}
      {visible.slice(0, limit).map((record) => {
        const { creatorId, savedAt, latestPostAt, pinned } = record;
        const label = t(pinned ? 'library.unpin' : 'library.pin');
        return (
          <article class="library-creator" key={creatorId}>
            <div class="between">
              <a href={postLink({ creatorId, postId: null, title: '' }).address}
                target="_blank" rel="noopener">@{creatorId}</a>
              <button class="icon-button" title={label} aria-label={label} aria-pressed={pinned}
                onClick={() => actions.editCreator(creatorId, pinned ? 'unpin' : 'pin')}>
                <Icon name="star" size={18} />
              </button>
            </div>
            <dl>
              <dt>{t('library.saved')}</dt>
              <dd>{savedAt ? formatDate(new Date(savedAt), 'YYYY-MM-DD hh:mm') : t('library.never')}</dd>
              {latestPostAt && <>
                <dt>{t('library.newest')}</dt>
                <dd>{formatDate(new Date(latestPostAt), 'YYYY-MM-DD')}</dd>
              </>}
            </dl>
            <div class="library-actions">
              {latestPostAt && (
                <button type="button" disabled={starting} class="primary library-update"
                  onClick={() => start(record, false)}>
                  <Icon name="retry" size={16} />{t('library.update')}
                </button>
              )}
              <button type="button" disabled={starting} class={latestPostAt ? '' : 'primary'}
                onClick={() => start(record, true)}>
                <Icon name="scan" size={16} />{t('library.all')}
              </button>
              <ConfirmedButton label={t('library.remove')} question={t('library.confirm')}
                t={t} onConfirm={() => actions.editCreator(creatorId, 'remove')} />
            </div>
          </article>
        );
      })}
      {limit < visible.length && (
        <button type="button" onClick={() => setLimit(limit + PAGE)}>{t('library.more')}</button>
      )}
    </section>
  );
}

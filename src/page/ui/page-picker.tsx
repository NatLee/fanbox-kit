import { useState } from 'preact/hooks';
import type { Translate } from '../../locales/index.ts';
import { Icon } from './icon.tsx';

/** Pages are numbered from one for the user, from zero for IndexedDB. */
export function PagePicker({ current, pages, setPage, label, t }: {
  current: number;
  pages: number;
  setPage(page: number): void;
  label: string;
  t: Translate;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const jump = t('files.jump', { page: String(current + 1), total: String(pages) });
  return (
    <div class="file-pager" role="group" aria-label={label}>
      {pages > 2 && (
        <button type="button" class="page-edge" aria-label={t('page.first')} title={t('page.first')}
          disabled={current === 0} onClick={() => setPage(0)}><Icon name="firstPage" size={16} /></button>
      )}
      <button type="button" aria-label={t('pick.previous')} disabled={current === 0}
        onClick={() => setPage(current - 1)}><Icon name="previous" size={15} /></button>
      <label title={jump}>
        <input type="number" min={1} max={pages} value={draft ?? current + 1} inputMode="numeric"
          aria-label={label}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.isComposing) event.currentTarget.blur();
          }}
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
      {pages > 2 && (
        <button type="button" class="page-edge" aria-label={t('page.last')} title={t('page.last')}
          disabled={current + 1 >= pages} onClick={() => setPage(pages - 1)}><Icon name="lastPage" size={16} /></button>
      )}
    </div>
  );
}

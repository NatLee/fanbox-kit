import { useEffect, useRef, useState } from 'preact/hooks';
import { formatDate } from '../../core/naming/template.ts';
import { NO_FILTER, type Filter } from '../../core/select/filter.ts';
import type { Translate } from '../../locales/index.ts';
import type { FirstPost } from '../first-post.ts';
import type { Actions } from './app.tsx';
import { PublicationDates } from './fields.tsx';
import { Icon } from './icon.tsx';
import { QUICK_DAYS, quickRange } from './quick-range.ts';
import { postLink } from './wording.ts';

interface Props {
  creatorId: string;
  active: boolean;
  autoLookup: boolean;
  cachedDates: Actions['cachedDates'];
  lookup: Actions['firstPost'];
  t: Translate;
  value: Filter['published'];
  onChange(value: Filter['published']): void;
}

/** Only an explicit action may change the date filter. The lookup just offers boundaries. */
export function CreatorDates({ creatorId, active, autoLookup, cachedDates, lookup, t, value, onChange }: Props) {
  const [result, setResult] = useState<FirstPost | null>(() => cachedDates(creatorId));
  const [checking, setChecking] = useState(false);
  const [anchor, setAnchor] = useState<'today' | 'latest'>('today');
  const [shortcut, setShortcut] = useState<number | null>(null);
  const [reset, setReset] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const attempted = useRef(result !== null);
  const dates = result?.kind === 'found' ? result : null;
  const now = new Date();
  const end = anchor === 'latest' && dates ? new Date(dates.latest.publishedAt) : now;
  const ranges = QUICK_DAYS.map(([days, key]) => ({ days, key, period: quickRange(days, end) }));
  const selected = ranges.find(({ period, days }) =>
    days === shortcut && period.from === value.from && period.until === value.until);

  const cancel = () => {
    pending.current?.abort();
    pending.current = null;
    setChecking(false);
  };
  const check = async () => {
    if (pending.current) return;
    attempted.current = true;
    const controller = new AbortController();
    pending.current = controller;
    setChecking(true);
    const answer = await lookup(creatorId, controller.signal);
    if (controller.signal.aborted) return;
    pending.current = null;
    setChecking(false);
    if (answer.kind !== 'found') setAnchor('today');
    setResult(answer);
  };

  // Avoid automatic traffic when the user goes straight to a download or opens another tab.
  useEffect(() => {
    if (!active) {
      cancel();
      return;
    }
    if (!autoLookup || attempted.current || !globalThis.document?.visibilityState) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible' && !attempted.current) {
        timer = setTimeout(() => {
          if (!attempted.current && !document.hidden) void check();
        }, 1200);
      }
    };
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [active, autoLookup, creatorId]);
  useEffect(() => () => pending.current?.abort(), []);

  const apply = (from: string, until: string, days: number | null = null) => {
    setShortcut(days);
    // Also clear partially typed native dates when replacing the whole period.
    setReset((n) => n + 1);
    onChange(from || until ? { on: true, from, until } : NO_FILTER.published);
  };
  const oldest = dates ? formatDate(new Date(dates.publishedAt), 'YYYY-MM-DD') : '';
  const newest = dates ? formatDate(new Date(dates.latest.publishedAt), 'YYYY-MM-DD') : '';
  const status = t(checking ? 'question.cancel' : dates ? 'first.refresh' : 'first.lookup');
  const notice = checking ? t('first.checking') :
    result && result.kind !== 'found' ? t(`first.${result.kind}`) : '';

  return (
    <div class="creator-dates">
      <div class="date-head">
        <h3><Icon name="calendar" size={17} />{t('filter.published')}</h3>
        <button type="button" class="date-lookup small" title={status} aria-label={status}
          onClick={() => checking ? cancel() : void check()}>
          <Icon name={checking ? 'close' : dates ? 'retry' : 'history'} size={14} />{status}
        </button>
      </div>
      <div class="presets" role="group" aria-label={t('filter.published')}>
        <button type="button" aria-pressed={!value.from && !value.until} onClick={() => apply('', '')}>
          {t('range.all')}
        </button>
        {ranges.map(({ key, period, days }) => (
          <button type="button" key={days} aria-pressed={selected?.days === days}
            title={t('range.between', { from: period.from, until: period.until })}
            onClick={() => apply(period.from, period.until, days)}>
            {t(key)}
          </button>
        ))}
      </div>
      <div class="date-anchor" role="group" aria-label={t('range.anchor')}>
        {(['today', 'latest'] as const).map((option) => (
          <button type="button" key={option} aria-pressed={option === anchor}
            disabled={option === 'latest' && !dates} onClick={() => {
              setAnchor(option);
              if (selected && dates) {
                const period = quickRange(selected.days, option === 'today' ? now : new Date(dates.latest.publishedAt));
                apply(period.from, period.until, selected.days);
              }
            }}>
            {option === anchor && <Icon name="check" size={13} />}{t(`range.${option}`)}
          </button>
        ))}
      </div>
      <PublicationDates key={reset} value={value} t={t}
        onChange={({ from, until }) => {
          setShortcut(null);
          onChange({ from, until, on: Boolean(from || until) });
        }} />
      {/* Keep the same controls in the same places throughout an automatic lookup. */}
      <div class="date-bounds" aria-busy={checking}>
        {[dates, dates?.latest].map((post, index) => {
          const day = index ? newest : oldest;
          const url = post && postLink({ creatorId, postId: post.postId, title: '' }).address;
          return (
            <div key={index}>
              <a {...(url ? { href: url, target: '_blank', rel: 'noopener' } : {})}>
                <span>{t(index ? 'first.last' : 'first.found')} · <time dateTime={day || undefined}>{day || '—'}</time></span>
                <Icon name="link" size={13} />
              </a>
              <button type="button" class="small" disabled={!post} onClick={() =>
                index ? apply(value.from, day) : apply(day, value.until)}>
                {t(index ? 'first.end' : 'first.apply')}
              </button>
            </div>
          );
        })}
        <button type="button" class="small" disabled={!dates} onClick={() => apply(oldest, newest)}>
          {t('first.both')}
        </button>
      </div>
      <div class="date-note">
        <p class="note" aria-hidden={!!notice}>{t('range.help')}</p>
        <p class="note" role="status">{notice}</p>
      </div>
    </div>
  );
}

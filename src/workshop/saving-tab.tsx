import { render } from 'preact';
import type { Translate } from '../locales/index.ts';
import type { AskParty } from '../shared/messages.ts';
import { createBench, type BenchView, type Item } from './bench.ts';
import { createKept } from './kept.ts';
import { createTools } from './tools.ts';

export interface SavingTab {
  /** There may be something to save. */
  wake(): void;
  /** The language has changed. */
  redraw(): void;
}

/** The visible tab that saves files on Android. */
export function openSavingTab(
  root: HTMLElement,
  translate: () => Translate,
  askDispatch: AskParty<'dispatch'>,
): SavingTab {
  let last: BenchView = { items: [], pausedUntil: null, hold: null };
  const goOn = () => void bench.continue().catch(() => {});
  const draw = (view: BenchView) => {
    last = view;
    render(<SavingView view={view} t={translate()} onContinue={goOn} />, root);
  };

  const outward = { hand: handToBrowser, show: draw };
  const bench = createBench(createTools(askDispatch, createKept(askDispatch), outward));

  addEventListener('pagehide', bench.leave);
  addEventListener('pageshow', bench.ring);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) bench.ring();
  });
  void bench.run();
  return { wake: bench.ring, redraw: () => draw(last) };
}

/** The browser does not report what becomes of the file. */
function handToBrowser(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Long enough for the browser to ask the user first.
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
}

interface SavingViewProps {
  view: BenchView;
  t: Translate;
  onContinue: () => void;
}

function SavingView({ view, t, onContinue }: SavingViewProps) {
  const { items, pausedUntil, hold } = view;
  const busy = pausedUntil !== null || items.some((item) => item.state === 'moving');
  return (
    <main>
      <h1>
        <img src="icons/128.png" width="32" height="32" alt="" />
        {t('workshop.title')}
      </h1>
      <header>
        <p role="status" class={hold ? 'warning' : ''}>
          {hold ? t(`hold.${hold}`) : t(busy ? 'workshop.busy' : 'workshop.idle')}
        </p>
        {hold && (
          <button type="button" onClick={onContinue}>
            {t('saving.continue')}
          </button>
        )}
        {pausedUntil !== null && pausedUntil - Date.now() > 5_000 && (
          <p class="warning">
            {t('workshop.paused', {
              time: new Date(pausedUntil).toLocaleTimeString(document.documentElement.lang),
            })}
          </p>
        )}
        {items.some((item) => item.state === 'handed') && (
          <div class="notice">
            <p>{t('android.unconfirmed')}</p>
            {items.some((item) => item.file) && <p>{t('workshop.againHint')}</p>}
          </div>
        )}
      </header>
      {items.length > 0 && (
        <ul>
          {items.map((item) => (
            <Row key={item.taskId} item={item} t={t} />
          ))}
        </ul>
      )}
    </main>
  );
}

function Row({ item, t }: { item: Item; t: Translate }) {
  const { file, name, state, received, total } = item;
  return (
    <li>
      <bdi>{name}</bdi>
      {state === 'moving' ? (
        <div class="transfer">
          {total ? (
            <>
              <progress aria-label={name} max={total} value={Math.min(received, total)} />
              <span aria-hidden="true">{Math.min(100, Math.floor((received / total) * 100))}%</span>
            </>
          ) : (
            <progress aria-label={name} />
          )}
        </div>
      ) : (
        <div class="result">
          {state === 'ended' ? (
            <span class="warning">{t('workshop.ended')}</span>
          ) : (
            <span>{t(`file.${state}`)}</span>
          )}
          {file && (
            <button
              type="button"
              aria-label={`${t('workshop.again')}: ${name}`}
              onClick={() => handToBrowser(file, name)}
            >
              {t('workshop.again')}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

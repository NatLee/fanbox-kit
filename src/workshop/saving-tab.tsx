import { render } from 'preact';
import type { Translate } from '../locales/index.ts';
import type { AskParty } from '../shared/messages.ts';
import { ask } from '../shared/post-office.ts';
import { createBench, type BenchView, type Item } from './bench.ts';
import { prepareSinks } from './sinks.ts';

const askDispatch: AskParty<'dispatch'> = (topic, data) => ask('dispatch', topic, data);

/** The visible tab that saves files on Android. Returns how to wake it. */
export function openSavingTab(root: HTMLElement, t: Translate): () => void {
  const sinks = prepareSinks();
  const goOn = () => void bench.continue().catch(() => {});
  const draw = (view: BenchView) =>
    render(<SavingTab view={view} t={t} onContinue={goOn} />, root);

  const bench = createBench({
    askDispatch,
    // The login cookie is needed, and the host permission allows sending it.
    fetchFile: (url, signal) => fetch(url, { credentials: 'include', signal }),
    openSink: async (name) => (await sinks)(name),
    hand: handToBrowser,
    everySecond(work) {
      const timer = setInterval(work, 1_000);
      return () => clearInterval(timer);
    },
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    show: draw,
  });

  addEventListener('pagehide', bench.leave);
  addEventListener('pageshow', bench.ring);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) bench.ring();
  });
  void bench.run();
  return bench.ring;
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

interface SavingTabProps {
  view: BenchView;
  t: Translate;
  onContinue: () => void;
}

function SavingTab({ view, t, onContinue }: SavingTabProps) {
  const { items, pausedUntil, hold } = view;
  const busy = pausedUntil !== null || items.some((item) => item.state === 'moving');
  return (
    <main>
      <h1>{t('workshop.title')}</h1>
      {hold ? (
        <>
          <p role="status">{t(`hold.${hold}`)}</p>
          <button type="button" onClick={onContinue}>
            {t('saving.continue')}
          </button>
        </>
      ) : (
        <p role="status">{t(busy ? 'workshop.busy' : 'workshop.idle')}</p>
      )}
      {pausedUntil !== null && pausedUntil - Date.now() > 5_000 && (
        <p>
          {t('workshop.paused', {
            time: new Date(pausedUntil).toLocaleTimeString(document.documentElement.lang),
          })}
        </p>
      )}
      {items.some((item) => item.state === 'handed') && (
        <>
          <p>{t('android.unconfirmed')}</p>
          <p>{t('workshop.againHint')}</p>
        </>
      )}
      <ul>
        {items.map((item) => (
          <Row key={item.taskId} item={item} t={t} />
        ))}
      </ul>
    </main>
  );
}

function Row({ item, t }: { item: Item; t: Translate }) {
  const { file } = item;
  return (
    <li>
      <span>{item.name}</span>
      {item.state === 'moving' &&
        (item.total ? (
          <progress max={item.total} value={Math.min(item.received, item.total)} />
        ) : (
          <progress />
        ))}
      {item.state === 'handed' && <span>{t('file.handed')}</span>}
      {item.state === 'ended' && <span>{t('workshop.ended')}</span>}
      {file && (
        <button type="button" onClick={() => handToBrowser(file, item.name)}>
          {t('workshop.again')}
        </button>
      )}
    </li>
  );
}

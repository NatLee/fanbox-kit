import { useState } from 'preact/hooks';
import { scopesAt, type Place, type Scope } from '../../core/route/place.ts';
import type { Translate } from '../../locales/index.ts';
import { extensionAlive } from '../../shared/browser.ts';
import { describeError } from '../../shared/messages.ts';
import { ask } from '../../shared/post-office.ts';

interface AppProps {
  place: Place;
  open: boolean;
  t: Translate;
  onToggle: () => void;
}

export function App({ place, open, t, onToggle }: AppProps) {
  return (
    <div
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') onToggle();
      }}
    >
      {open && <Drawer place={place} t={t} onClose={onToggle} />}
      <button
        type="button"
        class="capsule"
        aria-expanded={open}
        aria-label={`${t(open ? 'panel.close' : 'panel.open')} – ${placeLabel(place, t)}`}
        onClick={onToggle}
      >
        <TrayIcon />
        <span>{placeLabel(place, t)}</span>
      </button>
    </div>
  );
}

function Drawer({ place, t, onClose }: { place: Place; t: Translate; onClose: () => void }) {
  const scopes = scopesAt(place);
  return (
    <div class="drawer" role="dialog" aria-label={t('panel.title')}>
      <header>
        <h1>{t('panel.title')}</h1>
        <button type="button" onClick={onClose}>
          {t('panel.close')}
        </button>
      </header>
      <section>
        <h2>{t('panel.here')}</h2>
        {scopes.length > 0 ? (
          <>
            <ul>
              {scopes.map((scope) => (
                <li key={scope.kind}>{scopeLabel(scope, t)}</li>
              ))}
            </ul>
            <p class="note">{t('panel.notYet')}</p>
          </>
        ) : (
          <p class="note">{t('panel.nothingHere')}</p>
        )}
      </section>
      <StatusSection t={t} />
    </div>
  );
}

function StatusSection({ t }: { t: Translate }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');

  const check = async () => {
    setBusy(true);
    setResult(t('status.checking'));
    setResult(await checkStatus(t));
    setBusy(false);
  };

  return (
    <section>
      <h2>{t('status.title')}</h2>
      <button type="button" disabled={busy} onClick={() => void check()}>
        {t('status.check')}
      </button>
      <p class="note" role="status">
        {result}
      </p>
    </section>
  );
}

async function checkStatus(t: Translate): Promise<string> {
  if (!extensionAlive()) return t('status.stale');
  try {
    const { version, platform, workshopReady } = await ask('worker', 'status.check', null);
    return workshopReady ? t('status.good', { version, platform }) : t('status.workshopBad');
  } catch (error) {
    return t('status.failed', { reason: describeError(error) });
  }
}

function placeLabel(place: Place, t: Translate): string {
  switch (place.kind) {
    case 'creator':
      return t('place.creator', { creator: place.creatorId });
    case 'tag':
      return t('place.tag', { tag: place.tag });
    default:
      return t(`place.${place.kind}`);
  }
}

function scopeLabel(scope: Scope, t: Translate): string {
  switch (scope.kind) {
    case 'post':
      return t('scope.post', { post: scope.postId });
    case 'creator':
      return t('scope.creator', { creator: scope.creatorId });
    case 'tag':
      return t('scope.tag', { creator: scope.creatorId, tag: scope.tag });
    default:
      return t(`scope.${scope.kind}`);
  }
}

function TrayIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M9 2v8M5.5 7 9 10.5 12.5 7M2.5 11v4h13v-4"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

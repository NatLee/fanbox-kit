import { useEffect, useRef, useState } from 'preact/hooks';
import { formatDate } from '../../core/naming/template.ts';
import type { Translate } from '../../locales/index.ts';
import type { FirstPost } from '../first-post.ts';
import type { Actions } from './app.tsx';
import { Icon } from './icon.tsx';
import { postLink } from './wording.ts';

/** Looking up the first post never changes the selected period by itself. */
export function FirstPostDate(props: {
  creatorId: string;
  lookup: Actions['firstPost'];
  t: Translate;
  useDate: (day: string) => void;
}) {
  const { creatorId, lookup, t, useDate } = props;
  const [result, setResult] = useState<FirstPost | { kind: 'checking' } | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const check = async () => {
    if (pending.current) {
      pending.current.abort();
      pending.current = null;
      setResult(null);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setResult({ kind: 'checking' });
    const answer = await lookup(creatorId, controller.signal);
    if (controller.signal.aborted) return;
    pending.current = null;
    setResult(answer);
  };

  if (result?.kind === 'found') {
    const day = formatDate(new Date(result.publishedAt), 'YYYY-MM-DD');
    const { address } = postLink({ creatorId, postId: result.postId, title: '' });
    return (
      <div class="first-post between">
        <a href={address} target="_blank" rel="noopener">
          <Icon name="calendar" size={15} />
          {t('first.found', { day })}
        </a>
        <button type="button" class="small" onClick={() => useDate(day)}>
          {t('first.apply')}
        </button>
      </div>
    );
  }
  return (
    <div class="first-post between">
      <button class="small" type="button" onClick={() => void check()}>
        <Icon name={result?.kind === 'checking' ? 'close' : 'history'} size={15} />
        {t(result?.kind === 'checking' ? 'question.cancel' : 'first.lookup')}
      </button>
      {result && (
        <span role="status" class="note">{t(`first.${result.kind}`)}</span>
      )}
    </div>
  );
}

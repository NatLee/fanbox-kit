import type { ComponentChildren } from 'preact';
import type { Translate } from '../../locales/index.ts';
import type { CreatorArt } from '../creator-art.ts';
import { Icon } from './icon.tsx';

export type Artwork = ReadonlyMap<string, CreatorArt>;

/** Reuse only the observed size of the creator's public images. */
export function CreatorBanner({ creatorId, name, art, t, children, compact = false }: {
  creatorId: string;
  name?: string | undefined;
  art: CreatorArt | undefined;
  compact?: boolean;
  t: Translate;
  children?: ComponentChildren;
}) {
  const profile = t('author.profile', { creator: creatorId });
  return (
    <div class={`creator-banner${compact ? ' compact' : ''}${art?.cover ? ' illustrated' : ''}`}>
      {art?.cover && (
        <img class="creator-cover" alt="" key={art.cover} src={art.cover} referrerPolicy="origin"
          onError={(event) => { event.currentTarget.hidden = true; }} />
      )}
      <a href={`https://www.fanbox.cc/@${encodeURIComponent(creatorId)}`} title={profile}
        target="_blank" rel="noopener" aria-label={profile}>
        <span class="creator-icon">
          <Icon name="creator" size={compact ? 18 : 24} />
          {art?.icon && (
            <img key={art.icon} src={art.icon} alt="" referrerPolicy="origin"
              onError={(event) => { event.currentTarget.hidden = true; }} />
          )}
        </span>
        <span class="creator-label">
          {name && name !== creatorId && <strong>{name}</strong>}
          <bdi>{`@${creatorId}`}</bdi>
        </span>
      </a>
      {children}
    </div>
  );
}

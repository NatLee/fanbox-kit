import { render } from 'preact';
import { readPlace, samePlace, type Place } from '../core/route/place.ts';
import { pickLanguage, translator } from '../locales/index.ts';
import { ext } from '../shared/browser.ts';
import { fromThisExtension, listen } from '../shared/post-office.ts';
import { watchAddress } from './address-watch.ts';
import { App } from './ui/app.tsx';
import { createIsland } from './ui/island.ts';

export function startPage(): void {
  const island = createIsland();
  const t = translator(pickLanguage(ext.i18n.getUILanguage()));
  let place: Place | null = null;
  let open = false;

  const draw = () => {
    if (place) render(<App place={place} open={open} t={t} onToggle={toggle} />, island.root);
  };
  const toggle = () => {
    open = !open;
    draw();
  };

  watchAddress((address) => {
    island.keepAfloat();
    const seen = readPlace(address);
    if (place && samePlace(place, seen)) return;
    place = seen;
    draw();
  });

  listen(
    'page',
    {
      async 'panel.toggle'() {
        toggle();
        return null;
      },
    },
    fromThisExtension,
  );
}

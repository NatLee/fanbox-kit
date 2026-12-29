import theme from '../../shared/theme.css';
import styles from './island.css';
import cards from './cards.css';
import selection from './post-selection.css';
import naming from './naming.css';
import tree from './name-preview.css';
import sidebar from './sidebar.css';
import scan from './scan.css';
import library from './creators.css';

const MARK = 'data-fanboxkit-island';

export interface Island {
  root: HTMLElement;
  holdsFocus(): boolean;
  /** Focuses the first element that matches, if there is one. */
  focusOn(selector: string): void;
  /** Puts the island back if the page removed it. */
  keepAfloat(): void;
}

/** An element whose content neither affects the page nor is affected by it. */
export function createIsland(): Island {
  for (const old of document.querySelectorAll(`[${MARK}]`)) old.remove();

  const host = document.createElement('div');
  host.setAttribute(MARK, '');
  host.setAttribute('popover', 'manual');

  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = theme + styles + cards + selection + library + naming + tree + sidebar + scan;
  const root = document.createElement('div');
  root.className = 'root';
  shadow.append(style, root);

  // Typing in the island must not trigger shortcuts of the page.
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }

  const keepAfloat = () => {
    if (!host.isConnected) document.documentElement.append(host);
    if (!host.matches(':popover-open')) host.showPopover();
  };
  keepAfloat();
  return {
    root,
    keepAfloat,
    holdsFocus: () => shadow.activeElement !== null,
    focusOn(selector) {
      root.querySelector<HTMLElement>(selector)?.focus();
    },
  };
}

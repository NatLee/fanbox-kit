import { cardAction, isCardPage } from '../core/card/batch.ts';
import { apiInterval } from '../core/pacing/limits.ts';

type Surface = HTMLCanvasElement | HTMLImageElement;
const controls = 'button, [role="button"]';
const modal = 'dialog, [role="dialog"], [aria-modal="true"]';

function shown(node: HTMLElement): boolean {
  return node.isConnected && !node.closest('[hidden], [inert], [aria-hidden="true"]') &&
    node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    node.offsetWidth > 0 && node.offsetHeight > 0;
}

/** Conflicting labels or navigation/form controls are never safe to click. */
function action(node: HTMLElement) {
  if (!shown(node) || node.closest('a[href], form, label, [aria-disabled="true"], :disabled') ||
      node.matches('[form], [formaction], [type="submit"], [type="reset"], [aria-expanded="true"]')) return null;
  const labels = [node.innerText, node.getAttribute('aria-label'), node.title]
    .map((label) => label?.trim() ?? '').filter(Boolean);
  const kind = cardAction(labels[0] ?? '');
  return labels.every((label) => cardAction(label) === kind) ? kind : null;
}

function surfaces(afterOpening: boolean): Surface[] {
  return [...document.querySelectorAll<Surface>('canvas, img')].filter((node) => {
    if (!shown(node)) return false;
    const label = node.getAttribute('aria-label') || node.getAttribute('alt');
    if (!afterOpening && (label || node instanceof HTMLImageElement) &&
        cardAction(label ?? '') !== 'open') return false;
    const { width, height } = node.getBoundingClientRect();
    return width >= 120 && Math.abs(width / height - 1.6) <= 0.12;
  });
}

/** Bring a rendered item into view and reject covered items. */
function foreground(node: HTMLElement): boolean {
  if (!shown(node)) return false;
  node.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  const { x, y, width, height } = node.getBoundingClientRect();
  return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
}

export function png(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('PNG encoding failed')));
  });
}

/** Copy only what the page can already render. Tainted images fail locally. */
async function readCard(node: Surface): Promise<Blob | null> {
  const width = node instanceof HTMLImageElement ? node.naturalWidth : node.width;
  const height = node instanceof HTMLImageElement ? node.naturalHeight : node.height;
  if (!width || !height || width * height > 16_777_216 || !foreground(node)) return null;
  const canvas = document.createElement('canvas');
  try {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(node, 0, 0);
    // A canvas can appear before its artwork is drawn.
    const pixels = ctx.getImageData(0, 0, width, height).data;
    if (!pixels.some((byte) => byte !== 0)) return null;
    return await png(canvas);
  } catch {
    return null;
  } finally {
    canvas.width = 0;
  }
}

/** Wait for just one newly displayed card. Never dismiss an existing dialog. */
async function openCard(entry: HTMLElement, pause: (ms: number) => Promise<void>, check: () => void) {
  const before = new Set(surfaces(true));
  const existing = new Set([...document.querySelectorAll<HTMLElement>(controls)].filter(shown));
  entry.click();
  let surface: Surface | undefined;
  let image: Blob | null = null;
  for (let attempt = 0; attempt < 12; attempt++) {
    await pause(250);
    const added = surfaces(true).filter((node) => !before.has(node));
    if (added.length !== 1) {
      surface = undefined;
      continue;
    }
    if (surface && surface === added[0]) {
      image = await readCard(surface);
      if (image) break;
    }
    surface = added[0];
  }
  check();
  if (!surface || !image) return { image, closed: false };
  if (!shown(surface)) return { image, closed: true };
  const parent = surface.closest(modal) ?? surface.parentElement;
  if (!parent || parent === document.body) return { image, closed: false };
  const dismiss = [...parent.querySelectorAll<HTMLElement>(controls)]
    .filter((button) => !existing.has(button) && action(button) === 'close');
  const close = dismiss[0];
  if (dismiss.length === 1 && close && foreground(close) && action(close) === 'close') {
    check();
    close.click();
    for (let i = 0; i < 10 && shown(surface); i++) {
      await pause(100);
    }
  }
  return { image, closed: !shown(surface) };
}

/** The website owns opening each card. No account, API or screenshot access. */
export async function collectCards(
  signal: AbortSignal, interval: () => number, progress: (index: number, total: number) => void,
) {
  const origin = location.href;
  const check = () => {
    signal.throwIfAborted();
    if (document.hidden || location.href !== origin || !isCardPage(origin)) {
      throw new DOMException('Card page changed', 'AbortError');
    }
  };
  const pause = async (ms: number) => {
    check();
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timeout);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timeout = setTimeout(done, ms);
      signal.addEventListener('abort', done, { once: true });
    });
    check();
  };
  check();
  const start = { left: scrollX, top: scrollY, behavior: 'instant' } as const;
  const displayed = surfaces(false);
  const buttons = [...document.querySelectorAll<HTMLElement>(controls)]
    .filter((node) => action(node) === 'open' && !node.closest(modal));
  const total = displayed.length + buttons.length;
  const cards: Blob[] = [];
  let index = 0;
  try {
    for (const node of displayed) {
      check();
      progress(++index, total);
      const image = await readCard(node);
      if (image) cards.push(image);
    }
    let opened = false;
    for (const button of buttons) {
      check();
      progress(++index, total);
      if (opened) {
        await pause(apiInterval(interval(), Math.random()));
        opened = false;
      }
      check();
      if (!foreground(button) || action(button) !== 'open' || button.closest(modal)) continue;
      check();
      const { image, closed } = await openCard(button, pause, check);
      if (image) cards.push(image);
      if (!closed) break;
      opened = true;
    }
    check();
    return { cards, missed: total - cards.length };
  } finally {
    if (origin === location.href) scrollTo(start);
  }
}

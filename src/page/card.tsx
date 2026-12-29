import { render } from 'preact';
import { cardArchive, isCardPage } from '../core/card/batch.ts';
import { cardAtPoint, cardPixels, rectangle, type Box } from '../core/card/region.ts';
import { formatDate } from '../core/naming/template.ts';
import { USUAL } from '../core/pacing/limits.ts';
import type { Translate } from '../locales/index.ts';
import { cardImage } from '../shared/card-image.ts';
import { ask } from '../shared/post-office.ts';
import { collectCards, png } from './card-collect.ts';
import { Icon } from './ui/icon.tsx';

/** A separate modal keeps card previews inside the extension's closed shadow root. */
export function cardPicker(
  panel: HTMLElement, translate: () => Translate, interval: () => number = () => USUAL.apiIntervalMs,
) {
  const dialog = document.createElement('dialog');
  dialog.className = 'root card-dialog';
  panel.after(dialog);
  let generation = 0;
  let batch: AbortController | undefined;

  const finish = () => {
    generation++;
    batch?.abort();
    batch = undefined;
    dialog.close();
    dialog.classList.remove('select-card', 'card-progress');
    render(null, dialog);
    panel.style.removeProperty('visibility');
  };
  dialog.oncancel = finish;
  addEventListener('pagehide', finish);

  return function pick(withMenu: boolean | 'batch'): void {
    finish();
    const current = generation;
    const origin = location.href;
    const t = translate();
    dialog.dataset['theme'] = panel.dataset['theme'] ?? 'light';
    dialog.lang = panel.lang;
    dialog.setAttribute('aria-label', t('card.title'));
    panel.style.visibility = 'hidden';
    const cancel = (
      <button class="icon-button" aria-label={t('question.cancel')} onClick={finish}>
        <Icon name="close" />
      </button>
    );
    const start = () => pick(withMenu);
    if (withMenu === 'batch') {
      batch = new AbortController();
      const { signal } = batch;
      const stop = () => {
        if (document.hidden || location.href !== origin) finish();
      };
      const watch = setInterval(stop, 300);
      signal.addEventListener('abort', () => clearInterval(watch), { once: true });
      document.addEventListener('visibilitychange', stop, { signal });
      window.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !event.isComposing) finish();
      }, { capture: true, signal });
      const manual = () => pick(false);
      void batchPreview(dialog, t, signal, interval, manual, finish);
      return;
    }
    const failure = () => {
      if (current !== generation) return;
      dialog.classList.remove('select-card');
      render(
        <div class="card-sheet">
          <div class="between"><h2>{t('card.title')}</h2>{cancel}</div>
          <p role="alert">{t(withMenu ? 'card.error' : 'card.noCanvas')}</p>
          <div class="buttons">
            <button type="button" onClick={finish}>{t('question.cancel')}</button>
            <button type="button" class="primary" onClick={start}>{t('card.pick')}</button>
          </div>
        </div>, dialog,
      );
      if (!dialog.open) dialog.showModal();
    };

    const preview = (source: HTMLCanvasElement) => {
      if (current !== generation || origin !== location.href || document.hidden) {
        if (current === generation) finish();
        return;
      }
      dialog.classList.remove('select-card');
      render(
        <div class="card-sheet">
          <div class="between"><h2>{t('card.preview')}</h2>{cancel}</div>
          <p class="note">{t('card.private')}</p>
          <canvas width={source.width} height={source.height} />
          <div class="buttons">
            <button type="button" class="clear-masks">{t('card.undo')}</button>
            <button type="button" onClick={start}>{t('card.pick')}</button>
            <button type="button" class="primary"><Icon name="jobs" />{t('card.save')}</button>
          </div>
        </div>, dialog,
      );
      const card = dialog.querySelector('canvas')!;
      const ctx = card.getContext('2d')!;
      const reset = () => {
        ctx.clearRect(0, 0, card.width, card.height);
        ctx.drawImage(source, 0, 0);
      };
      reset();
      dialog.querySelector<HTMLButtonElement>('.clear-masks')!.onclick = reset;
      dialog.querySelector<HTMLButtonElement>('.primary')!.onclick = () => {
        card.toBlob((blob) => {
          if (current !== generation) return;
          if (!blob) return failure();
          saveCardFile(blob, 'png');
          finish();
        });
      };
      drag(card, (area) => mask(ctx, area));
      dialog.showModal();
    };

    const choose = async (box: Box) => {
      dialog.close();
      const { x, y } = box;
      const clicked = box.width < 6 && box.height < 6;
      if (!clicked && !withMenu) return failure();
      const below = clicked ? document.elementsFromPoint(x, y) : [];
      if (clicked) {
        const view = window.visualViewport;
        const bounds = cardAtPoint(
          below.map((node) => ({
            bounds: node.getBoundingClientRect(), canvas: node instanceof HTMLCanvasElement,
          })),
          {
            x: view?.offsetLeft ?? 0, y: view?.offsetTop ?? 0,
            width: view?.width ?? innerWidth, height: view?.height ?? innerHeight,
          },
          withMenu,
        );
        if (!bounds) return failure();
        box = bounds;
      }
      if (!withMenu) {
        const canvas = below[0];
        if (!(canvas instanceof HTMLCanvasElement) || !canvas.width || !canvas.height ||
          !canvas.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return failure();
        // A readable canvas keeps the original resolution, even at a lower display size.
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        const ctx = copy.getContext('2d')!;
        ctx.drawImage(canvas, 0, 0);
        ctx.getImageData(0, 0, 1, 1);
        return preview(copy);
      }
      // Capture the rendered card, including text painted separately from the canvas.
      const frame = { ...box, viewportWidth: innerWidth, viewportHeight: innerHeight };
      if (!cardPixels(frame, innerWidth, innerHeight)) return failure();
      // Let the browser remove the selection overlay before capturing.
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      if (current !== generation || location.href !== origin || document.hidden) {
        if (current === generation) finish();
        return;
      }
      const url = await ask('card', 'card.crop', frame);
      if (!url) return failure();
      const bitmap = await cardImage(url);
      const copy = document.createElement('canvas');
      copy.width = bitmap.width;
      copy.height = bitmap.height;
      copy.getContext('2d')!.drawImage(bitmap, 0, 0);
      bitmap.close();
      preview(copy);
    };

    dialog.classList.add('select-card');
    render(
      <>
        <div class="card-area"><div /></div>
        <div class="card-instructions">{t(withMenu ? 'card.choose' : 'card.click')}{cancel}</div>
      </>, dialog,
    );
    const area = dialog.querySelector<HTMLElement>('.card-area')!;
    const box = area.querySelector('div')!;
    drag(area, (bounds) => void choose(bounds).catch(failure), ({ x, y, width, height }) => {
      Object.assign(box.style, { left: x + 'px', top: y + 'px', width: width + 'px', height: height + 'px' });
    });
    dialog.showModal();
  };
}

function saveCardFile(blob: Blob, extension: 'png' | 'zip') {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `FanboxKit-${formatDate(new Date(), 'YYYY-MM-DD_hh-mm-ss')}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function mask(ctx: CanvasRenderingContext2D, area: Box): void {
  const { canvas } = ctx;
  const bounds = canvas.getBoundingClientRect();
  const sx = canvas.width / bounds.width;
  const sy = canvas.height / bounds.height;
  ctx.fillStyle = '#241913';
  ctx.fillRect((area.x - bounds.x) * sx, (area.y - bounds.y) * sy, area.width * sx, area.height * sy);
}

/** Keep originals compressed and decode only the preview currently being edited. */
async function batchPreview(
  dialog: HTMLDialogElement, t: Translate, signal: AbortSignal, interval: () => number,
  manual: () => void, finish: () => void,
) {
  const cancel = <button type="button" onClick={finish}>{t('question.cancel')}</button>;
  const help = () => {
    if (signal.aborted) return;
    dialog.close();
    dialog.classList.remove('card-progress');
    render(
      <div class="card-sheet">
        <h2>{t('card.title')}</h2>
        <p role="alert">{t('card.empty')}</p>
        <div class="buttons">
          {cancel}
          <a href="https://www.fanbox.cc/creators/supporting">{t('card.open')}</a>
          <button class="primary" onClick={manual}>{t('card.pick')}</button>
        </div>
      </div>, dialog,
    );
    dialog.showModal();
  };
  if (!isCardPage(location.href)) return help();
  dialog.classList.add('card-progress');
  // A non-modal progress indicator leaves the site's card controls operable.
  dialog.show();
  const result = await collectCards(signal, interval, (i, n) => {
    render(
      <div class="card-status">
        <span role="status">{t('card.reading', { index: String(i), total: String(n) })}</span>
        {cancel}
      </div>, dialog,
    );
  }).catch(() => null);
  if (signal.aborted) return;
  if (!result?.cards.length) return help();
  dialog.close();
  dialog.classList.remove('card-progress');
  const cards = result.cards.map((original) => ({ original, edited: original, include: true }));
  let index = 0;
  let busy = false;
  let packing = false;
  let failed = false;
  let dirty = false;
  const selected = () => cards.filter((item) => item.include);
  const draw = () => {
    const current = cards[index]!;
    const count = selected().length;
    const position = t('card.position', { index: String(index + 1), total: String(cards.length) });
    render(
      <div class="card-sheet card-review">
        <div class="between"><h2>{t('card.preview')}</h2>{cancel}</div>
        {result.missed > 0 && <p class="warning">{t('card.missing', { count: String(result.missed) })}</p>}
        <p class="note">{t('card.private')}</p>
        <canvas aria-label={position} aria-busy={busy} />
        <div class="between">
          <button disabled={busy || index === 0} onClick={() => void step(index - 1)}>{t('card.previous')}</button>
          <strong aria-live="polite">{position}</strong>
          <button disabled={busy || index + 1 === cards.length} onClick={() => void step(index + 1)}>{t('card.next')}</button>
        </div>
        <div class="buttons">
          <label><input type="checkbox" checked={current.include} disabled={busy}
            onChange={(event) => { current.include = event.currentTarget.checked; draw(); }} />
            {t('card.include')}</label>
          <button disabled={busy} onClick={() => void step(index, true)}>{t('card.undo')}</button>
          <button class="primary" disabled={busy || !count} onClick={() => void step(null)}>
            <Icon name="jobs" />{packing ? t('card.packing') : t('card.archive', { count: String(count) })}
          </button>
        </div>
        {failed && <p role="alert">{t('card.exportError')}</p>}
      </div>, dialog,
    );
  };
  const step = async (next: number | null, reset = false) => {
    if (busy || signal.aborted) return;
    busy = true;
    packing = next === null;
    failed = false;
    draw();
    const canvas = dialog.querySelector('canvas')!;
    try {
      if (dirty && !reset) cards[index]!.edited = await png(canvas);
      signal.throwIfAborted();
      if (next === null) {
        const zip = await cardArchive(selected().map((item) => item.edited), signal);
        if (!signal.aborted) {
          saveCardFile(zip, 'zip');
          finish();
        }
        return;
      }
      const card = cards[next]!;
      const source = await createImageBitmap(reset ? card.original : card.edited);
      if (signal.aborted) {
        source.close();
        return;
      }
      const ctx = canvas.getContext('2d')!;
      canvas.width = source.width;
      canvas.height = source.height;
      ctx.drawImage(source, 0, 0);
      source.close();
      if (reset) card.edited = card.original;
      index = next;
      dirty = false;
      drag(canvas, (area) => {
        if (busy) return;
        mask(ctx, area);
        dirty = true;
      });
    } catch {
      failed = true;
    } finally {
      busy = false;
      packing = false;
      if (!signal.aborted) draw();
    }
  };
  await step(0);
  if (failed) return help();
  if (!signal.aborted) dialog.showModal();
}

function drag(target: HTMLElement, end: (box: Box) => void, move?: (box: Box) => void): void {
  target.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary || !event.isTrusted) return;
    const from = { x: event.clientX, y: event.clientY };
    target.setPointerCapture(event.pointerId);
    const area = (to: PointerEvent) => rectangle(from, { x: to.clientX, y: to.clientY });
    target.onpointermove = (to) => {
      if (to.pointerId === event.pointerId) move?.(area(to));
    };
    target.onpointerup = (to) => {
      if (to.pointerId !== event.pointerId || !to.isTrusted) return;
      target.onpointermove = target.onpointerup = null;
      end(area(to));
    };
    target.onpointercancel = () => {
      target.onpointermove = target.onpointerup = null;
    };
  };
}

import { render } from 'preact';
import { cardAtPoint, cardPixels, rectangle, type Box } from '../core/card/region.ts';
import { formatDate } from '../core/naming/template.ts';
import type { Translate } from '../locales/index.ts';
import { cardImage } from '../shared/card-image.ts';
import { ask } from '../shared/post-office.ts';
import { Icon } from './ui/icon.tsx';

/** A separate modal keeps card previews inside the extension's closed shadow root. */
export function cardPicker(panel: HTMLElement, translate: () => Translate) {
  const dialog = document.createElement('dialog');
  dialog.className = 'root card-dialog';
  panel.after(dialog);
  let generation = 0;

  const finish = () => {
    generation++;
    dialog.close();
    render(null, dialog);
    panel.style.removeProperty('visibility');
  };
  dialog.oncancel = finish;
  addEventListener('pagehide', finish);

  return function pick(withMenu: boolean): void {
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
          const link = document.createElement('a');
          const url = URL.createObjectURL(blob);
          link.href = url;
          link.download = `FanboxKit-${formatDate(new Date(), 'YYYY-MM-DD_hh-mm-ss')}.png`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
          finish();
        });
      };
      drag(card, (area) => {
        const bounds = card.getBoundingClientRect();
        const sx = card.width / bounds.width;
        const sy = card.height / bounds.height;
        ctx.fillStyle = '#241913';
        ctx.fillRect((area.x - bounds.x) * sx, (area.y - bounds.y) * sy, area.width * sx, area.height * sy);
      });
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

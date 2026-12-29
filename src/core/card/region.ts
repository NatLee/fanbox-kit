export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Frame extends Box {
  viewportWidth: number;
  viewportHeight: number;
}

/** The panel can only copy the front canvas. A menu crop includes all visible layers. */
export function cardAtPoint(
  layers: readonly { bounds: Box; canvas: boolean }[],
  viewport: Box,
  withMenu: boolean,
): Box | null {
  const layer = withMenu
    ? layers.find(({ canvas, bounds: { width, height } }) =>
        canvas || (width >= 120 && Math.abs(width / height - 1.6) <= 0.12 &&
          width < viewport.width && height < viewport.height),
      )
    : layers[0];
  if (!layer || (!withMenu && !layer.canvas)) return null;
  const { x, y, width, height } = layer.bounds;
  const frame = {
    x: x - viewport.x, y: y - viewport.y, width, height,
    viewportWidth: viewport.width, viewportHeight: viewport.height,
  };
  if (!cardPixels(frame, viewport.width, viewport.height)) return null;
  return { x, y, width, height };
}

/** Only whole, visible selections are eligible. Zoom can change both pixel ratios. */
export function cardPixels(frame: Frame, width: number, height: number): Box | null {
  const { x, y, width: w, height: h, viewportWidth, viewportHeight } = frame;
  if (![x, y, w, h, viewportWidth, viewportHeight, width, height].every(Number.isFinite)) return null;
  if (x < 0 || y < 0 || w < 16 || h < 16 || x + w > viewportWidth || y + h > viewportHeight) {
    return null;
  }
  const sx = width / viewportWidth;
  const sy = height / viewportHeight;
  if (Math.abs(sx - sy) > 0.04 * sx || Math.min(sx, sy) <= 0) return null;
  // Round inward so no pixels from outside the selection are included.
  const left = Math.ceil(x * sx);
  const top = Math.ceil(y * sy);
  const columns = Math.floor((x + w) * sx) - left;
  const rows = Math.floor((y + h) * sy) - top;
  if (columns < 1 || rows < 1 || columns * rows > 16_777_216) return null;
  return { x: left, y: top, width: columns, height: rows };
}

export function rectangle(a: { x: number; y: number }, b: { x: number; y: number }): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

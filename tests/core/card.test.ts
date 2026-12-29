import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardAtPoint, cardPixels, rectangle } from '../../src/core/card/region.ts';

const area = { x: 30, y: 50, width: 560, height: 350 };
const view = { viewportWidth: 1200, viewportHeight: 800, ...area };
const viewport = { x: 0, y: 0, width: 1200, height: 800 };
const canvas = { bounds: area, canvas: true };

test('only a foreground canvas can be copied directly, while a menu crop keeps overlays', () => {
  const name = { bounds: { x: 60, y: 250, width: 180, height: 40 }, canvas: false };
  assert.deepEqual(cardAtPoint([canvas], viewport, false), area);
  assert.equal(cardAtPoint([name, canvas], viewport, false), null);
  assert.deepEqual(cardAtPoint([name, canvas], viewport, true), area);
  assert.deepEqual(cardAtPoint([name, { bounds: area, canvas: false }], viewport, true), area);
  assert.equal(cardAtPoint([name], viewport, true), null);
});

test('a click must select the entire card within the visible viewport, including after zoom', () => {
  const zoomed = { x: 30, y: 50, width: 560, height: 350 };
  for (const withMenu of [false, true]) {
    assert.deepEqual(cardAtPoint([canvas], zoomed, withMenu), area);
    for (const change of [{ x: 31 }, { y: 51 }, { width: 559 }, { height: 349 }]) {
      assert.equal(cardAtPoint([canvas], { ...zoomed, ...change }, withMenu), null);
    }
  }
});

test('a card selected in either direction uses the same physical pixels at high DPI', () => {
  assert.deepEqual(rectangle({ x: 590, y: 50 }, { x: 30, y: 400 }), area);
  assert.deepEqual(rectangle({ x: 30, y: 400 }, { x: 590, y: 50 }), area);
  assert.deepEqual(cardPixels(view, 2400, 1600), { x: 60, y: 100, width: 1120, height: 700 });
  assert.deepEqual(cardPixels({ ...view, x: 30.25, y: 50.25 }, 1200, 800), {
    x: 31, y: 51, width: 559, height: 349,
  });
});

test('a partial card, empty crop, overlarge or resized viewport cannot be exported', () => {
  for (const change of [{ x: -1 }, { y: 460 }, { width: 0 }, { width: 1180 }, { y: NaN }]) {
    assert.equal(cardPixels({ ...view, ...change }, 1200, 800), null);
  }
  assert.equal(cardPixels(view, 1200, 600), null);
  assert.equal(cardPixels(view, 12000, 8000), null);
});

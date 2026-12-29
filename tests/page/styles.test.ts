import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const theme = readFileSync(join(import.meta.dirname, '../../src/shared/theme.css'), 'utf8');
const panel = readFileSync(join(import.meta.dirname, '../../src/page/ui/island.css'), 'utf8');
const css = theme + panel;

function colours(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, selector);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((match) => [match[1]!, match[2]!]),
  );
}

/** Contrast as defined by WCAG 2. */
function contrast(a: string, b: string): number {
  const [light, dark] = [a, b].map(luminance).sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(colour.slice(at, at + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

for (const [theme, selector] of [
  ['light', '.root'],
  ['dark', ".root[data-theme='dark']"],
] as const) {
  test(`${theme} colours are easy to read`, () => {
    const palette = colours(selector);
    for (const surface of ['surface', 'surface-sunk']) {
      for (const text of ['ink', 'ink-soft', 'accent', 'alert']) {
        const ratio = contrast(palette[text]!, palette[surface]!);
        assert.ok(ratio >= 4.5, `${text} on ${surface}: ${ratio.toFixed(2)}`);
      }
      // The borders of fields and buttons only have to be noticed.
      const edge = contrast(palette['edge']!, palette[surface]!);
      assert.ok(edge >= 3, `edge on ${surface}: ${edge.toFixed(2)}`);
    }
    assert.ok(contrast(palette['on-accent']!, palette['accent']!) >= 4.5);
    assert.ok(contrast(palette['on-accent']!, palette['accent-hover']!) >= 4.5);
    assert.ok(contrast(palette['on-sun']!, palette['sun']!) >= 4.5);
    assert.ok(contrast(palette['on-sun']!, palette['sun-hover']!) >= 4.5);
    assert.ok(contrast(palette['bar']!, palette['line']!) >= 3);
  });

  test(`${theme} transfer status badges have readable text`, () => {
    const palette = colours(selector);
    for (const [text, background] of [
      ['accent', 'tint'],
      ['pending', 'pending-bg'],
      ['alert', 'danger-bg'],
      ['active', 'active-bg'],
    ] as const) {
      const ratio = contrast(palette[text]!, palette[background]!);
      assert.ok(ratio >= 4.5, `${text} on ${background}: ${ratio.toFixed(2)}`);
    }
  });
}

test('both themes define the same colours', () => {
  const names = (selector: string) => Object.keys(colours(selector)).sort();
  assert.deepEqual(names('.root'), names(".root[data-theme='dark']"));
});

test('sizes do not depend on the page', () => {
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /\d(rem|em)\b/);
});

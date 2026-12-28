import { crc32, deflateSync } from 'node:zlib';

/**
 * Draws the extension icon: a toolbox with a downward arrow on its front.
 * Shapes are given in a unit square and sampled several times per pixel.
 */

type Color = readonly [number, number, number];

const TEAL: Color = [15, 118, 110];
const WHITE: Color = [255, 255, 255];
const SAMPLES = 4;

function colorAt(x: number, y: number): Color | null {
  if (!inRoundedBox(x, y, 0.5, 0.5, 0.5, 0.5, 0.22)) return null;

  const inBox = inRoundedBox(x, y, 0.5, 0.6, 0.32, 0.22, 0.06);
  const inHandle =
    inRoundedBox(x, y, 0.5, 0.36, 0.17, 0.16, 0.08) &&
    !inRoundedBox(x, y, 0.5, 0.38, 0.1, 0.11, 0.04);

  const inStem = Math.abs(x - 0.5) <= 0.045 && y >= 0.46 && y <= 0.62;
  const inHead = y >= 0.6 && y <= 0.75 && Math.abs(x - 0.5) <= (0.75 - y) * 0.95;

  if (inBox) return inStem || inHead ? TEAL : WHITE;
  return inHandle ? WHITE : TEAL;
}

function inRoundedBox(
  x: number,
  y: number,
  centerX: number,
  centerY: number,
  halfWidth: number,
  halfHeight: number,
  radius: number,
): boolean {
  const dx = Math.max(Math.abs(x - centerX) - (halfWidth - radius), 0);
  const dy = Math.max(Math.abs(y - centerY) - (halfHeight - radius), 0);
  return Math.hypot(dx, dy) <= radius;
}

export function drawIcon(size: number): Buffer {
  const stride = size * 4 + 1;
  const pixels = Buffer.alloc(stride * size);
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const sum = [0, 0, 0];
      let covered = 0;
      for (let i = 0; i < SAMPLES * SAMPLES; i++) {
        const x = (column + ((i % SAMPLES) + 0.5) / SAMPLES) / size;
        const y = (row + (Math.floor(i / SAMPLES) + 0.5) / SAMPLES) / size;
        const color = colorAt(x, y);
        if (!color) continue;
        covered++;
        color.forEach((value, channel) => (sum[channel]! += value));
      }
      if (covered === 0) continue;
      const at = row * stride + 1 + column * 4;
      sum.forEach((value, channel) => (pixels[at + channel] = Math.round(value / covered)));
      pixels[at + 3] = Math.round((covered / (SAMPLES * SAMPLES)) * 255);
    }
  }
  return encodePng(size, pixels);
}

function encodePng(size: number, pixels: Buffer): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8 bits per channel, RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, checksum]);
}

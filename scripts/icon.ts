import { crc32, deflateSync } from 'node:zlib';

/**
 * The panel's cat-ear toolbox in the same 36 × 36 coordinates as Brand.
 * Sample several points per pixel to smooth the edges at toolbar sizes.
 */

type Color = readonly [number, number, number];

const COCOA: Color = [68, 37, 23];
const HONEY: Color = [255, 188, 43];
const EAR: Color = [84, 43, 24];
const ORANGE: Color = [255, 130, 27];
const LEMON: Color = [255, 220, 92];
const SAMPLES = 4;

function colorAt(x: number, y: number, small: boolean): Color | null {
  // At 16 px align the outline to the pixel grid and leave both ears clear.
  if (small) {
    x = 1 + (34 * x) / 36;
    y = 2 + (32 * y) / 36;
  } else {
    const dx = Math.abs(x - 29.5);
    const dy = Math.abs(y - 12);
    const ray = Math.max(dx, dy) + 3 * Math.min(dx, dy);
    if (ray <= 4.5) return LEMON;
    if (ray <= 7.5 && Math.max(dx, dy) <= 6.25) return COCOA;
  }

  const offset = Math.abs(x - 18);
  const shoulder = small ? 20 : 22;
  const stem = offset <= 2 && y >= (small ? 14 : 15) && y < shoulder;
  const head = y >= shoulder && offset <= (29 - y) * (6 / 7);
  if (stem || head) return COCOA;
  if (inRoundedBox(x, y, 18, 22, 15, 10, 5)) return HONEY;
  if (inRoundedBox(x, y, 18, 22, 17, 12, 7)) return COCOA;

  const inHandle =
    inRoundedBox(x, y, 18, 11.5, 6.25, 6.75, 4.25) &&
    !inRoundedBox(x, y, 18, 11.5, 3.75, 4.25, 1.75);
  if (inHandle) return COCOA;

  // Mirror a single rounded ear around the handle.
  const ear = 18 - offset;
  if (ear < 3 || y > 16) return null;
  if (small && ear >= 5 && y >= ear) return ORANGE;
  if (ear >= 6 && y >= 7 + (ear - 6) * (5 / 6)) return ORANGE;
  if (ear >= 6.5) {
    const edge = 3 + (ear - 6) * 0.8;
    if (y >= edge) return EAR;
    return y >= edge - 1.25 ? COCOA : null;
  }
  const tip = Math.hypot(ear - 5.25, Math.min(y - 4, 0));
  if (tip <= 1.25) return EAR;
  return tip <= 2.25 ? COCOA : null;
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
        const color = colorAt(x * 36, y * 36, size <= 16);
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

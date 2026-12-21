import { CELL, MARGIN, SUB } from '../core/constants';
import { SW } from '../world/DirtGrid';
import logoUrl from '../assets/krypdoh-graffiti.png';

/** Last dirt row is one cell tall; keep the tag inside that band. */
export const GRAFFITI_H = CELL / SUB;
/**
 * Rows of the band the tag avoids: the tunnel's top wall plus the strip the
 * tilted camera can't see behind it, and the 1px floor.
 */
const TAG_TOP = (MARGIN + 3) / SUB;
const TAG_BOTTOM = MARGIN / SUB;

/** How much of the tunnel wall grain shows through the paint. */
const WALL_MIX = 0.34;
/** Overall paint opacity so the tag reads as weathered, not a sticker. */
const PAINT_ALPHA = 0.7;

export interface GraffitiPaint {
  mask: Uint8Array;
  pixels: Uint8ClampedArray;
}

let logoImage: HTMLImageElement | null = null;
let logoLoad: Promise<HTMLImageElement> | null = null;

/** Round 1 plus every prime round: 1, 2, 3, 5, 7, 11, ... */
export function krypdohVisible(round: number): boolean {
  if (round === 1) return true;
  if (round < 2) return false;
  if (round === 2) return true;
  if (round % 2 === 0) return false;
  for (let i = 3; i * i <= round; i += 2) {
    if (round % i === 0) return false;
  }
  return true;
}

function hash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Load the keyed krypdoh tag once; callers may paint after this resolves. */
export function loadKrypdohLogo(): Promise<HTMLImageElement> {
  if (logoImage) return Promise.resolve(logoImage);
  if (!logoLoad) {
    logoLoad = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        logoImage = img;
        resolve(img);
      };
      img.onerror = () => reject(new Error('Failed to load krypdoh graffiti logo'));
      img.src = logoUrl;
    });
  }
  return logoLoad;
}

function emptyPaint(dirtH: number): GraffitiPaint {
  return {
    mask: new Uint8Array(SW * GRAFFITI_H),
    pixels: new Uint8ClampedArray(SW * dirtH * 4),
  };
}

/**
 * Stamp the krypdoh logo onto the last dirt row, faded into the wall grain.
 * Callers should hide the ink wherever dirt is still closed.
 */
export function paintKrypdoh(
  canvas: HTMLCanvasElement,
  dirtH: number,
  round: number,
  dirtPixels?: Uint8ClampedArray,
): GraffitiPaint {
  const paint = emptyPaint(dirtH);
  const ctx = canvas.getContext('2d');
  if (!ctx) return paint;
  ctx.clearRect(0, 0, SW, dirtH);
  const logo = logoImage;
  if (!logo) return paint;

  const stamp = document.createElement('canvas');
  stamp.width = SW;
  stamp.height = dirtH;
  const sctx = stamp.getContext('2d');
  if (!sctx) return paint;
  sctx.imageSmoothingEnabled = true;
  sctx.imageSmoothingQuality = 'high';
  const bandH = GRAFFITI_H - TAG_TOP - TAG_BOTTOM;
  const scale = Math.min((SW - 6) / logo.width, bandH / logo.height);
  const dw = Math.max(1, Math.round(logo.width * scale));
  const dh = Math.max(1, Math.round(logo.height * scale));
  const dx = Math.round((SW - dw) / 2);
  const dy = dirtH - GRAFFITI_H + TAG_TOP + Math.round((bandH - dh) / 2);
  sctx.drawImage(logo, dx, dy, dw, dh);

  const src = sctx.getImageData(0, 0, SW, dirtH).data;
  const lastY0 = dirtH - GRAFFITI_H;
  const data = paint.pixels;
  const mask = paint.mask;

  for (let y = lastY0; y < dirtH; y++) {
    for (let x = 0; x < SW; x++) {
      const i = (y * SW + x) * 4;
      const srcA = src[i + 3] / 255;
      if (srcA < 0.04) continue;

      const grain = hash(x, y, round);
      const wear = 0.9 + grain * 0.1;
      let r = src[i];
      let g = src[i + 1];
      let b = src[i + 2];
      if (dirtPixels) {
        const mix = WALL_MIX * (0.85 + hash(x, y, round + 11) * 0.3);
        r = r * (1 - mix) + dirtPixels[i] * mix;
        g = g * (1 - mix) + dirtPixels[i + 1] * mix;
        b = b * (1 - mix) + dirtPixels[i + 2] * mix;
      }
      const a = Math.min(1, srcA * PAINT_ALPHA * wear);
      data[i] = Math.round(r);
      data[i + 1] = Math.round(g);
      data[i + 2] = Math.round(b);
      data[i + 3] = Math.round(a * 255);
      const my = y - lastY0;
      mask[my * SW + x] = Math.max(mask[my * SW + x], data[i + 3]);
    }
  }

  const img = ctx.createImageData(SW, dirtH);
  img.data.set(data);
  ctx.putImageData(img, 0, 0);
  return paint;
}

/** Copy spray paint onto the overlay, keeping ink only in dug tunnel pixels. */
export function revealGraffitiInTunnels(
  canvas: HTMLCanvasElement,
  paint: GraffitiPaint,
  dirtH: number,
  open: Uint8Array,
  topSy: number,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(SW, dirtH);
  const src = paint.pixels;
  for (let dy = 0; dy < dirtH; dy++) {
    const sy = topSy + dy;
    for (let sx = 0; sx < SW; sx++) {
      const i = (dy * SW + sx) * 4;
      if (open[sy * SW + sx] !== 1) continue;
      img.data[i] = src[i];
      img.data[i + 1] = src[i + 1];
      img.data[i + 2] = src[i + 2];
      img.data[i + 3] = src[i + 3];
    }
  }
  ctx.putImageData(img, 0, 0);
}

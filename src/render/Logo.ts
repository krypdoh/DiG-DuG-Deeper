import * as THREE from 'three';
import { lambert, shade, voxelMesh, type Voxel } from './VoxelModel';

/** Bold 7x9 title font (2-voxel strokes), drawn as voxels so the logo sits in the lit scene. */
const FONT: Record<string, string[]> = {
  D: ['######.', '#######', '##...##', '##...##', '##...##', '##...##', '##...##', '#######', '######.'],
  I: ['######', '######', '..##..', '..##..', '..##..', '..##..', '..##..', '######', '######'],
  G: ['.######', '#######', '##.....', '##.....', '##..###', '##..###', '##...##', '#######', '.######'],
  '-': ['....', '....', '....', '####', '####', '....', '....', '....', '....'],
  U: ['##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '##...##', '#######', '.#####.'],
  R: ['######.', '#######', '##...##', '##...##', '#######', '######.', '##..##.', '##...##', '##...##'],
  E: ['#######', '#######', '##.....', '##.....', '######.', '######.', '##.....', '#######', '#######'],
  L: ['##.....', '##.....', '##.....', '##.....', '##.....', '##.....', '##.....', '#######', '#######'],
  O: ['.#####.', '#######', '##...##', '##...##', '##...##', '##...##', '##...##', '#######', '.#####.'],
  A: ['.#####.', '#######', '##...##', '##...##', '#######', '#######', '##...##', '##...##', '##...##'],
};
const FONT_H = 9;
/** Voxels between letters; the outline fills the gap so every letter stays distinct. */
const LETTER_GAP = 2;

/** Voxel sizes in world units: 3 and 2 dirt pixels, so the title shares the field's pixel grid. */
const DIG_VOXEL = 3 / 16;
const REL_VOXEL = 2 / 16;
const WORD_GAP = 0.3;

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Filled cells of a word as a set of "x,y" keys, plus its width. */
function wordCells(word: string): { cells: Set<string>; w: number } {
  const cells = new Set<string>();
  let x0 = 0;
  for (const ch of word) {
    const rows = FONT[ch];
    for (let y = 0; y < FONT_H; y++) {
      for (let x = 0; x < rows[y].length; x++) if (rows[y][x] === '#') cells.add(`${x0 + x},${y}`);
    }
    x0 += rows[0].length + LETTER_GAP;
  }
  return { cells, w: x0 - LETTER_GAP };
}

/**
 * One word: raised letter faces on a recessed backing that outlines them by
 * one voxel and fills their counters, like the arcade title. `fill(x, y)`
 * colors the letter faces.
 */
function wordVoxels(word: string, outline: number, fill: (x: number, y: number) => number): Voxel[] {
  const { cells, w } = wordCells(word);
  const vox: Voxel[] = [];
  const has = (x: number, y: number): boolean => cells.has(`${x},${y}`);
  const near = (x: number, y: number, r: number): boolean => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (has(x + dx, y + dy)) return true;
    return false;
  };
  // Backing = letters grown by 2 then shrunk by 1: a one-voxel outline that
  // also fills counters and the small notches between letters.
  const backed = (x: number, y: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!near(x + dx, y + dy, 2)) return false;
    return true;
  };
  for (let y = -1; y <= FONT_H; y++) {
    for (let x = -1; x <= w; x++) {
      if (has(x, y)) {
        const c = fill(x, y);
        for (let z = -1; z <= 1; z++) vox.push({ x, y, z, c: z === 1 ? c : shade(c, 0.7) });
      } else if (near(x, y, 1) || backed(x, y)) {
        for (let z = -1; z <= 0; z++) vox.push({ x, y, z, c: z === 0 ? outline : shade(outline, 0.6) });
      }
    }
  }
  return vox;
}

/** Lerp two RGB colors. */
function mix(a: number, b: number, t: number): number {
  const ch = (s: number): number => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** The DIG-DUG / RELOADED title as lit, shadow-casting voxels, centered on its origin. */
export function buildLogo(): THREE.Object3D {
  const dig = wordVoxels('DIG-DUG', 0x2433b8, (_x, y) => {
    // Hot orange at the top fading to crimson, banded per row like the arcade logo.
    const t = y / (FONT_H - 1);
    return y === 0 ? 0xffb347 : mix(0xff6a1a, 0xd8203a, t);
  });
  const rel = wordVoxels('RELOADED', 0x1a1c3a, (x, y) => {
    const t = y / (FONT_H - 1);
    const base = mix(0xd8d8e0, 0x7a7a88, t);
    // Speckled stone, so it reads like the rock and dirt of the field.
    const r = hash(x, y);
    return r > 0.86 ? shade(base, 0.72) : r < 0.08 ? shade(base, 1.12) : base;
  });
  const logo = new THREE.Group();
  const digMesh = voxelMesh(dig, DIG_VOXEL, lambert());
  const relMesh = voxelMesh(rel, REL_VOXEL, lambert());
  const digH = (FONT_H + 2) * DIG_VOXEL;
  const relH = (FONT_H + 2) * REL_VOXEL;
  const top = (digH + WORD_GAP + relH) / 2;
  digMesh.position.y = top - digH / 2;
  relMesh.position.y = top - digH - WORD_GAP - relH / 2;
  for (const m of [digMesh, relMesh]) {
    m.receiveShadow = false;
    logo.add(m);
  }
  return logo;
}

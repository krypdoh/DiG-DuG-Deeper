import { CELL, COLS, DOWN, LEFT, RIGHT, ROWS, UP, type Dir } from '../core/constants';
import { Rng } from '../core/rng';
import type { DirtGrid } from './DirtGrid';

export type EnemyKind = 'pooka' | 'fygar';

export interface EnemySpawn {
  kind: EnemyKind;
  x: number;
  y: number;
  dir: Dir;
}

export interface LevelLayout {
  enemies: EnemySpawn[];
  rocks: { x: number; y: number; shape: number }[];
}

/** Number of boulder models (see RockView). */
const ROCK_SHAPES = 6;

interface Tunnel {
  c: number;
  r: number;
  len: number;
  horiz: boolean;
}

const SHAFT_COL = 6;
const CENTER_ROW = 9;

function cellsOf(t: Tunnel): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < t.len; i++) out.push(t.horiz ? [t.c + i, t.r] : [t.c, t.r + i]);
  return out;
}

/** Procedurally lays out a classic-style round: enemy pockets and rocks. Seeded per round. */
export function generateLevel(round: number, dirt: DirtGrid): LevelLayout {
  const rng = new Rng(round * 7919 + 13);
  dirt.reset();

  const enemyCount = Math.min(4 + Math.floor((round - 1) * 0.75), 8);
  const fygars = Math.max(1, Math.round(enemyCount * 0.35));
  const kinds: EnemyKind[] = [];
  for (let i = 0; i < enemyCount; i++) kinds.push(i < fygars ? 'fygar' : 'pooka');
  // Shuffle so Fygars aren't always in the first pockets.
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
  }

  const blocked = new Uint8Array(COLS * ROWS);
  const mark = (c: number, r: number, pad: number): void => {
    for (let y = r - pad; y <= r + pad; y++)
      for (let x = c - pad; x <= c + pad; x++)
        if (x >= 0 && y >= 0 && x < COLS && y < ROWS) blocked[y * COLS + x] = 1;
  };
  // Keep the hero's entry shaft and starting pocket clear.
  for (let r = 1; r <= CENTER_ROW + 1; r++) {
    for (let c = SHAFT_COL - 1; c <= SHAFT_COL + 1; c++) blocked[r * COLS + c] = 1;
  }
  for (let c = SHAFT_COL - 2; c <= SHAFT_COL + 2; c++) {
    blocked[CENTER_ROW * COLS + c] = 1;
    blocked[(CENTER_ROW + 1) * COLS + c] = 1;
  }

  const tunnels: Tunnel[] = [];
  const enemies: EnemySpawn[] = [];
  for (const kind of kinds) {
    for (let attempt = 0; attempt < 400; attempt++) {
      const horiz = kind === 'fygar' ? rng.next() < 0.8 : rng.next() < 0.55;
      const len = rng.int(3, 4);
      const c = horiz ? rng.int(0, COLS - len) : rng.int(0, COLS - 1);
      const r = horiz ? rng.int(4, ROWS - 2) : rng.int(4, ROWS - len - 1);
      const t: Tunnel = { c, r, len, horiz };
      const cells = cellsOf(t);
      if (cells.some(([x, y]) => blocked[y * COLS + x])) continue;
      tunnels.push(t);
      for (const [x, y] of cells) mark(x, y, 1);
      const [lc, lr] = cells[cells.length - 1];
      dirt.carveRun(c, r, lc, lr);
      const mid = cells[Math.floor(len / 2)];
      enemies.push({
        kind,
        x: mid[0] * CELL,
        y: mid[1] * CELL,
        dir: horiz ? (rng.next() < 0.5 ? LEFT : RIGHT) : rng.next() < 0.5 ? UP : DOWN,
      });
      break;
    }
  }

  const rockCount = Math.min(3 + Math.floor((round - 1) / 3), 5);
  const rocks: { x: number; y: number; shape: number }[] = [];
  // Consecutive shapes from a random start, so no two rocks in a round match.
  const shape0 = rng.int(0, ROCK_SHAPES - 1);
  for (let i = 0; i < rockCount; i++) {
    for (let attempt = 0; attempt < 400; attempt++) {
      const c = rng.int(0, COLS - 1);
      const r = rng.int(3, ROWS - 4);
      if (c === SHAFT_COL) continue;
      // The rock and the dirt beneath it must be untouched.
      if (blocked[r * COLS + c] || blocked[(r + 1) * COLS + c]) continue;
      if (rocks.some((k) => Math.abs(k.x / CELL - c) <= 1 && Math.abs(k.y / CELL - r) <= 2)) continue;
      // Rocks sit embedded in solid dirt; their cell is only opened once they fall.
      rocks.push({ x: c * CELL, y: r * CELL, shape: (shape0 + i) % ROCK_SHAPES });
      blocked[r * COLS + c] = 1;
      break;
    }
  }

  return { enemies, rocks };
}

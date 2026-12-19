import { CELL, COLS, DIRT_TOP_ROW, FIELD_H, FIELD_W, ROWS, SUB } from '../core/constants';

export const SW = (COLS * CELL) / SUB;
export const SH = (ROWS * CELL) / SUB;
const SKY_SUB_ROWS = (DIRT_TOP_ROW * CELL) / SUB;
/** Minimum overlap (px) for a sub-block to count as touched by a 16x16 box. */
const TOUCH = 2;

/**
 * The diggable field at sub-cell resolution (4px blocks). The sky rows are
 * always open. Renderers read `dirty` to know which blocks changed.
 */
export class DirtGrid {
  readonly open = new Uint8Array(SW * SH);
  readonly dirty: number[] = [];
  /** Bumped whenever the whole grid is reset. */
  version = 0;

  reset(): void {
    this.open.fill(0);
    for (let sy = 0; sy < SKY_SUB_ROWS; sy++) {
      for (let sx = 0; sx < SW; sx++) this.open[sy * SW + sx] = 1;
    }
    this.dirty.length = 0;
    this.version++;
  }

  isOpenSub(sx: number, sy: number): boolean {
    if (sx < 0 || sx >= SW || sy < 0 || sy >= SH) return false;
    return this.open[sy * SW + sx] === 1;
  }

  pointOpen(px: number, py: number): boolean {
    if (px < 0 || py < 0 || px >= FIELD_W || py >= FIELD_H) return false;
    return this.isOpenSub(Math.floor(px / SUB), Math.floor(py / SUB));
  }

  private subRange(p: number): [number, number] {
    const a = Math.ceil((p - SUB + TOUCH) / SUB);
    const b = Math.floor((p + CELL - TOUCH) / SUB);
    return [a, b];
  }

  /** Carve the blocks touched by a 16x16 box; returns how many were newly opened. */
  carveBox(x: number, y: number): number {
    const [sx0, sx1] = this.subRange(x);
    const [sy0, sy1] = this.subRange(y);
    let n = 0;
    for (let sy = sy0; sy <= sy1; sy++) {
      if (sy < 0 || sy >= SH) continue;
      for (let sx = sx0; sx <= sx1; sx++) {
        if (sx < 0 || sx >= SW) continue;
        const i = sy * SW + sx;
        if (this.open[i] === 0) {
          this.open[i] = 1;
          this.dirty.push(i);
          n++;
        }
      }
    }
    return n;
  }

  carveCell(c: number, r: number): void {
    this.carveBox(c * CELL, r * CELL);
    // carveBox leaves no gaps for aligned boxes, but be explicit for edges.
    for (let sy = (r * CELL) / SUB; sy < ((r + 1) * CELL) / SUB; sy++) {
      for (let sx = (c * CELL) / SUB; sx < ((c + 1) * CELL) / SUB; sx++) {
        const i = sy * SW + sx;
        if (this.open[i] === 0) {
          this.open[i] = 1;
          this.dirty.push(i);
        }
      }
    }
  }

  /** True if a 16x16 box at (x,y) is entirely in open space and inside the playfield. */
  passable(x: number, y: number): boolean {
    if (x < 0 || x > FIELD_W - CELL || y < CELL || y > FIELD_H - CELL) return false;
    const [sx0, sx1] = this.subRange(x);
    const [sy0, sy1] = this.subRange(y);
    for (let sy = sy0; sy <= sy1; sy++) {
      for (let sx = sx0; sx <= sx1; sx++) {
        if (!this.isOpenSub(sx, sy)) return false;
      }
    }
    return true;
  }

  cellOpen(c: number, r: number): boolean {
    return this.passable(c * CELL, r * CELL);
  }

  /** Count open blocks in the block-row that contains pixel row `py`, across a 16px span at x. */
  openAcross(x: number, py: number): number {
    const sy = Math.floor(py / SUB);
    const sx0 = Math.floor(x / SUB);
    let n = 0;
    for (let k = 0; k < CELL / SUB; k++) if (this.isOpenSub(sx0 + k, sy)) n++;
    return n;
  }
}

import { CELL, COLS, DIRT_TOP_ROW, FIELD_H, FIELD_W, MARGIN, ROWS, SUB } from '../core/constants';

export const SW = (COLS * CELL) / SUB;
export const SH = (ROWS * CELL) / SUB;
const SKY_SUB_ROWS = (DIRT_TOP_ROW * CELL) / SUB;
/** Dirt this thick (px) or less counts as a thin wall: the pump and fire pass through it. */
export const THIN_WALL = 4;

/**
 * The diggable field at sub-cell resolution (SUB px blocks). The sky rows are
 * always open. A 16x16 box only digs/needs its inner area (MARGIN in from each
 * edge), so tunnels in neighbouring lanes stay separated by a thin dirt strip.
 * Renderers read `dirty` to know which blocks changed.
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
    return [Math.floor((p + MARGIN) / SUB), Math.floor((p + CELL - MARGIN - 1) / SUB)];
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
    if (n) {
      const c0 = Math.floor(x / CELL);
      const r0 = Math.floor(y / CELL);
      const c1 = Math.floor((x + CELL - 1) / CELL);
      const r1 = Math.floor((y + CELL - 1) / CELL);
      for (let r = r0 - 1; r <= r1; r++) for (let c = c0 - 1; c <= c1; c++) this.clearQuad(c, r);
    }
    return n;
  }

  private openSub(sx: number, sy: number): void {
    const i = sy * SW + sx;
    if (this.open[i] === 0) {
      this.open[i] = 1;
      this.dirty.push(i);
    }
  }

  /** Is the dug (inner) area of cell (c,r) fully open? */
  private innerOpen(c: number, r: number): boolean {
    if (c < 0 || c >= COLS || r < DIRT_TOP_ROW || r >= ROWS) return false;
    const [sx0, sx1] = this.subRange(c * CELL);
    const [sy0, sy1] = this.subRange(r * CELL);
    for (let sy = sy0; sy <= sy1; sy++) {
      for (let sx = sx0; sx <= sx1; sx++) if (this.open[sy * SW + sx] === 0) return false;
    }
    return true;
  }

  /**
   * When the 2x2 cells with top-left (c,r) are all dug, remove the cross of
   * thin walls between them so no posts or slivers are left behind.
   */
  private clearQuad(c: number, r: number): void {
    if (!this.innerOpen(c, r) || !this.innerOpen(c + 1, r) || !this.innerOpen(c, r + 1) || !this.innerOpen(c + 1, r + 1)) return;
    const [ax0] = this.subRange(c * CELL);
    const [, ax1] = this.subRange((c + 1) * CELL);
    const [ay0] = this.subRange(r * CELL);
    const [, ay1] = this.subRange((r + 1) * CELL);
    const [, midX0] = this.subRange(c * CELL);
    const [midX1] = this.subRange((c + 1) * CELL);
    const [, midY0] = this.subRange(r * CELL);
    const [midY1] = this.subRange((r + 1) * CELL);
    for (let sy = ay0; sy <= ay1; sy++) for (let sx = midX0 + 1; sx < midX1; sx++) this.openSub(sx, sy);
    for (let sy = midY0 + 1; sy < midY1; sy++) for (let sx = ax0; sx <= ax1; sx++) this.openSub(sx, sy);
  }

  /**
   * Close a whole 16x16 box (the inverse of carveBox), including its share of
   * the walls so no carved slivers survive around it. Sky stays open.
   */
  fillBox(x: number, y: number): number {
    const sx0 = Math.floor(x / SUB);
    const sx1 = Math.floor((x + CELL - 1) / SUB);
    const sy0 = Math.floor(y / SUB);
    const sy1 = Math.floor((y + CELL - 1) / SUB);
    let n = 0;
    for (let sy = sy0; sy <= sy1; sy++) {
      if (sy < SKY_SUB_ROWS || sy >= SH) continue;
      for (let sx = sx0; sx <= sx1; sx++) {
        if (sx < 0 || sx >= SW) continue;
        const i = sy * SW + sx;
        if (this.open[i] === 1) {
          this.open[i] = 0;
          this.dirty.push(i);
          n++;
        }
      }
    }
    return n;
  }

  /** Close every dirt sub-row at or below pixel row `fromPy`. Sky stays open. */
  fillFromPixelY(fromPy: number): void {
    const sy0 = Math.max(SKY_SUB_ROWS, Math.floor(fromPy / SUB));
    for (let sy = sy0; sy < SH; sy++) {
      for (let sx = 0; sx < SW; sx++) {
        const i = sy * SW + sx;
        if (this.open[i] === 1) {
          this.open[i] = 0;
          this.dirty.push(i);
        }
      }
    }
  }

  /** Dig a straight tunnel from cell (c0,r0) to (c1,r1) as one continuous run. */
  carveRun(c0: number, r0: number, c1: number, r1: number): void {
    const n = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0)) * CELL;
    const dx = Math.sign(c1 - c0);
    const dy = Math.sign(r1 - r0);
    for (let i = 0; i <= n; i++) this.carveBox(c0 * CELL + dx * i, r0 * CELL + dy * i);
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

  /**
   * How far (px, up to `max`) a beam from (x,y) heading (dx,dy) gets before it
   * meets a full wall. Thin strips between tunnels are passed through; the beam
   * stops at the face of the first dirt thicker than THIN_WALL or the field edge.
   */
  reach(x: number, y: number, dx: number, dy: number, max: number): number {
    let run = 0;
    for (let i = 0; i <= max; i++) {
      const px = x + dx * i;
      const py = y + dy * i;
      if (px < 0 || py < 0 || px >= FIELD_W || py >= FIELD_H) return Math.max(0, i - run - 1);
      if (this.pointOpen(px, py)) run = 0;
      else if (++run > THIN_WALL) return i - run;
    }
    return max;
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

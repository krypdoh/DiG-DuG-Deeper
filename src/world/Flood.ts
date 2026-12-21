import { CELL, DIRT_TOP_ROW, FIELD_H, FIELD_W, SUB } from '../core/constants';
import { SH, SW, type DirtGrid } from './DirtGrid';

export type FluidKind = 'water' | 'magma';

/** A buried hole in the bottom stratum; opening its cell springs the flood. */
export interface HoleSpawn {
  x: number;
  y: number;
  kind: FluidKind;
}

/** Pixels filled per tick when the hole first springs. */
const START_RATE: Record<FluidKind, number> = { water: 5, magma: 2.2 };
/** Fill rate grows by this fraction of the start rate every tick. */
const RAMP: Record<FluidKind, number> = { water: 1 / 480, magma: 1 / 720 };
/** Ticks between scans for freshly dug tunnel that touches the fluid. */
const RESCAN_TICKS = 20;
const SKY_SY = (DIRT_TOP_ROW * CELL) / SUB;

/**
 * Water or magma flowing through open tunnel blocks. The lowest reachable
 * block always fills first, so the level pools at the bottom, rises, and
 * spills over ridges into deeper tunnels like a real liquid. It never enters
 * the sky rows.
 */
export class Flood {
  readonly fluid = new Uint8Array(SW * SH);
  kind: FluidKind = 'water';
  active = false;
  /** Ticks since the hole sprang. */
  t = 0;
  /** Blocks filled since the renderer last looked. */
  readonly changed: number[] = [];
  /** Bumped whenever the fluid is drained. */
  version = 0;
  private readonly queued = new Uint8Array(SW * SH);
  /** Frontier blocks waiting to fill, bucketed by block row. */
  private readonly rows: number[][] = Array.from({ length: SH }, () => []);
  private deepest = -1;
  private budget = 0;

  constructor(private readonly dirt: DirtGrid) {}

  reset(): void {
    this.fluid.fill(0);
    this.queued.fill(0);
    for (const r of this.rows) r.length = 0;
    this.deepest = -1;
    this.budget = 0;
    this.active = false;
    this.t = 0;
    this.changed.length = 0;
    this.version++;
  }

  /** Spring a hole whose 16x16 cell has its top-left at pixel (px, py). */
  start(kind: FluidKind, px: number, py: number): void {
    this.reset();
    this.kind = kind;
    this.active = true;
    this.enqueue(Math.floor((py + CELL / 2) / SUB) * SW + Math.floor((px + CELL / 2) / SUB));
  }

  update(): void {
    if (!this.active) return;
    this.t++;
    const base = START_RATE[this.kind];
    this.budget += base * (1 + this.t * RAMP[this.kind]);
    if (this.t % RESCAN_TICKS === 0) this.rescan();
    while (this.budget >= 1) {
      const i = this.pop();
      if (i < 0) {
        this.budget = 0;
        break;
      }
      this.queued[i] = 0;
      if (this.fluid[i] === 1 || this.dirt.open[i] !== 1) continue;
      this.fill(i);
      this.budget -= 1;
    }
  }

  /** Is the logical pixel (px, py) under fluid? */
  at(px: number, py: number): boolean {
    if (px < 0 || py < 0 || px >= FIELD_W || py >= FIELD_H) return false;
    const i = Math.floor(py / SUB) * SW + Math.floor(px / SUB);
    return this.fluid[i] === 1 && this.dirt.open[i] === 1;
  }

  /** A 16x16 body at (x, y) is covered right up to the top of its head. */
  submerged(x: number, y: number): boolean {
    return this.active && this.at(x + 5, y + 3) && this.at(x + 10, y + 3);
  }

  private enqueue(i: number): void {
    if (i < 0 || i >= SW * SH) return;
    if (this.queued[i] === 1 || this.fluid[i] === 1 || this.dirt.open[i] !== 1) return;
    const sy = Math.floor(i / SW);
    if (sy < SKY_SY) return;
    this.queued[i] = 1;
    this.rows[sy].push(i);
    if (sy > this.deepest) this.deepest = sy;
  }

  private pop(): number {
    while (this.deepest >= 0 && this.rows[this.deepest].length === 0) this.deepest--;
    if (this.deepest < 0) return -1;
    return this.rows[this.deepest].shift() ?? -1;
  }

  private fill(i: number): void {
    this.fluid[i] = 1;
    this.changed.push(i);
    const sx = i % SW;
    if (sx > 0) this.enqueue(i - 1);
    if (sx < SW - 1) this.enqueue(i + 1);
    this.enqueue(i + SW);
    this.enqueue(i - SW);
  }

  /** Pick up tunnel dug into the fluid since it last spread. */
  private rescan(): void {
    for (let sy = SKY_SY; sy < SH; sy++) {
      for (let sx = 0; sx < SW; sx++) {
        const i = sy * SW + sx;
        if (this.fluid[i] === 1 || this.queued[i] === 1 || this.dirt.open[i] !== 1) continue;
        const wet =
          (sx > 0 && this.fluid[i - 1] === 1) ||
          (sx < SW - 1 && this.fluid[i + 1] === 1) ||
          (sy > 0 && this.fluid[i - SW] === 1) ||
          (sy < SH - 1 && this.fluid[i + SW] === 1);
        if (wet) this.enqueue(i);
      }
    }
  }
}

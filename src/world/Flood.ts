import { CELL, DIRT_TOP_ROW, FIELD_H, FIELD_W, SUB } from '../core/constants';
import { SH, SW, type DirtGrid } from './DirtGrid';

export type FluidKind = 'water' | 'magma';

/** A buried hole in the bottom stratum; opening its cell springs the flood. */
export interface HoleSpawn {
  x: number;
  y: number;
  kind: FluidKind;
}

/** Pixels the leading edge advances per tick when the hole first springs. */
const START_SPEED: Record<FluidKind, number> = { water: 0.3, magma: 0.14 };
/** Front speed grows by this fraction of the start speed every tick. */
const RAMP: Record<FluidKind, number> = { water: 1 / 480, magma: 1 / 720 };
/** Ticks between scans for freshly dug tunnel that touches the fluid. */
const RESCAN_TICKS = 20;
const SKY_SY = (DIRT_TOP_ROW * CELL) / SUB;

/** The fluid is drawn in square chunks of this many blocks, matching the dirt's pixel grain. */
export const FLUID_CHUNK = 4;
export const CHUNK_W = SW / FLUID_CHUNK;
const CHUNK_H = SH / FLUID_CHUNK;

/**
 * Water or magma forced up out of a hole and pushed along the tunnels like a
 * hose: the leading edge advances the same distance down every open branch
 * each tick (up, down, left and right alike) until all connected tunnel is
 * full. It never enters the sky rows.
 */
export class Flood {
  readonly fluid = new Uint8Array(SW * SH);
  kind: FluidKind = 'water';
  active = false;
  /** Ticks since the hole sprang. */
  t = 0;
  /** Blocks filled since the renderer last looked. */
  readonly changed: number[] = [];
  /** Chunks the fluid has reached, in the order it reached them. */
  readonly chunks: number[] = [];
  /** Leading-edge steps taken; each step moves the edge one block. */
  steps = 0;
  /** Step on which each chunk first got fluid, so `steps - chunkStep[c]` is its distance behind the edge. */
  readonly chunkStep = new Uint32Array(CHUNK_W * CHUNK_H);
  private readonly chunkWet = new Uint8Array(CHUNK_W * CHUNK_H);
  /** Highest (smallest) block row the fluid has reached; SH while dry. */
  topSy = SH;
  /** Bumped whenever the fluid is drained. */
  version = 0;
  private readonly queued = new Uint8Array(SW * SH);
  /** Blocks the leading edge reaches on its next step. */
  private front: number[] = [];
  private budget = 0;

  constructor(readonly dirt: DirtGrid) {}

  reset(): void {
    this.fluid.fill(0);
    this.queued.fill(0);
    this.front = [];
    this.budget = 0;
    this.active = false;
    this.t = 0;
    this.changed.length = 0;
    this.chunks.length = 0;
    this.steps = 0;
    this.chunkWet.fill(0);
    this.topSy = SH;
    this.version++;
  }

  /** Is the leading edge still moving somewhere? */
  get advancing(): boolean {
    return this.front.length > 0;
  }

  /** Has the fluid risen to pixel row `py` (or above it) anywhere in the field? */
  reachedY(py: number): boolean {
    return this.topSy * SUB <= py;
  }

  /** Spring a hole whose 16x16 cell has its top-left at pixel (px, py). */
  start(kind: FluidKind, px: number, py: number): void {
    this.reset();
    this.kind = kind;
    this.active = true;
    for (let y = py + CELL - 2; y > py && this.front.length === 0; y--) {
      const sy = Math.floor(y / SUB);
      for (let x = px + 1; x < px + CELL - 1; x++) this.enqueue(sy * SW + Math.floor(x / SUB));
    }
  }

  update(): void {
    if (!this.active) return;
    this.t++;
    const base = START_SPEED[this.kind];
    this.budget += base * (1 + this.t * RAMP[this.kind]);
    if (this.t % RESCAN_TICKS === 0) this.rescan();
    while (this.budget >= 1) {
      this.budget -= 1;
      if (!this.step()) {
        this.budget = 0;
        break;
      }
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

  /** Advance the leading edge one block; false once nothing is left to fill. */
  private step(): boolean {
    if (this.front.length === 0) return false;
    const cur = this.front;
    this.front = [];
    this.steps++;
    for (const i of cur) {
      this.queued[i] = 0;
      if (this.fluid[i] === 1 || this.dirt.open[i] !== 1) continue;
      this.fill(i);
    }
    return true;
  }

  private enqueue(i: number): void {
    if (i < 0 || i >= SW * SH) return;
    if (this.queued[i] === 1 || this.fluid[i] === 1 || this.dirt.open[i] !== 1) return;
    if (Math.floor(i / SW) < SKY_SY) return;
    this.queued[i] = 1;
    this.front.push(i);
  }

  private fill(i: number): void {
    this.fluid[i] = 1;
    this.changed.push(i);
    const sy = Math.floor(i / SW);
    if (sy < this.topSy) this.topSy = sy;
    const sx = i % SW;
    const c = Math.floor(sy / FLUID_CHUNK) * CHUNK_W + Math.floor(sx / FLUID_CHUNK);
    if (this.chunkWet[c] === 0) {
      this.chunkWet[c] = 1;
      this.chunkStep[c] = this.steps;
      this.chunks.push(c);
    }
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

import { CELL, COLS, DX, DY, ROWS, isHoriz, opposite, type Dir, LEFT, RIGHT, UP, DOWN } from '../core/constants';
import { rand } from '../core/rng';
import type { GameCtx } from '../core/types';
import type { EnemyKind } from '../world/Level';
import { Entity } from './Entity';
import type { Rock } from './Rock';

export type EnemyState =
  | 'roam'
  | 'ghost'
  | 'flee'
  | 'inflated'
  | 'crushed'
  | 'charge'
  | 'fire'
  | 'dead'
  | 'escaped';

const DEFLATE_TICKS = 48;
const POP_DELAY = 10;

/**
 * Shared enemy brain: tunnel-following with a chase bias, ghost mode through
 * dirt, inflation stages 1-4 that slowly deflate, and the last-enemy escape.
 */
export class Enemy extends Entity {
  readonly kind: EnemyKind;
  state: EnemyState = 'roam';
  dir: Dir;
  facingRight = true;
  stage = 0;
  animT = Math.floor(Math.random() * 60);
  /** Set when hit while the harpoon pointed horizontally (Fygar bonus). */
  pumpedHoriz = false;
  crushedBy: Rock | null = null;
  /** True while a fleeing enemy is passing through dirt. */
  phasing = false;
  readonly spawnX: number;
  readonly spawnY: number;
  readonly spawnDir: Dir;

  protected acc = 0;
  protected ghostT = 0;
  protected ghostTravel = 0;
  private gtx = 0;
  private gty = 0;
  /** Ghost box currently overlaps dirt. */
  private inDirt = false;
  /** Ghost's center has been inside dirt at least once. */
  private seenDirt = false;
  /** Cells of the tunnel network the ghost set off from (no rematerializing back into it). */
  private origin = new Set<number>();
  private deflateT = 0;
  private popT = 0;
  private isHooked = false;
  private fleeing = false;
  private resume: EnemyState = 'roam';

  constructor(kind: EnemyKind, x: number, y: number, dir: Dir) {
    super(x, y);
    this.kind = kind;
    this.dir = dir;
    this.spawnX = x;
    this.spawnY = y;
    this.spawnDir = dir;
    this.facingRight = dir !== LEFT;
  }

  resetToSpawn(round: number): void {
    this.teleport(this.spawnX, this.spawnY);
    this.state = this.fleeing ? 'flee' : 'roam';
    this.dir = this.spawnDir;
    this.stage = 0;
    this.isHooked = false;
    this.crushedBy = null;
    this.phasing = false;
    this.resetGhostTimer(round, true);
  }

  resetGhostTimer(round: number, initial = false): void {
    const base = initial ? rand(300, 560) : rand(360, 720);
    this.ghostT = Math.max(150, base - round * 25);
  }

  get active(): boolean {
    return this.state !== 'dead' && this.state !== 'escaped';
  }
  /** Can a harpoon hook it right now? */
  get hookable(): boolean {
    switch (this.state) {
      case 'roam':
      case 'charge':
      case 'fire':
        return true;
      case 'inflated':
        return this.stage < 4;
      case 'flee':
        return !this.phasing;
      case 'ghost':
        // Drawn as a full body whenever it isn't inside dirt, so it must be hittable then.
        return !this.inDirt;
      default:
        return false;
    }
  }
  /** Touching it kills the hero. */
  get dangerous(): boolean {
    return this.state === 'roam' || this.state === 'charge' || this.state === 'fire' || (this.state === 'flee' && !this.phasing);
  }
  /** Eyes-only rendering: only while actually inside dirt. */
  get ghostVisual(): boolean {
    return (this.state === 'ghost' && this.inDirt) || (this.state === 'flee' && this.phasing);
  }

  speed(ctx: GameCtx): number {
    let s = Math.min(0.36 + ctx.round * 0.03, 0.66);
    if (ctx.activeEnemyCount() <= 2) s *= 1.12;
    if (this.fleeing) s *= 1.25;
    return s;
  }

  hook(ctx: GameCtx, horiz: boolean): void {
    this.isHooked = true;
    this.inflate(ctx, horiz);
  }
  unhook(): void {
    this.isHooked = false;
  }

  inflate(ctx: GameCtx, horiz: boolean): void {
    if (this.state === 'dead' || this.state === 'crushed' || this.state === 'escaped') return;
    if (this.state !== 'inflated') {
      // A ghost may be off the tunnel grid; let it keep ghosting after deflating.
      this.resume = this.fleeing ? 'flee' : this.state === 'ghost' ? 'ghost' : 'roam';
      this.onInterrupted();
      this.state = 'inflated';
    }
    if (this.stage >= 4) return;
    this.stage++;
    this.pumpedHoriz = horiz;
    this.deflateT = 0;
    if (this.stage >= 4) {
      this.popT = POP_DELAY;
      ctx.fx.shake(0.08);
    }
  }

  /** Hook for subclasses (Fygar cancels fire). */
  protected onInterrupted(): void {}

  crush(rock: Rock): void {
    this.state = 'crushed';
    this.crushedBy = rock;
    this.isHooked = false;
  }

  startFlee(): void {
    if (this.fleeing) return;
    this.fleeing = true;
    if (this.state === 'roam' || this.state === 'ghost' || this.state === 'charge' || this.state === 'fire') {
      this.onInterrupted();
      this.state = 'flee';
    } else if (this.state === 'inflated') this.resume = 'flee';
  }

  update(ctx: GameCtx): void {
    this.savePrev();
    this.animT++;
    switch (this.state) {
      case 'roam':
        this.ghostT--;
        if (this.ghostT <= 0 && this.x % CELL === 0 && this.y % CELL === 0) {
          this.becomeGhost(ctx);
          break;
        }
        this.roam(ctx);
        this.roamExtra(ctx);
        break;
      case 'ghost':
        this.ghostMove(ctx);
        break;
      case 'flee':
        this.flee(ctx);
        break;
      case 'inflated':
        if (this.stage >= 4) {
          if (--this.popT <= 0) {
            this.state = 'dead';
            ctx.enemyPopped(this, this.pumpedHoriz);
          }
          break;
        }
        this.deflateT++;
        if (this.deflateT >= (this.isHooked ? DEFLATE_TICKS + 12 : DEFLATE_TICKS)) {
          this.deflateT = 0;
          this.stage--;
          if (this.stage <= 0) {
            this.stage = 0;
            this.isHooked = false;
            this.state = this.resume;
          }
        }
        break;
      case 'crushed':
        if (this.crushedBy) {
          this.x = this.crushedBy.x;
          this.y = this.crushedBy.y + 9;
        }
        break;
      case 'charge':
      case 'fire':
        this.roamExtra(ctx);
        break;
      default:
        break;
    }
  }

  /** Per-tick extra behaviour while roaming (Fygar fire). */
  protected roamExtra(_ctx: GameCtx): void {}

  canMove(ctx: GameCtx, d: Dir): boolean {
    const nx = this.x + DX[d];
    const ny = this.y + DY[d];
    return ctx.dirt.passable(nx, ny) && !ctx.rockBlocks(nx, ny);
  }

  protected roam(ctx: GameCtx): void {
    this.acc += this.speed(ctx);
    while (this.acc >= 1) {
      this.acc -= 1;
      const aligned = this.x % CELL === 0 && this.y % CELL === 0;
      if (aligned) this.chooseDir(ctx);
      if (this.canMove(ctx, this.dir)) this.stepDir(this.dir);
      else if (!aligned) {
        this.dir = opposite(this.dir);
        if (this.canMove(ctx, this.dir)) this.stepDir(this.dir);
      }
    }
  }

  private stepDir(d: Dir): void {
    this.x += DX[d];
    this.y += DY[d];
    if (isHoriz(d)) this.facingRight = d === RIGHT;
  }

  private chooseDir(ctx: GameCtx): void {
    const opts: Dir[] = [];
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) if (this.canMove(ctx, d)) opts.push(d);
    if (!opts.length) return;
    const fwd = opts.filter((d) => d !== opposite(this.dir));
    const pool = fwd.length ? fwd : opts;
    const p = ctx.player;
    const chase = Math.min(0.45 + ctx.round * 0.06, 0.85);
    if (p.state === 'alive' && Math.random() < chase) {
      let best = pool[0];
      let bestD = Infinity;
      for (const d of pool) {
        const dx = this.x + DX[d] * CELL - p.x;
        const dy = this.y + DY[d] * CELL - p.y;
        const dist = dx * dx + dy * dy;
        if (dist < bestD) {
          bestD = dist;
          best = d;
        }
      }
      this.dir = best;
    } else {
      this.dir = pool[Math.floor(Math.random() * pool.length)];
    }
  }

  private becomeGhost(ctx: GameCtx): void {
    this.state = 'ghost';
    this.ghostTravel = 0;
    this.seenDirt = false;
    this.inDirt = false;
    this.origin = this.floodCells(ctx, Math.round(this.x / CELL), Math.round(this.y / CELL));
    this.retarget(ctx);
  }

  private floodCells(ctx: GameCtx, c0: number, r0: number): Set<number> {
    const seen = new Set<number>();
    const stack: [number, number][] = [[c0, r0]];
    while (stack.length) {
      const [c, r] = stack.pop()!;
      const k = r * COLS + c;
      if (c < 0 || c >= COLS || r < 1 || r >= ROWS || seen.has(k) || !ctx.dirt.cellOpen(c, r)) continue;
      seen.add(k);
      stack.push([c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]);
    }
    return seen;
  }

  /** A cell the ghost may rematerialize into. */
  private landable(ctx: GameCtx, x: number, y: number): boolean {
    if (!this.openCell(ctx, x, y)) return false;
    if (this.seenDirt) return true;
    return !this.origin.has(Math.round(y / CELL) * COLS + Math.round(x / CELL));
  }

  /** Aim at the hero's tunnel: his current cell (he always stands in open ground). */
  private retarget(ctx: GameCtx): void {
    const p = ctx.player;
    let tx = Math.round(p.x / CELL) * CELL;
    let ty = Math.round(p.y / CELL) * CELL;
    if (!this.openCell(ctx, tx, ty)) {
      // Hero is mid-lane or hidden: fall back to the nearest open cell to him.
      let bestD = Infinity;
      for (let r = 1; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const x = c * CELL;
          const y = r * CELL;
          if (!this.openCell(ctx, x, y)) continue;
          const d = Math.hypot(x - p.x, y - p.y);
          if (d < bestD) {
            bestD = d;
            tx = x;
            ty = y;
          }
        }
      }
    }
    this.gtx = tx;
    this.gty = ty;
  }

  private openCell(ctx: GameCtx, x: number, y: number): boolean {
    return ctx.dirt.passable(x, y) && !ctx.rockBlocks(x, y);
  }

  /** Leave ghost mode at an integer, tunnel-legal position and resume tunnel AI. */
  private materialize(ctx: GameCtx, x: number, y: number, dir: Dir | null): void {
    this.x = x;
    this.y = y;
    this.inDirt = false;
    this.state = this.fleeing ? 'flee' : 'roam';
    this.acc = 0;
    this.resetGhostTimer(ctx.round);
    if (dir !== null) this.dir = dir;
    else if (x % CELL === 0 && y % CELL === 0) this.chooseDir(ctx);
    if (!this.canMove(ctx, this.dir) && this.canMove(ctx, opposite(this.dir))) this.dir = opposite(this.dir);
  }

  /**
   * Once the eyes have been in dirt, rematerialize the moment they reach a
   * tunnel: snap to a nearby cell, or onto the lane of a straight tunnel.
   */
  private tryMaterialize(ctx: GameCtx): boolean {
    // Once the eyes themselves are inside a tunnel, snap from anywhere in the cell.
    const SNAP = ctx.dirt.pointOpen(this.x + 8, this.y + 8) ? 8 : 4;
    const p = ctx.player;
    const cx = Math.round(this.x / CELL) * CELL;
    const cy = Math.round(this.y / CELL) * CELL;
    const offX = Math.abs(this.x - cx);
    const offY = Math.abs(this.y - cy);
    if (offX <= SNAP && offY <= SNAP && this.landable(ctx, cx, cy)) {
      this.materialize(ctx, cx, cy, null);
      return true;
    }
    const rx = Math.round(this.x);
    const ry = Math.round(this.y);
    // Horizontal tunnel lane: snap y onto the row, keep x.
    if (offY <= SNAP && this.landable(ctx, rx, cy)) {
      this.materialize(ctx, rx, cy, p.x >= rx ? RIGHT : LEFT);
      return true;
    }
    // Vertical tunnel lane: snap x onto the column, keep y.
    if (offX <= SNAP && this.landable(ctx, cx, ry)) {
      this.materialize(ctx, cx, ry, p.y >= ry ? DOWN : UP);
      return true;
    }
    return false;
  }

  private ghostMove(ctx: GameCtx): void {
    this.ghostTravel++;
    if (this.ghostTravel % 20 === 0) this.retarget(ctx);
    const s = this.speed(ctx) * 0.65;
    const dx = this.gtx - this.x;
    const dy = this.gty - this.y;
    const d = Math.hypot(dx, dy);
    if (dx !== 0) this.facingRight = dx > 0;
    if (d <= s) {
      this.x = this.gtx;
      this.y = this.gty;
    } else {
      this.x += (dx / d) * s;
      this.y += (dy / d) * s;
    }
    this.inDirt = !ctx.dirt.passable(Math.round(this.x), Math.round(this.y));
    // Crossing even a thin dirt wall counts: the eyes' center has been in dirt.
    if (this.inDirt && !this.seenDirt && !ctx.dirt.pointOpen(this.x + 8, this.y + 8)) this.seenDirt = true;
    if (this.tryMaterialize(ctx)) return;
    if (d <= s) {
      if (this.openCell(ctx, this.x, this.y)) this.materialize(ctx, this.x, this.y, null);
      else this.retarget(ctx);
    }
  }

  /** Last enemy standing: head up to the surface, then run off the left edge. */
  private flee(ctx: GameCtx): void {
    const s = this.speed(ctx);
    if (this.y > CELL) {
      const tx = Math.round(this.x / CELL) * CELL;
      if (Math.abs(tx - this.x) > 0.01) {
        const step = Math.sign(tx - this.x) * Math.min(s, Math.abs(tx - this.x));
        this.x += step;
        this.facingRight = step > 0;
      } else {
        this.x = tx;
        this.y = Math.max(CELL, this.y - s);
      }
    } else {
      this.y = CELL;
      this.x -= s;
      this.facingRight = false;
      if (this.x <= -CELL) this.state = 'escaped';
    }
    const bx = Math.max(0, this.x);
    this.phasing = !ctx.dirt.passable(Math.round(bx), Math.round(this.y)) && this.y > CELL;
  }
}

import { CELL, COLS, DX, DY, ROWS, isHoriz, opposite, type Dir, LEFT, RIGHT, UP, DOWN } from '../core/constants';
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
const DEFLATE_FREEZE = 36;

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
  readonly spawnX: number;
  readonly spawnY: number;
  readonly spawnDir: Dir;

  /** Set by the game's ghost scheduler: go ghost at the next cell boundary. */
  wantGhost = false;
  protected acc = 0;
  protected ghostTravel = 0;
  /** Ticks left of the stunned pause after deflating. */
  private freezeT = 0;
  private gtx = 0;
  private gty = 0;
  /** Tunnel cells connected to the hero's cell, refreshed on retarget. */
  private heroNet = new Set<number>();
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

  resetToSpawn(): void {
    this.teleport(this.spawnX, this.spawnY);
    this.state = this.fleeing ? 'flee' : 'roam';
    this.dir = this.spawnDir;
    this.stage = 0;
    this.isHooked = false;
    this.crushedBy = null;
    this.wantGhost = false;
    this.freezeT = 0;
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
      case 'flee':
        return true;
      case 'inflated':
        return this.stage < 4;
      case 'ghost':
        // Drawn as a full body whenever it isn't inside dirt, so it must be hittable then.
        return !this.inDirt;
      default:
        return false;
    }
  }
  /** Touching it kills the hero. */
  get dangerous(): boolean {
    return this.state === 'roam' || this.state === 'charge' || this.state === 'fire' || this.state === 'flee';
  }
  /** Eyes-only rendering: only while actually inside dirt. */
  get ghostVisual(): boolean {
    return this.state === 'ghost' && this.inDirt;
  }

  /**
   * Arcade-style speed creep: faster in later rounds, the longer a round runs,
   * and as the pack thins out (the last one standing is quickest).
   */
  speed(ctx: GameCtx): number {
    let s = Math.min(0.36 + ctx.round * 0.03, 0.66);
    s *= 1 + Math.min(ctx.roundT / (60 * 60), 1) * 0.2;
    const total = ctx.enemies.length;
    if (total > 1) s *= 1 + 0.22 * (1 - (ctx.activeEnemyCount() - 1) / (total - 1));
    if (this.fleeing) s *= 1.15;
    return s;
  }

  /** Is the tunnel this enemy is in connected to the hero? (The ghost scheduler skips those.) */
  canReachHero(ctx: GameCtx): boolean {
    return this.tunnelReachesHero(ctx);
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
      this.resume = this.state === 'ghost' ? 'ghost' : this.fleeing ? 'flee' : 'roam';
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

  startFlee(ctx: GameCtx): void {
    if (this.fleeing) return;
    this.fleeing = true;
    if (this.state === 'roam' || this.state === 'charge' || this.state === 'fire') {
      this.onInterrupted();
      this.state = 'flee';
    } else if (this.state === 'ghost') {
      // Stay a ghost, but now head for the surface instead of the hero.
      this.retarget(ctx);
    } else if (this.state === 'inflated' && this.resume !== 'ghost') this.resume = 'flee';
  }

  update(ctx: GameCtx): void {
    this.savePrev();
    this.animT++;
    // Stunned for a moment after fully deflating, like the arcade.
    if (this.freezeT > 0 && (this.state === 'roam' || this.state === 'ghost' || this.state === 'flee')) {
      this.freezeT--;
      return;
    }
    switch (this.state) {
      case 'roam':
        if (this.wantGhost && this.x % CELL === 0 && this.y % CELL === 0) {
          this.wantGhost = false;
          // The tunnels may have joined up with the hero's since the order was given.
          if (!this.tunnelReachesHero(ctx)) {
            this.becomeGhost(ctx);
            break;
          }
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
            this.freezeT = DEFLATE_FREEZE;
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

  /**
   * Arcade junction rule: never turn back unless it's a dead end, and of the
   * remaining exits take the one that ends up closest to the hero. In a sealed
   * pocket this makes enemies pace back and forth until they're sent ghosting.
   */
  private chooseDir(ctx: GameCtx): void {
    const opts: Dir[] = [];
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) if (this.canMove(ctx, d)) opts.push(d);
    if (!opts.length) return;
    const fwd = opts.filter((d) => d !== opposite(this.dir));
    const pool = fwd.length ? fwd : opts;
    const p = ctx.player;
    if (p.state === 'alive') {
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

  private tunnelReachesHero(ctx: GameCtx): boolean {
    if (ctx.player.state !== 'alive') return false;
    const [hx, hy] = this.heroCell(ctx);
    const net = this.explore(ctx, Math.round(this.x / CELL), Math.round(this.y / CELL), () => 0).seen;
    return net.has((hy / CELL) * COLS + hx / CELL);
  }

  private becomeGhost(ctx: GameCtx): void {
    this.state = 'ghost';
    this.ghostTravel = 0;
    this.seenDirt = false;
    this.inDirt = false;
    this.origin = this.explore(ctx, Math.round(this.x / CELL), Math.round(this.y / CELL), () => 0).seen;
    this.retarget(ctx);
  }

  /**
   * Breadth-first walk of the tunnel network from cell (c0,r0). Two cells only
   * connect if the dirt strip between them has been dug through. Returns the
   * visited cells, the lowest `score` reachable, and the first step toward it
   * (null when no reachable cell beats the start).
   */
  private explore(
    ctx: GameCtx,
    c0: number,
    r0: number,
    score: (c: number, r: number) => number,
  ): { seen: Set<number>; best: number; dir: Dir | null } {
    const first = new Map<number, Dir | null>();
    const k0 = r0 * COLS + c0;
    first.set(k0, null);
    const queue = [k0];
    let best = score(c0, r0);
    let dir: Dir | null = null;
    for (let qi = 0; qi < queue.length; qi++) {
      const k = queue[qi];
      const c = k % COLS;
      const r = (k - c) / COLS;
      const s = score(c, r);
      if (s < best) {
        best = s;
        dir = first.get(k) ?? null;
      }
      for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
        const nc = c + DX[d];
        const nr = r + DY[d];
        const nk = nr * COLS + nc;
        if (nc < 0 || nc >= COLS || nr < 1 || nr >= ROWS || first.has(nk)) continue;
        if (!this.openCell(ctx, nc * CELL, nr * CELL)) continue;
        if (!this.openCell(ctx, c * CELL + DX[d] * (CELL / 2), r * CELL + DY[d] * (CELL / 2))) continue;
        first.set(nk, first.get(k) ?? d);
        queue.push(nk);
      }
    }
    return { seen: new Set(first.keys()), best, dir };
  }

  /** A cell the ghost may rematerialize into. */
  private landable(ctx: GameCtx, x: number, y: number): boolean {
    if (!this.openCell(ctx, x, y)) return false;
    const c = Math.round(x / CELL);
    const r = Math.round(y / CELL);
    if (!this.seenDirt && this.origin.has(r * COLS + c)) return false;
    return this.leadsOn(ctx, c, r);
  }

  /**
   * Only drop out of ghost mode into a tunnel that actually goes where the
   * ghost wants: up toward the surface when fleeing, otherwise toward the hero.
   */
  private leadsOn(ctx: GameCtx, c: number, r: number): boolean {
    if (this.fleeing) return r <= 1 || this.explore(ctx, c, r, (_, rr) => rr).best < r;
    // Arcade rule: solidify only in a tunnel that's connected to the hero.
    return this.heroNet.has(r * COLS + c);
  }

  /**
   * Fleeing: straight up. Chasing: the hero's tunnel network, entering it at
   * whichever cell is quickest to reach and still heads toward him, so the
   * ghost drops back into a fightable tunnel instead of drifting through dirt.
   */
  private retarget(ctx: GameCtx): void {
    if (this.fleeing) {
      this.gtx = Math.round(this.x / CELL) * CELL;
      this.gty = CELL;
      return;
    }
    const [hx, hy] = this.heroCell(ctx);
    this.heroNet = this.explore(ctx, hx / CELL, hy / CELL, () => 0).seen;
    let tx = hx;
    let ty = hy;
    let bestScore = Math.hypot(hx - this.x, hy - this.y);
    for (const k of this.heroNet) {
      if (this.origin.has(k)) continue;
      const x = (k % COLS) * CELL;
      const y = Math.floor(k / COLS) * CELL;
      const score = Math.hypot(x - this.x, y - this.y) + 0.5 * Math.hypot(x - hx, y - hy);
      if (score < bestScore) {
        bestScore = score;
        tx = x;
        ty = y;
      }
    }
    this.gtx = tx;
    this.gty = ty;
  }

  /** The hero's cell, or the nearest open cell to him if he's mid-lane. */
  private heroCell(ctx: GameCtx): [number, number] {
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
    return [tx, ty];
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
      this.materialize(ctx, cx, ry, p.y >= ry && !this.fleeing ? DOWN : UP);
      return true;
    }
    return false;
  }

  private ghostMove(ctx: GameCtx): void {
    this.ghostTravel++;
    if (this.ghostTravel % 20 === 0) this.retarget(ctx);
    const s = this.speed(ctx) * (this.fleeing ? 0.85 : 0.8);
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

  /**
   * Last enemy standing: follow tunnels up toward the surface, ghost straight
   * up through dirt where the tunnels stop leading up, then run off the left edge.
   */
  private flee(ctx: GameCtx): void {
    const s = this.speed(ctx);
    if (this.y <= CELL) {
      this.y = CELL;
      this.x -= s;
      this.facingRight = false;
      if (this.x <= -CELL) this.state = 'escaped';
      return;
    }
    this.acc += s;
    while (this.acc >= 1) {
      this.acc -= 1;
      if (this.x % CELL === 0 && this.y % CELL === 0) {
        const c = this.x / CELL;
        const r = this.y / CELL;
        const { dir } = this.explore(ctx, c, r, (cc, rr) => rr * COLS + Math.abs(cc - c));
        if (dir === null) {
          this.becomeGhost(ctx);
          return;
        }
        this.dir = dir;
      }
      if (!this.canMove(ctx, this.dir)) {
        this.dir = opposite(this.dir);
        if (!this.canMove(ctx, this.dir)) {
          this.becomeGhost(ctx);
          return;
        }
      }
      this.stepDir(this.dir);
      if (this.y <= CELL) return;
    }
  }
}

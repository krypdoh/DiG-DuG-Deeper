import {
  CELL,
  COLS,
  DX,
  DY,
  FIELD_H,
  FIELD_W,
  FYGAR_SPEED,
  GHOST_SPEED_MUL,
  POOKA_SPEED,
  ROUND_DOUBLE_SPEED,
  ROWS,
  SURFACE_ROW,
  SURFACE_SPEED_MUL,
  VERT_SPEED_MUL,
  isHoriz,
  opposite,
  type Dir,
  LEFT,
  RIGHT,
} from '../core/constants';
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
 * Shared enemy brain: arcade tunnel chase, ghost mode through dirt,
 * inflation stages 1-4 that slowly deflate, and the last-enemy escape.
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

  /** Ready to ghost at the next cell boundary. */
  wantGhost = false;
  protected acc = 0;
  protected ghostTravel = 0;
  /** Ticks left of the stunned pause after deflating. */
  private freezeT = 0;
  private gtx = 0;
  private gty = 0;
  /** Persistent 45-degree heading so a ghost never slides along a tunnel axis. */
  private ghostSx = 1;
  private ghostSy = 1;
  /** Ticks left before the ghost may choose a new heading. */
  private ghostHold = 0;
  /** Committed tunnel cell the ghost is trying to enter, or -1 while still crossing dirt. */
  private ghostLandX = -1;
  private ghostLandY = -1;
  private ghostAnchorX = 0;
  private ghostAnchorY = 0;
  /** Ghost box currently overlaps dirt. */
  private inDirt = false;
  /** Ghost's center has been inside dirt at least once. */
  private seenDirt = false;
  private deflateT = 0;
  private popT = 0;
  private isHooked = false;
  private fleeing = false;
  private resume: EnemyState = 'roam';
  /** Rises at dead ends, corners, sealed caves, and while the hero is idle. */
  private ghostMeter = 0;
  /** Ghost quarry: stay eyes-only and never rematerialize. */
  stayGhost = false;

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
    this.ghostMeter = 0;
    this.seenDirt = false;
    this.inDirt = false;
    this.ghostHold = 0;
    this.ghostLandX = -1;
    this.ghostLandY = -1;
    this.stayGhost = false;
  }

  /** Drop straight into ghost mode (bonus quarry). Pump cannot hook these. */
  forceGhost(ctx: GameCtx): void {
    this.stayGhost = true;
    this.becomeGhost(ctx);
    this.seenDirt = true;
    this.inDirt = true;
  }

  get active(): boolean {
    return this.state !== 'dead' && this.state !== 'escaped';
  }
  /** Can a harpoon hook it right now? Ghosts cannot be pumped. */
  get hookable(): boolean {
    switch (this.state) {
      case 'roam':
      case 'charge':
      case 'fire':
      case 'flee':
        return true;
      case 'inflated':
        return this.stage < 4;
      default:
        return false;
    }
  }
  /** Touching it kills the hero. Ghosts are lethal too. */
  get dangerous(): boolean {
    return (
      this.state === 'roam' ||
      this.state === 'charge' ||
      this.state === 'fire' ||
      this.state === 'flee' ||
      this.state === 'ghost'
    );
  }
  get isFleeing(): boolean {
    return this.fleeing;
  }
  /** Eyes-only rendering: only while actually inside dirt. */
  get ghostVisual(): boolean {
    return this.state === 'ghost' && this.inDirt;
  }

  /**
   * Early Pookas sit below the hero's walk speed so a tunnel chase is tense
   * without being a sprint. Fygars lag. Vertical tunnels are faster, the
   * surface is slower, and later rounds (especially 36+) speed everyone up.
   */
  speed(ctx: GameCtx): number {
    let s = this.kind === 'fygar' ? FYGAR_SPEED : POOKA_SPEED;
    s *= 1 + Math.min(Math.max(0, ctx.round - 1), 24) * 0.018;
    s *= 1 + Math.min(ctx.roundT / (60 * 60), 1) * 0.12;
    if (ctx.round >= ROUND_DOUBLE_SPEED) s *= 2;
    if (this.state !== 'ghost' && !isHoriz(this.dir)) s *= VERT_SPEED_MUL;
    if (this.y <= SURFACE_ROW * CELL + 2) s *= SURFACE_SPEED_MUL;
    if (this.fleeing) s *= 1.08;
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
        this.tickGhostMeter(ctx);
        if (this.wantGhost && this.x % CELL === 0 && this.y % CELL === 0) {
          this.wantGhost = false;
          if (this.canGhostNow(ctx)) {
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
   * Arcade junction rule: decide only at cell centers, never reverse unless
   * blocked, keep going in a corridor, and at a junction take the open exit
   * that most reduces tunnel distance to the hero.
   */
  private chooseDir(ctx: GameCtx): void {
    const opts: Dir[] = [];
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) if (this.canMove(ctx, d)) opts.push(d);
    if (!opts.length) return;
    let fwd = opts.filter((d) => d !== opposite(this.dir));
    if (ctx.round >= ROUND_DOUBLE_SPEED) {
      const safe = fwd.filter((d) => !this.rockThreat(ctx, d));
      if (safe.length) fwd = safe;
    }
    if (!fwd.length) {
      this.dir = opts.includes(opposite(this.dir)) ? opposite(this.dir) : opts[0];
      this.ghostMeter += 48;
      return;
    }
    if (fwd.length === 1) {
      this.takeDir(fwd[0]);
      return;
    }
    const p = ctx.player;
    if (p.state !== 'alive' || !this.tunnelReachesHero(ctx)) {
      this.takeDir(fwd.includes(this.dir) ? this.dir : fwd[Math.floor(Math.random() * fwd.length)]);
      return;
    }
    const dist = this.heroDistances(ctx);
    const c = Math.round(this.x / CELL);
    const r = Math.round(this.y / CELL);
    let best = fwd[0];
    let bestD = Infinity;
    for (const d of fwd) {
      const k = (r + DY[d]) * COLS + (c + DX[d]);
      const dd = dist.get(k) ?? 999;
      if (dd < bestD) {
        bestD = dd;
        best = d;
      }
    }
    this.takeDir(best);
  }

  private takeDir(d: Dir): void {
    if (d !== this.dir && isHoriz(d) !== isHoriz(this.dir)) this.ghostMeter += 20;
    this.dir = d;
  }

  /** After round 36, skip a cell under a wobbling or falling rock when another exit exists. */
  private rockThreat(ctx: GameCtx, d: Dir): boolean {
    const nx = this.x + DX[d] * CELL;
    const ny = this.y + DY[d] * CELL;
    return ctx.rocks.some(
      (rock) =>
        (rock.state === 'wobble' || rock.state === 'fall') &&
        Math.abs(rock.x - nx) < 14 &&
        ny >= rock.y &&
        ny < rock.y + CELL * 8,
    );
  }

  /** Tunnel-step distances from the hero's cell through open dirt. */
  private heroDistances(ctx: GameCtx): Map<number, number> {
    const [hx, hy] = this.heroCell(ctx);
    const c0 = hx / CELL;
    const r0 = hy / CELL;
    const dist = new Map<number, number>();
    const k0 = r0 * COLS + c0;
    dist.set(k0, 0);
    const queue = [k0];
    for (let qi = 0; qi < queue.length; qi++) {
      const k = queue[qi];
      const c = k % COLS;
      const r = (k - c) / COLS;
      const d0 = dist.get(k) ?? 0;
      for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) {
        const nc = c + DX[d];
        const nr = r + DY[d];
        const nk = nr * COLS + nc;
        if (nc < 0 || nc >= COLS || nr < 1 || nr >= ROWS || dist.has(nk)) continue;
        if (!this.openCell(ctx, nc * CELL, nr * CELL)) continue;
        if (!this.openCell(ctx, c * CELL + DX[d] * (CELL / 2), r * CELL + DY[d] * (CELL / 2))) continue;
        dist.set(nk, d0 + 1);
        queue.push(nk);
      }
    }
    return dist;
  }

  /** Frustration rises in sealed caves, while the hero is idle, and over time. */
  private tickGhostMeter(ctx: GameCtx): void {
    const idle = ctx.player.state === 'alive' && !ctx.player.walking;
    const sealed = !this.tunnelReachesHero(ctx);
    this.ghostMeter += sealed ? (idle ? 3 : 2) : idle ? 1.2 : 0.35;
    const need = Math.max(240, 720 - ctx.round * 12 - Math.floor(ctx.roundT / 8));
    if (this.ghostMeter >= need) {
      this.wantGhost = true;
      this.ghostMeter = Math.floor(need * 0.35);
    }
  }

  /** Light pack cap so the whole cave does not ghost at once on early rounds. */
  private canGhostNow(ctx: GameCtx): boolean {
    const busy = ctx.enemies.filter((e) => e.state === 'ghost' || e.wantGhost).length;
    const maxAtOnce = ctx.roundT > 60 * 40 || ctx.round >= 8 ? 2 : 1;
    return busy < maxAtOnce;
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
    this.ghostLandX = -1;
    this.ghostLandY = -1;
    this.commitGhostHeading(ctx);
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

  /** A cell the ghost may rematerialize into: a fully open tunnel. */
  private landable(ctx: GameCtx, x: number, y: number): boolean {
    return this.openCell(ctx, x, y);
  }

  /**
   * Fleeing: straight up, then left off the surface. Chasing: diagonally
   * through dirt toward the hero.
   */
  private retarget(ctx: GameCtx): void {
    if (this.fleeing) {
      if (this.y <= CELL + 1) {
        this.gtx = -CELL;
        this.gty = CELL;
      } else {
        this.gtx = this.x;
        this.gty = CELL;
      }
      return;
    }
    this.commitGhostHeading(ctx);
  }

  /**
   * Pick a target and lock a 45-degree heading toward it. The heading stays
   * put until the ghost arrives, hits a wall, or the target is clearly behind.
   */
  private commitGhostHeading(ctx: GameCtx): void {
    const p = ctx.player;
    let tx = p.x;
    let ty = p.y;
    if (Math.hypot(p.x - this.x, p.y - this.y) < CELL * 3) {
      if (
        this.ghostLandX < 0 ||
        !this.openCell(ctx, this.ghostLandX, this.ghostLandY) ||
        Math.hypot(this.ghostLandX - p.x, this.ghostLandY - p.y) < CELL * 0.75
      ) {
        const land = this.nearbyLanding(ctx);
        this.ghostLandX = land[0];
        this.ghostLandY = land[1];
      }
      tx = this.ghostLandX;
      ty = this.ghostLandY;
    } else {
      this.ghostLandX = -1;
      this.ghostLandY = -1;
      if (Math.abs(p.y - this.y) < CELL) ty = p.y + (this.y <= p.y ? -CELL : CELL);
      if (Math.abs(p.x - this.x) < CELL) tx = p.x + (this.x <= p.x ? -CELL : CELL);
    }
    this.gtx = tx;
    this.gty = ty;
    const adx = tx - this.x;
    const ady = ty - this.y;
    this.ghostSx = Math.abs(adx) >= 1 ? (adx > 0 ? 1 : -1) : this.x > FIELD_W / 2 ? -1 : 1;
    this.ghostSy = Math.abs(ady) >= 1 ? (ady > 0 ? 1 : -1) : this.y > FIELD_H / 2 ? -1 : 1;
    this.ghostHold = 54;
    this.ghostAnchorX = this.x;
    this.ghostAnchorY = this.y;
  }

  /** Reconsider only after the hold, and only if the locked target is behind us. */
  private maybeRetargetGhost(ctx: GameCtx): void {
    if (this.ghostHold > 0) {
      this.ghostHold--;
      return;
    }
    const stuck = Math.hypot(this.x - this.ghostAnchorX, this.y - this.ghostAnchorY) < 4;
    const behindX = (this.gtx - this.x) * this.ghostSx < -6;
    const behindY = (this.gty - this.y) * this.ghostSy < -6;
    const landingGone =
      this.ghostLandX >= 0 &&
      (!this.openCell(ctx, this.ghostLandX, this.ghostLandY) ||
        Math.hypot(this.ghostLandX - ctx.player.x, this.ghostLandY - ctx.player.y) < CELL * 0.75);
    if (stuck || behindX || behindY || landingGone) this.commitGhostHeading(ctx);
    else {
      this.ghostHold = 24;
      this.ghostAnchorX = this.x;
      this.ghostAnchorY = this.y;
    }
  }

  /** Nearest open tunnel cell that is not sitting on the hero. */
  private nearbyLanding(ctx: GameCtx): [number, number] {
    const p = ctx.player;
    let best: [number, number] = [Math.round(this.x / CELL) * CELL, Math.round(this.y / CELL) * CELL];
    let bestD = Infinity;
    for (let r = 1; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * CELL;
        const y = r * CELL;
        if (!this.openCell(ctx, x, y)) continue;
        if (Math.hypot(x - p.x, y - p.y) < CELL * 0.75) continue;
        const d = Math.hypot(x - this.x, y - this.y) + 0.35 * Math.hypot(x - p.x, y - p.y);
        if (d < bestD) {
          bestD = d;
          best = [x, y];
        }
      }
    }
    return best;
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
   * Rematerialize only after the ghost has fully entered a tunnel: the body
   * box must be passable, then snap onto the lane.
   */
  private tryMaterialize(ctx: GameCtx): boolean {
    if (this.stayGhost) return false;
    const rx = Math.round(this.x);
    const ry = Math.round(this.y);
    if (!ctx.dirt.passable(rx, ry) || ctx.rockBlocks(rx, ry)) return false;
    // Stay eyes-only until the ghost has actually crossed dirt.
    if (!this.seenDirt) return false;
    const cx = Math.round(this.x / CELL) * CELL;
    const cy = Math.round(this.y / CELL) * CELL;
    // Only solidify once the body is well inside the tunnel, not while skimming a lane.
    if (this.landable(ctx, cx, cy) && Math.abs(this.x - cx) <= 5 && Math.abs(this.y - cy) <= 5) {
      this.materialize(ctx, cx, cy, null);
      return true;
    }
    return false;
  }

  private ghostMove(ctx: GameCtx): void {
    this.ghostTravel++;
    const s = this.speed(ctx) * GHOST_SPEED_MUL;
    if (this.fleeing) {
      if (this.ghostTravel % 20 === 0) this.retarget(ctx);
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
    } else {
      this.maybeRetargetGhost(ctx);
      const step = s / Math.SQRT2;
      this.x += this.ghostSx * step;
      this.y += this.ghostSy * step;
      this.facingRight = this.ghostSx > 0;
      if (this.x < 0) {
        this.x = 0;
        this.ghostSx = 1;
        this.ghostHold = 0;
      } else if (this.x > FIELD_W - CELL) {
        this.x = FIELD_W - CELL;
        this.ghostSx = -1;
        this.ghostHold = 0;
      }
      if (this.y < CELL) {
        this.y = CELL;
        this.ghostSy = 1;
        this.ghostHold = 0;
      } else if (this.y > FIELD_H - CELL) {
        this.y = FIELD_H - CELL;
        this.ghostSy = -1;
        this.ghostHold = 0;
      }
    }
    this.inDirt = !ctx.dirt.passable(Math.round(this.x), Math.round(this.y));
    // Crossing even a thin dirt wall counts: the eyes' center has been in dirt.
    if (this.inDirt && !this.seenDirt && !ctx.dirt.pointOpen(this.x + 8, this.y + 8)) this.seenDirt = true;
    if (this.tryMaterialize(ctx)) return;
    if (this.fleeing && this.y <= CELL && ctx.dirt.passable(Math.round(this.x), CELL)) {
      this.materialize(ctx, Math.round(this.x / CELL) * CELL, CELL, LEFT);
      return;
    }
    if (this.fleeing) {
      const dx = this.gtx - this.x;
      const dy = this.gty - this.y;
      if (Math.hypot(dx, dy) <= s) this.retarget(ctx);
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

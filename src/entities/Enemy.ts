import {
  CELL,
  COLS,
  DX,
  DY,
  ENEMY_ROUND_SPEED_STEP,
  ENEMY_SPEED_CAP_ROUND,
  ENEMY_TIME_RAMP,
  FIELD_H,
  FIELD_W,
  FLEE_EXIT_DEG,
  FYGAR_SPEED,
  GHOST_SPEED_MUL,
  POOKA_SPEED,
  ROWS,
  SURFACE_ROW,
  SURFACE_SPEED_MUL,
  VERT_SPEED_MUL,
  isHoriz,
  opposite,
  type Dir,
  LEFT,
  RIGHT,
  UP,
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
/** Higher-round pit ghosts: trapped monsters follow Dig Dug, including back under a rock. */
const PIT_GHOST_ROUND = 10;
const FLEE_ANGLE = (FLEE_EXIT_DEG * Math.PI) / 180;

/**
 * Shared enemy brain: cave patrol, tunnel chase, aimed ghost travel through dirt,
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
  /** Ghost's center has been inside dirt at least once. */
  private seenDirt = false;
  /** Tunnel cells of the cave this ghost left, so it does not hunt back home. */
  private originNet = new Set<number>();
  /** True when the cave just left does not walk to Dig Dug. */
  private originIsolated = true;
  private originC = 0;
  private originR = 0;
  private deflateT = 0;
  private popT = 0;
  private isHooked = false;
  private fleeing = false;
  private resume: EnemyState = 'roam';
  /** Ticks of cave pacing left before chase or a ghost wait may begin. */
  private patrolT = 0;
  /** Wait ticks while disconnected, before the next ghost. */
  private ghostWaitT = 0;
  /** Ghost quarry: stay eyes-only and never rematerialize. */
  stayGhost = false;
  /** Set each ghost tick: body is in or about to enter a tunnel, so the pump can hook it. */
  private ghostPumpable = false;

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
    this.seenDirt = false;
    this.originNet.clear();
    this.originIsolated = true;
    this.stayGhost = false;
    this.patrolT = 0;
    this.ghostWaitT = 0;
    this.ghostPumpable = false;
  }

  /** Opening cave patrol. Round 1 stays full-bodied through the first dig. */
  beginRound(round: number): void {
    this.patrolT = round <= 1 ? 720 : Math.max(240, 420 - round * 8);
    this.ghostWaitT = 0;
    this.wantGhost = false;
  }

  /** Drop straight into ghost mode (bonus quarry). Pump cannot hook these. */
  forceGhost(ctx: GameCtx): void {
    this.stayGhost = true;
    this.becomeGhost(ctx);
    this.seenDirt = true;
    this.ghostPumpable = false;
  }

  get active(): boolean {
    return this.state !== 'dead' && this.state !== 'escaped';
  }
  /**
   * Full bodies can be pumped. A hunting ghost can be shot when it is partly in
   * a tunnel or about to enter one; quarry ghosts stay unhookable.
   */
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
        return !this.stayGhost && this.ghostPumpable;
      default:
        return false;
    }
  }
  /** Touching a full body kills the hero. Eyes-only ghosts pass through harmlessly. */
  get dangerous(): boolean {
    return this.state === 'roam' || this.state === 'charge' || this.state === 'fire' || this.state === 'flee';
  }
  get isFleeing(): boolean {
    return this.fleeing;
  }
  /** Eyes-only while ghosting, including the first steps into a tunnel. */
  get ghostVisual(): boolean {
    return this.state === 'ghost';
  }

  /**
   * Early Pookas sit below the hero's walk speed so a tunnel chase is tense
   * without being a sprint, but they outpace him while he digs. Fygars lag.
   * Vertical tunnels are faster and the surface is slower. Round creep stops
   * at ENEMY_SPEED_CAP_ROUND so late rounds stay hard without turning frantic.
   */
  speed(ctx: GameCtx): number {
    let s = this.kind === 'fygar' ? FYGAR_SPEED : POOKA_SPEED;
    const rounds = Math.min(Math.max(0, ctx.round - 1), ENEMY_SPEED_CAP_ROUND - 1);
    s *= 1 + rounds * ENEMY_ROUND_SPEED_STEP;
    s *= 1 + Math.min(ctx.roundT / (60 * 60), 1) * ENEMY_TIME_RAMP;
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
      // A pumped ghost appears at once and inflates as a full body.
      if (this.state === 'ghost') {
        this.wantGhost = false;
        this.ghostPumpable = false;
      }
      this.resume = this.fleeing ? 'flee' : 'roam';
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
    this.wantGhost = false;
    this.patrolT = 0;
    // Reverse promptly; do not wait for the next cell center.
    this.dir = opposite(this.dir);
    if (isHoriz(this.dir)) this.facingRight = this.dir === RIGHT;
    if (this.state === 'roam' || this.state === 'charge' || this.state === 'fire') {
      this.onInterrupted();
      this.state = 'flee';
    } else if (this.state === 'ghost') {
      this.retargetFlee(ctx);
    } else if (this.state === 'inflated' && this.resume !== 'ghost') this.resume = 'flee';
  }

  /** Back to hunting after a drained flood (the lone-enemy escape re-arms itself). */
  stopFlee(): void {
    if (!this.fleeing) return;
    this.fleeing = false;
    if (this.state === 'flee') this.state = 'roam';
    if (this.resume === 'flee') this.resume = 'roam';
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
            if (this.state === 'roam' && !this.tunnelReachesHero(ctx)) this.beginCavePatrol(ctx);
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
   * that most reduces tunnel distance to the hero. Disconnected or still
   * patrolling, pace the cave instead of wandering at random.
   */
  private chooseDir(ctx: GameCtx): void {
    const opts: Dir[] = [];
    for (let d = 0 as Dir; d < 4; d = (d + 1) as Dir) if (this.canMove(ctx, d)) opts.push(d);
    if (!opts.length) return;
    let fwd = opts.filter((d) => d !== opposite(this.dir));
    const safe = fwd.filter((d) => !this.rockThreat(ctx, d));
    if (safe.length) fwd = safe;
    if (!fwd.length) {
      this.dir = opts.includes(opposite(this.dir)) ? opposite(this.dir) : opts[0];
      return;
    }
    if (fwd.length === 1) {
      this.takeDir(fwd[0]);
      return;
    }
    const chasing = ctx.player.state === 'alive' && this.patrolT <= 0 && this.tunnelReachesHero(ctx);
    if (!chasing) {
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
    this.dir = d;
  }

  /** Skip a cell under a wobbling or falling rock when another exit exists. */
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

  /**
   * Ghosting is frustration: patrol first, chase if a walking path exists, and
   * only after a disconnected wait turn to eyes. Higher-round pit traps may ghost
   * even when a tunnel still connects, so they can follow Dig Dug back under a rock.
   */
  private tickGhostMeter(ctx: GameCtx): void {
    if (this.patrolT > 0) {
      this.patrolT--;
      this.wantGhost = false;
      return;
    }
    const pitFollow = ctx.round >= PIT_GHOST_ROUND && this.trappedInPit(ctx);
    if (this.tunnelReachesHero(ctx) && !pitFollow) {
      this.ghostWaitT = 0;
      this.wantGhost = false;
      return;
    }
    this.ghostWaitT++;
    if (this.ghostWaitT >= this.ghostWaitNeed(ctx)) this.wantGhost = true;
  }

  private ghostWaitNeed(ctx: GameCtx): number {
    if (ctx.round <= 1) return 420;
    return Math.max(150, 360 - ctx.round * 6);
  }

  private beginCavePatrol(ctx: GameCtx): void {
    this.patrolT = ctx.round <= 1 ? 180 : 140;
    this.ghostWaitT = 0;
    this.wantGhost = false;
  }

  /** Light pack cap so the whole cave does not ghost at once on early rounds. */
  private canGhostNow(ctx: GameCtx): boolean {
    const busy = ctx.enemies.filter((e) => e.state === 'ghost').length;
    const maxAtOnce = ctx.roundT > 60 * 40 || ctx.round >= 8 ? 2 : 1;
    return busy < maxAtOnce;
  }

  private tunnelReachesHero(ctx: GameCtx): boolean {
    if (ctx.player.state !== 'alive') return false;
    const [hx, hy] = this.heroCell(ctx);
    const net = this.explore(ctx, Math.round(this.x / CELL), Math.round(this.y / CELL), () => 0).seen;
    return net.has((hy / CELL) * COLS + hx / CELL);
  }

  /** Open shaft under a rock, the classic pit trap. */
  private trappedInPit(ctx: GameCtx): boolean {
    return ctx.rocks.some((rock) => {
      if (rock.state === 'gone') return false;
      if (Math.abs(rock.x - this.x) >= 14) return false;
      if (this.y <= rock.y + 4) return false;
      const midX = this.x + CELL / 2;
      for (let y = rock.y + CELL; y < this.y; y += 4) {
        if (!ctx.dirt.pointOpen(midX, y)) return false;
      }
      return true;
    });
  }

  private becomeGhost(ctx: GameCtx): void {
    this.state = 'ghost';
    this.ghostTravel = 0;
    this.seenDirt = false;
    this.wantGhost = false;
    this.ghostWaitT = 0;
    this.originC = Math.round(this.x / CELL);
    this.originR = Math.round(this.y / CELL);
    this.originNet = this.explore(ctx, this.originC, this.originR, () => 0).seen;
    this.originIsolated = !this.tunnelReachesHero(ctx);
    if (this.fleeing) this.retargetFlee(ctx);
    else this.aimHunt(ctx);
  }

  /** Cells of a disconnected cave the ghost just left, which it must not re-enter. */
  private skipOriginCell(c: number, r: number): boolean {
    const k = r * COLS + c;
    if (!this.originNet.has(k)) return false;
    if (this.originIsolated) return true;
    // Pit follow: leave the start cell, then the connected tunnel may be entered again.
    return (c === this.originC && r === this.originR && this.cellOverlap(this.x, this.y, c * CELL, r * CELL) > 0);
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

  /** True if this cell's tunnel network includes the walkable surface. */
  private tunnelLeadsToTop(ctx: GameCtx, x: number, y: number): boolean {
    const c = Math.round(x / CELL);
    const r = Math.round(y / CELL);
    if (r <= SURFACE_ROW) return this.openCell(ctx, c * CELL, SURFACE_ROW * CELL);
    const net = this.explore(ctx, c, r, () => 0).seen;
    for (let col = 0; col < COLS; col++) {
      if (net.has(SURFACE_ROW * COLS + col)) return true;
    }
    return false;
  }

  /** Hunt Dig Dug's tile, or a nearby mouth that leads to him. */
  private aimHunt(ctx: GameCtx): void {
    // Quarry eyes never surface, so they float straight onto the hero and trail him.
    if (this.stayGhost) {
      this.gtx = ctx.player.x;
      this.gty = ctx.player.y;
      return;
    }
    // After crossing dirt, commit into a tunnel the ghost is already touching
    // instead of sliding past the mouth. Ignore the cave it just left.
    if (this.seenDirt) {
      const touch = this.bestTouchedTunnel(ctx, false);
      if (touch) {
        this.gtx = touch[0];
        this.gty = touch[1];
        return;
      }
    }
    const p = ctx.player;
    const [hx, hy] = this.heroCell(ctx);
    // Prefer the hero's own cell so a ghost can enter the mouth he is standing in.
    if (
      this.openCell(ctx, hx, hy) &&
      !this.skipOriginCell(hx / CELL, hy / CELL) &&
      Math.hypot(hx - this.x, hy - this.y) < CELL * 4
    ) {
      this.gtx = hx;
      this.gty = hy;
      return;
    }
    const mouth = this.nearbyMouth(ctx);
    if (mouth) {
      this.gtx = mouth[0];
      this.gty = mouth[1];
      return;
    }
    this.gtx = p.x;
    this.gty = p.y;
  }

  /** Last enemy in dirt: climb and drift toward the left exit at about 25 degrees. */
  private retargetFlee(_ctx: GameCtx): void {
    if (this.y <= CELL + 1) {
      this.gtx = -CELL;
      this.gty = CELL;
      return;
    }
    const rise = Math.max(CELL, this.y - CELL);
    const drift = Math.tan(FLEE_ANGLE) * rise;
    this.gtx = Math.max(0, this.x - drift);
    this.gty = CELL;
  }

  /**
   * Nearest open tunnel cell on Dig Dug's network. The cave this ghost just left
   * is ignored so the hunt does not collapse back onto the spawn pocket.
   */
  private nearbyMouth(ctx: GameCtx): [number, number] | null {
    const [hx, hy] = this.heroCell(ctx);
    if (!this.openCell(ctx, hx, hy)) return null;
    const heroNet = this.explore(ctx, hx / CELL, hy / CELL, () => 0).seen;
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (const k of heroNet) {
      const c = k % COLS;
      const r = (k - c) / COLS;
      if (this.skipOriginCell(c, r)) continue;
      const x = c * CELL;
      const y = r * CELL;
      if (!this.openCell(ctx, x, y)) continue;
      const d = Math.hypot(x - this.x, y - this.y);
      if (d < bestD) {
        bestD = d;
        best = [x, y];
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

  /** Overlap of the 16x16 body with an open tunnel cell, as a 0-1 fraction. */
  private cellOverlap(x: number, y: number, cx: number, cy: number): number {
    const ox = Math.max(0, Math.min(x + CELL, cx + CELL) - Math.max(x, cx));
    const oy = Math.max(0, Math.min(y + CELL, cy + CELL) - Math.max(y, cy));
    return (ox * oy) / (CELL * CELL);
  }

  /**
   * Best open cell the ghost currently overlaps. Hunting ghosts take any cave;
   * fleeing ghosts only commit to a tunnel that leads to the top.
   */
  private bestTouchedTunnel(ctx: GameCtx, topOnly: boolean): [number, number, number] | null {
    const c0 = Math.floor(this.x / CELL);
    const r0 = Math.floor(this.y / CELL);
    let best: [number, number, number] | null = null;
    for (let r = r0 - 1; r <= r0 + 1; r++) {
      for (let c = c0 - 1; c <= c0 + 1; c++) {
        if (c < 0 || c >= COLS || r < 1 || r >= ROWS) continue;
        const x = c * CELL;
        const y = r * CELL;
        if (!this.openCell(ctx, x, y)) continue;
        if (!topOnly && this.skipOriginCell(c, r)) continue;
        const frac = this.cellOverlap(this.x, this.y, x, y);
        if (frac <= 0) continue;
        if (topOnly && !this.tunnelLeadsToTop(ctx, x, y)) continue;
        if (!best || frac > best[2]) best = [x, y, frac];
      }
    }
    return best;
  }

  /** True if any inner pixel of the body sits in open tunnel. */
  private bodyTouchesTunnel(ctx: GameCtx): boolean {
    const x0 = Math.round(this.x) + 1;
    const y0 = Math.round(this.y) + 1;
    const x1 = Math.round(this.x) + CELL - 1;
    const y1 = Math.round(this.y) + CELL - 1;
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        if (ctx.dirt.pointOpen(x, y)) return true;
      }
    }
    return false;
  }

  /** Pump can catch a ghost that overlaps a tunnel or is within a few pixels of a mouth. */
  private refreshGhostPumpable(ctx: GameCtx): void {
    if (this.stayGhost) {
      this.ghostPumpable = false;
      return;
    }
    if (this.bodyTouchesTunnel(ctx)) {
      this.ghostPumpable = true;
      return;
    }
    const c0 = Math.round(this.x / CELL);
    const r0 = Math.round(this.y / CELL);
    for (let r = r0 - 1; r <= r0 + 1; r++) {
      for (let c = c0 - 1; c <= c0 + 1; c++) {
        if (c < 0 || c >= COLS || r < 1 || r >= ROWS) continue;
        const x = c * CELL;
        const y = r * CELL;
        if (!this.openCell(ctx, x, y)) continue;
        if (this.cellOverlap(this.x, this.y, x, y) > 0) {
          this.ghostPumpable = true;
          return;
        }
        if (Math.hypot(this.x - x, this.y - y) <= 12) {
          this.ghostPumpable = true;
          return;
        }
      }
    }
    this.ghostPumpable = false;
  }

  /** Leave ghost mode on the tunnel lane and resume chase, patrol, or flee. */
  private materialize(ctx: GameCtx, x: number, y: number, dir: Dir | null): void {
    this.x = x;
    this.y = y;
    this.state = this.fleeing ? 'flee' : 'roam';
    this.acc = 0;
    if (dir !== null) this.dir = dir;
    else if (this.fleeing) this.dir = this.pickFleeDir(ctx) ?? UP;
    else if (x % CELL === 0 && y % CELL === 0) this.chooseDir(ctx);
    if (!this.canMove(ctx, this.dir) && this.canMove(ctx, opposite(this.dir))) this.dir = opposite(this.dir);
    if (isHoriz(this.dir)) this.facingRight = this.dir === RIGHT;
    this.originNet.clear();
    if (!this.fleeing && !this.tunnelReachesHero(ctx)) this.beginCavePatrol(ctx);
  }

  /**
   * Rematerialize once more than halfway into a cave or tunnel. Stay eyes-only
   * until then, including the first steps into the lane.
   */
  private tryMaterialize(ctx: GameCtx): boolean {
    if (this.stayGhost) return false;
    if (!this.seenDirt) return false;
    if (this.fleeing) {
      if (this.y <= CELL + 2 && ctx.dirt.passable(Math.round(this.x), CELL)) {
        this.materialize(ctx, Math.max(0, Math.round(this.x / CELL) * CELL), CELL, LEFT);
        return true;
      }
      const top = this.bestTouchedTunnel(ctx, true);
      if (top && top[2] > 0.5) {
        this.materialize(ctx, top[0], top[1], null);
        return true;
      }
      return false;
    }
    const hit = this.bestTouchedTunnel(ctx, false);
    if (hit && hit[2] > 0.5 && !this.skipOriginCell(hit[0] / CELL, hit[1] / CELL)) {
      this.materialize(ctx, hit[0], hit[1], null);
      return true;
    }
    return false;
  }

  private ghostMove(ctx: GameCtx): void {
    this.ghostTravel++;
    const s = this.speed(ctx) * GHOST_SPEED_MUL;
    if (this.fleeing) {
      const top = this.bestTouchedTunnel(ctx, true);
      if (top) {
        this.gtx = top[0];
        this.gty = top[1];
      } else if (this.ghostTravel % 12 === 0) this.retargetFlee(ctx);
    } else {
      this.aimHunt(ctx);
    }
    const dx = this.gtx - this.x;
    const dy = this.gty - this.y;
    const d = Math.hypot(dx, dy);
    if (dx !== 0) this.facingRight = dx > 0;
    if (d <= s) {
      this.x = this.gtx;
      this.y = this.gty;
    } else if (d > 0) {
      this.x += (dx / d) * s;
      this.y += (dy / d) * s;
    }
    if (this.x < 0) this.x = 0;
    else if (this.x > FIELD_W - CELL) this.x = FIELD_W - CELL;
    if (this.y < CELL) this.y = CELL;
    else if (this.y > FIELD_H - CELL) this.y = FIELD_H - CELL;

    if (!this.seenDirt && !ctx.dirt.pointOpen(this.x + 8, this.y + 8)) this.seenDirt = true;
    this.refreshGhostPumpable(ctx);
    if (this.tryMaterialize(ctx)) return;
    if (this.fleeing && this.y <= CELL && ctx.dirt.passable(Math.round(this.x), CELL)) {
      this.materialize(ctx, Math.max(0, Math.round(this.x / CELL) * CELL), CELL, LEFT);
    }
  }

  /** First tunnel step toward the surface, or null if this cave cannot walk up. */
  private pickFleeDir(ctx: GameCtx): Dir | null {
    if (this.x % CELL !== 0 || this.y % CELL !== 0) {
      if (this.canMove(ctx, this.dir)) return this.dir;
      if (this.canMove(ctx, opposite(this.dir))) return opposite(this.dir);
    }
    const c = Math.round(this.x / CELL);
    const r = Math.round(this.y / CELL);
    const { dir } = this.explore(ctx, c, r, (cc, rr) => rr * COLS + Math.abs(cc - c));
    return dir;
  }

  /**
   * Last enemy standing: climb a tunnel that leads to the surface, otherwise
   * ghost up and toward the left exit, then walk off-screen.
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
      const aligned = this.x % CELL === 0 && this.y % CELL === 0;
      if (aligned) {
        const dir = this.pickFleeDir(ctx);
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

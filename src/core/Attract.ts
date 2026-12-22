import { CELL, DOWN, EXTRA_LIFE_AT, EXTRA_LIFE_EVERY, LEFT, POP_POINTS, RIGHT, ROCK_POINTS, UP, type Dir } from './constants';
import { BONUS_AFTER_ROUNDS, TRIAL_EVERY, TRIAL_FROM } from '../world/BonusRounds';
import type { Pad } from './Input';
import type { GameCtx } from './types';
import type { Enemy } from '../entities/Enemy';
import { Fygar } from '../entities/Fygar';
import { Pooka } from '../entities/Pooka';
import { Rock } from '../entities/Rock';
import type { SceneLabel } from '../render/VoxelText';

const at = (cell: number): number => cell * CELL;

/** The demo's stand-in for the keyboard. */
class ScriptPad implements Pad {
  dir: Dir | null = null;
  fire = false;
  firePressed = false;

  clear(): void {
    this.dir = null;
    this.fire = false;
    this.firePressed = false;
  }
}

/** One attract screen that drives the shared player, enemies, rocks and dirt. */
export interface AttractScene {
  readonly done: boolean;
  readonly caption: string | null;
  readonly labels: readonly SceneLabel[];
  /** Lay out the dirt and the hero; returns the cast for the game to own. */
  setup(ctx: GameCtx): { enemies: Enemy[]; rocks: Rock[] };
  update(ctx: GameCtx): void;
}

/** Move one step toward (tx, ty) along a straight tunnel; true once there. */
function walkTo(e: Enemy, tx: number, ty: number, speed: number): boolean {
  const dx = tx - e.x;
  const dy = ty - e.y;
  if (dx !== 0) {
    e.x += Math.sign(dx) * Math.min(speed, Math.abs(dx));
    e.dir = dx > 0 ? RIGHT : LEFT;
    e.facingRight = dx > 0;
  } else if (dy !== 0) {
    e.y += Math.sign(dy) * Math.min(speed, Math.abs(dy));
    e.dir = dy > 0 ? DOWN : UP;
  }
  return e.x === tx && e.y === ty;
}

const CAST_TICKS = 540;
const CAST_SPEED = 1.2;
const CAST_STAGGER = 70;
const CAST_STOP = at(2);
const CAST_ROWS = [5, 9, 13] as const;
const CAST_INFO: readonly { name: string; color: number; line: string }[] = [
  { name: 'DIG DUG', color: 0xf4f6ff, line: 'DIG, PUMP AND DROP ROCKS' },
  { name: 'POOKA', color: 0xff8a5a, line: 'PUMP IT UNTIL IT POPS' },
  { name: 'FYGAR', color: 0x7af08a, line: 'BREATHES FIRE SIDEWAYS' },
];

/** Roll call: Dig Dug digs in, then a Pooka and a Fygar walk their tunnels, each named as they stop. */
export class CastScene implements AttractScene {
  private t = 0;
  private acc = 0;
  private pooka!: Pooka;
  private fygar!: Fygar;
  /** Tick each character reached its mark, or -1. */
  private readonly arrived = [-1, -1, -1];
  private fygarBreathed = false;

  get done(): boolean {
    return this.t >= CAST_TICKS;
  }

  get caption(): string {
    return 'CHARACTERS';
  }

  get labels(): SceneLabel[] {
    const out: SceneLabel[] = [];
    CAST_INFO.forEach((c, i) => {
      if (this.arrived[i] < 0) return;
      const py = at(CAST_ROWS[i]) + 8;
      out.push({ text: c.name, px: at(4), py: py - 4, color: c.color, size: 0.1, left: true });
      if (this.t - this.arrived[i] > 24) out.push({ text: c.line, px: at(4), py: py + 9, color: 0xc8d0e8, size: 0.045, left: true });
    });
    return out;
  }

  setup(ctx: GameCtx): { enemies: Enemy[]; rocks: Rock[] } {
    ctx.dirt.reset();
    ctx.dirt.carveRun(0, CAST_ROWS[1], 13, CAST_ROWS[1]);
    ctx.dirt.carveRun(0, CAST_ROWS[2], 13, CAST_ROWS[2]);
    ctx.player.spawn(at(13), at(CAST_ROWS[0]), LEFT);
    ctx.dirt.carveBox(at(13), at(CAST_ROWS[0]));
    this.pooka = new Pooka(at(13), at(CAST_ROWS[1]), LEFT);
    this.fygar = new Fygar(at(13), at(CAST_ROWS[2]), LEFT);
    // Off stage (hidden) until their cue.
    this.pooka.state = 'escaped';
    this.fygar.state = 'escaped';
    return { enemies: [this.pooka, this.fygar], rocks: [] };
  }

  update(ctx: GameCtx): void {
    this.t++;
    const p = ctx.player;
    p.savePrev();
    p.walking = false;
    if (p.x > CAST_STOP) {
      this.acc += CAST_SPEED;
      while (this.acc >= 1 && p.x > CAST_STOP) {
        this.acc -= 1;
        p.stepOnce(ctx, LEFT);
      }
      p.walking = true;
      p.animT++;
      if (p.x <= CAST_STOP) this.arrived[0] = this.t;
    } else if (this.t - this.arrived[0] === 20) {
      p.facing = RIGHT;
      p.lastHoriz = RIGHT;
    }

    this.walkOn(ctx, this.pooka, 1);
    this.walkOn(ctx, this.fygar, 2);
  }

  private walkOn(ctx: GameCtx, e: Enemy, i: number): void {
    const cue = CAST_STAGGER * i;
    if (this.t < cue) return;
    if (this.t === cue) e.state = 'roam';
    if (e.state === 'charge' || e.state === 'fire') {
      e.update(ctx);
      return;
    }
    e.savePrev();
    e.animT++;
    if (this.arrived[i] < 0) {
      if (walkTo(e, CAST_STOP, e.y, CAST_SPEED)) this.arrived[i] = this.t;
      return;
    }
    const since = this.t - this.arrived[i];
    if (e === this.fygar && !this.fygarBreathed && since === 24) {
      // Show off the flame down the empty end of the tunnel.
      this.fygarBreathed = true;
      this.fygar.state = 'charge';
      this.fygar.chargeT = 0;
    } else if (e !== this.fygar && since === 20) e.facingRight = true;
    else if (e === this.fygar && this.fygarBreathed && since > 150) e.facingRight = true;
  }
}

const INFO_TICKS = 540;
const INFO_LINE_GAP = 16;

const pts = (n: number): string => n.toLocaleString('en-US');

/** Free lives on top, bonus rounds below; `row` is the field row in cells. */
const INFO_LINES: readonly { text: string; color: number; size: number; row: number }[] = [
  { text: 'FREE LIFE AT', color: 0xffe14a, size: 0.065, row: 3 },
  { text: `${pts(EXTRA_LIFE_AT)} AND ${pts(EXTRA_LIFE_AT + EXTRA_LIFE_EVERY)}`, color: 0xf4f6ff, size: 0.065, row: 4.6 },
  { text: `THEN EVERY ${pts(EXTRA_LIFE_EVERY)} PTS`, color: 0x5fe0ff, size: 0.05, row: 6 },
  { text: 'BONUS ROUND AFTER', color: 0xffe14a, size: 0.065, row: 9 },
  { text: `ROUNDS ${BONUS_AFTER_ROUNDS.slice(0, 4).join(' ')}`, color: 0xf4f6ff, size: 0.065, row: 10.6 },
  { text: BONUS_AFTER_ROUNDS.slice(4).join(' '), color: 0xf4f6ff, size: 0.065, row: 12 },
  { text: `THEN EVERY ${TRIAL_EVERY}TH FROM ${TRIAL_FROM}`, color: 0x5fe0ff, size: 0.05, row: 13.4 },
];

/** Rules card: what score earns a free life and which rounds lead into a bonus. */
export class InfoScene implements AttractScene {
  private t = 0;

  get done(): boolean {
    return this.t >= INFO_TICKS;
  }

  get caption(): string {
    return 'FREE LIVES AND BONUS ROUNDS';
  }

  get labels(): SceneLabel[] {
    return INFO_LINES.filter((_, i) => this.t >= i * INFO_LINE_GAP).map((l) => ({
      text: l.text,
      px: at(7),
      py: at(l.row),
      color: l.color,
      size: l.size,
    }));
  }

  setup(ctx: GameCtx): { enemies: Enemy[]; rocks: Rock[] } {
    ctx.dirt.reset();
    ctx.player.spawn(at(6), at(1), RIGHT);
    return { enemies: [], rocks: [] };
  }

  update(ctx: GameCtx): void {
    this.t++;
    const p = ctx.player;
    p.savePrev();
    p.walking = false;
  }
}

const DEMO_MAX_TICKS = 60 * 45;
const DEMO_HOLD = 210;

/**
 * Scripted play on a fixed layout, run through the real hero, harpoon, rock and
 * Fygar fire code. Only enemy walking is choreographed so each kill lands.
 */
export class DemoScene implements AttractScene {
  private t = 0;
  private phase = 0;
  private pt = 0;
  private readonly pad = new ScriptPad();
  private pooka!: Pooka;
  private fygar!: Fygar;
  private shaftA!: Pooka;
  private shaftB!: Pooka;
  private rock!: Rock;
  private enemies: Enemy[] = [];
  private fygarBreathed = false;
  private readonly heading = new Map<Enemy, boolean>();

  get done(): boolean {
    return this.phase >= 14 || this.t >= DEMO_MAX_TICKS;
  }

  get caption(): string {
    const f = this.fygar.state;
    if (f === 'charge' || f === 'fire') return "LOOK OUT FOR FYGAR'S FIRE!";
    const r = this.rock.state;
    if (this.phase < 13 && (r === 'wobble' || r === 'fall' || r === 'land')) return 'DROP ROCKS ON ENEMIES!';
    switch (this.phase) {
      case 0:
      case 1:
      case 2:
        return 'DIG A TUNNEL';
      case 3:
      case 4:
        return 'PUMP A POOKA UNTIL IT POPS';
      case 5:
      case 6:
      case 7:
        return 'DEEPER LAYERS SCORE MORE';
      case 8:
        return 'PUMP FYGAR SIDEWAYS FOR 2X';
      case 9:
      case 10:
      case 11:
        return 'DIG UNDER A ROCK';
      case 12:
        return 'DROP ROCKS ON ENEMIES!';
      default:
        return `ROCK BONUS 1:${ROCK_POINTS[1]} 2:${ROCK_POINTS[2]} 3:${ROCK_POINTS[3]}`;
    }
  }

  /** Pump value of each depth layer, down the right edge like a score legend. */
  get labels(): SceneLabel[] {
    const colors = [0xffe9a0, 0xffd070, 0xffa860, 0xff7a6a];
    const out: SceneLabel[] = [{ text: 'PUMP', px: at(13) + 8, py: at(2) + 6, color: 0xffffff, size: 0.045 }];
    POP_POINTS.forEach((pts, s) => {
      out.push({ text: String(pts), px: at(13) + 8, py: at(4 + s * 4), color: colors[s] ?? 0xffffff, size: 0.06 });
    });
    return out;
  }

  setup(ctx: GameCtx): { enemies: Enemy[]; rocks: Rock[] } {
    const d = ctx.dirt;
    d.reset();
    d.carveRun(2, 6, 5, 6);
    d.carveRun(1, 10, 5, 10);
    d.carveRun(10, 13, 10, 16);
    ctx.player.spawn(at(12), at(1), LEFT);
    this.pooka = new Pooka(at(3), at(6), RIGHT);
    this.fygar = new Fygar(at(2), at(10), RIGHT);
    this.shaftA = new Pooka(at(10), at(13), DOWN);
    this.shaftB = new Pooka(at(10), at(16), UP);
    this.rock = new Rock(at(10), at(11), 2);
    this.enemies = [this.pooka, this.fygar, this.shaftA, this.shaftB];
    return { enemies: this.enemies, rocks: [this.rock] };
  }

  update(ctx: GameCtx): void {
    this.t++;
    this.pt++;
    this.pad.clear();
    this.script(ctx);
    ctx.player.update(ctx, this.pad);
    for (const e of this.enemies) {
      if (e.state !== 'roam') {
        e.update(ctx);
        continue;
      }
      e.savePrev();
      e.animT++;
      this.steer(ctx, e);
    }
    this.rock.update(ctx);
  }

  private next(): void {
    this.phase++;
    this.pt = 0;
  }

  /** Hold the stick toward `dir` while `cond` holds, then move to the next beat. */
  private hold(dir: Dir, cond: boolean): void {
    if (cond) this.pad.dir = dir;
    else this.next();
  }

  /** Fire, then keep the button down until the target pops and the hose reels in. */
  private pumpUntilPopped(ctx: GameCtx, e: Enemy): boolean {
    const pump = ctx.player.pump;
    if (!e.active) return pump.state === 'idle';
    this.pad.fire = true;
    if (pump.state === 'idle') this.pad.firePressed = true;
    return false;
  }

  private script(ctx: GameCtx): void {
    const p = ctx.player;
    switch (this.phase) {
      case 0:
        this.hold(LEFT, p.x > at(7));
        break;
      case 1:
        this.hold(DOWN, p.y < at(6));
        break;
      case 2:
        this.hold(LEFT, p.x > at(6));
        break;
      case 3:
        if (this.pooka.x >= at(3) + 8) this.next();
        break;
      case 4:
        if (this.pumpUntilPopped(ctx, this.pooka)) this.next();
        break;
      case 5:
        this.hold(DOWN, p.y < at(10));
        break;
      case 6:
        this.hold(LEFT, p.facing !== LEFT);
        break;
      case 7:
        if (this.fygarBreathed && this.fygar.state === 'roam' && this.fygar.x >= at(3) + 8) this.next();
        break;
      case 8:
        if (this.pumpUntilPopped(ctx, this.fygar)) this.next();
        break;
      case 9:
        this.hold(RIGHT, !(p.x % CELL === 0 && p.facing === RIGHT));
        break;
      case 10:
        this.hold(DOWN, p.y < at(12));
        break;
      case 11:
        this.hold(RIGHT, p.x < at(12));
        break;
      case 12:
        // Turn round to watch the rock come down.
        p.facing = LEFT;
        p.lastHoriz = LEFT;
        if (this.rock.state === 'gone') this.next();
        break;
      case 13:
        if (this.pt >= DEMO_HOLD) this.next();
        break;
    }
  }

  private patrol(e: Enemy, ax: number, ay: number, bx: number, by: number, speed: number): void {
    const toB = this.heading.get(e) ?? true;
    if (walkTo(e, toB ? bx : ax, toB ? by : ay, speed)) this.heading.set(e, !toB);
  }

  private steer(ctx: GameCtx, e: Enemy): void {
    const p = ctx.player;
    if (e === this.pooka) {
      // Pace the pocket until Dig Dug breaks in, then come for him.
      if (this.phase < 3) this.patrol(e, at(2), at(6), at(4), at(6), 0.4);
      else walkTo(e, at(4) + 8, at(6), 0.5);
    } else if (e === this.fygar) {
      if (!this.fygarBreathed && this.phase >= 5 && p.y >= at(6) + 4) {
        this.fygarBreathed = true;
        this.fygar.facingRight = true;
        this.fygar.dir = RIGHT;
        this.fygar.state = 'charge';
        this.fygar.chargeT = 0;
      } else if (!this.fygarBreathed) this.patrol(e, at(1), at(10), at(3), at(10), 0.3);
      else if (this.phase >= 7) walkTo(e, at(4), at(10), 0.4);
    } else if (e === this.shaftA) this.patrol(e, at(10), at(13), at(10), at(14), 0.35);
    else if (e === this.shaftB) this.patrol(e, at(10), at(16), at(10), at(15), 0.35);
  }
}

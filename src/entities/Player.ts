import {
  CELL,
  DOWN,
  DX,
  DY,
  FIELD_H,
  FIELD_W,
  PLAYER_DIG_SPEED,
  PLAYER_SPEED,
  RIGHT,
  isHoriz,
  perpendicular,
  type Dir,
} from '../core/constants';
import { SPEEDUP_FACTOR } from '../core/Cheats';
import type { Input } from '../core/Input';
import type { DeathCause, GameCtx } from '../core/types';
import { Entity } from './Entity';
import { Pump } from './Pump';

export type PlayerState = 'alive' | 'dying' | 'hidden';

export class Player extends Entity {
  state: PlayerState = 'hidden';
  /** Direction of the last actual movement (used for turn buffering). */
  moveDir: Dir = DOWN;
  /** Direction the hero (and his pump) faces. */
  facing: Dir = RIGHT;
  lastHoriz: Dir = RIGHT;
  walking = false;
  digging = false;
  animT = 0;
  deathT = 0;
  deathCause: DeathCause = 'enemy';
  readonly pump = new Pump();
  private acc = 0;
  private digSfxT = 0;
  private debrisT = 0;

  constructor() {
    super(0, 0);
  }

  spawn(x: number, y: number, facing: Dir): void {
    this.teleport(x, y);
    this.state = 'alive';
    this.facing = this.moveDir = facing;
    if (isHoriz(facing)) this.lastHoriz = facing;
    this.walking = false;
    this.acc = 0;
    this.deathT = 0;
    this.pump.reset();
  }

  die(cause: DeathCause): void {
    this.state = 'dying';
    this.deathCause = cause;
    this.deathT = 0;
    this.walking = false;
    this.pump.reset();
  }

  update(ctx: GameCtx, input: Input): void {
    this.savePrev();
    this.walking = false;
    this.digging = false;
    if (this.state === 'dying') {
      this.deathT++;
      return;
    }
    if (this.state !== 'alive') return;

    const want = input.dir;
    if (this.pump.busy) {
      if (this.pump.state === 'hooked' && want !== null) this.pump.release();
      this.pump.update(ctx, this, input);
      return;
    }
    if (input.firePressed) {
      this.pump.fire(this.facing, ctx);
      this.pump.update(ctx, this, input);
      return;
    }
    if (want === null) {
      this.acc = 0;
      return;
    }
    const diggingMove = this.wouldDig(ctx, want);
    const base = diggingMove ? PLAYER_DIG_SPEED : PLAYER_SPEED;
    this.acc += base * (ctx.cheats.speedup ? SPEEDUP_FACTOR : 1);
    while (this.acc >= 1) {
      this.acc -= 1;
      if (!this.stepOnce(ctx, want)) {
        this.acc = 0;
        break;
      }
      this.walking = true;
    }
    if (this.walking) this.animT++;
  }

  /** True if the next step would carve dirt (hero is slower while digging). */
  private wouldDig(ctx: GameCtx, want: Dir): boolean {
    let d = want;
    if (perpendicular(want, this.moveDir)) {
      const aligned = isHoriz(this.moveDir) ? this.x % CELL === 0 : this.y % CELL === 0;
      if (!aligned) d = this.moveDir;
    }
    const nx = this.x + DX[d];
    const ny = this.y + DY[d];
    if (nx < 0 || nx > FIELD_W - CELL || ny < CELL || ny > FIELD_H - CELL) return false;
    if (ctx.rockBlocks(nx, ny)) return false;
    return !ctx.dirt.passable(nx, ny);
  }

  /** Move one pixel toward `want`, finishing the current lane first if turning. */
  stepOnce(ctx: GameCtx, want: Dir): boolean {
    let d = want;
    if (perpendicular(want, this.moveDir)) {
      const aligned = isHoriz(this.moveDir) ? this.x % CELL === 0 : this.y % CELL === 0;
      if (!aligned) d = this.moveDir;
    }
    const nx = this.x + DX[d];
    const ny = this.y + DY[d];
    if (nx < 0 || nx > FIELD_W - CELL || ny < CELL || ny > FIELD_H - CELL) {
      // Pressing into a wall still turns the hero to face it (useful for aiming).
      if (d === want) this.face(d);
      return false;
    }
    if (ctx.rockBlocks(nx, ny)) {
      if (d === want) this.face(d);
      return false;
    }
    this.x = nx;
    this.y = ny;
    this.moveDir = d;
    this.face(d);
    const carved = ctx.dirt.carveBox(this.x, this.y);
    if (carved > 0) {
      this.digging = true;
      if (--this.debrisT <= 0) {
        this.debrisT = 3;
        ctx.fx.debris(this.cx + DX[d] * 8, this.cy + DY[d] * 8);
      }
      if (--this.digSfxT <= 0) {
        this.digSfxT = 14;
        ctx.sfx('dig');
      }
    }
    return true;
  }

  private face(d: Dir): void {
    this.facing = d;
    if (isHoriz(d)) this.lastHoriz = d;
  }
}

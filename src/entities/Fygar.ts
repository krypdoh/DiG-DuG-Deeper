import { isHoriz, type Dir } from '../core/constants';
import { rand } from '../core/rng';
import type { GameCtx } from '../core/types';
import { Enemy } from './Enemy';

const CHARGE_TICKS = 40;
const FIRE_TICKS = 56;
export const FIRE_MAX = 48;

/** Green dragon: roams like a Pooka but breathes fire horizontally, through thin walls but not solid dirt. */
export class Fygar extends Enemy {
  fireLen = 0;
  prevFireLen = 0;
  chargeT = 0;
  private fireT = 0;
  private fireCd = rand(150, 300);

  constructor(x: number, y: number, dir: Dir) {
    super('fygar', x, y, dir);
  }

  override resetToSpawn(): void {
    super.resetToSpawn();
    this.fireLen = this.prevFireLen = 0;
    this.fireCd = rand(150, 300);
  }

  /** Flame rectangle in logical pixels, or null. */
  fireRect(): { x0: number; x1: number; y0: number; y1: number } | null {
    if (this.state !== 'fire' || this.fireLen <= 0) return null;
    const y0 = this.y + 4;
    const y1 = this.y + 12;
    if (this.facingRight) return { x0: this.x + 14, x1: this.x + 14 + this.fireLen, y0, y1 };
    return { x0: this.x + 2 - this.fireLen, x1: this.x + 2, y0, y1 };
  }

  protected override onInterrupted(): void {
    this.fireLen = 0;
    this.chargeT = 0;
    this.fireT = 0;
  }

  protected override roamExtra(ctx: GameCtx): void {
    this.prevFireLen = this.fireLen;
    const p = ctx.player;
    if (this.state === 'roam') {
      this.fireCd--;
      if (this.fireCd > 0 || p.state !== 'alive') return;
      // Pause and breathe only in a horizontal tunnel, never while fleeing or climbing.
      if (this.isFleeing || !isHoriz(this.dir)) return;
      const dx = p.x - this.x;
      const inLine = Math.abs(p.y - this.y) < 10 && Math.abs(dx) < 88 && dx > 0 === this.facingRight;
      const random = this.fireCd < -240 && Math.random() < 0.01;
      if (inLine || random) {
        this.state = 'charge';
        this.chargeT = 0;
      }
    } else if (this.state === 'charge') {
      if (++this.chargeT >= CHARGE_TICKS) {
        this.state = 'fire';
        this.fireT = 0;
        this.fireLen = 0;
        ctx.sfx('fire');
      }
    } else if (this.state === 'fire') {
      this.fireT++;
      // Flames lick through thin strips but stop dead at solid dirt.
      const fy = Math.round(this.y) + 8;
      const limit = this.facingRight
        ? ctx.dirt.reach(Math.round(this.x) + 14, fy, 1, 0, FIRE_MAX)
        : ctx.dirt.reach(Math.round(this.x) + 1, fy, -1, 0, FIRE_MAX);
      this.fireLen = Math.min(limit, this.fireLen + 2.1);
      const f = this.fireRect();
      if (f && p.state === 'alive') {
        if (f.x0 < p.x + 13 && f.x1 > p.x + 3 && f.y0 < p.y + 13 && f.y1 > p.y + 3) ctx.killPlayer('fire');
      }
      if (this.fireT >= FIRE_TICKS) {
        this.state = 'roam';
        this.fireLen = 0;
        this.fireCd = rand(180, 360) - ctx.round * 10;
      }
    }
  }
}

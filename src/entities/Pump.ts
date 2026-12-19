import { DX, DY, isHoriz, type Dir } from '../core/constants';
import type { Input } from '../core/Input';
import type { GameCtx } from '../core/types';
import type { Enemy } from './Enemy';
import type { Player } from './Player';

export type PumpState = 'idle' | 'extend' | 'miss' | 'hooked';

const REACH = 46;
const OVERDRIVE_REACH = 70;

/**
 * The harpoon. It only travels through open tunnel; hitting dirt or a rock
 * stops it. With Overdrive active it pierces and hooks every enemy in line.
 */
export class Pump {
  state: PumpState = 'idle';
  dir: Dir = 0;
  len = 0;
  prevLen = 0;
  t = 0;
  hooked: Enemy[] = [];
  private sinceLast = 99;
  private holdT = 0;

  reset(): void {
    this.state = 'idle';
    this.len = this.prevLen = 0;
    for (const e of this.hooked) e.unhook();
    this.hooked = [];
  }

  fire(dir: Dir, ctx: GameCtx): void {
    this.state = 'extend';
    this.dir = dir;
    this.len = this.prevLen = 6;
    this.t = 0;
    this.hooked = [];
    this.sinceLast = 99;
    this.holdT = 0;
    ctx.sfx('pump');
  }

  release(): void {
    for (const e of this.hooked) e.unhook();
    this.hooked = [];
    if (this.state !== 'idle') this.state = 'miss';
  }

  get busy(): boolean {
    return this.state !== 'idle';
  }

  tipX(p: Player, len = this.len): number {
    return p.cx + DX[this.dir] * len;
  }
  tipY(p: Player, len = this.len): number {
    return p.cy + DY[this.dir] * len;
  }

  update(ctx: GameCtx, p: Player, input: Input): void {
    this.prevLen = this.len;
    const od = ctx.overdrive > 0;
    switch (this.state) {
      case 'idle':
        return;
      case 'extend': {
        const max = od ? OVERDRIVE_REACH : REACH;
        const speed = od ? 6 : 4;
        for (let k = 0; k < speed; k++) {
          this.len++;
          const tx = this.tipX(p);
          const ty = this.tipY(p);
          if (!ctx.dirt.pointOpen(tx, ty) || this.rockAt(ctx, tx, ty)) {
            this.endExtend();
            return;
          }
          for (const e of ctx.enemies) {
            if (!e.hookable || this.hooked.includes(e)) continue;
            if (tx >= e.x + 1 && tx <= e.x + 15 && ty >= e.y + 1 && ty <= e.y + 15) {
              this.hooked.push(e);
              e.hook(ctx, isHoriz(this.dir));
              ctx.fx.shake(0.04);
              if (!od) {
                this.state = 'hooked';
                return;
              }
            }
          }
          if (this.len >= max) {
            this.endExtend();
            return;
          }
        }
        return;
      }
      case 'miss':
        this.t++;
        if (this.t > 6) this.len -= 8;
        if (this.len <= 0) {
          this.len = 0;
          this.state = 'idle';
        }
        return;
      case 'hooked': {
        this.hooked = this.hooked.filter((e) => e.hookable || e.state === 'inflated');
        if (this.hooked.length === 0) {
          this.state = 'miss';
          this.t = 6;
          return;
        }
        this.sinceLast++;
        const interval = od ? 7 : 14;
        let doPump = false;
        if (input.firePressed && this.sinceLast >= 4) doPump = true;
        else if (input.fire) {
          this.holdT++;
          if (this.holdT >= interval) doPump = true;
        } else this.holdT = 0;
        if (doPump) {
          this.sinceLast = 0;
          this.holdT = 0;
          for (const e of this.hooked) e.inflate(ctx, isHoriz(this.dir));
          ctx.sfx('inflate');
        }
        return;
      }
    }
  }

  private endExtend(): void {
    if (this.hooked.length) this.state = 'hooked';
    else {
      this.state = 'miss';
      this.t = 0;
    }
  }

  private rockAt(ctx: GameCtx, x: number, y: number): boolean {
    for (const r of ctx.rocks) {
      if (r.solid && x >= r.x && x < r.x + 16 && y >= r.y && y < r.y + 16) return true;
    }
    return false;
  }
}

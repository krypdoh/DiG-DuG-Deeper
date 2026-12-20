import { CELL, DX, DY, isHoriz, type Dir } from '../core/constants';
import type { Input } from '../core/Input';
import type { GameCtx } from '../core/types';
import type { Enemy } from './Enemy';
import type { Player } from './Player';

export type PumpState = 'idle' | 'extend' | 'miss' | 'hooked';

const REACH = 46;
const OVERDRIVE_REACH = 70;
const HOOK_SPARKS = [0xfff4a0, 0xffffff, 0x5fe0ff];
const HOOK_SPARKS_OD = [0xff3cc8, 0xfff04a, 0xffffff];

/**
 * The harpoon. It travels through tunnels and punches through the thin strips
 * between them; solid dirt or a rock stops it. With Overdrive active it pierces and hooks every enemy in line.
 */
export class Pump {
  state: PumpState = 'idle';
  dir: Dir = 0;
  len = 0;
  prevLen = 0;
  t = 0;
  hooked: Enemy[] = [];
  /** Counts the initial hook plus every pump stroke; views watch it for pulses/recoil. */
  pumps = 0;
  /** Ticks since the last hook or pump stroke. */
  pumpAge = 99;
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
    this.pumpAge = 99;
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
    this.pumpAge++;
    const od = ctx.overdrive > 0;
    switch (this.state) {
      case 'idle':
        return;
      case 'extend': {
        const max = od ? OVERDRIVE_REACH : REACH;
        const speed = od ? 6 : 4;
        const limit = ctx.dirt.reach(p.cx, p.cy, DX[this.dir], DY[this.dir], max);
        for (let k = 0; k < speed; k++) {
          this.len++;
          const tx = this.tipX(p);
          const ty = this.tipY(p);
          if (this.len > limit || this.rockAt(ctx, tx, ty)) {
            this.endExtend();
            return;
          }
          // Test the whole hose, not just the tip, so enemies stepping into the line
          // behind the tip (or grazing it) are caught. Nearest enemy first.
          for (const veg of ctx.pickups) {
            if (!veg.flying || veg.harvested || veg.expired) continue;
            if (!this.hoseHits(p, veg)) continue;
            ctx.harvestHit(veg);
            ctx.fx.shake(0.04);
            this.pumps++;
            this.pumpAge = 0;
            if (!od) {
              this.len = Math.max(6, Math.min(this.len, this.distAlong(p, veg)));
              this.state = 'miss';
              this.t = 0;
              return;
            }
          }
          const hits = ctx.enemies
            .filter((e) => e.hookable && !this.hooked.includes(e) && this.hoseHits(p, e))
            .sort((a, b) => this.distAlong(p, a) - this.distAlong(p, b));
          for (const e of hits) {
            this.hooked.push(e);
            e.hook(ctx, isHoriz(this.dir));
            ctx.fx.shake(0.04);
            ctx.fx.shards(e.cx, e.cy, od ? HOOK_SPARKS_OD : HOOK_SPARKS, od ? 14 : 9, 0.45);
            this.pumps++;
            this.pumpAge = 0;
            if (!od) {
              this.len = Math.max(6, Math.min(this.len, this.distAlong(p, e)));
              this.state = 'hooked';
              return;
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
        if (this.t > 4) this.len -= 9;
        if (this.len <= 0) {
          this.len = 0;
          this.state = 'idle';
        }
        return;
      case 'hooked': {
        this.hooked = this.hooked.filter((e) => e.hookable || e.state === 'inflated');
        if (this.hooked.length === 0) {
          this.state = 'miss';
          this.t = 4;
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
          this.pumps++;
          this.pumpAge = 0;
          if (od) ctx.fx.shards(this.tipX(p), this.tipY(p), HOOK_SPARKS_OD, 4, 0.3);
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

  /** Does the hose (hero's edge to the tip, along his center line) touch the enemy's box? */
  private hoseHits(p: Player, e: { x: number; y: number }): boolean {
    const horiz = isHoriz(this.dir);
    const line = horiz ? p.cy : p.cx;
    const lo = horiz ? e.y : e.x;
    if (line < lo || line > lo + CELL) return false;
    const origin = horiz ? p.cx : p.cy;
    const sign = horiz ? DX[this.dir] : DY[this.dir];
    const a = origin + sign * 4;
    const b = origin + sign * this.len;
    const start = horiz ? e.x : e.y;
    return Math.max(a, b) >= start + 1 && Math.min(a, b) <= start + CELL - 1;
  }

  /** Distance from the hero's center to the near edge of the enemy along the hose. */
  private distAlong(p: Player, e: { cx: number; cy: number }): number {
    const horiz = isHoriz(this.dir);
    const d = horiz ? (e.cx - p.cx) * DX[this.dir] : (e.cy - p.cy) * DY[this.dir];
    return Math.max(0, d - 7);
  }

  private rockAt(ctx: GameCtx, x: number, y: number): boolean {
    for (const r of ctx.rocks) {
      if (r.solid && x >= r.x && x < r.x + 16 && y >= r.y && y < r.y + 16) return true;
    }
    return false;
  }
}

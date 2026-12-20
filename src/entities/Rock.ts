import { CELL, FIELD_H, MARGIN, SUB } from '../core/constants';
import type { GameCtx } from '../core/types';
import type { Enemy } from './Enemy';
import { Entity } from './Entity';

export type RockState = 'idle' | 'wobble' | 'fall' | 'land' | 'gone';

const WOBBLE_TICKS = 54;
const LAND_TICKS = 22;

/** Boulder: wobbles once the dirt beneath is dug out, then drops and crushes. */
export class Rock extends Entity {
  state: RockState = 'idle';
  t = 0;
  crushed: Enemy[] = [];
  crushedPlayer = false;
  private vy = 0;
  private fallAcc = 0;

  constructor(
    x: number,
    y: number,
    /** Which of the boulder models to draw. */
    readonly shape = 0,
  ) {
    super(x, y);
  }

  get solid(): boolean {
    return this.state !== 'gone';
  }

  update(ctx: GameCtx): void {
    this.savePrev();
    this.t++;
    switch (this.state) {
      case 'idle':
        if (!this.supported(ctx)) {
          this.state = 'wobble';
          this.t = 0;
          ctx.sfx('rockWobble');
        }
        break;
      case 'wobble':
        // The hero can hold a rock up by standing right under it.
        if (this.t >= WOBBLE_TICKS && !this.playerUnder(ctx)) {
          this.state = 'fall';
          this.t = 0;
          this.vy = 1.2;
          // Break free of the dirt it was embedded in.
          ctx.dirt.carveBox(this.x, this.y);
          ctx.sfx('rockFall');
        }
        break;
      case 'fall':
        this.fall(ctx);
        break;
      case 'land':
        if (this.t >= LAND_TICKS) {
          this.state = 'gone';
          ctx.fx.shards(this.cx, this.cy, [0x8a7f78, 0x6b625c, 0xa89d94, 0x4e4743], 46, 1.3);
          ctx.rockCrumpled(this);
        }
        break;
      default:
        break;
    }
  }

  private supported(ctx: GameCtx): boolean {
    if (this.y + CELL >= FIELD_H) return true;
    return !this.openBelow(ctx, this.y + CELL);
  }

  /**
   * Is there tunnel for the rock's bottom edge to sink into at pixel row `py`?
   * Tunnels keep a thin dirt strip along their edges, so a strip row defers to
   * the tunnel interior it borders: the one above if the rock is already in
   * that tunnel, otherwise the one just below.
   */
  private openBelow(ctx: GameCtx, py: number): boolean {
    const off = py % CELL;
    let row = py;
    if (off >= CELL - MARGIN) row = py - off + CELL - MARGIN - 1;
    else if (off < MARGIN) row = py - off + MARGIN;
    return ctx.dirt.openAcross(this.x, row) >= (CELL / SUB) * 0.6;
  }

  private playerUnder(ctx: GameCtx): boolean {
    const p = ctx.player;
    if (p.state !== 'alive') return false;
    return Math.abs(p.x - this.x) < 12 && p.y >= this.y + 8 && p.y <= this.y + CELL + 4;
  }

  private canFall(ctx: GameCtx): boolean {
    const bottom = this.y + 1 + CELL;
    if (bottom > FIELD_H) return false;
    if (!this.openBelow(ctx, bottom - 1)) return false;
    return !ctx.rockBlocks(this.x, this.y + 1, this);
  }

  private fall(ctx: GameCtx): void {
    this.vy = Math.min(3, this.vy + 0.12);
    this.fallAcc += this.vy;
    while (this.fallAcc >= 1) {
      this.fallAcc -= 1;
      if (!this.canFall(ctx)) {
        this.land(ctx);
        return;
      }
      this.y += 1;
      ctx.dirt.carveBox(this.x, this.y);
      this.checkCrush(ctx);
    }
  }

  private checkCrush(ctx: GameCtx): void {
    for (const e of ctx.enemies) {
      if (e.state === 'dead' || e.state === 'escaped' || e.state === 'crushed') continue;
      if (Math.abs(e.x - this.x) < 11 && e.y < this.y + CELL - 2 && e.y + CELL > this.y + 6) {
        e.crush(this);
        this.crushed.push(e);
      }
    }
    const p = ctx.player;
    if (p.state === 'alive' && Math.abs(p.x - this.x) < 11 && p.y < this.y + CELL - 3 && p.y + CELL > this.y + 6) {
      this.crushedPlayer = ctx.killPlayer('rock');
    }
    if (this.crushedPlayer && p.state === 'dying') {
      p.x = this.x;
      p.y = this.y + 9;
    }
  }

  private land(ctx: GameCtx): void {
    this.state = 'land';
    this.t = 0;
    ctx.sfx('rockCrush');
    ctx.fx.shake(0.18);
    ctx.rockLanded(this, this.crushed);
  }
}

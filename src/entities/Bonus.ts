import { BONUS_POINTS, CELL, FIELD_W } from '../core/constants';
import { Entity } from './Entity';

export type PickupKind = 'vegetable' | 'overdrive' | 'gem';

export const VEGETABLES = ['carrot', 'turnip', 'mushroom', 'cucumber', 'eggplant', 'pepper', 'tomato', 'onion', 'watermelon', 'galaxian', 'pineapple'] as const;
export type VegetableName = (typeof VEGETABLES)[number];

export const GEM_KINDS = ['copper', 'silver', 'gold', 'ruby'] as const;
export type GemName = (typeof GEM_KINDS)[number];
export const GEM_POINTS = [100, 200, 400, 800] as const;

export const vegetableForRound = (round: number): VegetableName =>
  VEGETABLES[Math.min(round - 1, VEGETABLES.length - 1)];
export const vegetablePoints = (round: number): number =>
  BONUS_POINTS[Math.min(round - 1, BONUS_POINTS.length - 1)];

export const gemForStratum = (stratum: number): GemName =>
  GEM_KINDS[Math.max(0, Math.min(GEM_KINDS.length - 1, stratum))] ?? 'copper';
export const gemPoints = (stratum: number): number =>
  GEM_POINTS[Math.max(0, Math.min(GEM_POINTS.length - 1, stratum))] ?? 100;

/** Timed pickup: the center vegetable bonus, the Overdrive Pump guitar pick, or a dug-up gem. */
export class Pickup extends Entity {
  readonly kind: PickupKind;
  readonly veg: VegetableName;
  gem: GemName;
  readonly gemStratum: number;
  life: number;
  readonly maxLife: number;
  t = 0;
  /** Harvest-flight vegetables fly across a lane and can be pumped. */
  flying = false;
  vx = 0;
  vy = 0;
  gold = false;
  harvested = false;
  escaped = false;
  /** Rainbow gems keep depth scoring but cycle copper/silver/gold/ruby by tint. */
  gemTint: number | null = null;

  constructor(kind: PickupKind, x: number, y: number, life: number, round: number, stratum = 0) {
    super(x, y);
    this.kind = kind;
    this.veg = vegetableForRound(round);
    this.gemStratum = stratum;
    this.gem = gemForStratum(stratum);
    this.life = this.maxLife = life;
  }

  /** Recolor a gem without changing its depth payout. */
  tintGem(tint: number): void {
    this.gemTint = tint;
    this.gem = gemForStratum(tint);
  }

  update(): void {
    this.savePrev();
    this.t++;
    if (this.flying) {
      this.x += this.vx;
      this.y += this.vy;
      if (this.x < -CELL || this.x > FIELD_W) {
        this.escaped = true;
        this.life = 0;
      }
      return;
    }
    if (this.kind !== 'gem') this.life--;
  }

  get expired(): boolean {
    return this.life <= 0;
  }
  /** Blink during the last two seconds. Gems and flying harvest stay visible until gone. */
  get visible(): boolean {
    return this.kind === 'gem' || this.flying || this.life > 120 || Math.floor(this.life / 6) % 2 === 0;
  }
}

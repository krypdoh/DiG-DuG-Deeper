import { BONUS_POINTS } from '../core/constants';
import { Entity } from './Entity';

export type PickupKind = 'vegetable' | 'overdrive';

export const VEGETABLES = ['carrot', 'turnip', 'mushroom', 'cucumber', 'eggplant', 'pepper', 'tomato', 'onion', 'watermelon', 'galaxian', 'pineapple'] as const;
export type VegetableName = (typeof VEGETABLES)[number];

export const vegetableForRound = (round: number): VegetableName =>
  VEGETABLES[Math.min(round - 1, VEGETABLES.length - 1)];
export const vegetablePoints = (round: number): number =>
  BONUS_POINTS[Math.min(round - 1, BONUS_POINTS.length - 1)];

/** Timed pickup: the center vegetable bonus or the Overdrive Pump guitar pick. */
export class Pickup extends Entity {
  readonly kind: PickupKind;
  readonly veg: VegetableName;
  life: number;
  readonly maxLife: number;
  t = 0;

  constructor(kind: PickupKind, x: number, y: number, life: number, round: number) {
    super(x, y);
    this.kind = kind;
    this.veg = vegetableForRound(round);
    this.life = this.maxLife = life;
  }

  update(): void {
    this.t++;
    this.life--;
  }

  get expired(): boolean {
    return this.life <= 0;
  }
  /** Blink during the last two seconds. */
  get visible(): boolean {
    return this.life > 120 || Math.floor(this.life / 6) % 2 === 0;
  }
}

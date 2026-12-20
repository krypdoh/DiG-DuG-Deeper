import { BONUS_POINTS, CELL, FIELD_W } from '../core/constants';
import { Entity } from './Entity';

export type PickupKind = 'vegetable' | 'overdrive' | 'gem' | 'loot';

export const VEGETABLES = ['carrot', 'turnip', 'mushroom', 'cucumber', 'eggplant', 'pepper', 'tomato', 'onion', 'watermelon', 'galaxian', 'pineapple'] as const;
export type VegetableName = (typeof VEGETABLES)[number];

export const GEM_KINDS = ['copper', 'silver', 'gold', 'ruby'] as const;
export type BuriedGemName = (typeof GEM_KINDS)[number];

/** Rock-crumble treasures. Buried depth gems stay on GEM_KINDS. */
export const LOOT_KINDS = ['silverNugget', 'goldNugget', 'sapphire', 'emerald', 'ruby', 'diamond', 'superDiamond'] as const;
export type LootName = (typeof LOOT_KINDS)[number];
export type GemName = BuriedGemName | LootName;

export const GEM_POINTS = [100, 200, 400, 800] as const;

/** All loot except the super diamond stays at or below 10,000. */
export const LOOT_POINTS: Record<LootName, number> = {
  silverNugget: 500,
  goldNugget: 1000,
  sapphire: 2500,
  emerald: 4000,
  ruby: 6000,
  diamond: 10000,
  superDiamond: 50000,
};

/** Chance a crumbled rock leaves anything behind. */
export const LOOT_DROP_CHANCE = 0.32;
/** Independent roll on every crumble; about 1 in 250 rocks. */
export const SUPER_DIAMOND_CHANCE = 0.004;

/** Weighted table used after a drop succeeds and the super-diamond roll misses. */
const LOOT_WEIGHTS: readonly { name: LootName; w: number }[] = [
  { name: 'silverNugget', w: 34 },
  { name: 'goldNugget', w: 24 },
  { name: 'sapphire', w: 16 },
  { name: 'emerald', w: 12 },
  { name: 'ruby', w: 9 },
  { name: 'diamond', w: 5 },
];

export const vegetableForRound = (round: number): VegetableName =>
  VEGETABLES[Math.min(round - 1, VEGETABLES.length - 1)];
export const vegetablePoints = (round: number): number =>
  BONUS_POINTS[Math.min(round - 1, BONUS_POINTS.length - 1)];

export const gemForStratum = (stratum: number): BuriedGemName =>
  GEM_KINDS[Math.max(0, Math.min(GEM_KINDS.length - 1, stratum))] ?? 'copper';
export const gemPoints = (stratum: number): number =>
  GEM_POINTS[Math.max(0, Math.min(GEM_POINTS.length - 1, stratum))] ?? 100;

export const lootPoints = (name: LootName): number => LOOT_POINTS[name];

export const lootGemVisual = (name: LootName): GemName => name;

/** Roll a rock drop. `force` skips chance and always yields that treasure. */
export function rollRockLoot(force: LootName | null = null, dropChance = LOOT_DROP_CHANCE): LootName | null {
  if (force) return force;
  if (dropChance <= 0 || Math.random() >= dropChance) return null;
  if (Math.random() < SUPER_DIAMOND_CHANCE / dropChance) return 'superDiamond';
  let roll = Math.random() * LOOT_WEIGHTS.reduce((s, e) => s + e.w, 0);
  for (const entry of LOOT_WEIGHTS) {
    roll -= entry.w;
    if (roll <= 0) return entry.name;
  }
  return 'silverNugget';
}

export const LOOT_SHARDS: Record<LootName, readonly number[]> = {
  silverNugget: [0xd0d8e8, 0xffffff, 0x8aa0c0],
  goldNugget: [0xffd24a, 0xfff0a0, 0xffffff],
  sapphire: [0x2a6cff, 0x8ab4ff, 0xffffff],
  emerald: [0x1ecf6a, 0x8affb0, 0xffffff],
  ruby: [0xff3a4a, 0xff8a90, 0xffffff],
  diamond: [0xd8f4ff, 0xffffff, 0x9ad8ff],
  superDiamond: [0xffffff, 0xb8f0ff, 0xfff4a0, 0x7ad4ff],
};

export const LOOT_POPUP: Record<LootName, number> = {
  silverNugget: 0xd0d8e8,
  goldNugget: 0xffe14a,
  sapphire: 0x6aa8ff,
  emerald: 0x5cff9a,
  ruby: 0xff6a7a,
  diamond: 0xe8f8ff,
  superDiamond: 0xffffff,
};

/** Timed pickup: the center vegetable bonus, the Overdrive Pump guitar pick, a dug-up gem, or rock loot. */
export class Pickup extends Entity {
  readonly kind: PickupKind;
  readonly veg: VegetableName;
  gem: GemName;
  readonly gemStratum: number;
  loot: LootName | null = null;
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

  static rockLoot(x: number, y: number, name: LootName): Pickup {
    const p = new Pickup('loot', x, y, 1, 1);
    p.loot = name;
    p.gem = lootGemVisual(name);
    return p;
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
    if (this.kind !== 'gem' && this.kind !== 'loot') this.life--;
  }

  get expired(): boolean {
    return this.life <= 0;
  }
  /** Blink during the last two seconds. Gems, loot, and flying harvest stay visible until gone. */
  get visible(): boolean {
    return this.kind === 'gem' || this.kind === 'loot' || this.flying || this.life > 120 || Math.floor(this.life / 6) % 2 === 0;
  }
}

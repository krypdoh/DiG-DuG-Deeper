/** Look-only depth biomes. Gameplay stays the same; dirt, grass, sky, and HUD follow the round. */

export interface Biome {
  readonly name: string;
  readonly strata: readonly number[];
  readonly grass: number;
  /** Five CSS colors for the sky gradient stops 0, 0.45, 0.62, 0.7, 1. */
  readonly sky: readonly [string, string, string, string, string];
  readonly background: number;
  readonly bedrock: number;
  /** Extra bright/dark flecks in the dirt (crystal). */
  readonly flecks: boolean;
}

const TOPSOIL: Biome = {
  name: 'TOPSOIL',
  strata: [0xf2c23a, 0xe8841e, 0xc8461c, 0x80261a],
  grass: 0x46c24a,
  sky: ['#04050f', '#10163a', '#2a1d52', '#0a0710', '#05040a'],
  background: 0x05060f,
  bedrock: 0x2a2228,
  flecks: false,
};

const CLAY: Biome = {
  name: 'CLAY',
  strata: [0xc4a06a, 0x8a6238, 0x6a4428, 0x3e2818],
  grass: 0x3a7a38,
  sky: ['#07060c', '#1a1428', '#2a2030', '#100c10', '#08060a'],
  background: 0x08060c,
  bedrock: 0x241810,
  flecks: false,
};

const STONE: Biome = {
  name: 'STONE',
  strata: [0xd2d2d6, 0xa4a4aa, 0x76767c, 0x4a4a50],
  grass: 0x3a8a48,
  sky: ['#05070e', '#121826', '#1c2438', '#0a0c12', '#05060a'],
  background: 0x06080e,
  bedrock: 0x222428,
  flecks: false,
};

const GEODE: Biome = {
  name: 'GEODE',
  strata: [0xff3b30, 0xff8c1a, 0xffd60a, 0x34c759, 0x0a84ff, 0x4b3bd8, 0xa64fe0],
  grass: 0x46c24a,
  sky: ['#080414', '#1a0a38', '#3a1860', '#120818', '#06040c'],
  background: 0x080414,
  bedrock: 0x241028,
  flecks: true,
};

const CRYSTAL: Biome = {
  name: 'CRYSTAL',
  strata: [0x7ad4d0, 0x4a90b8, 0x6a4aaa, 0x3a2868],
  grass: 0x6ec8b0,
  sky: ['#040814', '#0c1838', '#1a2858', '#080c18', '#04060c'],
  background: 0x040814,
  bedrock: 0x181828,
  flecks: true,
};

const MAGMA: Biome = {
  name: 'MAGMA',
  strata: [0x6a2420, 0x8a2c18, 0xc43c14, 0xff7a18],
  grass: 0x6a4a22,
  sky: ['#0c0406', '#2a0c10', '#4a1810', '#140808', '#080404'],
  background: 0x0c0406,
  bedrock: 0x1a0808,
  flecks: false,
};

const TOXIC: Biome = {
  name: 'TOXIC',
  strata: [0xc6ff4a, 0x7ee02a, 0x3aa82a, 0x1a5a22],
  grass: 0x9aff3a,
  sky: ['#040a04', '#0c2410', '#1a3a14', '#081008', '#040804'],
  background: 0x040a04,
  bedrock: 0x0e1a0c,
  flecks: true,
};

const GOLD: Biome = {
  name: 'GOLD',
  strata: [0xffe066, 0xe0b030, 0xa8742a, 0x5e3a1c],
  grass: 0x8aa43a,
  sky: ['#0a0804', '#241a0a', '#3a2a10', '#100c06', '#080604'],
  background: 0x0a0804,
  bedrock: 0x1e140a,
  flecks: true,
};

/**
 * Named descent that repeats every 10 rounds. The rare biomes take over one
 * slot of a 30-round cycle each: TOXIC replaces the second CLAY round of the
 * second descent (14, 44, ...), GOLD the second CRYSTAL round of the same descent (19, 49, ...).
 */
export function biomeForRound(round: number): Biome {
  const r = Math.max(1, round) - 1;
  const slot = (r % 10) + 1;
  const descent = Math.floor(r / 10) % 3;
  if (slot === 4 && descent === 1) return TOXIC;
  if (slot === 9 && descent === 1) return GOLD;
  if (slot <= 2) return TOPSOIL;
  if (slot <= 4) return CLAY;
  if (slot <= 6) return STONE;
  if (slot === 7) return GEODE;
  if (slot <= 9) return CRYSTAL;
  return MAGMA;
}

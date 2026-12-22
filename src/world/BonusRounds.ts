import { CELL, COLS, DIRT_TOP_ROW, LEFT, RIGHT, ROWS, stratumOfRow, type Dir } from '../core/constants';
import { Rng } from '../core/rng';
import { biomeForRound } from './Biomes';
import type { DirtGrid } from './DirtGrid';
import type { EnemySpawn, GemSpawn } from './Level';

/** Number of boulder models (see RockView). */
const ROCK_SHAPES = 6;
const SHAFT_COL = 6;
const ROCK_SHAPES_N = ROCK_SHAPES;

export type BonusKind =
  | 'harvest'
  | 'gemRush'
  | 'rockConcert'
  | 'ghostQuarry'
  | 'fygarGallery'
  | 'caveIn'
  | 'overdrive'
  | 'rainbow'
  | 'fragile';

export interface BonusSpec {
  kind: BonusKind;
  title: string;
  objective: string;
  /** Play length in ticks (60 Hz). */
  duration: number;
  perfectBonus: number;
  /** Two-line how-to shown on the intro card instead of the title. */
  hint?: [string, string];
}

/** Boulders that grow back over their dirt plugs after they drop. */
export interface QuarryPlan {
  spots: { x: number; y: number; shape: number }[];
  respawn: number;
}

export interface HarvestPlan {
  lanes: number[];
  quota: number;
  speed: number;
  interval: number;
  gold: boolean;
}

/** Timed rock rain: shelves stay intact until the concert tick undermines them. */
export interface ConcertPlan {
  lanes: number[];
  rockRows: number[];
  dropCols: number[];
  firstDrop: number;
  dropInterval: number;
  enemyInterval: number;
  maxEnemies: number;
}

export interface BonusLayout {
  spec: BonusSpec;
  enemies: EnemySpawn[];
  rocks: { x: number; y: number; shape: number }[];
  gems: GemSpawn[];
  spawnX: number;
  spawnY: number;
  startGhosts: boolean;
  startOverdrive: boolean;
  caveIn: boolean;
  fragile: boolean;
  harvest: HarvestPlan | null;
  concert: ConcertPlan | null;
  quarry?: QuarryPlan;
  waves: EnemySpawn[][];
}

const SPECS: Record<BonusKind, Omit<BonusSpec, 'kind'>> = {
  harvest: { title: 'HARVEST FLIGHT', objective: 'PUMP THE VEGGIES', duration: 28 * 60, perfectBonus: 1500 },
  gemRush: { title: 'GEM RUSH', objective: 'DIG UP THE GEMS', duration: 30 * 60, perfectBonus: 2000 },
  rockConcert: { title: 'ROCK CONCERT', objective: 'CRUSH WITH ROCKS', duration: 32 * 60, perfectBonus: 2500 },
  ghostQuarry: {
    title: 'GHOST QUARRY',
    objective: 'HOLD A ROCK, STEP OFF',
    duration: 45 * 60,
    perfectBonus: 2500,
    hint: ['DIG UNDER A ROCK', 'STEP OFF WHEN EYES GATHER'],
  },
  fygarGallery: { title: 'FYGAR GALLERY', objective: 'PUMP FYGARS SIDEWAYS', duration: 32 * 60, perfectBonus: 2500 },
  caveIn: { title: 'CAVE-IN CLIMB', objective: 'CLIMB TO THE SURFACE', duration: 35 * 60, perfectBonus: 3000 },
  overdrive: { title: 'OVERDRIVE ENCORE', objective: 'CLEAR EVERY WAVE', duration: 30 * 60, perfectBonus: 3000 },
  rainbow: { title: 'RAINBOW GEMS', objective: 'COLLECT THE GEMS', duration: 30 * 60, perfectBonus: 2500 },
  fragile: { title: 'FRAGILE TUNNELS', objective: 'GRAB GEMS, KEEP MOVING', duration: 32 * 60, perfectBonus: 2500 },
};

const AFTER: Record<number, BonusKind> = {
  3: 'harvest',
  7: 'gemRush',
  12: 'rockConcert',
  18: 'ghostQuarry',
  25: 'fygarGallery',
  33: 'caveIn',
  42: 'overdrive',
};

/** Rounds that are followed by a named bonus, in order. */
export const BONUS_AFTER_ROUNDS = Object.keys(AFTER).map(Number);
/** From this round on, every TRIAL_EVERY-th round is followed by a biome trial. */
export const TRIAL_FROM = 50;
export const TRIAL_EVERY = 10;

const BIOME_TRIAL: Record<string, BonusKind> = {
  TOPSOIL: 'harvest',
  CLAY: 'gemRush',
  STONE: 'rockConcert',
  GEODE: 'rainbow',
  CRYSTAL: 'fragile',
  MAGMA: 'caveIn',
};

/** Rotation used after round 50 so every biome trial actually appears. Magma cave-in leads. */
const TRIAL_ROTATION: BonusKind[] = ['caveIn', 'harvest', 'gemRush', 'rockConcert', 'rainbow', 'fragile'];

export function specFor(kind: BonusKind): BonusSpec {
  return { kind, ...SPECS[kind] };
}

/** Bonus that follows a just-cleared round, or null if the next numbered round starts. */
export function bonusAfterClear(round: number): BonusKind | null {
  const named = AFTER[round];
  if (named) return named;
  if (round >= TRIAL_FROM && round % TRIAL_EVERY === 0) {
    const mapped = BIOME_TRIAL[biomeForRound(round).name];
    const step = Math.floor((round - TRIAL_FROM) / TRIAL_EVERY);
    return TRIAL_ROTATION[((step % TRIAL_ROTATION.length) + TRIAL_ROTATION.length) % TRIAL_ROTATION.length] ?? mapped ?? 'caveIn';
  }
  return null;
}

function spec(kind: BonusKind, round: number): BonusSpec {
  const s = specFor(kind);
  if (kind === 'harvest' && round > 3) {
    return { ...s, title: round >= 50 ? 'TOPSOIL HARVEST' : s.title, objective: 'PUMP THEM BEFORE THEY LEAVE' };
  }
  if (kind === 'gemRush' && round >= 50) return { ...s, title: 'CLAY GEM RUSH' };
  if (kind === 'rockConcert' && round >= 50) return { ...s, title: 'STONE ROCK CONCERT' };
  if (kind === 'caveIn' && round >= 50) return { ...s, title: 'MAGMA CAVE-IN' };
  if (kind === 'rainbow') return { ...s, title: 'GEODE RAINBOW GEMS' };
  if (kind === 'fragile') return { ...s, title: 'CRYSTAL FRAGILE TUNNELS' };
  return s;
}

function carveShaft(dirt: DirtGrid, fromRow: number, toRow: number): void {
  const a = Math.min(fromRow, toRow);
  const b = Math.max(fromRow, toRow);
  dirt.carveRun(SHAFT_COL, a, SHAFT_COL, b);
}

function placeGems(rng: Rng, dirt: DirtGrid, count: number, blocked: Uint8Array): GemSpawn[] {
  const gems: GemSpawn[] = [];
  const far = (c: number, r: number): boolean =>
    gems.every((g) => Math.max(Math.abs(g.x / CELL - c), Math.abs(g.y / CELL - r)) >= 2);
  for (let n = 0; n < count; n++) {
    for (let attempt = 0; attempt < 500; attempt++) {
      const c = rng.int(0, COLS - 1);
      const r = rng.int(DIRT_TOP_ROW + 1, ROWS - 2);
      if (c === SHAFT_COL && r <= 10) continue;
      if (blocked[r * COLS + c] || dirt.cellOpen(c, r) || !far(c, r)) continue;
      gems.push({ x: c * CELL, y: r * CELL, stratum: stratumOfRow(r) });
      blocked[r * COLS + c] = 1;
      break;
    }
  }
  return gems;
}

function harvestLayout(round: number, dirt: DirtGrid): BonusLayout {
  dirt.reset();
  const later = round > 3;
  const lanes = later ? [3, 6, 9, 12, 15] : [4, 8, 12];
  carveShaft(dirt, 1, 16);
  for (const r of lanes) dirt.carveRun(0, r, COLS - 1, r);
  return {
    spec: spec('harvest', round),
    enemies: [],
    rocks: [],
    gems: [],
    spawnX: SHAFT_COL * CELL,
    spawnY: (later ? 9 : 8) * CELL,
    startGhosts: false,
    startOverdrive: false,
    caveIn: false,
    fragile: false,
    harvest: {
      lanes,
      quota: later ? 12 : 8,
      speed: later ? 1.15 : 0.62,
      interval: later ? 70 : 110,
      gold: later,
    },
    concert: null,
    waves: [],
  };
}

function gemLayout(kind: 'gemRush' | 'rainbow' | 'fragile', round: number, dirt: DirtGrid): BonusLayout {
  const rng = new Rng(round * 4243 + kind.length * 17);
  dirt.reset();
  carveShaft(dirt, 1, 10);
  dirt.carveRun(SHAFT_COL - 2, 9, SHAFT_COL + 2, 9);
  const blocked = new Uint8Array(COLS * ROWS);
  for (let r = 1; r <= 10; r++) blocked[r * COLS + SHAFT_COL] = 1;
  const count = kind === 'rainbow' ? 18 : kind === 'fragile' ? 14 : 16;
  const gems = placeGems(rng, dirt, count, blocked);
  const enemies: EnemySpawn[] =
    kind === 'gemRush'
      ? [{ kind: 'pooka', x: 1 * CELL, y: 15 * CELL, dir: RIGHT }]
      : [];
  if (enemies.length) {
    dirt.carveRun(1, 15, 3, 15);
  }
  return {
    spec: spec(kind, round),
    enemies,
    rocks: [],
    gems,
    spawnX: SHAFT_COL * CELL,
    spawnY: 9 * CELL,
    startGhosts: false,
    startOverdrive: false,
    caveIn: false,
    fragile: kind === 'fragile',
    harvest: null,
    concert: null,
    waves: [],
  };
}

function rockConcertLayout(round: number, dirt: DirtGrid): BonusLayout {
  dirt.reset();
  carveShaft(dirt, 1, 15);
  // Lanes sit one row below each rock shelf so boulders stay supported until the concert drops them.
  const lanes = [6, 9, 12, 15];
  for (const r of lanes) dirt.carveRun(1, r, COLS - 2, r);
  const rocks: BonusLayout['rocks'] = [];
  const shape0 = round % ROCK_SHAPES_N;
  const spots: [number, number][] = [
    [2, 4],
    [5, 4],
    [9, 4],
    [12, 4],
    [3, 7],
    [10, 7],
  ];
  spots.forEach(([c, r], i) => rocks.push({ x: c * CELL, y: r * CELL, shape: (shape0 + i) % ROCK_SHAPES_N }));
  const enemies: EnemySpawn[] = [
    { kind: 'pooka', x: 2 * CELL, y: 6 * CELL, dir: RIGHT },
    { kind: 'pooka', x: 11 * CELL, y: 6 * CELL, dir: LEFT },
    { kind: 'pooka', x: 3 * CELL, y: 9 * CELL, dir: RIGHT },
    { kind: 'pooka', x: 10 * CELL, y: 9 * CELL, dir: LEFT },
    { kind: 'pooka', x: 4 * CELL, y: 12 * CELL, dir: RIGHT },
    { kind: 'pooka', x: 9 * CELL, y: 12 * CELL, dir: LEFT },
  ];
  return {
    spec: spec('rockConcert', round),
    enemies,
    rocks,
    gems: [],
    spawnX: SHAFT_COL * CELL,
    spawnY: 15 * CELL,
    startGhosts: false,
    startOverdrive: false,
    caveIn: false,
    fragile: false,
    harvest: null,
    concert: {
      lanes,
      rockRows: [4, 7, 10],
      dropCols: [2, 4, 5, 8, 9, 11, 3, 10, 1, 12],
      firstDrop: 80,
      dropInterval: 108,
      enemyInterval: 150,
      maxEnemies: 6,
    },
    waves: [],
  };
}

function ghostQuarryLayout(round: number, dirt: DirtGrid): BonusLayout {
  // One gallery with a boulder over each dirt plug. Eyes home in on the hero and
  // only a falling rock can stop them, so he holds a rock up from its plug until
  // they pile onto him, then walks on and lets it drop behind him.
  dirt.reset();
  const lane = 13;
  dirt.carveRun(0, lane, COLS - 1, lane);
  const spots = [1, 3, 5, 8, 10, 12].map((c, i) => ({
    x: c * CELL,
    y: (lane - 1) * CELL,
    shape: (round + i) % ROCK_SHAPES_N,
  }));
  for (const s of spots) dirt.fillBox(s.x, s.y + CELL);
  const enemies: EnemySpawn[] = [
    { kind: 'pooka', x: 1 * CELL, y: 4 * CELL, dir: RIGHT },
    { kind: 'fygar', x: 12 * CELL, y: 5 * CELL, dir: LEFT },
    { kind: 'pooka', x: 7 * CELL, y: 3 * CELL, dir: RIGHT },
    { kind: 'pooka', x: 2 * CELL, y: 17 * CELL, dir: RIGHT },
    { kind: 'fygar', x: 11 * CELL, y: 17 * CELL, dir: LEFT },
  ];
  return {
    spec: spec('ghostQuarry', round),
    enemies,
    rocks: spots.map((s) => ({ ...s })),
    gems: [],
    spawnX: SHAFT_COL * CELL,
    spawnY: lane * CELL,
    startGhosts: true,
    startOverdrive: false,
    caveIn: false,
    fragile: false,
    harvest: null,
    concert: null,
    quarry: { spots, respawn: 90 },
    waves: [],
  };
}

function fygarGalleryLayout(round: number, dirt: DirtGrid): BonusLayout {
  dirt.reset();
  carveShaft(dirt, 1, 15);
  const rows = [4, 7, 10, 13];
  for (const r of rows) {
    dirt.carveRun(0, r, 5, r);
    dirt.carveRun(7, r, COLS - 1, r);
  }
  const enemies: EnemySpawn[] = [];
  rows.forEach((r, i) => {
    const left = i % 2 === 0;
    enemies.push({
      kind: 'fygar',
      x: (left ? 2 : 11) * CELL,
      y: r * CELL,
      dir: (left ? RIGHT : LEFT) as Dir,
    });
  });
  enemies.push({ kind: 'fygar', x: 1 * CELL, y: 7 * CELL, dir: RIGHT });
  enemies.push({ kind: 'fygar', x: 12 * CELL, y: 10 * CELL, dir: LEFT });
  return {
    spec: spec('fygarGallery', round),
    enemies,
    rocks: [{ x: 4 * CELL, y: 5 * CELL, shape: round % ROCK_SHAPES_N }],
    gems: [],
    spawnX: SHAFT_COL * CELL,
    spawnY: 10 * CELL,
    startGhosts: false,
    startOverdrive: false,
    caveIn: false,
    fragile: false,
    harvest: null,
    concert: null,
    waves: [],
  };
}

function caveInLayout(round: number, dirt: DirtGrid): BonusLayout {
  const rng = new Rng(round * 9001 + 4);
  dirt.reset();
  const spawnY = (ROWS - 2) * CELL;
  dirt.carveBox(SHAFT_COL * CELL, spawnY);
  dirt.carveBox(SHAFT_COL * CELL, spawnY - CELL);
  const blocked = new Uint8Array(COLS * ROWS);
  blocked[(ROWS - 2) * COLS + SHAFT_COL] = 1;
  blocked[(ROWS - 3) * COLS + SHAFT_COL] = 1;
  const gems = placeGems(rng, dirt, 8, blocked);
  return {
    spec: spec('caveIn', round),
    enemies: [],
    rocks: [],
    gems,
    spawnX: SHAFT_COL * CELL,
    spawnY,
    startGhosts: false,
    startOverdrive: false,
    caveIn: true,
    fragile: false,
    harvest: null,
    concert: null,
    waves: [],
  };
}

function wave(kinds: Array<'pooka' | 'fygar'>, row: number): EnemySpawn[] {
  return kinds.map((kind, i) => ({
    kind,
    x: (1 + i * 3) * CELL,
    y: row * CELL,
    dir: i % 2 === 0 ? RIGHT : LEFT,
  }));
}

function overdriveLayout(round: number, dirt: DirtGrid): BonusLayout {
  dirt.reset();
  carveShaft(dirt, 1, 14);
  dirt.carveRun(1, 5, COLS - 2, 5);
  dirt.carveRun(1, 9, COLS - 2, 9);
  dirt.carveRun(1, 13, COLS - 2, 13);
  const waves = [
    wave(['pooka', 'pooka', 'pooka'], 5),
    wave(['pooka', 'fygar', 'pooka', 'fygar'], 9),
    wave(['fygar', 'pooka', 'fygar', 'pooka'], 13),
  ];
  return {
    spec: spec('overdrive', round),
    enemies: waves[0],
    rocks: [
      { x: 3 * CELL, y: 7 * CELL, shape: 1 },
      { x: 10 * CELL, y: 11 * CELL, shape: 4 },
    ],
    gems: [],
    spawnX: SHAFT_COL * CELL,
    spawnY: 9 * CELL,
    startGhosts: false,
    startOverdrive: true,
    caveIn: false,
    fragile: false,
    harvest: null,
    concert: null,
    waves,
  };
}

/** Lay out a bonus field. `round` is the numbered round just cleared. */
export function generateBonus(kind: BonusKind, round: number, dirt: DirtGrid): BonusLayout {
  switch (kind) {
    case 'harvest':
      return harvestLayout(round, dirt);
    case 'gemRush':
      return gemLayout('gemRush', round, dirt);
    case 'rainbow':
      return gemLayout('rainbow', round, dirt);
    case 'fragile':
      return gemLayout('fragile', round, dirt);
    case 'rockConcert':
      return rockConcertLayout(round, dirt);
    case 'ghostQuarry':
      return ghostQuarryLayout(round, dirt);
    case 'fygarGallery':
      return fygarGalleryLayout(round, dirt);
    case 'caveIn':
      return caveInLayout(round, dirt);
    case 'overdrive':
      return overdriveLayout(round, dirt);
  }
}

export function harvestPoints(round: number, gold: boolean): number {
  const base = 200 + Math.min(round, 20) * 20;
  return gold ? base * 4 : base;
}

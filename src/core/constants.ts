export const COLS = 14;
export const ROWS = 18;
/** Logical pixels per grid cell (like the 16px arcade tiles). */
export const CELL = 16;
/** Sub-cell carving resolution in logical pixels. */
export const SUB = 1;
/** Dirt left on each side of a dug 16px box, so parallel tunnels keep a thin wall between them. */
export const MARGIN = 1;
export const FIELD_W = COLS * CELL;
export const FIELD_H = ROWS * CELL;
/** Rows 0-1 are sky; row 1 is the walkable surface. Dirt starts at row 2. */
export const SURFACE_ROW = 1;
export const DIRT_TOP_ROW = 2;

export const TICK_HZ = 60;
export const STEP = 1 / TICK_HZ;

export type Dir = 0 | 1 | 2 | 3;
export const RIGHT: Dir = 0;
export const UP: Dir = 1;
export const LEFT: Dir = 2;
export const DOWN: Dir = 3;
export const DX = [1, 0, -1, 0] as const;
export const DY = [0, -1, 0, 1] as const;
export const opposite = (d: Dir): Dir => ((d + 2) % 4) as Dir;
export const isHoriz = (d: Dir): boolean => d === RIGHT || d === LEFT;
export const perpendicular = (a: Dir, b: Dir): boolean => (a + b) % 2 === 1;

export const START_X = 6 * CELL;
export const START_Y = 9 * CELL;

export const PLAYER_SPEED = 0.7;
/** Hero speed while carving new dirt; slower than walking an open tunnel. */
export const PLAYER_DIG_SPEED = 0.46;
/** Faster than a digging hero so a Pooka can catch him in a fresh tunnel. */
export const POOKA_SPEED = 0.52;
export const FYGAR_SPEED = 0.38;
export const VERT_SPEED_MUL = 1.12;
export const SURFACE_SPEED_MUL = 0.72;
export const GHOST_SPEED_MUL = 0.78;
/** Per-round enemy speed creep. */
export const ENEMY_ROUND_SPEED_STEP = 0.018;
/** Enemy round creep stops here; every later round runs at this pace. */
export const ENEMY_SPEED_CAP_ROUND = 20;
/** Extra enemy speed gained over the first in-round minute. */
export const ENEMY_TIME_RAMP = 0.12;
/** From this round, leftover Fygars hunt for a while before they still try to escape. */
export const FYGAR_HUNT_ROUND = 12;
/** Last-Fygar hunt window on later rounds, in ticks. */
export const FYGAR_HUNT_TICKS = 480;
/** Dirt-escape heading of the last enemy: up and toward the left exit. */
export const FLEE_EXIT_DEG = 25;
export const POP_POINTS = [200, 300, 400, 500];
export const ROCK_POINTS = [0, 1000, 2500, 4000, 6000, 8000, 10000, 12000, 15000];
export const BONUS_POINTS = [400, 600, 800, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000];
export const EXTRA_LIFE_AT = 10000;
export const EXTRA_LIFE_EVERY = 40000;

/** Logical pixel x -> world units (one cell = one unit, field centered). */
export const toWorldX = (px: number): number => px / CELL - COLS / 2;
export const toWorldY = (py: number): number => ROWS / 2 - py / CELL;

export const stratumOfRow = (row: number): number =>
  row < DIRT_TOP_ROW ? 0 : Math.min(3, Math.floor((row - DIRT_TOP_ROW) / 4));

export interface Box {
  x: number;
  y: number;
}

/** Overlap test for two 16x16 boxes, each shrunk by `shrink` px per side. */
export function boxesOverlap(a: Box, b: Box, shrink = 0): boolean {
  const s = CELL - shrink * 2;
  const ax = a.x + shrink;
  const ay = a.y + shrink;
  const bx = b.x + shrink;
  const by = b.y + shrink;
  return ax < bx + s && ax + s > bx && ay < by + s && ay + s > by;
}

import { VoxelSculpt, type Voxel } from '../VoxelModel';

// True-3D voxel characters. Grid is y-up, centered on the cell (feet near
// y = -9 at 0.05 units/voxel), +x is the facing direction, +z faces the camera.

export const HERO_COLORS = {
  hat: 0xffc62a,
  brim: 0xe0901a,
  lampHousing: 0x7c8494,
  lamp: 0xfffbe0,
  skin: 0xffc79a,
  cheek: 0xff9a80,
  eye: 0x1a1a26,
  shirt: 0xe8523a,
  overalls: 0x1ea08c,
  buckle: 0xffd84a,
  glove: 0xfff0c8,
  boot: 0x5a3a22,
  tank: 0xc4ccd8,
  tankCap: 0xe8523a,
  nozzle: 0x8a94a8,
} as const;

export function heroVoxels(frame: 0 | 1): Voxel[] {
  const C = HERO_COLORS;
  const s = new VoxelSculpt();

  // Legs and boots; the raised leg swaps each frame.
  const legX = frame === 0 ? [1, -2] : [-2, 1];
  const lift = frame === 0 ? [0, 1] : [1, 0];
  [2, -2].forEach((zc, i) => {
    const x0 = legX[i];
    const z0 = zc > 0 ? 1 : -2;
    const y0 = -9 + lift[i];
    s.box(x0, y0, z0, x0 + 2, y0 + 1, z0 + 1, C.boot);
    s.box(x0, y0 + 2, z0, x0 + 1, -5, z0 + 1, C.overalls);
  });

  // Torso: overalls with a bib over a shirt, softened corners.
  s.box(-3, -5, -3, 3, 0, 3, (x, y, z) => {
    if (Math.abs(x) === 3 && Math.abs(z) === 3) return null;
    if (y <= -3) return C.overalls;
    return x >= 2 && Math.abs(z) <= 2 ? C.overalls : C.shirt;
  });
  s.set(3, -1, 2, C.buckle);
  s.set(3, -1, -2, C.buckle);

  // Air tank on the back.
  s.box(-6, -5, -2, -4, 0, 2, (x, _y, z) => ((x === -6 || x === -4) && Math.abs(z) === 2 ? null : C.tank));
  s.box(-5, 1, -1, -5, 1, 1, C.tankCap);

  // Near arm reaches forward with the pump nozzle; far arm swings.
  s.box(0, -1, 4, 2, 0, 4, C.shirt);
  s.box(3, -2, 3, 4, -1, 4, C.glove);
  s.box(5, -2, 3, 6, -2, 3, C.nozzle);
  s.set(7, -2, 3, C.lampHousing);
  const swing = frame === 0 ? 1 : -1;
  s.box(-1, -1, -4, 0, 0, -4, C.shirt);
  s.box(-1 + swing, -3, -4, swing, -2, -4, C.glove);

  // Head, face, and a stepped hard-hat dome with an overhanging brim.
  s.ellipsoid(0.5, 3.5, 0, 4.2, 3.6, 4.1, C.skin, (_x, y) => y >= 1 && y < 6);
  for (const z of [-1, 1]) {
    s.paint('+x', 4, z, C.eye);
    s.paint('+x', 5, z, C.eye);
  }
  s.paint('+x', 3, 3, C.cheek);
  s.paint('+x', 3, -3, C.cheek);
  s.paint('+x', 3, 0, C.skin, 1);
  s.ellipsoid(0, 6, 0, 5.6, 1, 5.6, C.brim, (x, y) => y === 6 && x < 6);
  s.ellipsoid(0.8, 6, 0, 6.3, 1, 5.2, C.brim, (x, y) => y === 6 && x > 0);
  s.ellipsoid(0, 6, 0, 4.9, 3.4, 4.8, (_x, _y, z) => (z === 0 ? C.brim : C.hat), (_x, y) => y >= 7);
  s.box(4, 7, -1, 4, 8, 1, C.lampHousing);
  s.box(5, 7, 0, 5, 8, 0, C.lamp);

  return s.voxels();
}

export const PUFF_COLORS = {
  body: 0x9a52f0,
  belly: 0xd8b8ff,
  eyeWhite: 0xffffff,
  pupil: 0x161624,
  horn: 0xffa030,
  cheek: 0xff7ac8,
  feet: 0xffa030,
  mouth: 0x3a1450,
} as const;

/** Round burrowing puffball: a stepped sphere with big eyes, horn nubs, and stubby feet. */
export function puffVoxels(frame: 0 | 1): Voxel[] {
  const C = PUFF_COLORS;
  const s = new VoxelSculpt();
  s.ellipsoid(0, 0.5, 0, 7.2, 7, 5.6, (x, y) => (x >= 2 && y <= -2 ? C.belly : C.body));

  // Bulging eyes: 3x3 whites with tall pupils looking forward.
  for (const pz of [-2, 2]) {
    for (let z = pz - 1; z <= pz + 1; z++) for (let y = 1; y <= 3; y++) s.paint('+x', y, z, C.eyeWhite, 1);
    s.paint('+x', 1, pz, C.pupil);
    s.paint('+x', 2, pz, C.pupil);
  }
  s.paint('+x', -1, 4, C.cheek);
  s.paint('+x', -1, -4, C.cheek);
  for (let z = -1; z <= 1; z++) s.paint('+x', -2, z, C.mouth);

  // Horn nubs.
  for (const z of [-3, 3]) {
    s.box(0, 6, z, 1, 7, z, C.horn);
    s.set(1, 8, z, C.horn);
  }

  // Feet alternate forward/back.
  const fx = frame === 0 ? [1, -2] : [-2, 1];
  [2, -2].forEach((zc, i) => {
    const z0 = zc > 0 ? 1 : -3;
    s.box(fx[i], -8, z0, fx[i] + 2, -7, z0 + 2, C.feet);
  });

  return s.voxels();
}

export const DRAKE_COLORS = {
  body: 0x22b5c9,
  dark: 0x1680a0,
  belly: 0xfff0c0,
  spike: 0x3050d8,
  eye: 0xffe14a,
  pupil: 0x10101a,
  mouth: 0x8a1a3a,
  nostril: 0x0c4050,
} as const;

/** Model coordinates of the drake's mouth (voxels, y-up), where its fire starts. */
export const DRAKE_MOUTH = { x: 9, y: 0 } as const;

/** Long-snouted salamander with a spiked back, bulging side eyes, and a curling tail. */
export function drakeVoxels(frame: 0 | 1): Voxel[] {
  const C = DRAKE_COLORS;
  const s = new VoxelSculpt();
  const skin = (_x: number, y: number): number => (y <= -3 ? C.belly : C.body);

  // Tail sways between frames.
  const tw = frame === 0 ? 0 : 1;
  s.ellipsoid(-6, -1.5, 0, 2.4, 2, 2.2, skin);
  s.ellipsoid(-8, -0.5 + tw, 0, 1.6, 1.5, 1.5, C.body);
  s.ellipsoid(-9, 1 + tw, 0, 1, 1.2, 1, C.dark);

  s.ellipsoid(-0.5, -1, 0, 5.5, 3.8, 4, skin);
  s.ellipsoid(4.5, 2, 0, 3.8, 3.8, 3.8, (x, y) => (y <= 0 && x >= 4 ? C.belly : C.body));
  s.ellipsoid(7.4, 0.5, 0, 2.4, 2.2, 2.8, (_x, y) => (y < 0 ? C.belly : C.body));
  // Mouth line around the snout.
  for (let x = 6; x <= 10; x++) for (let z = -4; z <= 4; z++) if (s.has(x, 0, z)) s.set(x, 0, z, C.mouth);
  s.set(9, 2, 1, C.nostril);
  s.set(9, 2, -1, C.nostril);

  // Bulging eyes on both sides of the head, with vertical slit pupils.
  for (const side of ['+z', '-z'] as const) {
    for (let x = 4; x <= 6; x++) for (let y = 3; y <= 5; y++) s.paint(side, x, y, C.eye, 1);
    for (let y = 3; y <= 5; y++) s.paint(side, 6, y, C.pupil);
  }

  // Spikes down the spine.
  for (const [x, h] of [
    [-5, 1],
    [-3, 2],
    [-1, 2],
    [1, 2],
    [3, 1],
    [5, 1],
  ] as const) {
    let top = -10;
    for (let y = 10; y >= -10; y--)
      if (s.has(x, y, 0)) {
        top = y;
        break;
      }
    for (let k = 1; k <= h; k++) s.set(x, top + k, 0, C.spike);
    s.set(x, top + 1, 1, C.spike);
    s.set(x, top + 1, -1, C.spike);
  }

  // Four stubby legs; diagonal pairs step together.
  const fwd = frame === 0 ? 1 : -1;
  for (const [lx, z, f] of [
    [-4, 3, fwd],
    [2, 3, -fwd],
    [-4, -3, -fwd],
    [2, -3, fwd],
  ] as const) {
    const x0 = lx + (f > 0 ? 1 : 0);
    s.box(x0, -5, z > 0 ? z - 1 : z, x0 + 1, -4, z > 0 ? z : z + 1, C.body);
    s.box(x0, -6, z > 0 ? z - 1 : z, x0 + 2, -6, z > 0 ? z : z + 1, C.dark);
  }

  return s.voxels();
}

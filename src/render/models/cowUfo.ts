import { VoxelSculpt, type Voxel } from '../VoxelModel';

export const COW_COLORS = {
  hide: 0xf4f0e4,
  spot: 0x2a2420,
  hoof: 0x3a2a22,
  snout: 0xf0a0b0,
  horn: 0xe8d8a0,
  eye: 0x1a1420,
  ear: 0xe8c8b0,
  udder: 0xf0b8c4,
} as const;

export const UFO_COLORS = {
  hull: 0x8aa0b8,
  rim: 0xc8d8e8,
  dome: 0x7ef0ff,
  domeDark: 0x2a88a8,
  light: 0xffe14a,
  lightAlt: 0xff4ad0,
  belly: 0x4a5a70,
} as const;

/** Small dairy cow. Frame 0/1 walk, frame 2 grazes with the head down. +x is facing. */
export function cowVoxels(frame: 0 | 1 | 2): Voxel[] {
  const C = COW_COLORS;
  const s = new VoxelSculpt();
  const graze = frame === 2;
  const step = frame === 1 ? 1 : 0;

  // Barrel body with a couple of dark patches.
  s.ellipsoid(0, -1, 0, 5.2, 3.2, 3.1, (x, y, z) => {
    if (x >= -1 && x <= 1 && y >= -1 && z >= 1) return C.spot;
    if (x <= -2 && y <= -2 && z <= 0) return C.spot;
    return C.hide;
  });
  s.box(-1, -4, -1, 1, -3, 1, C.udder);

  // Head and snout; grazing drops the neck toward the grass.
  const hx = graze ? 6 : 5.4;
  const hy = graze ? -3.2 : 1.2;
  s.ellipsoid(hx, hy, 0, 2.6, 2.3, 2.2, C.hide);
  s.ellipsoid(hx + 2.1, hy - 0.6, 0, 1.5, 1.2, 1.6, C.snout);
  s.set(Math.round(hx + 1), Math.round(hy + 1), 2, C.eye);
  s.set(Math.round(hx + 1), Math.round(hy + 1), -2, C.eye);
  s.box(Math.round(hx - 1), Math.round(hy + 2), 2, Math.round(hx), Math.round(hy + 2), 3, C.ear);
  s.box(Math.round(hx - 1), Math.round(hy + 2), -3, Math.round(hx), Math.round(hy + 2), -2, C.ear);
  if (!graze) {
    s.set(Math.round(hx), Math.round(hy + 3), 1, C.horn);
    s.set(Math.round(hx), Math.round(hy + 3), -1, C.horn);
  } else {
    s.box(3, -1, -1, 5, 1, 1, C.hide);
  }

  // Tail flicks between walk frames.
  const tw = frame === 1 ? 1 : 0;
  s.box(-6, 0, 0, -6, 1 + tw, 0, C.hide);
  s.set(-7, 1 + tw, 0, C.spot);

  // Four stubby legs; diagonal pairs swap on the walk cycle.
  const legs: [number, number, number][] = [
    [-3, 2, step],
    [2, 2, 1 - step],
    [-3, -2, 1 - step],
    [2, -2, step],
  ];
  for (const [lx, z, lift] of legs) {
    const y0 = graze ? -6 : -6 + lift;
    s.box(lx, y0, z > 0 ? 1 : -2, lx + 1, -4, z > 0 ? 2 : -1, C.hide);
    s.box(lx, y0 - 1, z > 0 ? 1 : -2, lx + 1, y0 - 1, z > 0 ? 2 : -1, C.hoof);
  }

  return s.voxels();
}

/** Saucer with a glass dome, rim lights, and a darker belly hatch. */
export function ufoVoxels(): Voxel[] {
  const C = UFO_COLORS;
  const s = new VoxelSculpt();
    s.ellipsoid(0, 0, 0, 8.4, 1.8, 8.4, (_x, y) => (y <= -1 ? C.belly : y >= 1 ? C.rim : C.hull));
  s.ellipsoid(0, 2.2, 0, 3.6, 2.6, 3.6, (_x, y) => (y >= 3 ? C.dome : C.domeDark));
  s.box(-1, -2, -1, 1, -2, 1, C.belly);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = Math.round(Math.cos(a) * 7.2);
    const z = Math.round(Math.sin(a) * 7.2);
    s.set(x, 0, z, i % 2 === 0 ? C.light : C.lightAlt);
  }
  return s.voxels();
}

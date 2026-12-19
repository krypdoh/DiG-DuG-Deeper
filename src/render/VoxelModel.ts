import * as THREE from 'three';

export type Palette = Record<string, number>;

export interface Voxel {
  x: number;
  y: number;
  z: number;
  c: number;
}

export interface Sprite {
  rows: readonly string[];
  palette: Palette;
}

export const unitBox = new THREE.BoxGeometry(1, 1, 1);

/**
 * Turns a 2D char-grid sprite into voxels with a "puffy" extrusion: pixels
 * deeper inside the silhouette get thicker, so the sprite reads correctly
 * head-on but has rounded volume from the tilted camera.
 */
export function spriteVoxels(sprite: Sprite, maxDepth = 7, flat = false): Voxel[] {
  const rows = sprite.rows;
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const filled = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && y < h && x < rows[y].length && rows[y][x] !== '.' && rows[y][x] !== ' ';

  const dist = new Int32Array(w * h).fill(-1);
  const queue: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!filled(x, y)) continue;
      if (!filled(x + 1, y) || !filled(x - 1, y) || !filled(x, y + 1) || !filled(x, y - 1)) {
        dist[y * w + x] = 1;
        queue.push(y * w + x);
      }
    }
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const i = queue[qi];
    const x = i % w;
    const y = (i / w) | 0;
    const nbrs: [number, number][] = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ];
    for (const [nx, ny] of nbrs) {
      if (!filled(nx, ny)) continue;
      const j = ny * w + nx;
      if (dist[j] === -1) {
        dist[j] = dist[i] + 1;
        queue.push(j);
      }
    }
  }

  const out: Voxel[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!filled(x, y)) continue;
      const c = sprite.palette[rows[y][x]];
      if (c === undefined) continue;
      const di = dist[y * w + x];
      const d = flat ? maxDepth : Math.min(maxDepth, 2 * di + 1);
      const half = (d - 1) / 2;
      for (let k = 0; k < d; k++) {
        // Interior voxels are never visible; keep only the front/back shell.
        if (k !== 0 && k !== d - 1 && di > 1) continue;
        out.push({ x, y, z: k - half, c });
      }
    }
  }
  return out;
}

/**
 * Build one InstancedMesh from voxels, centered on the voxel bounds unless an
 * explicit grid-space center is given. Grid y grows downward.
 */
export function voxelMesh(
  voxels: readonly Voxel[],
  size: number,
  material: THREE.Material,
  center?: { x: number; y: number },
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(unitBox, material, Math.max(1, voxels.length));
  mesh.count = voxels.length;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const v of voxels) {
    minX = Math.min(minX, v.x);
    maxX = Math.max(maxX, v.x);
    minY = Math.min(minY, v.y);
    maxY = Math.max(maxY, v.y);
  }
  const cx = center ? center.x : (minX + maxX) / 2;
  const cy = center ? center.y : (minY + maxY) / 2;
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  voxels.forEach((v, i) => {
    m.makeScale(size, size, size);
    m.setPosition((v.x - cx) * size, (cy - v.y) * size, v.z * size);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.setHex(v.c));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

export function spriteMesh(sprite: Sprite, size: number, material: THREE.Material, maxDepth = 7): THREE.InstancedMesh {
  return voxelMesh(spriteVoxels(sprite, maxDepth), size, material);
}

type ColorFn = number | ((x: number, y: number, z: number) => number | null);

/**
 * Procedural 3D voxel sculpting in a y-up integer grid centered on the model
 * origin (+x = facing, +z = toward the camera). Shapes overwrite earlier ones.
 */
export class VoxelSculpt {
  private readonly cells = new Map<string, Voxel>();

  private static key(x: number, y: number, z: number): string {
    return `${x},${y},${z}`;
  }

  has(x: number, y: number, z: number): boolean {
    return this.cells.has(VoxelSculpt.key(x, y, z));
  }

  set(x: number, y: number, z: number, c: ColorFn): void {
    const col = typeof c === 'number' ? c : c(x, y, z);
    if (col === null) return;
    this.cells.set(VoxelSculpt.key(x, y, z), { x, y, z, c: col });
  }

  remove(x: number, y: number, z: number): void {
    this.cells.delete(VoxelSculpt.key(x, y, z));
  }

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: ColorFn): void {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) this.set(x, y, z, c);
  }

  /** Voxels whose centers fall inside the ellipsoid; `keep` optionally clips it. */
  ellipsoid(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    c: ColorFn,
    keep?: (x: number, y: number, z: number) => boolean,
  ): void {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
        for (let z = Math.floor(cz - rz); z <= Math.ceil(cz + rz); z++) {
          const dx = (x - cx) / rx;
          const dy = (y - cy) / ry;
          const dz = (z - cz) / rz;
          if (dx * dx + dy * dy + dz * dz > 1) continue;
          if (keep && !keep(x, y, z)) continue;
          this.set(x, y, z, c);
        }
      }
    }
  }

  /** Recolor the outermost voxel along an axis ('+x' = front surface, '+z' = near side, ...). */
  paint(axis: '+x' | '-x' | '+z' | '-z' | '+y', a: number, b: number, c: number, raise = 0): void {
    const sign = axis[0] === '+' ? 1 : -1;
    for (let i = 0; i <= 40; i++) {
      const t = sign * (20 - i);
      const [x, y, z] = axis[1] === 'x' ? [t, a, b] : axis[1] === 'z' ? [a, b, t] : [a, t, b];
      if (!this.has(x, y, z)) continue;
      this.set(x, y, z, c);
      for (let k = 1; k <= raise; k++) {
        const d = sign * k;
        if (axis[1] === 'x') this.set(x + d, y, z, c);
        else if (axis[1] === 'z') this.set(x, y, z + d, c);
        else this.set(x, y + d, z, c);
      }
      return;
    }
  }

  /** Surface voxels only (interior culled), converted to the y-down grid voxelMesh expects. */
  voxels(): Voxel[] {
    const out: Voxel[] = [];
    for (const v of this.cells.values()) {
      const { x, y, z } = v;
      const buried =
        this.has(x + 1, y, z) &&
        this.has(x - 1, y, z) &&
        this.has(x, y + 1, z) &&
        this.has(x, y - 1, z) &&
        this.has(x, y, z + 1) &&
        this.has(x, y, z - 1);
      if (!buried) out.push({ x, y: -y, z, c: v.c });
    }
    return out;
  }
}

export function lambert(emissive = 0x000000): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color: 0xffffff, emissive });
}

/** Scale a color's brightness by a factor. */
export function shade(hex: number, f: number): number {
  const cr = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 255) * f)));
  const cg = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 255) * f)));
  const cb = Math.min(255, Math.max(0, Math.round((hex & 255) * f)));
  return (cr << 16) | (cg << 8) | cb;
}

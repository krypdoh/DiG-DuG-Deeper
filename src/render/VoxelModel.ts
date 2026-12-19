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

/** Build one InstancedMesh from voxels, centered on the voxel bounds. Grid y grows downward. */
export function voxelMesh(voxels: readonly Voxel[], size: number, material: THREE.Material): THREE.InstancedMesh {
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
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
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

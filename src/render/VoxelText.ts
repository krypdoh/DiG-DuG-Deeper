import * as THREE from 'three';
import { ADVANCE, GLYPH_H, GLYPH_W, glyph } from '../ui/PixelFont';
import { shade, unitBox, type Voxel } from './VoxelModel';

/** Voxels for a string in the 5x7 pixel font; `colorFor(row)` lets callers grade colors per row. */
export function textVoxels(text: string, depth: number, colorFor: (row: number, col: number) => number): Voxel[] {
  const out: Voxel[] = [];
  for (let i = 0; i < text.length; i++) {
    const g = glyph(text[i]);
    for (let y = 0; y < GLYPH_H; y++) {
      for (let x = 0; x < GLYPH_W; x++) {
        if (!g[y][x]) continue;
        const gx = i * ADVANCE + x;
        const c = colorFor(y, gx);
        for (let z = 0; z < depth; z++) out.push({ x: gx, y, z: -z, c: z === 0 ? c : shade(c, 0.55) });
      }
    }
  }
  return out;
}

/** A voxel text mesh centered on its origin; `left` anchors the first glyph there instead. */
function textMesh(text: string, color: number, size: number, left = false): THREE.InstancedMesh {
  const vox = textVoxels(text, 2, () => color);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
  const mesh = new THREE.InstancedMesh(unitBox, mat, Math.max(1, vox.length));
  const w = text.length * ADVANCE - 1;
  const ox = left ? 0 : w / 2;
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  vox.forEach((v, i) => {
    m.makeScale(size, size, size);
    m.setPosition((v.x - ox) * size, (GLYPH_H / 2 - v.y) * size, v.z * size);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, col.setHex(v.c));
  });
  mesh.frustumCulled = false;
  return mesh;
}

/** Steady in-scene text (attract names and point values). Positions are logical pixels. */
export interface SceneLabel {
  text: string;
  px: number;
  py: number;
  color: number;
  /** World units per font pixel. */
  size: number;
  left?: boolean;
}

/** Keeps one mesh per distinct label so per-frame `set` calls cost nothing when unchanged. */
export class Labels {
  readonly group = new THREE.Group();
  private readonly meshes = new Map<string, THREE.InstancedMesh>();

  set(list: readonly SceneLabel[], toWorld: (px: number, py: number) => [number, number]): void {
    const keep = new Set<string>();
    for (const l of list) {
      const key = `${l.text}|${l.px}|${l.py}|${l.color}|${l.size}|${l.left ? 1 : 0}`;
      keep.add(key);
      if (this.meshes.has(key)) continue;
      const mesh = textMesh(l.text, l.color, l.size, l.left);
      const [x, y] = toWorld(l.px, l.py);
      mesh.position.set(x, y, 0.75);
      this.meshes.set(key, mesh);
      this.group.add(mesh);
    }
    for (const [key, mesh] of this.meshes) {
      if (keep.has(key)) continue;
      this.group.remove(mesh);
      mesh.dispose();
      (mesh.material as THREE.Material).dispose();
      this.meshes.delete(key);
    }
  }
}

/** Floating voxel score numbers that rise and fade out. */
export class Popups {
  readonly group = new THREE.Group();
  private items: { mesh: THREE.InstancedMesh; life: number; vy: number }[] = [];

  add(x: number, y: number, text: string, color: number): void {
    const mesh = textMesh(text, color, 0.075);
    // Stack popups spawned close together so simultaneous scores stay readable.
    const recent = this.items.filter((i) => i.life > 58 && Math.abs(i.mesh.position.x - x) < 2).length;
    mesh.position.set(x, y + recent * 0.6, 0.75);
    this.group.add(mesh);
    this.items.push({ mesh, life: 70, vy: 0.025 });
  }

  update(): void {
    for (const it of this.items) {
      it.life--;
      it.mesh.position.y += it.vy;
      it.vy *= 0.93;
      const t = it.life / 70;
      const s = t > 0.85 ? 1 + (t - 0.85) * 4 : 1;
      it.mesh.scale.setScalar(s);
      (it.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, t * 3);
    }
    for (const it of this.items.filter((i) => i.life <= 0)) {
      this.group.remove(it.mesh);
      it.mesh.dispose();
      (it.mesh.material as THREE.Material).dispose();
    }
    this.items = this.items.filter((i) => i.life > 0);
  }
}

import * as THREE from 'three';
import { DOWN, DX, DY, LEFT, UP, toWorldX, toWorldY } from '../core/constants';
import type { Enemy } from '../entities/Enemy';
import type { Fygar } from '../entities/Fygar';
import type { Player } from '../entities/Player';
import type { Pickup } from '../entities/Bonus';
import type { Rock } from '../entities/Rock';
import { lambert, spriteMesh, unitBox, voxelMesh, type Voxel } from './VoxelModel';
import {
  FYGAR_A,
  FYGAR_B,
  GHOST_EYES,
  HARPOON_TIP,
  HERO_A,
  HERO_B,
  PICK,
  POOKA_A,
  POOKA_B,
  VEGETABLE_SPRITES,
} from './models/sprites';

const CHAR_VOX = 0.074;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function interp(e: { x: number; y: number; px: number; py: number }, a: number): [number, number] {
  return [toWorldX(lerp(e.px, e.x, a) + 8), toWorldY(lerp(e.py, e.y, a) + 8)];
}

export interface View {
  readonly root: THREE.Object3D;
  dispose(): void;
}

function disposeTree(o: THREE.Object3D): void {
  o.traverse((c) => {
    if (c instanceof THREE.InstancedMesh) c.dispose();
    if (c instanceof THREE.Mesh) {
      const m = c.material;
      if (Array.isArray(m)) m.forEach((x) => x.dispose());
      else m.dispose();
    }
  });
}

export class HeroView implements View {
  readonly root = new THREE.Group();
  private readonly flip = new THREE.Group();
  private readonly a: THREE.InstancedMesh;
  private readonly b: THREE.InstancedMesh;
  private readonly mat = lambert();

  constructor() {
    this.a = spriteMesh(HERO_A, CHAR_VOX, this.mat);
    this.b = spriteMesh(HERO_B, CHAR_VOX, this.mat);
    this.flip.add(this.a, this.b);
    this.root.add(this.flip);
  }

  update(p: Player, alpha: number, tick: number, overdrive: boolean): void {
    this.root.visible = p.state !== 'hidden' && !(p.state === 'dying' && p.deathT > 80);
    if (!this.root.visible) return;
    const [x, y] = interp(p, alpha);
    this.root.position.set(x, y, 0);
    const horizLeft = p.lastHoriz === LEFT;
    this.flip.rotation.y = horizLeft ? Math.PI : 0;
    let rz = 0;
    if (p.facing === UP) rz = horizLeft ? -Math.PI / 2 : Math.PI / 2;
    else if (p.facing === DOWN) rz = horizLeft ? Math.PI / 2 : -Math.PI / 2;
    this.root.rotation.z = rz;
    const frame = Math.floor(p.animT / 7) % 2;
    this.a.visible = frame === 0;
    this.b.visible = frame === 1;
    let sx = 1;
    let sy = 1;
    if (p.digging) {
      const w = Math.sin(tick * 0.9) * 0.05;
      sx += w;
      sy -= w;
    }
    this.mat.emissive.setHex(overdrive && tick % 8 < 4 ? 0x40104a : 0x000000);
    if (p.state === 'dying') {
      if (p.deathCause === 'rock') {
        sy = 0.35;
        sx = 1.3;
      } else {
        const t = Math.min(1, p.deathT / 70);
        this.root.rotation.z = rz + t * Math.PI * 6;
        sx = sy = 1 - t * 0.85;
        this.mat.emissive.setHex(p.deathT % 6 < 3 ? 0x502020 : 0x000000);
      }
    }
    this.root.scale.set(sx, sy, 1);
  }

  dispose(): void {
    disposeTree(this.root);
  }
}

export class EnemyView implements View {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly a: THREE.InstancedMesh;
  private readonly b: THREE.InstancedMesh;
  private readonly eyes: THREE.InstancedMesh;
  private readonly mat = lambert();
  private readonly eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
  readonly fire: FireView | null;

  constructor(e: Enemy) {
    const fy = e.kind === 'fygar';
    this.a = spriteMesh(fy ? FYGAR_A : POOKA_A, CHAR_VOX, this.mat);
    this.b = spriteMesh(fy ? FYGAR_B : POOKA_B, CHAR_VOX, this.mat);
    this.eyes = spriteMesh(GHOST_EYES, CHAR_VOX * 1.1, this.eyeMat, 3);
    this.eyes.castShadow = false;
    this.body.add(this.a, this.b);
    this.root.add(this.body, this.eyes);
    this.fire = fy ? new FireView() : null;
  }

  update(e: Enemy, alpha: number, tick: number): void {
    this.root.visible = e.active;
    if (this.fire) this.fire.update(e as Fygar, alpha, tick);
    if (!e.active) return;
    const [x, y] = interp(e, alpha);
    this.root.position.set(x, y, 0);
    const ghost = e.ghostVisual;
    this.body.visible = !ghost;
    this.eyes.visible = ghost;
    if (ghost) {
      this.eyeMat.opacity = 0.55 + Math.sin(tick * 0.4) * 0.35;
      this.root.scale.set(1, 1, 1);
      return;
    }
    this.body.rotation.y = e.facingRight ? 0 : Math.PI;
    const moving = e.state === 'roam' || e.state === 'flee';
    const frame = moving ? Math.floor(e.animT / 10) % 2 : 0;
    this.a.visible = frame === 0;
    this.b.visible = frame === 1;
    let sx = 1;
    let sy = 1;
    let emissive = 0x000000;
    if (e.state === 'inflated') {
      const s = 1 + e.stage * 0.26;
      sx = s;
      sy = s * 0.96;
      if (e.stage >= 4) {
        const j = Math.sin(tick * 2.1) * 0.06;
        sx += j;
        sy -= j;
        emissive = 0x606060;
      } else emissive = e.stage >= 3 ? 0x301818 : 0x000000;
    } else if (e.state === 'crushed') {
      sx = 1.35;
      sy = 0.32;
    } else if (e.state === 'charge') {
      emissive = tick % 8 < 4 ? 0x801000 : 0x200000;
      const p = 1 + Math.sin(tick * 0.8) * 0.05;
      sx = p;
      sy = p;
    } else if (moving) {
      sy = 1 + Math.abs(Math.sin(e.animT * 0.3)) * 0.05;
    }
    this.mat.emissive.setHex(emissive);
    this.root.scale.set(sx, sy, sx);
  }

  dispose(): void {
    disposeTree(this.root);
    if (this.fire) this.fire.dispose();
  }
}

/** Fygar's flame: a flickering cloud of hot voxels, tapered toward the tip. */
export class FireView implements View {
  readonly root: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly col = new THREE.Color();
  private readonly n = 90;
  private readonly hot = [0xfff4a0, 0xffd23a, 0xff8a1a, 0xff4a1a, 0xd82a10];

  constructor() {
    this.root = new THREE.InstancedMesh(unitBox, new THREE.MeshBasicMaterial({ color: 0xffffff }), this.n);
    this.root.frustumCulled = false;
    this.root.visible = false;
  }

  update(f: Fygar, alpha: number, tick: number): void {
    const len = lerp(f.prevFireLen, f.fireLen, alpha);
    const charging = f.state === 'charge';
    this.root.visible = f.active && (len > 0 || charging);
    if (!this.root.visible) return;
    const [x, y] = interp(f, alpha);
    const dir = f.facingRight ? 1 : -1;
    const startX = x + dir * 0.42;
    const L = charging ? 0.15 : len / 16;
    for (let i = 0; i < this.n; i++) {
      const t = Math.random();
      const along = t * L;
      const spread = charging ? 0.12 : 0.1 + t * 0.22;
      const s = (charging ? 0.06 : 0.07 + (1 - t) * 0.07) * (0.7 + Math.random() * 0.6);
      this.m.makeScale(s, s, s);
      this.m.setPosition(
        startX + dir * along,
        y - 0.04 + (Math.random() - 0.5) * spread * 2 + Math.sin(tick * 0.5 + along * 6) * 0.04,
        (Math.random() - 0.5) * 0.4,
      );
      this.root.setMatrixAt(i, this.m);
      const ci = Math.min(this.hot.length - 1, Math.floor(t * this.hot.length * 0.9 + Math.random() * 1.5));
      this.root.setColorAt(i, this.col.setHex(this.hot[ci]));
    }
    this.root.instanceMatrix.needsUpdate = true;
    if (this.root.instanceColor) this.root.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.root.dispose();
    (this.root.material as THREE.Material).dispose();
  }
}

function rockVoxels(): Voxel[] {
  const out: Voxel[] = [];
  const cols = [0x8f857c, 0x7a7068, 0xa49a90, 0x655d57];
  for (let y = 0; y < 13; y++) {
    for (let x = 0; x < 14; x++) {
      for (let z = -3; z <= 3; z++) {
        const nx = (x - 6.5) / 7;
        const ny = (y - 6.8) / 6.6;
        const nz = z / 3.6;
        const bump = Math.sin(x * 1.7 + y * 0.9) * 0.06 + Math.cos(y * 1.3 - z) * 0.05;
        if (nx * nx + ny * ny * (ny < 0 ? 1.15 : 0.9) + nz * nz > 1 + bump) continue;
        let c = cols[(x * 7 + y * 13 + (z + 3) * 3) % 4];
        if (y < 4 && (x + y) % 3 === 0) c = 0xbcb2a6;
        if ((x === 4 && y > 5 && y < 9) || (y === 8 && x > 4 && x < 8)) c = 0x4a433e;
        out.push({ x, y, z, c });
      }
    }
  }
  return out;
}

export class RockView implements View {
  readonly root = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;

  constructor() {
    this.mesh = voxelMesh(rockVoxels(), 0.068, lambert());
    this.root.add(this.mesh);
  }

  update(r: Rock, alpha: number): void {
    this.root.visible = r.state !== 'gone';
    if (!this.root.visible) return;
    const [x, y] = interp(r, alpha);
    this.root.position.set(x, y, 0);
    this.root.rotation.z = 0;
    this.root.scale.set(1, 1, 1);
    if (r.state === 'wobble') this.root.rotation.z = Math.sin(r.t * 0.9) * 0.12;
    else if (r.state === 'land') {
      const t = r.t / 22;
      this.root.scale.set(1 + t * 0.15, 1 - t * 0.45, 1 + t * 0.1);
      this.root.position.x += (Math.random() - 0.5) * 0.06;
    }
  }

  dispose(): void {
    disposeTree(this.root);
  }
}

export class PumpView implements View {
  readonly root = new THREE.Group();
  private readonly line: THREE.Mesh;
  private readonly tip: THREE.InstancedMesh;
  private readonly lineMat = new THREE.MeshLambertMaterial({ color: 0xdfe6f2 });
  private readonly tipMat = lambert();

  constructor() {
    this.line = new THREE.Mesh(unitBox, this.lineMat);
    this.line.castShadow = true;
    this.tip = spriteMesh(HARPOON_TIP, 0.06, this.tipMat, 3);
    this.root.add(this.line, this.tip);
  }

  update(p: Player, alpha: number, overdrive: boolean, tick: number): void {
    const pump = p.pump;
    this.root.visible = pump.state !== 'idle' && p.state === 'alive';
    if (!this.root.visible) return;
    const len = lerp(pump.prevLen, pump.len, alpha);
    const [cx, cy] = interp(p, alpha);
    const dx = DX[pump.dir];
    const dy = -DY[pump.dir];
    const start = 0.3;
    const end = len / 16;
    const mid = (start + end) / 2;
    const L = Math.max(0.01, end - start);
    this.line.position.set(cx + dx * mid, cy + dy * mid, 0.05);
    this.line.scale.set(dx !== 0 ? L : 0.07, dy !== 0 ? L : 0.07, 0.07);
    this.tip.position.set(cx + dx * end, cy + dy * end, 0.05);
    this.tip.rotation.z = Math.atan2(dy, dx);
    const glow = overdrive ? (tick % 6 < 3 ? 0xff3cc8 : 0x8a1aff) : 0x000000;
    this.lineMat.emissive.setHex(glow);
    this.tipMat.emissive.setHex(glow);
  }

  dispose(): void {
    disposeTree(this.root);
  }
}

export class PickupView implements View {
  readonly root = new THREE.Group();
  private readonly mat: THREE.MeshLambertMaterial;
  private readonly isPick: boolean;

  constructor(p: Pickup) {
    this.isPick = p.kind === 'overdrive';
    this.mat = lambert(this.isPick ? 0x401030 : 0x000000);
    const sprite = this.isPick ? PICK : VEGETABLE_SPRITES[p.veg];
    this.root.add(spriteMesh(sprite, 0.075, this.mat, 5));
  }

  update(p: Pickup, tick: number): void {
    this.root.visible = p.visible && !p.expired;
    const [x, y] = interp(p, 1);
    this.root.position.set(x, y + Math.sin(tick * 0.08) * 0.06, 0.05);
    this.root.rotation.y = this.isPick ? tick * 0.06 : Math.sin(tick * 0.05) * 0.5;
    if (this.isPick) this.mat.emissive.setHex(tick % 20 < 10 ? 0x601848 : 0x300a28);
  }

  dispose(): void {
    disposeTree(this.root);
  }
}

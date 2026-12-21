import * as THREE from 'three';
import { DOWN, DX, DY, LEFT, UP, toWorldX, toWorldY } from '../core/constants';
import type { Enemy } from '../entities/Enemy';
import type { Fygar } from '../entities/Fygar';
import type { Player } from '../entities/Player';
import type { Pickup } from '../entities/Bonus';
import type { Rock } from '../entities/Rock';
import { lambert, spriteMesh, spriteVoxels, unitBox, voxelMesh, type Voxel } from './VoxelModel';
import { DRAKE_EYES, GEM_SPRITES, HARPOON_TIP, PICK, PUFF_EYES, VEGETABLE_SPRITES, haloOf } from './models/sprites';
import { DRAKE_MOUTH, drakeVoxels, heroVoxels, puffVoxels } from './models/characters';

/** World units per pixel of the ghost-eye sprites. */
const EYE_VOX = 0.1;
/** World units per voxel for the 3D character models. */
const MODEL_VOX = 0.05;
const ORIGIN = { x: 0, y: 0 };
/** How far characters turn from their travel direction toward the camera (radians). */
const YAW = 0.5;
const ENEMY_YAW = 0.45;
/** Characters sit slightly forward so their backs clear the tunnel's back wall. */
const MODEL_Z = 0.06;
const DRAKE_Y = -0.08;
const faceYaw = (right: boolean, yaw: number): number => (right ? -yaw : Math.PI + yaw);
const GHOST_Z = 0.6;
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
    this.a = voxelMesh(heroVoxels(0), MODEL_VOX, this.mat, ORIGIN);
    this.b = voxelMesh(heroVoxels(1), MODEL_VOX, this.mat, ORIGIN);
    this.flip.add(this.a, this.b);
    this.flip.position.z = MODEL_Z;
    this.root.add(this.flip);
  }

  update(p: Player, alpha: number, tick: number, overdrive: boolean): void {
    this.root.visible = p.state !== 'hidden' && !(p.state === 'dying' && p.deathT > 80);
    if (!this.root.visible) return;
    const [x, y] = interp(p, alpha);
    this.root.position.set(x, y, 0);
    const right = p.lastHoriz !== LEFT;
    // Climbing/digging vertically: stay upright, turn toward the camera, and look up or down.
    const vertical = p.facing === UP || p.facing === DOWN;
    this.flip.rotation.y = faceYaw(right, vertical ? 1.1 : YAW);
    this.flip.rotation.x = p.facing === UP ? -0.35 : p.facing === DOWN ? 0.35 : 0;
    this.root.rotation.z = 0;
    const frame = Math.floor(p.animT / 10) % 2;
    this.a.visible = frame === 0;
    this.b.visible = frame === 1;
    let sx = 1;
    let sy = 1;
    if (p.digging) {
      const w = Math.sin(tick * 0.9) * 0.05;
      sx += w;
      sy -= w;
    }
    const pump = p.pump;
    if (p.state === 'alive' && pump.state === 'extend') {
      sx += 0.06;
      sy -= 0.04;
    } else if (p.state === 'alive' && pump.state === 'hooked') {
      // Plunger stroke: squash back against the hose, then spring out.
      const t = (pump.pumpAge + alpha) / 10;
      if (t < 1) {
        const k = Math.sin(t * Math.PI) * (1 - t * 0.5);
        sx -= 0.2 * k;
        sy += 0.14 * k;
        const back = 0.08 * k;
        this.root.position.x -= DX[pump.dir] * back;
        this.root.position.y += DY[pump.dir] * back;
      }
    }
    this.mat.emissive.setHex(overdrive && tick % 8 < 4 ? 0x40104a : 0x000000);
    if (p.state === 'dying') {
      if (p.deathCause === 'rock') {
        sy = 0.35;
        sx = 1.3;
      } else {
        const t = Math.min(1, p.deathT / 70);
        this.root.rotation.z = t * Math.PI * 6;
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
  /** Ghost eyes plus a dark halo, drawn on top of dirt and rocks. */
  private readonly ghostEyes = new THREE.Group();
  private readonly eyes: THREE.InstancedMesh;
  private readonly halo: THREE.InstancedMesh;
  private readonly mat = lambert();
  private readonly eyeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, depthWrite: false });
  private readonly haloMat = new THREE.MeshBasicMaterial({
    color: 0x05040a,
    transparent: true,
    opacity: 0.55,
    depthTest: false,
    depthWrite: false,
  });
  private z = 0;
  readonly fire: FireView | null;

  constructor(e: Enemy) {
    const fy = e.kind === 'fygar';
    const model = fy ? drakeVoxels : puffVoxels;
    this.a = voxelMesh(model(0), MODEL_VOX, this.mat, ORIGIN);
    this.b = voxelMesh(model(1), MODEL_VOX, this.mat, ORIGIN);
    this.body.position.set(0, fy ? DRAKE_Y : 0, MODEL_Z);
    // Flat, chunky blocks: no puffy extrusion, big pixels.
    const eyeSprite = fy ? DRAKE_EYES : PUFF_EYES;
    this.eyes = voxelMesh(spriteVoxels(eyeSprite, 2, true), EYE_VOX, this.eyeMat);
    this.halo = voxelMesh(spriteVoxels(haloOf(eyeSprite), 1, true), EYE_VOX, this.haloMat);
    this.halo.position.z = -EYE_VOX;
    for (const m of [this.eyes, this.halo]) {
      m.castShadow = false;
      m.receiveShadow = false;
    }
    this.halo.renderOrder = 20;
    this.eyes.renderOrder = 21;
    this.ghostEyes.add(this.halo, this.eyes);
    this.body.add(this.a, this.b);
    this.root.add(this.body, this.ghostEyes);
    this.fire = fy ? new FireView() : null;
  }

  update(e: Enemy, alpha: number, tick: number): void {
    this.root.visible = e.active;
    if (this.fire) this.fire.update(e as Fygar, alpha, tick);
    if (!e.active) return;
    const [x, y] = interp(e, alpha);
    const ghost = e.ghostVisual;
    // Ghosts float in front of the dirt slab (front face at z~0.375) and rocks; ease in/out to avoid popping.
    this.z = lerp(this.z, ghost ? GHOST_Z : 0, 0.2);
    if (Math.abs(this.z) < 0.002) this.z = 0;
    // Nudge up by z*tan(camera tilt) so the raised eyes stay over the enemy's cell on screen.
    this.root.position.set(x, y + this.z * 0.3, this.z);
    this.body.visible = !ghost;
    this.ghostEyes.visible = ghost;
    if (ghost) {
      const k = Math.min(1, this.z / GHOST_Z);
      // Arcade-style stepped flicker and bob instead of smooth fades.
      const blink = Math.floor(tick / 8) % 2 === 0 ? 1 : 0.6;
      this.eyeMat.opacity = blink;
      this.haloMat.opacity = 0.6 * blink;
      this.ghostEyes.position.y = Math.floor(tick / 16) % 2 === 0 ? 0 : EYE_VOX * 0.5;
      this.ghostEyes.scale.setScalar(0.7 + 0.3 * k);
      this.ghostEyes.rotation.y = e.facingRight ? 0 : Math.PI;
      this.root.scale.set(1, 1, 1);
      return;
    }
    this.body.rotation.y = faceYaw(e.facingRight, ENEMY_YAW);
    const moving = e.state === 'roam' || e.state === 'flee';
    const frame = moving ? Math.floor(e.animT / 14) % 2 : 0;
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
    const mouth = DRAKE_MOUTH.x * MODEL_VOX;
    const startX = x + dir * mouth * Math.cos(ENEMY_YAW);
    const startY = y + DRAKE_MOUTH.y * MODEL_VOX + DRAKE_Y;
    const startZ = MODEL_Z + mouth * Math.sin(ENEMY_YAW);
    const L = charging ? 0.15 : len / 16;
    for (let i = 0; i < this.n; i++) {
      const t = Math.random();
      const along = t * L;
      const spread = charging ? 0.12 : 0.1 + t * 0.22;
      const s = (charging ? 0.06 : 0.07 + (1 - t) * 0.07) * (0.7 + Math.random() * 0.6);
      this.m.makeScale(s, s, s);
      this.m.setPosition(
        startX + dir * along,
        startY + (Math.random() - 0.5) * spread * 2 + Math.sin(tick * 0.5 + along * 6) * 0.04,
        startZ * (1 - t) + (Math.random() - 0.5) * 0.4,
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

/**
 * A boulder one cell across, flattened and wider at the base so it sits like
 * a squat stone. Its back half sits inside the dirt wall and only the dome
 * pokes out of the dirt face, so it reads as embedded rather than in a hole.
 */
interface RockShape {
  /** Superellipse exponent: low = round, high = boxy. */
  p: number;
  /** Half-extents in voxels (max 8 to stay inside the cell). */
  ax: number;
  ay: number;
  bump: number;
  phase: number;
  /** Crack start (voxel coords) and whether it runs right or left. */
  crack: [number, number, 1 | -1];
}

const ROCK_SHAPES = 6;
const SHAPES: RockShape[] = [
  { p: 2.6, ax: 8, ay: 6.1, bump: 0.07, phase: 0, crack: [5, 9, 1] },
  { p: 2.1, ax: 8, ay: 5.8, bump: 0.06, phase: 2.1, crack: [10, 8, -1] },
  { p: 3.0, ax: 8, ay: 5.4, bump: 0.08, phase: 4.3, crack: [4, 10, 1] },
  { p: 2.4, ax: 7.6, ay: 6.0, bump: 0.07, phase: 1.2, crack: [9, 8, -1] },
  { p: 2.3, ax: 8, ay: 6.2, bump: 0.14, phase: 3.4, crack: [6, 9, 1] },
  { p: 3.8, ax: 8, ay: 5.6, bump: 0.05, phase: 5.6, crack: [11, 10, -1] },
];

function rockHash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Lower half of the rock is this boxy, so it rests on a flat base. */
const ROCK_BASE_P = 6;

function rockVoxels(shape: number): Voxel[] {
  const out: Voxel[] = [];
  const tones = [0x8a8178, 0x7e756d, 0x958b81];
  const s = SHAPES[((shape % ROCK_SHAPES) + ROCK_SHAPES) % ROCK_SHAPES];
  const [kx, ky, kd] = s.crack;
  const cy = 15.5 - s.ay;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      for (let z = -4; z <= 4; z++) {
        // y grows downward: 0 is the crown, 15 is the cell floor.
        const down = y / 15;
        const ax = s.ax * (0.8 + 0.22 * down);
        const nx = Math.abs((x - 7.5) / ax);
        // Shorter rocks sit on the cell floor rather than floating mid-cell.
        const ny = (y - cy) / s.ay;
        const nz = Math.abs(z / (3.6 + 0.7 * down));
        const vertical = ny < 0 ? (-ny) ** s.p : ny ** ROCK_BASE_P;
        const across = nx ** (ny < 0 ? s.p : ROCK_BASE_P);
        // Chunky facets rather than smooth ripples; none near the base so it stays flat.
        const lump = ny > 0.5 ? 0 : (rockHash(Math.floor(x / 3), Math.floor(y / 3), shape * 7 + (z > 0 ? 1 : 0)) - 0.5) * s.bump * 2.4;
        if (across + vertical + nz ** 2 > 1 + lump) continue;
        const patch = rockHash(Math.floor((x + shape * 2) / 4), Math.floor(y / 3), Math.floor((z + 4) / 3) + shape * 13);
        let c = tones[Math.floor(patch * tones.length)];
        const grain = rockHash(x, y, z + shape * 31);
        if (grain > 0.93) c = 0x645c56;
        else if (grain < 0.04) c = 0xa9a095;
        if (y >= 14) c = 0x645c56;
        if ((x === kx && y >= ky && y < ky + 4) || (y === ky + 3 && (x - kx) * kd > 0 && (x - kx) * kd < 5)) c = 0x4a433e;
        out.push({ x, y, z, c });
      }
    }
  }
  return out;
}

/** Rock depth: the dirt face is at z≈0.375, so the dome protrudes ~0.2 in front of it. */
const ROCK_Z = 0.3;

export class RockView implements View {
  readonly root = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;

  constructor(shape = 0) {
    this.mesh = voxelMesh(rockVoxels(shape), 1 / 16, lambert());
    this.root.add(this.mesh);
  }

  update(r: Rock, alpha: number): void {
    this.root.visible = r.state !== 'gone';
    if (!this.root.visible) return;
    const [x, y] = interp(r, alpha);
    this.root.position.set(x, y, ROCK_Z);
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

const HOSE_MAX = 64;
const HOSE_GAP = 0.085;
const HOSE_SIZE = 0.068;
const HOSE_COLS = [0xeef2fa, 0x2f6df2];
const HOSE_COLS_OD = [0xff3cc8, 0xfff04a];
const PULSE_TICKS = 9;
const PULSE_TICKS_OD = 6;

/**
 * Segmented voxel hose with a harpoon head. It corkscrews while flying, snaps
 * taut when hooked, sends a bulge down the line on every pump, and goes slack
 * as it reels back in on a miss.
 */
export class PumpView implements View {
  readonly root = new THREE.Group();
  private readonly hose: THREE.InstancedMesh;
  private readonly hoseMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  private readonly head = new THREE.Group();
  private readonly spin = new THREE.Group();
  private readonly tip: THREE.InstancedMesh;
  private readonly tipMat = lambert();
  private readonly barbs: THREE.Group[] = [];
  private readonly glow: THREE.Mesh;
  private readonly glowMat = new THREE.MeshBasicMaterial({
    color: 0xff3cc8,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  private readonly m = new THREE.Matrix4();
  private readonly col = new THREE.Color();
  private readonly white = new THREE.Color(0xffffff);
  private readonly pulseCol = new THREE.Color(0x9ff4ff);
  private amp = 0;
  private open = 0;
  private spinA = 0;

  constructor() {
    this.hose = new THREE.InstancedMesh(unitBox, this.hoseMat, HOSE_MAX);
    this.hose.castShadow = true;
    this.hose.frustumCulled = false;
    this.hose.count = 0;
    this.tip = spriteMesh(HARPOON_TIP, 0.06, this.tipMat, 3);
    this.spin.add(this.tip);
    for (let k = 0; k < 4; k++) {
      const around = new THREE.Group();
      around.rotation.x = (k * Math.PI) / 2;
      const pivot = new THREE.Group();
      pivot.position.set(0.02, 0.05, 0);
      const barb = new THREE.Mesh(unitBox, this.tipMat);
      barb.scale.set(0.2, 0.045, 0.045);
      barb.position.x = -0.1;
      barb.castShadow = true;
      pivot.add(barb);
      around.add(pivot);
      this.spin.add(around);
      this.barbs.push(pivot);
    }
    this.glow = new THREE.Mesh(unitBox, this.glowMat);
    this.glow.scale.setScalar(0.42);
    this.head.add(this.spin, this.glow);
    this.root.add(this.hose, this.head);
  }

  update(p: Player, alpha: number, overdrive: boolean, tick: number): void {
    const pump = p.pump;
    const wasVisible = this.root.visible;
    this.root.visible = pump.state !== 'idle' && p.state === 'alive';
    if (!this.root.visible) return;
    if (!wasVisible) {
      this.amp = 0.09;
      this.open = 0.9;
    }
    const t = tick + alpha;
    const len = lerp(pump.prevLen, pump.len, alpha);
    const [cx, cy] = interp(p, alpha);
    const dx = DX[pump.dir];
    const dy = -DY[pump.dir];
    const px = -dy;
    const py = dx;
    const start = 0.3;
    const end = len / 16;
    const L = Math.max(0, end - start);
    const age = pump.pumpAge + alpha;
    const hooked = pump.state === 'hooked';
    const extending = pump.state === 'extend';

    let ampTarget = 0.13;
    let openTarget = 0;
    if (extending) {
      ampTarget = 0.09;
      openTarget = 0.8 + Math.sin(t * 0.9) * 0.15;
    } else if (hooked) {
      ampTarget = 0.008 + 0.05 * Math.max(0, 1 - age / 12);
      openTarget = 0.1 + 0.35 * Math.max(0, 1 - age / 6);
    }
    this.amp = lerp(this.amp, ampTarget, 0.3);
    this.open = lerp(this.open, openTarget, 0.35);

    const pulseLen = overdrive ? PULSE_TICKS_OD : PULSE_TICKS;
    const pulseU = hooked && age < pulseLen + 3 ? age / pulseLen : -1;
    const cols = overdrive ? HOSE_COLS_OD : HOSE_COLS;
    const march = overdrive ? Math.floor(t * 0.5) : 0;
    const n = L > 0 ? Math.min(HOSE_MAX, Math.floor(L / HOSE_GAP) + 1) : 0;
    for (let i = 0; i < n; i++) {
      const s = i * HOSE_GAP;
      const u = L > 0 ? s / L : 0;
      const env = Math.sin(Math.PI * Math.min(1, u)) * (extending ? 0.6 + 0.4 * u : 1);
      const ph = s * 7 - t * 0.9;
      const off = this.amp * env * Math.sin(ph);
      const oz = this.amp * env * Math.cos(ph) * 0.8;
      let size = HOSE_SIZE;
      const stripe = (Math.floor((n - i) / 2) + march) % 2;
      this.col.setHex(cols[stripe]);
      if (pulseU >= 0) {
        const d = (u - pulseU) * L;
        const bulge = Math.exp(-(d * d) / 0.05);
        size *= 1 + 1.4 * bulge;
        this.col.lerp(overdrive ? this.white : this.pulseCol, bulge * 0.85);
      }
      const along = start + s;
      this.m.makeScale(size, size, size);
      this.m.setPosition(cx + dx * along + px * off, cy + dy * along + py * off, 0.05 + oz);
      this.hose.setMatrixAt(i, this.m);
      this.hose.setColorAt(i, this.col);
    }
    this.hose.count = n;
    this.hose.instanceMatrix.needsUpdate = true;
    if (this.hose.instanceColor) this.hose.instanceColor.needsUpdate = true;

    this.head.position.set(cx + dx * end, cy + dy * end, 0.05);
    this.head.rotation.z = Math.atan2(dy, dx);
    if (extending) this.spinA = t * (overdrive ? 0.7 : 0.4);
    else if (!hooked) this.head.rotation.z += Math.sin(t * 0.8) * 0.25;
    this.spin.rotation.x = this.spinA;
    for (const b of this.barbs) b.rotation.z = -this.open;
    let punch = 1;
    if (hooked && pulseU >= 0) {
      const arrive = Math.max(0, 1 - Math.abs(pulseU - 1) * 2.5);
      punch += 0.3 * arrive;
    }
    if (hooked && age < 6) punch += 0.25 * (1 - age / 6);
    this.spin.scale.setScalar(punch * (overdrive ? 1.2 : 1));

    this.glow.visible = overdrive;
    if (overdrive) {
      this.glow.rotation.set(t * 0.13, t * 0.17, t * 0.11);
      this.glow.scale.setScalar((0.4 + Math.sin(t * 0.6) * 0.08) * punch);
      this.glowMat.opacity = 0.3 + Math.sin(t * 0.9) * 0.12;
    }
    const glow = overdrive ? (tick % 6 < 3 ? 0xff3cc8 : 0x8a1aff) : 0x000000;
    this.hoseMat.emissive.setHex(overdrive ? (tick % 6 < 3 ? 0x501040 : 0x2a0850) : 0x000000);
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
  private readonly isGem: boolean;

  constructor(p: Pickup) {
    this.isPick = p.kind === 'overdrive';
    this.isGem = p.kind === 'gem' || p.kind === 'loot';
    this.mat = lambert(this.isPick ? 0x401030 : 0x000000);
    const sprite = this.isPick ? PICK : this.isGem ? GEM_SPRITES[p.gem] : VEGETABLE_SPRITES[p.veg];
    this.root.add(spriteMesh(sprite, this.isGem ? 0.07 : 0.075, this.mat, 5));
  }

  update(p: Pickup, tick: number): void {
    this.root.visible = p.visible && !p.expired;
    const [x, y] = interp(p, 1);
    const bob = Math.sin(tick * 0.08) * 0.06;
    this.root.position.set(x, y + bob, 0.05);
    this.root.rotation.y = this.isPick || this.isGem ? tick * 0.06 : Math.sin(tick * 0.05) * 0.5;
    this.root.rotation.z = 0;
    this.root.scale.setScalar(1);
    if (p.loot === 'superDiamond') {
      this.root.position.x += Math.sin(tick * 1.85) * 0.045;
      this.root.position.y += Math.cos(tick * 2.35) * 0.04;
      this.root.rotation.z = Math.sin(tick * 2.9) * 0.22;
      this.root.scale.setScalar(1.08 + Math.sin(tick * 1.5) * 0.1);
      this.mat.emissive.setHex(tick % 6 < 3 ? 0xb8f4ff : 0xffffff);
    } else if (this.isPick) this.mat.emissive.setHex(tick % 20 < 10 ? 0x601848 : 0x300a28);
    else if (this.isGem) this.mat.emissive.setHex(tick % 24 < 12 ? 0x403010 : 0x181008);
    else if (p.gold) this.mat.emissive.setHex(tick % 12 < 6 ? 0x806010 : 0x302000);
    else if (p.flying) this.mat.emissive.setHex(0x102010);
  }

  dispose(): void {
    disposeTree(this.root);
  }
}

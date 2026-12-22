import * as THREE from 'three';
import { COLS, DIRT_TOP_ROW, ROWS } from '../core/constants';
import { unitBox } from './VoxelModel';

const MAX = 2400;
/** Ticks rockets keep launching once a show starts (3s at 60Hz). */
const SHOW_TICKS = 180;
/** Rockets lift off from just behind the grass line and burst high in the sky. */
const GROUND_Y = ROWS / 2 - DIRT_TOP_ROW + 0.1;
const Z_NEAR = -2.4;
const Z_FAR = -4.6;
const GRAVITY = 0.0019;
const PALETTES: readonly (readonly number[])[] = [
  [0xff3a4a, 0xffd0d0, 0xffffff],
  [0x5fe0ff, 0x2a7fff, 0xffffff],
  [0xffe14a, 0xffa030, 0xfff6d0],
  [0x9cff8a, 0x3cd85a, 0xffffff],
  [0xff3cc8, 0xd8b8ff, 0xffffff],
  [0xffa030, 0xff3a10, 0xffe14a],
];
const TRAIL_COLOR = 0xffd890;

interface Rocket {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  fuse: number;
  palette: readonly number[];
}

/** Rockets that whistle up from the field's surface and burst into voxel sparks. Visual only. */
export class Fireworks {
  readonly mesh: THREE.InstancedMesh;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly life = new Float32Array(MAX);
  private readonly maxLife = new Float32Array(MAX);
  private readonly size = new Float32Array(MAX);
  private readonly drag = new Float32Array(MAX);
  private readonly twinkle = new Uint8Array(MAX);
  private next = 0;
  private live = 0;
  private rockets: Rocket[] = [];
  private showT = 0;
  private launchWait = 0;
  private readonly m = new THREE.Matrix4();
  private readonly col = new THREE.Color();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(unitBox, mat, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    for (let i = 0; i < MAX; i++) {
      this.mesh.setMatrixAt(i, this.zero);
      this.mesh.setColorAt(i, this.col.setHex(0xffffff));
    }
  }

  get active(): boolean {
    return this.showT > 0 || this.rockets.length > 0 || this.live > 0;
  }

  /** Start (or extend) a 3s show. */
  play(): void {
    if (this.showT <= 0) this.launchWait = 0;
    this.showT = SHOW_TICKS;
  }

  clear(): void {
    this.showT = 0;
    this.rockets = [];
    this.life.fill(0);
    this.live = 0;
    for (let i = 0; i < MAX; i++) this.mesh.setMatrixAt(i, this.zero);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Advance one 60Hz tick; returns how many rockets burst this tick. */
  tick(): number {
    this.mesh.visible = this.active;
    if (!this.active) return 0;
    if (this.showT > 0) {
      this.showT--;
      if (--this.launchWait <= 0) {
        const n = Math.random() < 0.3 ? 2 : 1;
        for (let k = 0; k < n; k++) this.launch();
        this.launchWait = 9 + Math.floor(Math.random() * 9);
      }
    }

    let bursts = 0;
    const keep: Rocket[] = [];
    for (const r of this.rockets) {
      r.vy -= GRAVITY * 0.5;
      r.x += r.vx;
      r.y += r.vy;
      this.spawn(r.x, r.y, r.z, (Math.random() - 0.5) * 0.012, -0.01 - Math.random() * 0.01, 0, TRAIL_COLOR, 0.05, 14, 0.9, false);
      if (--r.fuse > 0 && r.vy > 0.02) keep.push(r);
      else {
        this.burst(r);
        bursts++;
      }
    }
    this.rockets = keep;

    let any = false;
    this.live = 0;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i]--;
      if (this.life[i] <= 0) {
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      this.live++;
      const o = i * 3;
      const dr = this.drag[i];
      this.vel[o] *= dr;
      this.vel[o + 1] = this.vel[o + 1] * dr - GRAVITY;
      this.vel[o + 2] *= dr;
      this.pos[o] += this.vel[o];
      this.pos[o + 1] += this.vel[o + 1];
      this.pos[o + 2] += this.vel[o + 2];
      const k = this.life[i] / this.maxLife[i];
      let sz = this.size[i] * Math.min(1, k * 2.2);
      if (this.twinkle[i] && k < 0.45 && Math.random() < 0.35) sz = 0;
      this.m.makeScale(sz, sz, sz);
      this.m.setPosition(this.pos[o], this.pos[o + 1], this.pos[o + 2]);
      this.mesh.setMatrixAt(i, this.m);
    }
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
    return bursts;
  }

  private launch(): void {
    const x = (Math.random() - 0.5) * (COLS + 4);
    this.rockets.push({
      x,
      y: GROUND_Y,
      z: Z_NEAR + (Z_FAR - Z_NEAR) * Math.random(),
      vx: -x * 0.0016 + (Math.random() - 0.5) * 0.012,
      vy: 0.07 + Math.random() * 0.018,
      fuse: 26 + Math.floor(Math.random() * 12),
      palette: PALETTES[Math.floor(Math.random() * PALETTES.length)],
    });
  }

  private burst(r: Rocket): void {
    const ring = Math.random() < 0.3;
    const count = ring ? 56 : 80 + Math.floor(Math.random() * 30);
    const power = 0.05 + Math.random() * 0.025;
    for (let n = 0; n < count; n++) {
      const a = ring ? (n / count) * Math.PI * 2 : Math.random() * Math.PI * 2;
      const sp = power * (ring ? 1 : Math.sqrt(Math.random()) * 0.9 + 0.1);
      this.spawn(
        r.x,
        r.y,
        r.z,
        Math.cos(a) * sp,
        Math.sin(a) * sp,
        (Math.random() - 0.5) * sp * 0.4,
        r.palette[n % r.palette.length],
        0.09 + Math.random() * 0.06,
        55 + Math.random() * 35,
        0.955,
        true,
      );
    }
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    color: number,
    size: number,
    life: number,
    drag: number,
    twinkle: boolean,
  ): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = this.maxLife[i] = life;
    this.size[i] = size;
    this.drag[i] = drag;
    this.twinkle[i] = twinkle ? 1 : 0;
    this.mesh.setColorAt(i, this.col.setHex(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

import * as THREE from 'three';
import { unitBox } from './VoxelModel';

const MAX = 1400;

/** Physics-lite voxel shards: gravity, a floor bounce at the spawn's tunnel floor, spin and shrink. */
export class Particles {
  readonly mesh: THREE.InstancedMesh;
  private readonly pos = new Float32Array(MAX * 3);
  private readonly vel = new Float32Array(MAX * 3);
  private readonly rot = new Float32Array(MAX * 3);
  private readonly life = new Float32Array(MAX);
  private readonly maxLife = new Float32Array(MAX);
  private readonly size = new Float32Array(MAX);
  private readonly floor = new Float32Array(MAX);
  private next = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly col = new THREE.Color();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    this.mesh = new THREE.InstancedMesh(unitBox, new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    for (let i = 0; i < MAX; i++) {
      this.mesh.setMatrixAt(i, this.zero);
      this.mesh.setColorAt(i, this.col.setHex(0xffffff));
    }
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, size: number, life: number, floor: number): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.rot.set([Math.random() * 6, Math.random() * 6, Math.random() * 6], i * 3);
    this.life[i] = this.maxLife[i] = life;
    this.size[i] = size;
    this.floor[i] = floor;
    this.mesh.setColorAt(i, this.col.setHex(color));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
  }

  burst(x: number, y: number, colors: readonly number[], count: number, power: number): void {
    for (let n = 0; n < count; n++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.04 + Math.random() * 0.09) * power;
      this.spawn(
        x + (Math.random() - 0.5) * 0.5,
        y + (Math.random() - 0.5) * 0.5,
        (Math.random() - 0.5) * 0.4,
        Math.cos(a) * sp,
        Math.abs(Math.sin(a)) * sp * 1.2 + 0.03,
        (Math.random() - 0.2) * sp,
        colors[n % colors.length],
        0.07 + Math.random() * 0.09,
        40 + Math.random() * 40,
        y - 0.45,
      );
    }
  }

  /** Advance one 60Hz tick. */
  update(): void {
    if (!this.mesh.visible) return;
    let any = false;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      this.life[i]--;
      const o = i * 3;
      this.vel[o + 1] -= 0.0065;
      this.pos[o] += this.vel[o];
      this.pos[o + 1] += this.vel[o + 1];
      this.pos[o + 2] += this.vel[o + 2];
      if (this.pos[o + 1] < this.floor[i] && this.vel[o + 1] < 0) {
        this.pos[o + 1] = this.floor[i];
        this.vel[o + 1] *= -0.35;
        this.vel[o] *= 0.6;
        this.vel[o + 2] *= 0.6;
      }
      this.rot[o] += this.vel[o] * 3;
      this.rot[o + 1] += 0.08;
      if (this.life[i] <= 0) {
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      const k = Math.min(1, this.life[i] / (this.maxLife[i] * 0.4));
      const sz = this.size[i] * k;
      this.e.set(this.rot[o], this.rot[o + 1], this.rot[o + 2]);
      this.q.setFromEuler(this.e);
      this.s.set(sz, sz, sz);
      this.p.set(this.pos[o], this.pos[o + 1], this.pos[o + 2]);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    // Idle: skip drawing (and shadowing) every empty slot.
    if (!any) this.mesh.visible = false;
  }

  clear(): void {
    this.mesh.visible = false;
    this.life.fill(0);
    for (let i = 0; i < MAX; i++) this.mesh.setMatrixAt(i, this.zero);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

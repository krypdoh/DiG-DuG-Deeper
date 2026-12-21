import * as THREE from 'three';
import { unitBox } from './VoxelModel';

/** Tiny side-view Dig Dug, in world units, feet near y = 0. */
const FIGURE: readonly [number, number][] = [
  [-0.42, 1.18],
  [-0.18, 1.28],
  [0.08, 1.3],
  [0.34, 1.22],
  [0.52, 1.08],
  [-0.5, 1.02],
  [0.58, 0.98],
  [-0.22, 0.86],
  [0.18, 0.86],
  [0.0, 0.72],
  [-0.28, 0.52],
  [0.0, 0.5],
  [0.28, 0.52],
  [0.52, 0.58],
  [0.7, 0.5],
  [-0.22, 0.28],
  [0.22, 0.28],
  [-0.2, 0.06],
  [0.2, 0.06],
  [-0.38, -0.12],
  [-0.12, -0.12],
  [0.12, -0.12],
  [0.38, -0.12],
];

const GATHER = 48;
const HOLD = 150;
const SCATTER = 54;
const TOTAL = GATHER + HOLD + SCATTER;
const ORIGIN_X = 0.15;
const ORIGIN_Y = 7.42;
const ORIGIN_Z = -5.15;

type Star = {
  mesh: THREE.Mesh;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  vx: number;
  vy: number;
  phase: number;
};

/**
 * After a perfect bonus, shooting-star bits fly into a Dig Dug outline,
 * hold, then scatter. Visual only.
 */
export class DigDugConstellation {
  readonly group = new THREE.Group();
  private readonly stars: Star[] = [];
  private life = 0;

  constructor() {
    for (let i = 0; i < FIGURE.length; i++) {
      const mesh = new THREE.Mesh(
        unitBox,
        new THREE.MeshBasicMaterial({
          color: i % 3 === 0 ? 0xfff6d0 : i % 3 === 1 ? 0xffe8a0 : 0xffffff,
          transparent: true,
          opacity: 0,
        }),
      );
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      const [fx, fy] = FIGURE[i];
      this.stars.push({
        mesh,
        sx: 0,
        sy: 0,
        tx: ORIGIN_X + fx * 1.35,
        ty: ORIGIN_Y + fy * 1.35,
        vx: 0,
        vy: 0,
        phase: i * 0.7,
      });
    }
  }

  get active(): boolean {
    return this.life > 0;
  }

  get phase(): 'idle' | 'gather' | 'hold' | 'scatter' {
    if (this.life <= 0) return 'idle';
    const t = TOTAL - this.life;
    if (t < GATHER) return 'gather';
    if (t < GATHER + HOLD) return 'hold';
    return 'scatter';
  }

  play(): void {
    this.life = TOTAL;
    for (const s of this.stars) {
      const fromLeft = Math.random() < 0.5;
      s.sx = fromLeft ? -14 - Math.random() * 6 : 14 + Math.random() * 6;
      s.sy = 6.4 + Math.random() * 5.2;
      const dx = s.sx - s.tx;
      const dy = s.sy - s.ty;
      const len = Math.hypot(dx, dy) || 1;
      s.vx = (dx / len) * (0.12 + Math.random() * 0.1) + (Math.random() - 0.5) * 0.08;
      s.vy = (dy / len) * (0.1 + Math.random() * 0.08) + 0.04 + Math.random() * 0.06;
      s.mesh.visible = true;
    }
  }

  tick(): void {
    if (this.life <= 0) return;
    this.life--;
    if (this.life <= 0) {
      for (const s of this.stars) {
        s.mesh.visible = false;
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0;
      }
    }
  }

  draw(frame: number): void {
    if (this.life <= 0) {
      for (const s of this.stars) s.mesh.visible = false;
      return;
    }
    const t = TOTAL - this.life;
    for (const s of this.stars) {
      let x = s.tx;
      let y = s.ty;
      let opacity = 0.95;
      let scale = 0.16;
      if (t < GATHER) {
        const u = t / GATHER;
        const e = 1 - (1 - u) * (1 - u);
        x = s.sx + (s.tx - s.sx) * e;
        y = s.sy + (s.ty - s.sy) * e;
        opacity = 0.35 + 0.6 * e;
        scale = 0.3 - 0.06 * e;
      } else if (t < GATHER + HOLD) {
        const tw = 0.75 + 0.25 * Math.sin(frame * 0.18 + s.phase);
        opacity = 0.95 * tw;
        scale = 0.22 + 0.05 * tw;
      } else {
        const u = (t - GATHER - HOLD) / SCATTER;
        x = s.tx + s.vx * u * 28;
        y = s.ty + s.vy * u * 28;
        opacity = 0.95 * (1 - u);
        scale = 0.22 + 0.08 * u;
      }
      s.mesh.visible = opacity > 0.02;
      s.mesh.position.set(x, y, ORIGIN_Z);
      s.mesh.scale.setScalar(scale);
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = opacity;
    }
  }
}

import * as THREE from 'three';
import { CELL, COLS, DIRT_TOP_ROW, ROWS, SUB } from '../core/constants';
import { DirtGrid, SH, SW } from '../world/DirtGrid';
import { shade, unitBox } from './VoxelModel';

/** One full-depth voxel per block keeps the instance count down at 1px resolution. */
const LAYERS = 1;
const VOX = SUB / CELL;
/** Slab thickness in world units, split across LAYERS. */
const DEPTH = 0.75;
const ZVOX = DEPTH / LAYERS;
/** Sub-blocks per 4px, so stratum waves keep their pixel size at any SUB. */
const K = 4 / SUB;
const TOP_SY = (DIRT_TOP_ROW * CELL) / SUB;
const DIRT_SH = SH - TOP_SY;

/** Stratum palettes; rounds cycle through sets like the arcade's color changes. */
const PALETTE_SETS: number[][] = [
  [0xf2c23a, 0xe8841e, 0xc8461c, 0x80261a],
  [0xd8b47a, 0xb8843c, 0x8a5a2a, 0x5a3420],
  [0xe8a0c0, 0xc06ab0, 0x8a3a9a, 0x4a2068],
  [0x9adc6a, 0x50a85a, 0x2e7a64, 0x1e4a5a],
];
const GRASS = 0x46c24a;

export function strataColors(round: number): number[] {
  return PALETTE_SETS[(round - 1) % PALETTE_SETS.length];
}

function hash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * The dirt as a wall of small voxels (3 deep). Carved blocks collapse their
 * instances to zero scale; a dark stratum-tinted back wall shows through tunnels.
 */
export class DirtRenderer {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly back: THREE.Mesh;
  private readonly backTex: THREE.CanvasTexture;
  private readonly backCanvas: HTMLCanvasElement;
  private version = -1;
  private readonly m = new THREE.Matrix4();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private stratumOfSub = new Uint8Array(SW * SH);
  colors: number[] = PALETTE_SETS[0];

  constructor(private readonly dirt: DirtGrid) {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(unitBox, mat, SW * DIRT_SH * LAYERS);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);

    this.backCanvas = document.createElement('canvas');
    this.backCanvas.width = SW;
    this.backCanvas.height = DIRT_SH;
    this.backTex = new THREE.CanvasTexture(this.backCanvas);
    this.backTex.magFilter = THREE.NearestFilter;
    this.backTex.minFilter = THREE.NearestFilter;
    this.backTex.colorSpace = THREE.SRGBColorSpace;
    this.back = new THREE.Mesh(
      new THREE.PlaneGeometry(COLS, ROWS - DIRT_TOP_ROW),
      new THREE.MeshLambertMaterial({ map: this.backTex }),
    );
    this.back.position.set(0, -DIRT_TOP_ROW / 2, -DEPTH / 2 - 0.01);
    this.back.receiveShadow = true;
    this.group.add(this.back);

    // Bedrock lip under the field.
    const bed = new THREE.Mesh(
      new THREE.BoxGeometry(COLS + 0.5, 0.35, DEPTH + 0.2),
      new THREE.MeshLambertMaterial({ color: 0x2a2228 }),
    );
    bed.position.set(0, -ROWS / 2 - 0.175, 0);
    bed.receiveShadow = true;
    this.group.add(bed);
  }

  private stratumAt(sx: number, sy: number): number {
    let s = 0;
    const x = sx / K;
    for (let k = 1; k <= 3; k++) {
      const wave = Math.round((Math.sin(x * 0.45 + k * 1.9) * 1.1 + Math.sin(x * 0.17 + k) * 0.8) * K);
      if (sy >= TOP_SY + 16 * K * k + wave) s = k;
    }
    return s;
  }

  /** Rebuild everything (new round or palette). */
  rebuild(round: number): void {
    this.colors = strataColors(round);
    const col = new THREE.Color();
    const ctx = this.backCanvas.getContext('2d')!;
    for (let sy = TOP_SY; sy < SH; sy++) {
      for (let sx = 0; sx < SW; sx++) {
        const s = this.stratumAt(sx, sy);
        this.stratumOfSub[sy * SW + sx] = s;
        const base = this.colors[s];
        const r = hash(Math.floor(sx / K), Math.floor(sy / K), round);
        let c = shade(base, 0.9 + r * 0.2);
        if (r > 0.955) c = shade(base, 0.62);
        else if (r < 0.03) c = shade(base, 1.25);
        const dy = sy - TOP_SY;
        if (dy < K || (dy < 2 * K && hash(Math.floor(sx / K), 7, round) > 0.55)) c = shade(GRASS, 0.9 + r * 0.25);
        for (let l = 0; l < LAYERS; l++) {
          const i = this.index(sx, sy, l);
          const lc = l === LAYERS - 1 ? c : shade(c, 0.82 + hash(sx, sy, l) * 0.12);
          this.mesh.setColorAt(i, col.setHex(lc));
        }
        const b = shade(base, 0.22 + r * 0.05);
        ctx.fillStyle = `#${b.toString(16).padStart(6, '0')}`;
        ctx.fillRect(sx, dy, 1, 1);
      }
    }
    this.backTex.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    for (let sy = TOP_SY; sy < SH; sy++) for (let sx = 0; sx < SW; sx++) this.updateBlock(sx, sy);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.dirt.dirty.length = 0;
    this.version = this.dirt.version;
  }

  private index(sx: number, sy: number, l: number): number {
    return ((sy - TOP_SY) * SW + sx) * LAYERS + l;
  }

  private updateBlock(sx: number, sy: number): void {
    const open = this.dirt.open[sy * SW + sx] === 1;
    for (let l = 0; l < LAYERS; l++) {
      const i = this.index(sx, sy, l);
      if (open) this.mesh.setMatrixAt(i, this.zero);
      else {
        this.m.makeScale(VOX, VOX, ZVOX);
        this.m.setPosition(
          (sx * SUB + SUB / 2) / CELL - COLS / 2,
          ROWS / 2 - (sy * SUB + SUB / 2) / CELL,
          (l - (LAYERS - 1) / 2) * ZVOX,
        );
        this.mesh.setMatrixAt(i, this.m);
      }
    }
  }

  /** Stratum color at a logical pixel, used for dig debris. */
  colorAt(px: number, py: number): number {
    const sx = Math.max(0, Math.min(SW - 1, Math.floor(px / SUB)));
    const sy = Math.max(TOP_SY, Math.min(SH - 1, Math.floor(py / SUB)));
    return this.colors[this.stratumOfSub[sy * SW + sx]];
  }

  sync(round: number): void {
    if (this.version !== this.dirt.version) {
      this.rebuild(round);
      return;
    }
    if (!this.dirt.dirty.length) return;
    for (const i of this.dirt.dirty) {
      const sy = Math.floor(i / SW);
      if (sy < TOP_SY) continue;
      this.updateBlock(i % SW, sy);
    }
    this.dirt.dirty.length = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

import * as THREE from 'three';
import { CELL, COLS, DIRT_TOP_ROW, ROWS, SUB, toWorldX, toWorldY } from '../core/constants';
import { SH, SW } from '../world/DirtGrid';
import type { Flood, FluidKind, HoleSpawn } from '../world/Flood';

const TOP_SY = (DIRT_TOP_ROW * CELL) / SUB;
const DIRT_SH = SH - TOP_SY;
/** Just in front of the dirt face (z≈0.375), so anything in a flooded tunnel looks submerged. */
const FLUID_Z = 0.39;
const MARKER_Z = 0.5;

/** Body and surface colors (RGBA) per fluid. */
const PALETTE: Record<FluidKind, { body: number[][]; surface: number[] }> = {
  water: {
    body: [
      [40, 110, 230, 150],
      [34, 96, 214, 150],
      [52, 126, 240, 150],
    ],
    surface: [170, 225, 255, 210],
  },
  magma: {
    body: [
      [235, 70, 10, 240],
      [210, 45, 8, 240],
      [255, 120, 20, 240],
    ],
    surface: [255, 230, 90, 250],
  },
};
const MARKER_COLOR: Record<FluidKind, number> = { water: 0x5fe0ff, magma: 0xff7a1a };

function hash(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Fluid filling the tunnels, plus the blinking marker the H secret shows over a hidden hole. */
export class FloodView {
  readonly group = new THREE.Group();
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly img: ImageData;
  private readonly tex: THREE.CanvasTexture;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly marker = new THREE.Group();
  private readonly markerMat: THREE.MeshBasicMaterial;
  private version = -1;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = SW;
    this.canvas.height = DIRT_SH;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(SW, DIRT_SH);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.magFilter = THREE.NearestFilter;
    this.tex.minFilter = THREE.NearestFilter;
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(COLS, ROWS - DIRT_TOP_ROW), this.mat);
    plane.position.set(0, -DIRT_TOP_ROW / 2, FLUID_Z);
    plane.renderOrder = 2;
    this.group.add(plane);

    this.markerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false });
    const bar = 0.12;
    const edges: [number, number, number, number][] = [
      [0, 0.5 - bar / 2, 1, bar],
      [0, -0.5 + bar / 2, 1, bar],
      [-0.5 + bar / 2, 0, bar, 1],
      [0.5 - bar / 2, 0, bar, 1],
    ];
    for (const [x, y, w, h] of edges) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.markerMat);
      m.position.set(x, y, 0);
      this.marker.add(m);
    }
    const core = new THREE.Mesh(
      new THREE.PlaneGeometry(0.34, 0.34),
      this.markerMat,
    );
    this.marker.add(core);
    this.marker.renderOrder = 3;
    this.marker.visible = false;
    this.group.add(this.marker);
  }

  sync(flood: Flood, hole: HoleSpawn | null, reveal: boolean, frame: number): void {
    if (flood.version !== this.version) {
      this.version = flood.version;
      this.img.data.fill(0);
      flood.changed.length = 0;
      this.upload();
    }
    if (flood.changed.length) {
      const pal = PALETTE[flood.kind];
      for (const i of flood.changed) {
        this.paint(flood, i, pal);
        if (i + SW < SW * SH && flood.fluid[i + SW] === 1) this.paint(flood, i + SW, pal);
      }
      flood.changed.length = 0;
      this.upload();
    }
    if (flood.active) {
      const pulse = flood.kind === 'magma' ? 1 + Math.sin(frame * 0.12) * 0.12 : 1 + Math.sin(frame * 0.08) * 0.05;
      this.mat.color.setScalar(pulse);
    }

    this.marker.visible = reveal && hole !== null && Math.floor(frame / 12) % 2 === 0;
    if (hole && this.marker.visible) {
      this.marker.position.set(toWorldX(hole.x + CELL / 2), toWorldY(hole.y + CELL / 2), MARKER_Z);
      this.markerMat.color.setHex(MARKER_COLOR[hole.kind]);
    }
  }

  private paint(flood: Flood, i: number, pal: { body: number[][]; surface: number[] }): void {
    const sx = i % SW;
    const sy = Math.floor(i / SW);
    if (sy < TOP_SY) return;
    const surface = sy === TOP_SY || flood.fluid[i - SW] !== 1;
    const c = surface ? pal.surface : pal.body[Math.floor(hash(sx >> 1, sy >> 1) * pal.body.length)];
    const o = ((sy - TOP_SY) * SW + sx) * 4;
    const d = this.img.data;
    d[o] = c[0];
    d[o + 1] = c[1];
    d[o + 2] = c[2];
    d[o + 3] = c[3];
  }

  private upload(): void {
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.needsUpdate = true;
  }
}

import * as THREE from 'three';
import { CELL, COLS, DIRT_TOP_ROW, ROWS, SUB, toWorldX, toWorldY } from '../core/constants';
import { SH, SW } from '../world/DirtGrid';
import { CHUNK_W, FLUID_CHUNK, type Flood, type FluidKind, type HoleSpawn } from '../world/Flood';

const TOP_SY = (DIRT_TOP_ROW * CELL) / SUB;
const DIRT_SH = SH - TOP_SY;
/** Just in front of the dirt face (z≈0.375), so anything in a flooded tunnel looks submerged. */
const FLUID_Z = 0.39;
const MARKER_Z = 0.5;

/** Darkest and brightest body colors (RGBA); the churn blends between them. */
const PALETTE: Record<FluidKind, { dark: number[]; light: number[] }> = {
  water: { dark: [28, 84, 200, 150], light: [96, 168, 252, 165] },
  magma: { dark: [190, 34, 6, 240], light: [255, 150, 34, 245] },
};
/** Brightness steps in the churn, so it keeps the chunky pixel look. */
const SHADES = 5;

/**
 * Leading-edge wave per fluid: how far (blocks) the edge pulls back at full
 * ebb and how fast it rolls.
 */
const WAVE: Record<FluidKind, { amp: number; speed: number }> = {
  water: { amp: 11, speed: 0.17 },
  magma: { amp: 7, speed: 0.1 },
};
/** Ticks for the wave to settle once the edge stops moving (and to build back up). */
const WAVE_SETTLE = 50;
const MARKER_COLOR: Record<FluidKind, number> = { water: 0x5fe0ff, magma: 0xff7a1a };
/** Ticks between repaints of the churn while nothing new has filled. */
const CHURN_TICKS = 2;

const LUT_N = 4096;
const LUT_SCALE = LUT_N / (Math.PI * 2);
const SIN_LUT = Float32Array.from({ length: LUT_N }, (_, i) => Math.sin(i / LUT_SCALE));
/** Table sine: thousands of blocks repaint per tick, and the result is quantized anyway. */
function fsin(x: number): number {
  return SIN_LUT[((x * LUT_SCALE) | 0) & (LUT_N - 1)];
}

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
  /** 0..1: how strongly the leading edge is rolling right now. */
  private surge = 0;
  private lastT = 0;
  private drawnT = 0;
  private shown = 0;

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
    let redraw = false;
    if (flood.version !== this.version) {
      this.version = flood.version;
      this.surge = 0;
      this.lastT = flood.t;
      redraw = true;
    }
    flood.changed.length = 0;
    // The wave runs on simulation ticks, so it looks the same at any frame rate and freezes on pause.
    const dt = Math.max(0, flood.t - this.lastT);
    this.lastT = flood.t;
    if (dt > 0) {
      const target = flood.active && flood.advancing ? 1 : 0;
      const step = dt / WAVE_SETTLE;
      this.surge = target > this.surge ? Math.min(1, this.surge + step) : Math.max(0, this.surge - step);
    }
    if (redraw || flood.t - this.drawnT >= CHURN_TICKS) {
      this.drawnT = flood.t;
      this.redraw(flood, flood.t);
    }

    this.marker.visible = reveal && hole !== null && Math.floor(frame / 12) % 2 === 0;
    if (hole && this.marker.visible) {
      this.marker.position.set(toWorldX(hole.x + CELL / 2), toWorldY(hole.y + CELL / 2), MARKER_Z);
      this.markerMat.color.setHex(MARKER_COLOR[hole.kind]);
    }
  }

  /**
   * How far (blocks) behind the true edge the drawn fluid stops at this block:
   * a swell that rolls along the edge, so it surges forward and pulls back
   * unevenly, with the whole wave slowly building and easing off.
   */
  private ebb(flood: Flood, sx: number, sy: number, tick: number): number {
    const w = WAVE[flood.kind];
    const t = tick * w.speed;
    const roll =
      fsin(t + sx * 0.5 + sy * 0.37) * 0.5 +
      fsin(t * 0.53 - sx * 0.23 + sy * 0.61) * 0.3 +
      fsin(t * 2.3 + sx * 0.9 - sy * 0.8) * 0.2;
    const breath = 0.55 + 0.45 * fsin(t * 0.31);
    return w.amp * this.surge * breath * (0.5 + 0.5 * roll);
  }

  /**
   * Brightness (0..1) of the body at a block: water ripples drift steadily
   * through it; magma rolls in broad, slow blobs.
   */
  private churn(kind: FluidKind, sx: number, sy: number, tick: number): number {
    let k: number;
    if (kind === 'water') {
      k =
        0.5 +
        0.3 * fsin(sx * 0.42 + sy * 0.18 + tick * 0.08) +
        0.2 * fsin(sx * 0.15 - sy * 0.5 - tick * 0.055);
    } else {
      const warp = fsin(sy * 0.12 + tick * 0.006) * 2;
      k = 0.5 + 0.3 * fsin(sx * 0.16 + warp + tick * 0.01) + 0.2 * fsin(sy * 0.21 - sx * 0.07 - tick * 0.007);
    }
    k += (hash(sx >> 1, sy >> 1) - 0.5) * 0.18;
    return Math.max(0, Math.min(1, k));
  }

  private redraw(flood: Flood, tick: number): void {
    const d = this.img.data;
    if (this.shown) d.fill(0);
    this.shown = 0;
    const { dark, light } = PALETTE[flood.kind];
    const open = flood.dirt.open;
    // The wave can only hold back chunks this close behind the leading edge.
    const reach = this.surge * WAVE[flood.kind].amp;
    // Whole chunks fill and shade together (over their open blocks), so the
    // fluid has the same chunky pixel grain as the dirt.
    for (const c of flood.chunks) {
      const sx0 = (c % CHUNK_W) * FLUID_CHUNK;
      const sy0 = Math.floor(c / CHUNK_W) * FLUID_CHUNK;
      const behind = flood.steps - flood.chunkStep[c];
      if (behind < reach && behind < this.ebb(flood, sx0, sy0, tick)) continue;
      const k = Math.round(this.churn(flood.kind, sx0, sy0, tick) * (SHADES - 1)) / (SHADES - 1);
      const r = dark[0] + (light[0] - dark[0]) * k;
      const g = dark[1] + (light[1] - dark[1]) * k;
      const b = dark[2] + (light[2] - dark[2]) * k;
      const a = dark[3] + (light[3] - dark[3]) * k;
      for (let sy = Math.max(sy0, TOP_SY); sy < sy0 + FLUID_CHUNK; sy++) {
        for (let sx = sx0; sx < sx0 + FLUID_CHUNK; sx++) {
          if (open[sy * SW + sx] !== 1) continue;
          const o = ((sy - TOP_SY) * SW + sx) * 4;
          d[o] = r;
          d[o + 1] = g;
          d[o + 2] = b;
          d[o + 3] = a;
          this.shown++;
        }
      }
    }
    this.upload();
  }

  private upload(): void {
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.needsUpdate = true;
  }
}

import * as THREE from 'three';
import { CELL, COLS, DIRT_TOP_ROW, ROWS, SUB, toWorldX, toWorldY } from '../core/constants';
import { SH, SW } from '../world/DirtGrid';
import type { Flood, FluidKind, HoleSpawn } from '../world/Flood';

const TOP_SY = (DIRT_TOP_ROW * CELL) / SUB;
const DIRT_SH = SH - TOP_SY;
/** Just in front of the dirt face (z≈0.375), so anything in a flooded tunnel looks submerged. */
const FLUID_Z = 0.39;
const MARKER_Z = 0.5;

interface Palette {
  body: number[][];
  surface: number[];
  /** Lip of the rolling wave at the leading edge. */
  crest: number[];
}

/** Body, surface and crest colors (RGBA) per fluid. */
const PALETTE: Record<FluidKind, Palette> = {
  water: {
    body: [
      [40, 110, 230, 150],
      [34, 96, 214, 150],
      [52, 126, 240, 150],
    ],
    surface: [170, 225, 255, 210],
    crest: [235, 250, 255, 235],
  },
  magma: {
    body: [
      [235, 70, 10, 240],
      [210, 45, 8, 240],
      [255, 120, 20, 240],
    ],
    surface: [255, 230, 90, 250],
    crest: [255, 250, 190, 255],
  },
};

/**
 * Leading-edge wave per fluid: how far (blocks) the edge pulls back at full
 * ebb, how fast it rolls, and how thick the bright lip is.
 */
const WAVE: Record<FluidKind, { amp: number; speed: number; crest: number }> = {
  water: { amp: 11, speed: 0.17, crest: 2.5 },
  magma: { amp: 7, speed: 0.1, crest: 2 },
};
/** Ticks for the wave to settle once the edge stops moving (and to build back up). */
const WAVE_SETTLE = 50;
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
  /** 0..1: how strongly the leading edge is rolling right now. */
  private surge = 0;
  private lastT = 0;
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
    if (flood.changed.length) {
      flood.changed.length = 0;
      redraw = true;
    }
    // The wave runs on simulation ticks, so it looks the same at any frame rate and freezes on pause.
    const dt = Math.max(0, flood.t - this.lastT);
    this.lastT = flood.t;
    if (dt > 0) {
      const target = flood.active && flood.advancing ? 1 : 0;
      const step = dt / WAVE_SETTLE;
      const surge = target > this.surge ? Math.min(1, this.surge + step) : Math.max(0, this.surge - step);
      if (surge > 0 || this.surge > 0) redraw = true;
      this.surge = surge;
    }
    if (redraw) this.redraw(flood, flood.t);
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

  /**
   * How far (blocks) behind the true edge the drawn fluid stops at this block:
   * a swell that rolls along the edge, so it surges forward and pulls back
   * unevenly, with the whole wave slowly building and easing off.
   */
  private ebb(flood: Flood, sx: number, sy: number, tick: number): number {
    const w = WAVE[flood.kind];
    const t = tick * w.speed;
    const roll =
      Math.sin(t + sx * 0.5 + sy * 0.37) * 0.5 +
      Math.sin(t * 0.53 - sx * 0.23 + sy * 0.61) * 0.3 +
      Math.sin(t * 2.3 + sx * 0.9 - sy * 0.8) * 0.2;
    const breath = 0.55 + 0.45 * Math.sin(t * 0.31);
    return w.amp * this.surge * breath * (0.5 + 0.5 * roll);
  }

  private redraw(flood: Flood, tick: number): void {
    const d = this.img.data;
    if (this.shown) d.fill(0);
    this.shown = 0;
    const pal = PALETTE[flood.kind];
    const crest = WAVE[flood.kind].crest;
    const rolling = this.surge > 0;
    const behind = (i: number): number => flood.steps - flood.fillStep[i];
    const drawn = (i: number): boolean => {
      if (i < 0 || flood.fluid[i] !== 1) return false;
      if (!rolling) return true;
      return behind(i) >= this.ebb(flood, i % SW, Math.floor(i / SW), tick);
    };
    for (const i of flood.filled) {
      const sx = i % SW;
      const sy = Math.floor(i / SW);
      if (sy < TOP_SY) continue;
      let lip = false;
      if (rolling) {
        const cut = this.ebb(flood, sx, sy, tick);
        const b = behind(i);
        if (b < cut) continue;
        lip = b < cut + crest;
      }
      const surface = sy === TOP_SY || !drawn(i - SW);
      const c = lip ? pal.crest : surface ? pal.surface : pal.body[Math.floor(hash(sx >> 1, sy >> 1) * pal.body.length)];
      const o = ((sy - TOP_SY) * SW + sx) * 4;
      d[o] = c[0];
      d[o + 1] = c[1];
      d[o + 2] = c[2];
      d[o + 3] = c[3];
      this.shown++;
    }
    this.upload();
  }

  private upload(): void {
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.needsUpdate = true;
  }
}

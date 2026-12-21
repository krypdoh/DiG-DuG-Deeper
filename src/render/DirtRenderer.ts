import * as THREE from 'three';
import { CELL, COLS, DIRT_TOP_ROW, ROWS, SUB } from '../core/constants';
import { biomeForRound } from '../world/Biomes';
import { DirtGrid, SH, SW } from '../world/DirtGrid';
import {
  krypdohVisible,
  loadKrypdohLogo,
  paintKrypdoh,
  revealGraffitiInTunnels,
  type GraffitiPaint,
} from './KrypdohGraffiti';
import { shade, unitBox } from './VoxelModel';

/** One full-depth voxel per block keeps the instance count down at 1px resolution. */
const LAYERS = 1;
const VOX = SUB / CELL;
/** Slab thickness in world units, split across LAYERS. */
const DEPTH = 0.75;
const ZVOX = DEPTH / LAYERS;
/**
 * Dirt strips this thin (in blocks) between open space above and below are
 * drawn as a shallow front plate: the tilted camera would otherwise show their
 * lit top face and make horizontal strips look far thicker than vertical ones.
 */
const STRIP_MAX = 3;
const STRIP_DEPTH = 0.1;
/** Sub-blocks per 4px, so stratum waves keep their pixel size at any SUB. */
const K = 4 / SUB;
const TOP_SY = (DIRT_TOP_ROW * CELL) / SUB;
const DIRT_SH = SH - TOP_SY;

function hash(a: number, b: number, c: number): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const CELL_SUBS = CELL / SUB;
/** Length (in blocks) of each straight piece of a ragged tunnel edge. */
const JAG_RUN = Math.max(1, 2 / SUB);

/** Edge wobble (-1, 0 or +1 blocks) for one run along one cell boundary. */
function jag(boundary: number, run: number, axis: number): number {
  const h = hash(boundary, run, axis + 101);
  return h < 0.3 ? -1 : h > 0.7 ? 1 : 0;
}

/**
 * The dirt as a wall of small voxels (3 deep). Carved blocks collapse their
 * instances to zero scale; a 70% faded copy of the same layer pixels shows
 * through tunnels, with the night sky visible behind.
 */
export class DirtRenderer {
  readonly group = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly back: THREE.Mesh;
  private readonly backTex: THREE.CanvasTexture;
  private readonly backCanvas: HTMLCanvasElement;
  private readonly graffiti: THREE.Mesh;
  private readonly graffitiTex: THREE.CanvasTexture;
  private readonly graffitiCanvas: HTMLCanvasElement;
  private version = -1;
  private graffitiPaint: GraffitiPaint | null = null;
  private graffitiRound = 1;
  private readonly m = new THREE.Matrix4();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private stratumOfSub = new Uint8Array(SW * SH);
  colors: number[] = [...biomeForRound(1).strata];
  private readonly bedrock: THREE.Mesh;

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
      new THREE.MeshLambertMaterial({ map: this.backTex, transparent: true, opacity: 0.3, depthWrite: false }),
    );
    this.back.position.set(0, -DIRT_TOP_ROW / 2, -DEPTH / 2 - 0.01);
    this.back.receiveShadow = true;
    this.group.add(this.back);

    this.graffitiCanvas = document.createElement('canvas');
    this.graffitiCanvas.width = SW;
    this.graffitiCanvas.height = DIRT_SH;
    this.graffitiTex = new THREE.CanvasTexture(this.graffitiCanvas);
    this.graffitiTex.magFilter = THREE.NearestFilter;
    this.graffitiTex.minFilter = THREE.NearestFilter;
    this.graffitiTex.colorSpace = THREE.SRGBColorSpace;
    this.graffiti = new THREE.Mesh(
      new THREE.PlaneGeometry(COLS, ROWS - DIRT_TOP_ROW),
      new THREE.MeshBasicMaterial({
        map: this.graffitiTex,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      }),
    );
    this.graffiti.position.set(0, -DIRT_TOP_ROW / 2, -DEPTH / 2 - 0.004);
    this.graffiti.visible = false;
    this.group.add(this.graffiti);
    void loadKrypdohLogo().then(() => this.paintGraffiti(this.graffitiRound));

    // Bedrock lip under the field.
    this.bedrock = new THREE.Mesh(
      new THREE.BoxGeometry(COLS + 0.5, 0.35, DEPTH + 0.2),
      new THREE.MeshLambertMaterial({ color: biomeForRound(1).bedrock }),
    );
    this.bedrock.position.set(0, -ROWS / 2 - 0.175, 0);
    this.bedrock.receiveShadow = true;
    this.group.add(this.bedrock);
  }

  private stratumAt(sx: number, sy: number): number {
    let s = 0;
    const x = sx / K;
    const n = this.colors.length;
    const band = DIRT_SH / n;
    for (let k = 1; k < n; k++) {
      const wave = Math.round((Math.sin(x * 0.45 + k * 1.9) * 1.1 + Math.sin(x * 0.17 + k) * 0.8) * K);
      if (sy >= TOP_SY + band * k + wave) s = k;
    }
    return s;
  }

  /** Rebuild everything (new round or palette). */
  rebuild(round: number): void {
    const biome = biomeForRound(round);
    this.colors = [...biome.strata];
    (this.bedrock.material as THREE.MeshLambertMaterial).color.setHex(biome.bedrock);
    const col = new THREE.Color();
    const ctx = this.backCanvas.getContext('2d')!;
    const darkCut = biome.flecks ? 0.88 : 0.955;
    const brightCut = biome.flecks ? 0.08 : 0.03;
    const brightAmt = biome.flecks ? 1.45 : 1.25;
    for (let sy = TOP_SY; sy < SH; sy++) {
      for (let sx = 0; sx < SW; sx++) {
        const s = this.stratumAt(sx, sy);
        this.stratumOfSub[sy * SW + sx] = s;
        const base = this.colors[s];
        const r = hash(Math.floor(sx / K), Math.floor(sy / K), round);
        let c = shade(base, 0.9 + r * 0.2);
        if (r > darkCut) c = shade(base, 0.62);
        else if (r < brightCut) c = shade(base, brightAmt);
        const dy = sy - TOP_SY;
        if (dy < K || (dy < 2 * K && hash(Math.floor(sx / K), 7, round) > 0.55)) c = shade(biome.grass, 0.9 + r * 0.25);
        for (let l = 0; l < LAYERS; l++) {
          const i = this.index(sx, sy, l);
          const lc = l === LAYERS - 1 ? c : shade(c, 0.82 + hash(sx, sy, l) * 0.12);
          this.mesh.setColorAt(i, col.setHex(lc));
        }
        ctx.fillStyle = `#${c.toString(16).padStart(6, '0')}`;
        ctx.fillRect(sx, dy, 1, 1);
      }
    }
    this.paintGraffiti(round);
    this.backTex.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    for (let sy = TOP_SY; sy < SH; sy++) for (let sx = 0; sx < SW; sx++) this.updateBlock(sx, sy);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.dirt.dirty.length = 0;
    this.version = this.dirt.version;
  }

  /** Last-row KRYPDOH tag: hidden on closed dirt, visible only in dug tunnels. */
  private paintGraffiti(round: number): void {
    this.graffitiRound = round;
    const gctx = this.graffitiCanvas.getContext('2d')!;
    gctx.clearRect(0, 0, SW, DIRT_SH);
    const show = krypdohVisible(round);
    this.graffiti.visible = show;
    if (!show) {
      this.graffitiPaint = null;
      this.graffitiTex.needsUpdate = true;
      return;
    }
    const dirtPixels = this.backCanvas.getContext('2d')!.getImageData(0, 0, SW, DIRT_SH).data;
    this.graffitiPaint = paintKrypdoh(this.graffitiCanvas, DIRT_SH, round, dirtPixels);
    this.revealGraffiti();
  }

  private revealGraffiti(): void {
    if (!this.graffitiPaint) return;
    revealGraffitiInTunnels(this.graffitiCanvas, this.graffitiPaint, DIRT_SH, this.dirt.open, TOP_SY);
    this.graffitiTex.needsUpdate = true;
  }

  private index(sx: number, sy: number, l: number): number {
    return ((sy - TOP_SY) * SW + sx) * LAYERS + l;
  }

  /**
   * Drawn openness: the dirt grid sampled with a ±1 block wobble in short runs,
   * so tunnel edges and the thin walls between tunnels look ragged like the
   * arcade. The offset is keyed on the nearest cell boundary, so both blocks
   * of a 2-block wall shift together and the wobble never breaks through.
   */
  private isOpen(sx: number, sy: number): boolean {
    if (sy < TOP_SY) return true;
    if (sy >= SH) return false;
    // The field's outer edges stay straight: a wobble there leaves loose teeth
    // on the bottom row's floor (in front of the graffiti) or breaches the sides.
    const bx = Math.round(sx / CELL_SUBS);
    const by = Math.round(sy / CELL_SUBS);
    const dx = bx <= 0 || bx >= COLS ? 0 : jag(bx, Math.floor(sy / JAG_RUN), 0);
    const dy = by >= ROWS ? 0 : jag(by, Math.floor(sx / JAG_RUN), 1);
    const x = Math.max(0, Math.min(SW - 1, sx + dx));
    const y = Math.max(TOP_SY, Math.min(SH - 1, sy + dy));
    return this.dirt.open[y * SW + x] === 1;
  }

  /** Is this dirt block part of a thin horizontal strip (open space directly above and below)? */
  private inStrip(sx: number, sy: number): boolean {
    let up = 0;
    while (up < STRIP_MAX && !this.isOpen(sx, sy - up - 1)) up++;
    if (up >= STRIP_MAX) return false;
    let down = 0;
    while (up + down + 1 <= STRIP_MAX && !this.isOpen(sx, sy + down + 1)) down++;
    return up + down + 1 <= STRIP_MAX && this.isOpen(sx, sy + down + 1);
  }

  private updateBlock(sx: number, sy: number): void {
    const open = this.isOpen(sx, sy);
    const strip = !open && this.inStrip(sx, sy);
    for (let l = 0; l < LAYERS; l++) {
      const i = this.index(sx, sy, l);
      if (open) this.mesh.setMatrixAt(i, this.zero);
      else {
        const zs = strip ? STRIP_DEPTH / LAYERS : ZVOX;
        this.m.makeScale(VOX, VOX, zs);
        this.m.setPosition(
          (sx * SUB + SUB / 2) / CELL - COLS / 2,
          ROWS / 2 - (sy * SUB + SUB / 2) / CELL,
          DEPTH / 2 - (LAYERS - l - 0.5) * zs,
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
    const touched = new Set<number>();
    for (const i of this.dirt.dirty) {
      const sx0 = i % SW;
      const sy0 = Math.floor(i / SW);
      // The jag wobble reaches one block sideways; carving can also turn
      // neighbouring blocks in a column into a thin strip.
      for (let sx = Math.max(0, sx0 - 1); sx <= Math.min(SW - 1, sx0 + 1); sx++) {
        for (let sy = Math.max(TOP_SY, sy0 - STRIP_MAX - 1); sy <= Math.min(SH - 1, sy0 + STRIP_MAX + 1); sy++) {
          touched.add(sy * SW + sx);
        }
      }
    }
    for (const i of touched) this.updateBlock(i % SW, Math.floor(i / SW));
    this.dirt.dirty.length = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.revealGraffiti();
  }
}

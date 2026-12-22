import * as THREE from 'three';
import { COLS, DIRT_TOP_ROW, ROWS, toWorldX, toWorldY } from '../core/constants';
import type { Effects, GameMode } from '../core/types';
import type { Enemy } from '../entities/Enemy';
import type { Pickup } from '../entities/Bonus';
import type { Player } from '../entities/Player';
import type { Rock } from '../entities/Rock';
import { biomeForRound } from '../world/Biomes';
import type { DirtGrid } from '../world/DirtGrid';
import { DirtRenderer } from './DirtRenderer';
import { Particles } from './Particles';
import { Labels, Popups, type SceneLabel } from './VoxelText';
import { lambert, spriteMesh, unitBox } from './VoxelModel';
import logoUrl from '../assets/logo.png';
import { FLOWER_BIG, FLOWER_SMALL } from './models/sprites';
import { EnemyView, HeroView, PickupView, PumpView, RockView, type View } from './Views';
import { CowUfoView } from './CowUfoView';
import type { CowUfo } from '../entities/CowUfo';
import { DigDugConstellation } from './Constellation';
import { FloodView } from './FloodView';
import { Fireworks } from './Fireworks';
import type { Flood, HoleSpawn } from '../world/Flood';

export interface SceneState {
  readonly mode: GameMode;
  readonly round: number;
  readonly tick: number;
  readonly overdrive: number;
  readonly dirt: DirtGrid;
  readonly player: Player;
  readonly enemies: readonly Enemy[];
  readonly rocks: readonly Rock[];
  readonly pickups: readonly Pickup[];
  readonly cowUfo: CowUfo;
  readonly flood: Flood;
  readonly hole: HoleSpawn | null;
  /** Show the hidden hole's marker (H secret). */
  readonly holeRevealed: boolean;
}

const TILT = THREE.MathUtils.degToRad(17);
const FOV = 18;

/** Three.js scene: tilted side-view camera over a voxel dirt wall, plus all entity views and effects. */
export class Renderer implements Effects {
  private renderer: THREE.WebGLRenderer;
  private antialias: boolean;
  private readonly sun: THREE.DirectionalLight;
  /** Frames are capped at 60fps, so adaptQuality expects gaps of a few display refreshes. */
  fpsCapped = false;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  private readonly target = new THREE.Vector3(0, -0.1, 0);
  private camDist = 40;
  private readonly dirtView: DirtRenderer;
  private readonly particles = new Particles();
  private readonly popups = new Popups();
  private readonly labels = new Labels();
  private readonly hero = new HeroView();
  private readonly pump = new PumpView();
  private readonly enemyViews = new Map<Enemy, EnemyView>();
  private readonly rockViews = new Map<Rock, RockView>();
  private readonly pickupViews = new Map<Pickup, PickupView>();
  private readonly cowUfoView = new CowUfoView();
  private readonly flowers = new THREE.Group();
  private readonly logo = new THREE.Group();
  private readonly stars: THREE.InstancedMesh;
  private readonly starData: { x: number; y: number; z: number; s: number; p: number }[] = [];
  private titleDim: THREE.Mesh | null = null;
  private pixelRatio = 1;
  private lastFrameAt = 0;
  private slowFrames = 0;
  private sampledFrames = 0;
  private flowerRound = -1;
  private biomeRound = -1;
  private moon: THREE.Object3D | null = null;
  private shakeAmt = 0;
  private frame = 0;
  private skyCanvas: HTMLCanvasElement | null = null;
  private skyTex: THREE.CanvasTexture | null = null;
  private skyRound = -1;
  /** Shooting stars left to spawn this level: 0, 1, or 2. */
  private shootingLeft = 0;
  private nextShootAt = 0;
  private shootLife = 0;
  private shootMax = 1;
  private readonly shootHead: THREE.Mesh;
  private readonly shootTrail: THREE.Mesh[] = [];
  private shootX = 0;
  private shootY = 0;
  private shootVX = 0;
  private shootVY = 0;
  private readonly constellation = new DigDugConstellation();
  private readonly floodView = new FloodView();
  private readonly fireworks = new Fireworks();

  constructor(canvas: HTMLCanvasElement, dirt: DirtGrid, antialias = true) {
    this.antialias = antialias;
    this.pixelRatio = Math.min(window.devicePixelRatio, 1.5);
    this.renderer = this.createRenderer(canvas, true);
    this.scene.background = new THREE.Color(0x05060f);

    const hemi = new THREE.HemisphereLight(0xb8c8ff, 0x3a2010, 1.25);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff0dc, 2.4);
    sun.position.set(-6, 12, 14);
    sun.target.position.set(0, -1, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -12;
    sc.right = 12;
    sc.top = 13;
    sc.bottom = -13;
    sc.near = 1;
    sc.far = 50;
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.02;
    this.sun = sun;
    this.scene.add(sun, sun.target);
    const rim = new THREE.DirectionalLight(0x6a7aff, 0.6);
    rim.position.set(8, 4, -6);
    this.scene.add(rim);

    this.dirtView = new DirtRenderer(dirt);
    this.scene.add(this.dirtView.group, this.floodView.group);
    this.scene.add(this.particles.mesh, this.popups.group, this.labels.group, this.hero.root, this.pump.root, this.flowers, this.logo, this.cowUfoView.root);

    this.stars = this.buildSky();
    const shootMat = new THREE.MeshBasicMaterial({ color: 0xfff6d0, transparent: true, opacity: 0 });
    this.shootHead = new THREE.Mesh(unitBox, shootMat);
    this.shootHead.visible = false;
    this.shootHead.frustumCulled = false;
    this.scene.add(this.shootHead);
    this.scene.add(this.constellation.group, this.fireworks.mesh);
    for (let i = 0; i < 5; i++) {
      const bit = new THREE.Mesh(
        unitBox,
        new THREE.MeshBasicMaterial({ color: 0xffe8a0, transparent: true, opacity: 0 }),
      );
      bit.visible = false;
      bit.frustumCulled = false;
      this.shootTrail.push(bit);
      this.scene.add(bit);
    }
    this.buildLogo();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private createRenderer(canvas: HTMLCanvasElement, shadows: boolean): THREE.WebGLRenderer {
    const r = new THREE.WebGLRenderer({ canvas, antialias: this.antialias, powerPreference: 'high-performance' });
    r.setPixelRatio(this.pixelRatio);
    r.shadowMap.enabled = shadows;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    return r;
  }

  /** The canvas currently drawn to (replaced when antialiasing is toggled). */
  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /**
   * Antialiasing is fixed when a WebGL context is created, so switching it
   * swaps in a fresh canvas and renderer; scene resources re-upload on the
   * next frame.
   */
  setAntialias(on: boolean): void {
    if (on === this.antialias) return;
    this.antialias = on;
    const old = this.renderer;
    const canvas = old.domElement.cloneNode(false) as HTMLCanvasElement;
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.renderer = this.createRenderer(canvas, old.shadowMap.enabled);
    old.domElement.replaceWith(canvas);
    old.dispose();
    old.forceContextLoss();
    this.resize();
  }

  private paintSky(round: number): void {
    const canvas = this.skyCanvas;
    const tex = this.skyTex;
    if (!canvas || !tex) return;
    const g = canvas.getContext('2d')!;
    const stops = biomeForRound(round).sky;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, stops[0]);
    grad.addColorStop(0.45, stops[1]);
    grad.addColorStop(0.62, stops[2]);
    grad.addColorStop(0.7, stops[3]);
    grad.addColorStop(1, stops[4]);
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
    tex.needsUpdate = true;
  }

  /** Roll 0-2 shooting stars for the new level; some levels get none. */
  private syncShootingStar(s: SceneState): void {
    if (s.round !== this.skyRound) {
      this.skyRound = s.round;
      const roll = Math.random();
      this.shootingLeft = roll < 0.38 ? 0 : roll < 0.82 ? 1 : 2;
      this.nextShootAt = s.tick + 240 + Math.floor(Math.random() * 720);
      this.shootLife = 0;
      this.shootHead.visible = false;
      for (const bit of this.shootTrail) bit.visible = false;
    }
    const live =
      s.mode === 'playing' ||
      s.mode === 'ready' ||
      s.mode === 'dying' ||
      s.mode === 'bonus' ||
      s.mode === 'bonusReady';
    if (live && this.shootLife <= 0 && this.shootingLeft > 0 && s.tick >= this.nextShootAt) {
      this.spawnShootingStar();
      this.shootingLeft--;
      this.nextShootAt = s.tick + 480 + Math.floor(Math.random() * 900);
    }
    if (this.shootLife > 0) {
      this.shootLife--;
      this.shootX += this.shootVX;
      this.shootY += this.shootVY;
    }
  }

  private spawnShootingStar(): void {
    const fromLeft = Math.random() < 0.5;
    this.shootX = fromLeft ? -16 - Math.random() * 4 : 16 + Math.random() * 4;
    this.shootY = 7.2 + Math.random() * 4.2;
    this.shootVX = (fromLeft ? 1 : -1) * (0.28 + Math.random() * 0.16);
    this.shootVY = -(0.08 + Math.random() * 0.1);
    this.shootMax = 56 + Math.floor(Math.random() * 20);
    this.shootLife = this.shootMax;
  }

  private drawShootingStar(): void {
    const on = this.shootLife > 0;
    this.shootHead.visible = on;
    const fade = on ? Math.min(1, this.shootLife / 10, (this.shootMax - this.shootLife + 1) / 8) : 0;
    const headMat = this.shootHead.material as THREE.MeshBasicMaterial;
    headMat.opacity = 0.95 * fade;
    this.shootHead.position.set(this.shootX, this.shootY, -5.2);
    this.shootHead.scale.setScalar(0.28);
    const len = Math.hypot(this.shootVX, this.shootVY) || 1;
    const tx = -this.shootVX / len;
    const ty = -this.shootVY / len;
    this.shootTrail.forEach((bit, i) => {
      bit.visible = on;
      const mat = bit.material as THREE.MeshBasicMaterial;
      mat.opacity = fade * (0.55 - i * 0.09);
      bit.position.set(this.shootX + tx * (0.32 + i * 0.28), this.shootY + ty * (0.32 + i * 0.28), -5.3);
      bit.scale.setScalar(0.18 - i * 0.02);
    });
  }

  private syncBiome(round: number): void {
    if (round === this.biomeRound) return;
    this.biomeRound = round;
    const biome = biomeForRound(round);
    this.scene.background = new THREE.Color(biome.background);
    this.paintSky(round);
  }

  private buildSky(): THREE.InstancedMesh {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    this.skyCanvas = c;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.skyTex = tex;
    this.paintSky(1);
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(120, 80), new THREE.MeshBasicMaterial({ map: tex, depthWrite: false }));
    sky.position.set(0, 4, -14);
    this.scene.add(sky);

    const n = 90;
    const stars = new THREE.InstancedMesh(unitBox, new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const d = {
        x: (Math.random() - 0.5) * 46,
        y: 6 + Math.random() * 7,
        z: -6 - Math.random() * 5,
        s: 0.05 + Math.random() * 0.09,
        p: Math.random() * 10,
      };
      this.starData.push(d);
      stars.setColorAt(i, col.setHex([0xffffff, 0xbfd4ff, 0xfff0b0, 0xffc0e8][i % 4]));
    }
    stars.frustumCulled = false;
    this.scene.add(stars);

    const moon = spriteMesh(
      {
        palette: { M: 0xfff3c4, S: 0xd8caa0 },
        rows: ['..MMMM..', '.MMMS...', 'MMMS....', 'MMS.....', 'MMS.....', 'MMMS....', '.MMMS...', '..MMMM..'],
      },
      0.17,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      3,
    );
    moon.castShadow = false;
    moon.position.set(-10.5, 8.6, -6);
    this.scene.add(moon);
    this.moon = moon;
    return stars;
  }

  /** Is the screen point (client px) on the moon? Generous, since it's small. */
  hitsMoon(clientX: number, clientY: number): boolean {
    if (!this.moon) return false;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const toScreen = (v: THREE.Vector3): [number, number] => {
      v.project(this.camera);
      return [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height];
    };
    const c = this.moon.position.clone();
    const [mx, my] = toScreen(c.clone());
    const [ex] = toScreen(c.add(new THREE.Vector3(1, 0, 0)));
    const radius = Math.max(18, Math.abs(ex - mx) * 1.1);
    return Math.hypot(clientX - mx, clientY - my) <= radius;
  }

  private buildLogo(): void {
    const mat = new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.position.set(0, 3.55, 2.2);
    mesh.frustumCulled = false;
    this.logo.add(mesh);

    new THREE.TextureLoader().load(logoUrl, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      mat.map = tex;
      mat.needsUpdate = true;
      const img = tex.image as { width: number; height: number };
      const width = 9.4;
      mesh.scale.set(width, width / (img.width / img.height), 1);
    });

    const dim = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 50),
      new THREE.MeshBasicMaterial({ color: 0x05060f, transparent: true, opacity: 0.5, depthWrite: false }),
    );
    dim.position.set(0, 0, 1.2);
    this.titleDim = dim;
    this.scene.add(dim);
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    const halfH = ROWS / 2 + 1.3;
    const halfW = COLS / 2 + 0.8;
    this.camDist = Math.max(halfH / t, halfW / (t * this.camera.aspect));
    this.camera.updateProjectionMatrix();
  }

  /** Effects interface (logical pixel coordinates). */
  shards(px: number, py: number, colors: readonly number[], count: number, power: number): void {
    this.particles.burst(toWorldX(px), toWorldY(py), colors, count, power);
  }
  debris(px: number, py: number): void {
    const c = this.dirtView.colorAt(px, py);
    for (let i = 0; i < 3; i++) {
      this.particles.spawn(
        toWorldX(px) + (Math.random() - 0.5) * 0.4,
        toWorldY(py) + (Math.random() - 0.5) * 0.4,
        0.2 + Math.random() * 0.2,
        (Math.random() - 0.5) * 0.05,
        0.02 + Math.random() * 0.04,
        Math.random() * 0.04,
        c,
        0.05 + Math.random() * 0.05,
        24 + Math.random() * 16,
        toWorldY(py) - 0.5,
      );
    }
  }
  popup(px: number, py: number, text: string, color: number): void {
    this.popups.add(toWorldX(px), toWorldY(py), text, color);
  }
  shake(amount: number): void {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  /** Replace the steady in-scene labels (empty clears them). */
  setLabels(list: readonly SceneLabel[]): void {
    this.labels.set(list, (px, py) => [toWorldX(px), toWorldY(py)]);
  }

  /** Stars form a tiny Dig Dug, hold, then scatter. No score or gameplay effect. */
  playDigDugConstellation(): void {
    this.constellation.play();
  }

  constellationPhase(): 'idle' | 'gather' | 'hold' | 'scatter' {
    return this.constellation.phase;
  }

  /** Three seconds of fireworks over the field. No score or gameplay effect. */
  playFireworks(): void {
    this.fireworks.play();
  }

  /** Per-simulation-tick effect updates; returns how many fireworks burst this tick. */
  tick(): number {
    this.particles.update();
    this.popups.update();
    this.constellation.tick();
    this.shakeAmt *= 0.86;
    if (this.shakeAmt < 0.002) this.shakeAmt = 0;
    return this.fireworks.tick();
  }

  clearEffects(): void {
    this.particles.clear();
  }

  private syncMap<K, V extends View>(map: Map<K, V>, items: readonly K[], make: (k: K) => V, extra?: (v: V) => THREE.Object3D[]): void {
    for (const k of items) {
      if (!map.has(k)) {
        const v = make(k);
        map.set(k, v);
        this.scene.add(v.root, ...(extra ? extra(v) : []));
      }
    }
    for (const [k, v] of map) {
      if (!items.includes(k)) {
        this.scene.remove(v.root, ...(extra ? extra(v) : []));
        v.dispose();
        map.delete(k);
      }
    }
  }

  private syncFlowers(round: number): void {
    if (round === this.flowerRound) return;
    this.flowerRound = round;
    for (const c of [...this.flowers.children]) {
      this.flowers.remove(c);
      if (c instanceof THREE.InstancedMesh) {
        c.dispose();
        (c.material as THREE.Material).dispose();
      }
    }
    const big = Math.floor(round / 10);
    const small = round % 10;
    let x = COLS / 2 - 0.45;
    const ground = ROWS / 2 - DIRT_TOP_ROW;
    for (let i = 0; i < big + small; i++) {
      const isBig = i < big;
      const m = spriteMesh(isBig ? FLOWER_BIG : FLOWER_SMALL, isBig ? 0.085 : 0.07, lambert(), 3);
      const h = (isBig ? 11 : 8) * (isBig ? 0.085 : 0.07);
      m.position.set(x, ground + h / 2, -0.15);
      m.userData.phase = i * 0.7;
      this.flowers.add(m);
      x -= isBig ? 0.9 : 0.6;
    }
  }

  /** Drop render resolution when the GPU can't hold ~60fps (fill-rate bound on integrated GPUs). */
  private adaptQuality(): void {
    const now = performance.now();
    const dt = now - this.lastFrameAt;
    this.lastFrameAt = now;
    // Ignore hitches from hidden/throttled tabs.
    if (dt > 100 || document.hidden) return;
    this.sampledFrames++;
    if (dt > (this.fpsCapped ? 26 : 19)) this.slowFrames++;
    if (this.sampledFrames < 90) return;
    if (this.slowFrames > 45 && this.pixelRatio > 0.75) {
      this.pixelRatio = Math.max(0.75, this.pixelRatio - 0.25);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.resize();
    } else if (this.slowFrames > 45 && this.renderer.shadowMap.enabled) {
      // Last resort: the shadow pass and its filtering are the biggest remaining GPU cost.
      this.renderer.shadowMap.enabled = false;
      this.scene.traverse((o) => {
        const mat = (o as THREE.Mesh).material;
        if (!mat) return;
        for (const m of Array.isArray(mat) ? mat : [mat]) m.needsUpdate = true;
      });
    }
    this.sampledFrames = 0;
    this.slowFrames = 0;
  }

  render(s: SceneState, alpha: number): void {
    this.frame++;
    this.adaptQuality();
    const tick = s.tick;
    this.syncBiome(s.round);
    this.dirtView.sync(s.round);
    this.floodView.sync(s.flood, s.hole, s.holeRevealed, this.frame);
    this.syncFlowers(s.round);
    this.syncShootingStar(s);

    const title = s.mode === 'title';
    this.logo.visible = title;
    if (this.titleDim) this.titleDim.visible = title;

    const od = s.overdrive > 0;
    this.hero.update(s.player, alpha, tick, od);
    this.pump.update(s.player, alpha, od, tick);

    this.syncMap(this.enemyViews, s.enemies, (e) => new EnemyView(e), (v) => (v.fire ? [v.fire.root] : []));
    for (const [e, v] of this.enemyViews) v.update(e, alpha, tick);
    this.syncMap(this.rockViews, s.rocks, (r) => new RockView(r.shape));
    for (const [r, v] of this.rockViews) v.update(r, alpha);
    this.syncMap(this.pickupViews, s.pickups, (p) => new PickupView(p));
    for (const [p, v] of this.pickupViews) v.update(p, tick);
    this.cowUfoView.update(s.cowUfo, alpha, tick);

    const m = new THREE.Matrix4();
    this.starData.forEach((d, i) => {
      const tw = d.s * (0.55 + 0.45 * Math.sin(this.frame * 0.05 + d.p));
      m.makeScale(tw, tw, tw);
      m.setPosition(d.x, d.y, d.z);
      this.stars.setMatrixAt(i, m);
    });
    this.stars.instanceMatrix.needsUpdate = true;
    this.drawShootingStar();
    this.constellation.draw(this.frame);
    this.flowers.children.forEach((f) => {
      f.rotation.z = Math.sin(this.frame * 0.04 + (f.userData.phase as number)) * 0.08;
    });

    const sx = (Math.random() - 0.5) * this.shakeAmt;
    const sy = (Math.random() - 0.5) * this.shakeAmt;
    this.camera.position.set(
      this.target.x + sx,
      this.target.y + Math.sin(TILT) * this.camDist + sy,
      this.target.z + Math.cos(TILT) * this.camDist,
    );
    this.camera.lookAt(this.target.x + sx, this.target.y + sy, this.target.z);
    this.renderer.render(this.scene, this.camera);
  }
}

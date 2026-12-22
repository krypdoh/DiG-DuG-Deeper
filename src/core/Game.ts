import {
  CELL,
  COLS,
  EXTRA_LIFE_AT,
  EXTRA_LIFE_EVERY,
  FYGAR_HUNT_ROUND,
  FYGAR_HUNT_TICKS,
  LEFT,
  RIGHT,
  DOWN,
  PLAYER_SPEED,
  POP_POINTS,
  ROCK_POINTS,
  ROWS,
  START_X,
  START_Y,
  boxesOverlap,
  stratumOfRow,
} from './constants';
import type { Input } from './Input';
import { HighScores } from './HighScores';
import { CHEAT_LABELS, anyCheat, loadCheats, saveCheats, type CheatName } from './Cheats';
import { SETTING_LABELS, loadSettings, saveSettings, type SettingName } from './Settings';
import { LEVEL_MAX, ToggleMenu } from '../ui/ToggleMenu';
import { audio, type SfxName } from './sound';
import type { DeathCause, Effects, GameCtx, GameMode } from './types';
import { biomeForRound } from '../world/Biomes';
import { DirtGrid } from '../world/DirtGrid';
import { Flood, type FluidKind, type HoleSpawn } from '../world/Flood';
import { generateLevel } from '../world/Level';
import type { EnemyState } from '../entities/Enemy';
import { Player } from '../entities/Player';
import { Enemy } from '../entities/Enemy';
import { Pooka } from '../entities/Pooka';
import { Fygar } from '../entities/Fygar';
import { Rock } from '../entities/Rock';
import {
  Pickup,
  gemPoints,
  lootPoints,
  rollRockLoot,
  vegetablePoints,
  LOOT_DROP_CHANCE,
  LOOT_POPUP,
  LOOT_SHARDS,
  type LootName,
} from '../entities/Bonus';
import type { GemSpawn } from '../world/Level';
import {
  bonusAfterClear,
  generateBonus,
  harvestPoints,
  type BonusKind,
  type BonusLayout,
  type ConcertPlan,
} from '../world/BonusRounds';
import { Renderer, type SceneState } from '../render/Renderer';
import { HUD } from '../ui/HUD';
import { CowUfo } from '../entities/CowUfo';
import { CastScene, DemoScene, InfoScene, type AttractScene } from './Attract';

const HI_KEY = 'digdugreloaded.hiscore';
const LEGACY_HI_KEY = 'digdugdeeper.hiscore';
const COMBO_WINDOW = 150;
const OVERDRIVE_TICKS = 480;
const POOKA_SHARDS = [0x9a52f0, 0xd8b8ff, 0xffa030, 0xffffff, 0x6a2ac0];
const FYGAR_SHARDS = [0x22b5c9, 0x1680a0, 0xfff0c0, 0x3050d8, 0xffe14a];
const HERO_SHARDS = [0xf4f6ff, 0x2f6df2, 0x5fe0ff, 0xffc994];
const GEM_SHARDS: Record<string, readonly number[]> = {
  copper: [0xc87840, 0xf0b070, 0xffffff],
  silver: [0xd0d8e8, 0xffffff, 0x8aa0c0],
  gold: [0xffd24a, 0xfff0a0, 0xffffff],
  ruby: [0xff3a4a, 0xff8a90, 0xffffff],
};
const INITIAL_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!?.* ';
/** Attract loop: title for this long, then the character roll call, the demo, and the high score table. */
const TITLE_TICKS = 600;
const ATTRACT_SCORES_TICKS = 420;
const RESULT_SCORES_TICKS = 600;
const ENTRY_TIMEOUT_TICKS = 60 * 45;
const MOON_CLICKS = 10;
/** Longest pause (ms) between moon clicks that still counts as "in a row". */
const MOON_CLICK_GAP = 1500;
/** Chance a cow/UFO gag plays at the start of a normal round. */
const COW_UFO_CHANCE = 0.05;
/** C-C-C must land inside this many ticks from round start (10s at 60Hz). */
const COW_UFO_WINDOW = 600;
/** The H secret shows the hidden hole for 3s. */
const HOLE_REVEAL_TICKS = 180;
/** How long the flood warning stays up. */
const FLOOD_MSG_TICKS = 240;
/** Grace period between springing the hole and the fluid starting to flow. */
const FLOOD_DELAY_TICKS = 120;
/** Modes where the cheat level skips (N, #) are allowed. */
const JUMP_MODES = new Set(['ready', 'playing', 'dying', 'roundClear', 'bonusReady', 'bonus', 'bonusEnd']);
/** Bonus intro card, then the how-to card for bonuses that carry a hint. */
const BONUS_CARD_TICKS = 100;
const BONUS_HINT_TICKS = 180;
/** Enemies one rock must crush to set off fireworks. */
const FIREWORK_CRUSH = 3;
/** F-F-F secret: presses in a row, each within this many ticks of the last. */
const FIREWORK_KEY_PRESSES = 3;
const FIREWORK_KEY_GAP = 60;
const FLUID_SHARDS: Record<FluidKind, readonly number[]> = {
  water: [0x5fe0ff, 0x2a7fff, 0xffffff, 0xaee8ff],
  magma: [0xff7a1a, 0xffe14a, 0xff3a10, 0xfff0a0],
};
/** Full-bodied enemies drown; eyes-only ghosts drift through the dirt above it. */
const DROWNABLE: ReadonlySet<EnemyState> = new Set<EnemyState>(['roam', 'flee', 'charge', 'fire', 'inflated']);

/** Owns the simulation, the state machine (Title, Ready, Playing, Dying, RoundClear, GameOver) and scoring. */
export class Game implements GameCtx, SceneState {
  mode: GameMode = 'title';
  readonly dirt = new DirtGrid();
  readonly flood = new Flood(this.dirt);
  /** This round's hidden water/magma hole, if any. */
  hole: HoleSpawn | null = null;
  readonly player = new Player();
  enemies: Enemy[] = [];
  rocks: Rock[] = [];
  pickups: Pickup[] = [];
  bonusKind: BonusKind | null = null;
  readonly cowUfo = new CowUfo();
  private buriedGems: GemSpawn[] = [];
  round = 1;
  tick = 0;
  overdrive = 0;
  readonly fx: Effects;
  readonly cheats = loadCheats();

  private score = 0;
  /** A cheat was on at some point this game: no high score entry. */
  private cheated = false;
  private moonClicks = 0;
  private lastMoonClick = 0;
  private readonly cheatMenu: ToggleMenu;
  readonly settings = loadSettings();
  private readonly optionsMenu: ToggleMenu;
  private hi = 0;
  private lives = 3;
  private nextLife = EXTRA_LIFE_AT;
  private modeT = 0;
  roundT = 0;
  private paused = false;
  private intro = false;
  private introAcc = 0;
  private combo = 0;
  private lastPopTick = -9999;
  private rocksFallen = 0;
  private bonusSpawned = false;
  private pickSpawned = false;
  private pops = 0;
  private hitstop = 0;
  private walking = false;
  private bonusLayout: BonusLayout | null = null;
  private bonusLeft = 0;
  private bonusResult: 'perfect' | 'clear' | 'miss' | null = null;
  private harvestSpawned = 0;
  private harvestGot = 0;
  private harvestEscaped = 0;
  private harvestWait = 0;
  private harvestGoldLeft = false;
  private caveFront = 0;
  private quarryRocks: (Rock | null)[] = [];
  private quarryWait: number[] = [];
  private waveIndex = 0;
  private waveWait = 0;
  private fragileMarks: { c: number; r: number; at: number }[] = [];
  private lastFygarHuntT = 0;
  private gemsTaken = 0;
  private gemsTotal = 0;
  private fragileLast = '';
  private concertDropWait = 0;
  private concertEnemyWait = 0;
  private concertDropIndex = 0;
  private concertShape = 0;
  private readonly highScores = new HighScores();
  private initials = ['A', 'A', 'A'];
  private cursor = 0;
  /** Rank of the score just entered (flashes in the table), or -1. */
  private lastRank = -1;
  private readonly renderer: Renderer;
  private readonly hud: HUD;
  private attract: AttractScene | null = null;
  private holeSprung = false;
  private floodMsgT = 0;
  private floodDelay = 0;
  /** Digits typed into the cheat GO TO LEVEL prompt, or null while it's closed. */
  private levelEntry: string | null = null;
  private holeRevealT = 0;
  private cowCStreak = 0;
  private cowWindowUntil = -1;
  private fireworkFStreak = 0;
  private lastFireworkF = -9999;
  private cowPlayed = false;
  /** DEV override for the 5% roll; null uses COW_UFO_CHANCE. */
  debugCowChance: number | null = null;
  /** DEV: next crumbled rock always drops this treasure. */
  debugForceLoot: LootName | null = null;
  /** DEV override for rock loot drop chance; null uses LOOT_DROP_CHANCE. */
  debugLootChance: number | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    hudParent: HTMLElement,
    private readonly input: Input,
  ) {
    this.renderer = new Renderer(canvas, this.dirt, this.settings.antialias);
    this.renderer.fpsCapped = this.settings.cap60;
    this.fx = this.renderer;
    this.hud = new HUD(hudParent);
    this.hi = Math.max(Number(localStorage.getItem(HI_KEY) ?? localStorage.getItem(LEGACY_HI_KEY) ?? 0) || 0, this.highScores.top);
    this.input.onAnyKey = () => void audio.unlock();
    this.input.onPadChange = (connected) => this.hud.setPadMode(connected);
    this.hud.setPadMode(this.input.padConnected);
    this.cheatMenu = new ToggleMenu(
      hudParent,
      'CHEAT MENU',
      '#ff3cc8',
      'cheats',
      (Object.keys(CHEAT_LABELS) as CheatName[]).map((n) => ({
        label: CHEAT_LABELS[n],
        get: () => this.cheats[n],
        toggle: () => this.toggleCheat(n),
      })),
      () => this.cheatMenu.setOpen(false),
    );
    const toLevel = (v: number): number => Math.round(v * LEVEL_MAX);
    this.optionsMenu = new ToggleMenu(
      hudParent,
      'OPTIONS',
      '#5fe0ff',
      'options',
      [
        { label: 'SOUND', get: () => !audio.isMuted, toggle: () => audio.toggleMute() },
        {
          label: 'MUSIC',
          level: () => toLevel(audio.musicVolume),
          set: (v) => audio.setVolumes(v / LEVEL_MAX, audio.sfxVolume),
        },
        {
          label: 'SOUND FX',
          level: () => toLevel(audio.sfxVolume),
          set: (v) => {
            audio.setVolumes(audio.musicVolume, v / LEVEL_MAX);
            audio.sfx('pump');
          },
        },
        ...(Object.keys(SETTING_LABELS) as SettingName[]).map((n) => ({
          label: SETTING_LABELS[n],
          get: () => this.settings[n],
          toggle: () => this.toggleSetting(n),
        })),
      ],
      () => this.optionsMenu.setOpen(false),
    );
    // The canvas is swapped when antialiasing changes, so listen above it.
    window.addEventListener('pointerdown', (ev) => {
      if (ev.target === this.renderer.canvas) this.onMoonClick(ev.clientX, ev.clientY);
    });
    this.enterTitle();
  }

  // ---- cheats ----
  private onMoonClick(x: number, y: number): void {
    if (!this.renderer.hitsMoon(x, y)) {
      this.moonClicks = 0;
      return;
    }
    const now = performance.now();
    if (now - this.lastMoonClick > MOON_CLICK_GAP) this.moonClicks = 0;
    this.lastMoonClick = now;
    if (++this.moonClicks < MOON_CLICKS) return;
    this.moonClicks = 0;
    this.cheatMenu.setOpen(!this.cheatMenu.open);
    if (this.cheatMenu.open) {
      this.setWalking(false);
      this.cheats.enabled = true;
      saveCheats(this.cheats);
      this.cheatMenu.refresh();
      audio.sfx('powerup');
    }
  }

  private toggleCheat(name: CheatName): void {
    this.cheats[name] = !this.cheats[name];
    if (name === 'enabled' && !this.cheats.enabled) {
      for (const k of Object.keys(this.cheats) as CheatName[]) this.cheats[k] = false;
    } else if (this.cheats[name]) this.cheats.enabled = true;
    saveCheats(this.cheats);
    this.cheatMenu.refresh();
    audio.sfx(this.cheats[name] ? 'extraLife' : 'inflate');
  }

  // ---- options ----
  private toggleSetting(name: SettingName): void {
    this.settings[name] = !this.settings[name];
    saveSettings(this.settings);
    if (name === 'antialias') this.renderer.setAntialias(this.settings.antialias);
    this.renderer.fpsCapped = this.settings.cap60;
    this.optionsMenu.refresh();
    audio.sfx(this.settings[name] ? 'extraLife' : 'inflate');
  }

  /** Arrow/Enter/pad control for whichever menu is open; returns false when none is. */
  private driveMenu(): boolean {
    const menu = this.optionsMenu.open ? this.optionsMenu : this.cheatMenu.open ? this.cheatMenu : null;
    if (!menu) return false;
    const input = this.input;
    if (input.pressed('ArrowUp')) menu.move(-1);
    if (input.pressed('ArrowDown')) menu.move(1);
    if (input.pressed('ArrowLeft')) menu.adjust(-1);
    if (input.pressed('ArrowRight')) menu.adjust(1);
    if (input.pressed('Enter') || input.pressed('PadA')) menu.activate();
    if (input.pressed('Escape') || input.pressed('Backspace') || (menu === this.optionsMenu && input.pressed('KeyO'))) {
      menu.setOpen(false);
    }
    return true;
  }

  // ---- GameCtx ----
  sfx(name: SfxName): void {
    audio.sfx(name);
  }

  rockBlocks(x: number, y: number, self?: Rock): boolean {
    for (const r of this.rocks) {
      if (r !== self && r.solid && boxesOverlap({ x, y }, r, 0)) return true;
    }
    return false;
  }

  killPlayer(cause: DeathCause): boolean {
    if (this.player.state !== 'alive' || this.cheats.invulnerable) return false;
    if (this.bonusKind) {
      if (this.mode === 'bonus') this.finishBonus('miss');
      return this.mode === 'bonus' || this.mode === 'bonusEnd';
    }
    if (this.mode !== 'playing') return false;
    this.player.die(cause);
    this.setMode('dying');
    this.overdrive = 0;
    this.setWalking(false);
    audio.stopMusic();
    audio.sfx('death');
    this.fx.shake(0.25);
    return true;
  }

  activeEnemyCount(): number {
    let n = 0;
    for (const e of this.enemies) if (e.active) n++;
    return n;
  }

  enemyPopped(e: Enemy, horizontal: boolean): void {
    const row = Math.round(e.y / CELL);
    let base = POP_POINTS[stratumOfRow(row)];
    if (e.kind === 'fygar' && horizontal) base *= 2;
    const chained = !this.inAttract && this.tick - this.lastPopTick <= COMBO_WINDOW;
    this.combo = chained ? Math.min(this.combo + 1, 8) : 1;
    this.lastPopTick = this.tick;
    const pts = base * this.combo;
    this.award(pts, e.cx, e.cy - 4, this.combo > 1 ? 0xffe14a : 0xffffff);
    if (this.combo > 1) this.fx.popup(e.cx, e.cy + 8, `x${this.combo}`, 0xff3cc8);
    this.fx.shards(e.cx, e.cy, e.kind === 'fygar' ? FYGAR_SHARDS : POOKA_SHARDS, 70, 1.7);
    this.fx.shake(0.16);
    audio.sfx('pop');
    this.hitstop = 3;
    this.pops++;
  }

  rockLanded(_r: Rock, crushed: Enemy[]): void {
    this.rocksFallen++;
    const victims = crushed.filter((e) => e.state === 'crushed');
    for (const e of victims) {
      e.state = 'dead';
      this.fx.shards(e.cx, e.cy, e.kind === 'fygar' ? FYGAR_SHARDS : POOKA_SHARDS, 40, 1.2);
    }
    if (victims.length > 0) {
      const pts = ROCK_POINTS[Math.min(victims.length, ROCK_POINTS.length - 1)];
      this.award(pts, _r.cx, _r.cy - 6, 0xffe14a);
    }
    if (victims.length >= FIREWORK_CRUSH) this.renderer.playFireworks();
    if (this.mode !== 'bonus' && !this.inAttract && this.rocksFallen >= 2 && !this.bonusSpawned) {
      this.bonusSpawned = true;
      this.pickups.push(new Pickup('vegetable', START_X, START_Y, 600, this.round));
      audio.sfx('bonus');
    }
  }

  rockCrumpled(r: Rock): void {
    if (this.bonusKind) return;
    if (this.mode !== 'playing' && this.mode !== 'dying') return;
    const chance = this.debugLootChance ?? LOOT_DROP_CHANCE;
    const name = rollRockLoot(this.debugForceLoot, chance);
    this.debugForceLoot = null;
    if (!name) return;
    const gem = Pickup.rockLoot(r.x, r.y, name);
    this.pickups.push(gem);
    this.fx.shards(gem.cx, gem.cy, LOOT_SHARDS[name], name === 'superDiamond' ? 36 : 22, name === 'superDiamond' ? 1.2 : 0.9);
  }

  harvestHit(p: Pickup): void {
    if (!p.flying || p.harvested || p.expired) return;
    p.harvested = true;
    p.life = 0;
    this.harvestGot++;
    this.award(harvestPoints(this.round, p.gold), p.cx, p.cy - 4, p.gold ? 0xffe14a : 0x9cff8a);
    audio.sfx('bonus');
    this.fx.shards(p.cx, p.cy, p.gold ? [0xffe14a, 0xffffff, 0xffa030] : [0xffe14a, 0x9cff8a, 0xffffff], 28, 1);
  }

  // ---- flow ----
  private setMode(m: GameMode): void {
    this.mode = m;
    this.modeT = 0;
  }

  /** Roll call or demo: points only pop up and never reach the score or high scores. */
  private get inAttract(): boolean {
    return this.mode === 'cast' || this.mode === 'demo';
  }

  private startAttract(scene: AttractScene, mode: 'cast' | 'demo'): void {
    this.clearBonus();
    this.cowUfo.reset();
    this.round = 1;
    this.hitstop = 0;
    this.combo = 0;
    this.attract = scene;
    this.clearHole();
    const cast = scene.setup(this);
    this.enemies = cast.enemies;
    this.rocks = cast.rocks;
    this.pickups = [];
    this.buriedGems = [];
    this.renderer.clearEffects();
    this.setMode(mode);
  }

  private updateAttract(): void {
    const scene = this.attract;
    if (this.input.pressed('Enter') || this.input.pressed('PadA') || !scene) {
      this.attract = null;
      this.newGame();
      return;
    }
    if (this.hitstop > 0) this.hitstop--;
    else scene.update(this);
    if (!scene.done) return;
    if (this.mode === 'cast') this.startAttract(new DemoScene(), 'demo');
    else if (!(scene instanceof InfoScene)) this.startAttract(new InfoScene(), 'demo');
    else {
      this.attract = null;
      this.showScoreTable(-1);
    }
  }

  private setWalking(w: boolean): void {
    if (w === this.walking) return;
    this.walking = w;
    audio.setWalking(w);
  }

  private enterTitle(): void {
    this.setMode('title');
    this.round = 1;
    this.clearBonus();
    this.cowUfo.reset();
    this.loadRound();
    this.player.state = 'hidden';
    audio.playMusic('title');
  }

  private newGame(): void {
    this.score = 0;
    this.cheated = false;
    this.lives = 3;
    this.nextLife = EXTRA_LIFE_AT;
    this.round = 1;
    this.clearBonus();
    this.startRound();
  }

  private loadRound(): void {
    const layout = generateLevel(this.round, this.dirt);
    this.applyLayout(layout.enemies, layout.rocks, layout.gems);
    this.hole = layout.hole;
  }

  private clearHole(): void {
    this.flood.reset();
    this.hole = null;
    this.holeSprung = false;
    this.floodMsgT = 0;
    this.floodDelay = 0;
    this.holeRevealT = 0;
  }

  get holeRevealed(): boolean {
    return this.holeRevealT > 0 && !this.holeSprung;
  }

  private applyLayout(
    enemies: { kind: 'pooka' | 'fygar'; x: number; y: number; dir: 0 | 1 | 2 | 3 }[],
    rocks: { x: number; y: number; shape: number }[],
    gems: GemSpawn[],
  ): void {
    this.enemies = enemies.map((s) => (s.kind === 'fygar' ? new Fygar(s.x, s.y, s.dir) : new Pooka(s.x, s.y, s.dir)));
    for (const e of this.enemies) {
      e.resetToSpawn();
      e.beginRound(this.round);
    }
    this.rocks = rocks.map((r) => new Rock(r.x, r.y, r.shape));
    this.clearHole();
    this.buriedGems = gems.map((g) => ({ ...g }));
    this.pickups = [];
    this.renderer.clearEffects();
  }

  private startRound(): void {
    this.clearBonus();
    this.loadRound();
    this.rocksFallen = 0;
    this.bonusSpawned = false;
    this.pickSpawned = false;
    this.pops = 0;
    this.roundT = 0;
    this.overdrive = 0;
    this.combo = 0;
    this.lastFygarHuntT = 0;
    this.player.spawn((COLS - 1) * CELL, CELL, LEFT);
    this.intro = true;
    this.introAcc = 0;
    this.setMode('ready');
    this.armCowUfo();
    audio.playMusic('roundStart');
  }

  private clearBonus(): void {
    this.bonusKind = null;
    this.bonusLayout = null;
    this.bonusLeft = 0;
    this.bonusResult = null;
    this.harvestSpawned = 0;
    this.harvestGot = 0;
    this.harvestEscaped = 0;
    this.harvestWait = 0;
    this.harvestGoldLeft = false;
    this.caveFront = 0;
    this.quarryRocks = [];
    this.quarryWait = [];
    this.waveIndex = 0;
    this.waveWait = 0;
    this.fragileMarks = [];
    this.gemsTaken = 0;
    this.gemsTotal = 0;
    this.fragileLast = '';
    this.concertDropWait = 0;
    this.concertEnemyWait = 0;
    this.concertDropIndex = 0;
    this.concertShape = 0;
  }

  private startBonus(kind: BonusKind): void {
    this.bonusKind = kind;
    const layout = generateBonus(kind, this.round, this.dirt);
    this.bonusLayout = layout;
    this.applyLayout(layout.enemies, layout.rocks, layout.gems);
    this.dirt.carveBox(layout.spawnX, layout.spawnY);
    if (layout.startGhosts) for (const e of this.enemies) e.forceGhost(this);
    this.rocksFallen = 0;
    this.bonusSpawned = true;
    this.pickSpawned = true;
    this.pops = 0;
    this.roundT = 0;
    this.combo = 0;
    this.bonusLeft = layout.spec.duration;
    this.bonusResult = null;
    this.harvestSpawned = 0;
    this.harvestGot = 0;
    this.harvestEscaped = 0;
    this.harvestWait = 40;
    this.harvestGoldLeft = layout.harvest?.gold ?? false;
    this.caveFront = ROWS * CELL + 48;
    this.quarryRocks = layout.quarry ? this.rocks.slice() : [];
    this.quarryWait = this.quarryRocks.map(() => 0);
    this.waveIndex = 0;
    this.waveWait = 0;
    this.fragileMarks = [];
    this.gemsTaken = 0;
    this.gemsTotal = layout.gems.length;
    this.concertDropWait = layout.concert?.firstDrop ?? 0;
    this.concertEnemyWait = layout.concert?.enemyInterval ?? 0;
    this.concertDropIndex = 0;
    this.concertShape = this.round % 6;
    this.overdrive = layout.startOverdrive ? layout.spec.duration + 120 : 0;
    this.player.spawn(layout.spawnX, layout.spawnY, LEFT);
    this.intro = false;
    this.disarmCowUfo();
    this.setMode('bonusReady');
    audio.playMusic(layout.startOverdrive ? 'overdrive' : 'roundStart');
    audio.sfx('bonus');
  }

  private finishBonus(result: 'perfect' | 'clear' | 'miss'): void {
    if (this.mode === 'bonusEnd') return;
    this.bonusResult = result;
    this.player.pump.reset();
    this.setWalking(false);
    this.overdrive = 0;
    if (result === 'perfect' && this.bonusLayout) {
      this.award(this.bonusLayout.spec.perfectBonus, this.player.cx, this.player.cy - 12, 0xffe14a);
      this.fx.popup(this.player.cx, this.player.cy - 24, 'PERFECT!', 0xff3cc8);
      this.renderer.playDigDugConstellation();
    }
    this.setMode('bonusEnd');
    audio.playMusic('roundClear');
    audio.sfx(result === 'miss' ? 'inflate' : 'bonus');
  }

  private respawn(): void {
    // A flood drains when the hero is lost; the hole is spent, so the hunt resumes.
    const drained = this.flood.active || this.floodDelay > 0;
    if (drained) {
      this.flood.reset();
      this.floodMsgT = 0;
      this.floodDelay = 0;
    }
    for (const e of this.enemies) {
      if (!e.active) continue;
      if (drained) e.stopFlee();
      e.resetToSpawn();
      e.beginRound(this.round);
    }
    this.rocks = this.rocks.filter((r) => r.state !== 'gone');
    this.player.spawn(START_X, START_Y, LEFT);
    this.intro = false;
    this.setMode('ready');
    audio.playMusic('roundStart');
  }

  private award(points: number, px: number, py: number, color = 0xffffff): void {
    if (this.inAttract) {
      this.fx.popup(px, py, String(points), color);
      return;
    }
    this.score += points;
    this.fx.popup(px, py, String(points), color);
    while (this.score >= this.nextLife) {
      this.lives++;
      this.nextLife = this.nextLife === EXTRA_LIFE_AT ? EXTRA_LIFE_AT + EXTRA_LIFE_EVERY : this.nextLife + EXTRA_LIFE_EVERY;
      audio.sfx('extraLife');
      this.fx.popup(this.player.cx, this.player.cy - 14, '1UP', 0x5fe0ff);
    }
    if (this.score > this.hi) {
      this.hi = this.score;
      localStorage.setItem(HI_KEY, String(this.hi));
    }
  }

  /** Cheat GO TO LEVEL prompt: digits, Backspace, Enter to jump, Escape to cancel. */
  private driveLevelEntry(): void {
    const input = this.input;
    let entry = this.levelEntry ?? '';
    for (const ch of input.typed) if (ch >= '0' && ch <= '9' && entry.length < 3) entry += ch;
    if (input.pressed('Backspace')) entry = entry.slice(0, -1);
    this.levelEntry = entry;
    if (input.pressed('Escape')) {
      this.levelEntry = null;
      return;
    }
    if (input.pressed('Enter') || input.pressed('PadA')) {
      this.levelEntry = null;
      const n = parseInt(entry, 10);
      if (n >= 1) this.jumpToRound(n);
    }
  }

  private jumpToRound(round: number): void {
    this.cheated = true;
    this.paused = false;
    this.setWalking(false);
    this.player.pump.reset();
    this.round = Math.max(1, Math.floor(round));
    this.clearBonus();
    this.startRound();
  }

  // ---- per tick ----
  update(): void {
    const input = this.input;
    input.poll();
    if (this.levelEntry !== null) {
      this.driveLevelEntry();
      input.consume();
      return;
    }
    // While typing initials, M and C are letters, not shortcuts.
    if (this.mode !== 'enterName') {
      if (input.pressed('KeyM')) {
        audio.toggleMute();
        this.optionsMenu.refresh();
      }
      if (input.pressed('KeyC')) this.hud.toggleCrt();
    }

    if (this.driveMenu()) {
      input.consume();
      return;
    }
    if (this.mode !== 'enterName' && input.pressed('KeyO')) {
      this.optionsMenu.setOpen(true);
      this.setWalking(false);
      input.consume();
      return;
    }

    if (anyCheat(this.cheats) && JUMP_MODES.has(this.mode)) {
      if (input.typed.includes('#')) {
        this.levelEntry = '';
        this.setWalking(false);
        input.consume();
        return;
      }
      if (input.pressedCodes.includes('KeyN')) {
        this.jumpToRound(this.round + 1);
        input.consume();
        return;
      }
    }

    if ((this.mode === 'playing' || this.mode === 'bonus') && (input.pressed('KeyP') || input.pressed('Escape'))) {
      this.paused = !this.paused;
      if (this.paused) {
        this.setWalking(false);
        audio.stopMusic();
      } else audio.playMusic(this.overdrive > 0 ? 'overdrive' : 'main');
    }
    if (this.paused) {
      input.consume();
      return;
    }

    this.tick++;
    this.modeT++;
    switch (this.mode) {
      case 'title':
        for (const e of this.enemies) e.animT++;
        if (input.pressed('Enter') || input.pressed('PadA')) this.newGame();
        else if (this.modeT >= TITLE_TICKS) this.startAttract(new CastScene(), 'cast');
        break;
      case 'cast':
      case 'demo':
        this.updateAttract();
        break;
      case 'scores':
        for (const e of this.enemies) e.animT++;
        if (this.modeT > 30 && (input.pressed('Enter') || input.pressed('PadA'))) this.newGame();
        else if (this.modeT >= (this.lastRank >= 0 ? RESULT_SCORES_TICKS : ATTRACT_SCORES_TICKS)) this.enterTitle();
        break;
      case 'enterName':
        this.updateEntry();
        break;
      case 'ready':
      case 'bonusReady':
        this.updateReady();
        break;
      case 'playing':
        this.updatePlaying();
        break;
      case 'bonus':
        this.updateBonus();
        break;
      case 'dying':
        this.player.update(this, input);
        for (const r of this.rocks) r.update(this);
        this.revealGems();
        if (this.player.deathT === 80 && this.player.deathCause !== 'rock') {
          this.fx.shards(this.player.cx, this.player.cy, HERO_SHARDS, 50, 1.2);
        }
        if (this.modeT >= 160) {
          if (!this.cheats.unlimitedLives) this.lives--;
          if (this.lives <= 0) {
            this.setMode('gameOver');
            this.player.state = 'hidden';
            audio.playMusic('gameOver');
          } else this.respawn();
        }
        break;
      case 'roundClear':
        if (this.modeT >= 210) {
          const bonus = bonusAfterClear(this.round);
          if (bonus) this.startBonus(bonus);
          else {
            this.round++;
            this.startRound();
          }
        }
        break;
      case 'bonusEnd':
        if (this.modeT >= 150) {
          this.round++;
          this.startRound();
        }
        break;
      case 'gameOver':
        if (this.modeT >= 240 || (this.modeT > 90 && input.pressed('Enter'))) {
          if (!this.cheated && this.highScores.qualifies(this.score)) this.beginEntry();
          else this.showScoreTable(-1);
        }
        break;
    }
    this.tickCowUfo();
    this.tickFireworkKeys();
    if (this.renderer.tick() > 0) audio.sfx('firework');
    input.consume();
  }

  // ---- high scores ----
  private showScoreTable(rank: number): void {
    this.lastRank = rank;
    this.setMode('scores');
  }

  private beginEntry(): void {
    this.initials = ['A', 'A', 'A'];
    this.cursor = 0;
    this.setMode('enterName');
    audio.sfx('extraLife');
    audio.playMusic('title');
  }

  private updateEntry(): void {
    const input = this.input;
    for (const ch of input.typed) {
      if (!INITIAL_CHARS.includes(ch)) continue;
      this.initials[this.cursor] = ch;
      if (this.cursor < 2) this.cursor++;
      audio.sfx('inflate');
    }
    const cycle = (step: number): void => {
      const n = INITIAL_CHARS.length;
      const i = INITIAL_CHARS.indexOf(this.initials[this.cursor] ?? 'A');
      this.initials[this.cursor] = INITIAL_CHARS[(Math.max(0, i) + step + n) % n] ?? 'A';
      audio.sfx('inflate');
    };
    if (input.pressed('ArrowUp')) cycle(1);
    if (input.pressed('ArrowDown')) cycle(-1);
    if (input.pressed('ArrowLeft') || input.pressed('Backspace')) this.cursor = Math.max(0, this.cursor - 1);
    if (input.pressed('ArrowRight')) this.cursor = Math.min(2, this.cursor + 1);
    // Ignore Enter briefly so mashing through GAME OVER doesn't save "AAA".
    const confirm = this.modeT > 30 && input.pressed('Enter');
    // Space is a pump key too; when it typed a blank, don't also advance or save.
    if (input.firePressed && !input.typed.includes(' ')) {
      if (this.cursor < 2) this.cursor++;
      else this.submitEntry();
      return;
    }
    if (confirm || this.modeT >= ENTRY_TIMEOUT_TICKS) this.submitEntry();
  }

  private submitEntry(): void {
    const rank = this.highScores.add(this.initials.join(''), this.score, this.round);
    this.hi = Math.max(this.hi, this.highScores.top);
    audio.sfx('powerup');
    this.showScoreTable(rank);
  }

  private updateReady(): void {
    for (const e of this.enemies) e.animT++;
    const p = this.player;
    p.savePrev();
    p.walking = false;
    if (this.mode === 'bonusReady') {
      const hinted = !!this.bonusLayout?.spec.hint;
      if (this.modeT >= (hinted ? BONUS_CARD_TICKS + BONUS_HINT_TICKS : BONUS_CARD_TICKS)) this.beginPlay();
      return;
    }
    if (this.intro) {
      // The hero walks in along the surface and digs down to the center, as in the arcade.
      const atX = p.x === START_X;
      const atY = p.y === START_Y;
      if (!atX || !atY) {
        this.introAcc += PLAYER_SPEED;
        while (this.introAcc >= 1) {
          this.introAcc -= 1;
          if (p.x !== START_X) p.stepOnce(this, LEFT);
          else if (p.y !== START_Y) p.stepOnce(this, DOWN);
        }
        p.walking = true;
        p.animT++;
      } else if (this.modeT > 60) this.beginPlay();
      if (p.x === START_X && p.y === START_Y && this.modeT < 60) this.modeT = 60;
    } else if (this.modeT >= 110) this.beginPlay();
  }

  private beginPlay(): void {
    this.player.facing = LEFT;
    this.setMode(this.bonusKind ? 'bonus' : 'playing');
    audio.playMusic(this.overdrive > 0 ? 'overdrive' : 'main');
  }

  private updatePlaying(): void {
    if (this.hitstop > 0) {
      this.hitstop--;
      return;
    }
    this.roundT++;
    if (anyCheat(this.cheats)) this.cheated = true;
    const p = this.player;
    p.update(this, this.input);
    this.setWalking(p.walking);

    for (const e of this.enemies) e.update(this);
    const active = this.enemies.filter((e) => e.active);
    if (active.length === 1) {
      const last = active[0];
      const laterFygar = this.round >= FYGAR_HUNT_ROUND && last.kind === 'fygar';
      if (laterFygar && !last.isFleeing) {
        this.lastFygarHuntT++;
        if (this.lastFygarHuntT >= FYGAR_HUNT_TICKS) last.startFlee(this);
      } else last.startFlee(this);
    } else this.lastFygarHuntT = 0;
    for (const r of this.rocks) r.update(this);
    this.revealGems();
    this.tickHole();

    if (p.state === 'alive') {
      for (const e of this.enemies) {
        if (e.dangerous && boxesOverlap(p, e, 3)) {
          this.killPlayer('enemy');
          break;
        }
      }
    }

    this.updatePickups();

    if (this.overdrive > 0 && --this.overdrive === 0 && this.mode === 'playing') audio.playMusic('main');

    if (this.mode === 'playing' && this.activeEnemyCount() === 0 && !this.rocks.some((r) => r.state === 'fall')) {
      this.setMode('roundClear');
      this.setWalking(false);
      this.player.pump.reset();
      this.overdrive = 0;
      audio.playMusic('roundClear');
    }
  }

  private updateBonus(): void {
    if (this.hitstop > 0) {
      this.hitstop--;
      return;
    }
    this.roundT++;
    if (anyCheat(this.cheats)) this.cheated = true;
    const p = this.player;
    p.update(this, this.input);
    this.setWalking(p.walking);

    for (const e of this.enemies) e.update(this);
    for (const r of this.rocks) r.update(this);
    this.revealGems();
    this.tickHarvest();
    this.tickCaveIn();
    this.tickFragile();
    this.tickWaves();
    this.tickRockConcert();
    this.tickQuarry();

    if (p.state === 'alive') {
      for (const e of this.enemies) {
        if (e.dangerous && boxesOverlap(p, e, 3)) {
          this.killPlayer('enemy');
          break;
        }
      }
    }

    this.updatePickups();
    if (this.overdrive > 0) this.overdrive--;

    if (this.mode !== 'bonus') return;

    if (this.bonusLeft > 0) this.bonusLeft--;
    if (this.bonusObjectiveDone()) {
      this.finishBonus(this.bonusPerfect() ? 'perfect' : 'clear');
      return;
    }
    if (this.bonusLeft <= 0) this.finishBonus(this.bonusPerfect() ? 'perfect' : 'clear');
  }

  private tickHarvest(): void {
    const plan = this.bonusLayout?.harvest;
    if (!plan) return;
    if (this.harvestSpawned < plan.quota) {
      if (--this.harvestWait <= 0) {
        this.spawnHarvest(plan);
        this.harvestWait = plan.interval;
      }
    }
  }

  private spawnHarvest(plan: NonNullable<BonusLayout['harvest']>): void {
    const lane = plan.lanes[this.harvestSpawned % plan.lanes.length] ?? 8;
    const fromLeft = this.harvestSpawned % 2 === 0;
    const gold = this.harvestGoldLeft && this.harvestSpawned === plan.quota - 1;
    if (gold) this.harvestGoldLeft = false;
    const veg = new Pickup('vegetable', fromLeft ? -CELL : COLS * CELL, lane * CELL, 9999, this.round);
    veg.flying = true;
    veg.gold = gold;
    veg.vx = (fromLeft ? 1 : -1) * plan.speed;
    this.pickups.push(veg);
    this.harvestSpawned++;
  }

  private tickRockConcert(): void {
    const plan = this.bonusLayout?.concert;
    if (!plan) return;
    this.rocks = this.rocks.filter((r) => r.state !== 'gone');

    if (this.concertDropWait > 0) this.concertDropWait--;
    else {
      this.dropConcertRock(plan);
      this.concertDropWait = plan.dropInterval;
    }

    // Keep fresh targets on the lanes until the last few seconds.
    if (this.bonusLeft > 300) {
      if (this.concertEnemyWait > 0) this.concertEnemyWait--;
      else {
        if (this.activeEnemyCount() < plan.maxEnemies) this.spawnConcertEnemy(plan);
        this.concertEnemyWait = plan.enemyInterval;
      }
    }
  }

  private tickQuarry(): void {
    const plan = this.bonusLayout?.quarry;
    if (!plan) return;
    this.rocks = this.rocks.filter((r) => r.state !== 'gone');
    const p = this.player;
    plan.spots.forEach((s, i) => {
      const rock = this.quarryRocks[i];
      if (rock && rock.state !== 'gone') return;
      if (rock) {
        this.quarryRocks[i] = null;
        this.quarryWait[i] = plan.respawn;
        return;
      }
      if (this.quarryWait[i] > 0) {
        this.quarryWait[i]--;
        return;
      }
      if (Math.abs(p.x - s.x) < CELL + 2 && p.y > s.y - CELL && p.y < s.y + CELL * 2) return;
      this.dirt.fillBox(s.x, s.y);
      this.dirt.fillBox(s.x, s.y + CELL);
      const next = new Rock(s.x, s.y, s.shape);
      this.rocks.push(next);
      this.quarryRocks[i] = next;
      this.fx.shards(s.x + CELL / 2, s.y + CELL / 2, [0x8a7f78, 0x6b625c, 0xa89d94], 14, 0.6);
    });
  }

  private quarryCrushed(): number {
    const total = this.bonusLayout?.enemies.length ?? 0;
    return total - this.activeEnemyCount();
  }

  private dropConcertRock(plan: ConcertPlan): void {
    const idle = this.rocks.find((r) => r.state === 'idle');
    if (idle) {
      this.dirt.carveBox(idle.x, idle.y + CELL);
      this.concertDropIndex++;
      return;
    }
    this.spawnConcertRock(plan);
  }

  private spawnConcertRock(plan: ConcertPlan): void {
    const playerCol = Math.round(this.player.x / CELL);
    const cols = plan.dropCols;
    for (let n = 0; n < cols.length; n++) {
      const c = cols[(this.concertDropIndex + n) % cols.length] ?? 2;
      if (c === playerCol || c === 6) continue;
      const x = c * CELL;
      if (this.rocks.some((r) => r.solid && Math.abs(r.x - x) < CELL)) continue;
      const row = plan.rockRows[this.concertDropIndex % plan.rockRows.length] ?? 4;
      const y = row * CELL;
      if (Math.abs(this.player.x - x) < CELL && Math.abs(this.player.y - y) < CELL) continue;
      if (this.rockBlocks(x, y)) continue;
      this.dirt.fillBox(x, y);
      this.dirt.fillBox(x, y + CELL);
      const rock = new Rock(x, y, this.concertShape % 6);
      this.concertShape++;
      this.rocks.push(rock);
      this.dirt.carveBox(x, y + CELL);
      this.concertDropIndex++;
      return;
    }
    this.concertDropIndex++;
  }

  private spawnConcertEnemy(plan: ConcertPlan): void {
    const lane = plan.lanes[this.concertDropIndex % plan.lanes.length] ?? plan.lanes[0] ?? 6;
    const fromLeft = this.concertDropIndex % 2 === 0;
    const x = (fromLeft ? 1 : COLS - 2) * CELL;
    const y = lane * CELL;
    if (Math.abs(this.player.x - x) < CELL * 1.5 && Math.abs(this.player.y - y) < CELL) return;
    this.dirt.carveBox(x, y);
    const e = new Pooka(x, y, fromLeft ? RIGHT : LEFT);
    e.resetToSpawn();
    this.enemies.push(e);
  }

  private tickCaveIn(): void {
    if (!this.bonusLayout?.caveIn) return;
    // Rise about one cell every 1.6s so a 35s climb stays tense but fair.
    this.caveFront -= 0.16;
    this.dirt.fillFromPixelY(this.caveFront);
    this.dirt.carveBox(this.player.x, this.player.y);
    if (this.player.y <= CELL) {
      this.finishBonus(this.gemsTaken >= this.gemsTotal && this.gemsTotal > 0 ? 'perfect' : 'clear');
      return;
    }
    if (this.player.y + CELL > this.caveFront + 10) this.finishBonus('miss');
  }

  private tickFragile(): void {
    if (!this.bonusLayout?.fragile) return;
    const pc = Math.round(this.player.x / CELL);
    const pr = Math.round(this.player.y / CELL);
    const key = `${pc},${pr}`;
    if (this.fragileLast && this.fragileLast !== key) {
      const [c, r] = this.fragileLast.split(',').map(Number);
      if (r >= 2) this.fragileMarks.push({ c, r, at: this.roundT + 70 });
    }
    this.fragileLast = key;
    const keep: typeof this.fragileMarks = [];
    for (const m of this.fragileMarks) {
      if (this.roundT < m.at) {
        keep.push(m);
        continue;
      }
      if (m.c === pc && m.r === pr) {
        keep.push(m);
        continue;
      }
      this.dirt.fillBox(m.c * CELL, m.r * CELL);
    }
    this.fragileMarks = keep;
  }

  private tickWaves(): void {
    const waves = this.bonusLayout?.waves;
    if (!waves?.length) return;
    if (this.activeEnemyCount() > 0 || this.rocks.some((r) => r.state === 'fall')) {
      this.waveWait = 0;
      return;
    }
    if (this.waveIndex >= waves.length - 1) return;
    if (++this.waveWait < 50) return;
    this.waveIndex++;
    this.waveWait = 0;
    const next = waves[this.waveIndex] ?? [];
    for (const s of next) {
      this.dirt.carveBox(s.x, s.y);
      const e = s.kind === 'fygar' ? new Fygar(s.x, s.y, s.dir) : new Pooka(s.x, s.y, s.dir);
      e.resetToSpawn();
      this.enemies.push(e);
    }
    audio.sfx('bonus');
  }

  private bonusObjectiveDone(): boolean {
    const kind = this.bonusKind;
    if (!kind) return false;
    if (kind === 'harvest') {
      const plan = this.bonusLayout?.harvest;
      if (!plan) return false;
      const flying = this.pickups.some((k) => k.flying && !k.expired);
      return this.harvestSpawned >= plan.quota && !flying;
    }
    if (kind === 'gemRush' || kind === 'rainbow' || kind === 'fragile') {
      return this.gemsTotal > 0 && this.buriedGems.length === 0 && !this.pickups.some((k) => k.kind === 'gem');
    }
    // Rock concert keeps raining until the timer ends so the round stays playable.
    if (kind === 'rockConcert') return false;
    if (kind === 'ghostQuarry' || kind === 'fygarGallery') {
      return this.activeEnemyCount() === 0 && !this.rocks.some((r) => r.state === 'fall');
    }
    if (kind === 'overdrive') {
      const waves = this.bonusLayout?.waves ?? [];
      return this.waveIndex >= waves.length - 1 && this.activeEnemyCount() === 0;
    }
    if (kind === 'caveIn') return this.player.y <= CELL;
    return false;
  }

  private bonusPerfect(): boolean {
    const kind = this.bonusKind;
    if (kind === 'harvest') {
      const plan = this.bonusLayout?.harvest;
      return !!plan && this.harvestGot >= plan.quota && this.harvestEscaped === 0;
    }
    if (kind === 'gemRush' || kind === 'rainbow' || kind === 'fragile') {
      return this.gemsTotal > 0 && this.gemsTaken >= this.gemsTotal;
    }
    if (kind === 'rockConcert' || kind === 'ghostQuarry' || kind === 'fygarGallery' || kind === 'overdrive') {
      return this.activeEnemyCount() === 0;
    }
    if (kind === 'caveIn') return this.player.y <= CELL && this.gemsTaken >= this.gemsTotal;
    return false;
  }

  /** DEV: wipe the current hunt so round-clear / bonus flow can be checked quickly. */
  debugClearHunt(): void {
    for (const e of this.enemies) e.state = 'dead';
  }

  /** DEV: jump straight into a bonus for the current round number. */
  debugStartBonus(kind?: BonusKind): void {
    const next = kind ?? bonusAfterClear(this.round) ?? 'harvest';
    this.startBonus(next);
  }

  /** DEV: start the cow/UFO gag immediately if this is a normal round. */
  debugForceCowUfo(): void {
    this.beginCowUfo();
  }

  /** DEV: jump to a numbered round without changing score. */
  debugJumpRound(round: number): void {
    this.round = Math.max(1, Math.floor(round));
    this.clearBonus();
    this.startRound();
  }

  /** DEV: resolve the current (or a forced) bonus with the given result. */
  debugFinishBonus(result: 'perfect' | 'clear' | 'miss' = 'perfect'): void {
    if (!this.bonusKind) this.debugStartBonus();
    if (this.mode === 'bonusReady') this.beginPlay();
    this.finishBonus(result);
  }

  debugScore(): number {
    return this.score;
  }

  debugConstellationPhase(): 'idle' | 'gather' | 'hold' | 'scatter' {
    return this.renderer.constellationPhase();
  }

  /** DEV: open the last-row middle so the graffiti can be checked in a tunnel. */
  debugOpenLastRowMiddle(): void {
    this.dirt.carveBox(6 * CELL, 17 * CELL);
    this.dirt.carveBox(7 * CELL, 17 * CELL);
  }

  /** Arm the 5% roll and the 10s C-C-C window for a normal round start. */
  private armCowUfo(): void {
    this.cowUfo.reset();
    this.cowCStreak = 0;
    this.cowPlayed = false;
    this.cowWindowUntil = this.tick + COW_UFO_WINDOW;
    const chance = this.debugCowChance ?? COW_UFO_CHANCE;
    if (Math.random() < chance) this.beginCowUfo();
  }

  private disarmCowUfo(): void {
    this.cowUfo.reset();
    this.cowCStreak = 0;
    this.cowPlayed = false;
    this.cowWindowUntil = -1;
  }

  private beginCowUfo(): void {
    if (this.cowPlayed || this.bonusKind) return;
    if (this.mode !== 'ready' && this.mode !== 'playing' && this.mode !== 'dying') return;
    this.cowPlayed = true;
    this.cowUfo.start();
  }

  private tickCowUfo(): void {
    if (this.bonusKind) return;
    const live = this.mode === 'ready' || this.mode === 'playing' || this.mode === 'dying' || this.mode === 'roundClear';
    if (!live) return;
    if (this.tick <= this.cowWindowUntil) {
      for (const code of this.input.pressedCodes) {
        if (code === 'KeyC') {
          this.cowCStreak++;
          if (this.cowCStreak >= 3) this.beginCowUfo();
        } else this.cowCStreak = 0;
      }
    } else this.cowCStreak = 0;
    this.cowUfo.update();
  }

  /** F-F-F secret: three F presses in a row launch fireworks. */
  private tickFireworkKeys(): void {
    if (this.mode === 'enterName') {
      this.fireworkFStreak = 0;
      return;
    }
    for (const code of this.input.pressedCodes) {
      if (code !== 'KeyF') {
        this.fireworkFStreak = 0;
        continue;
      }
      if (this.tick - this.lastFireworkF > FIREWORK_KEY_GAP) this.fireworkFStreak = 0;
      this.lastFireworkF = this.tick;
      if (++this.fireworkFStreak >= FIREWORK_KEY_PRESSES) {
        this.fireworkFStreak = 0;
        this.renderer.playFireworks();
      }
    }
  }

  /** Hidden hole: H reveals it, opening its cell springs the flood, and the flood drowns whoever it covers. */
  private tickHole(): void {
    if (this.holeRevealT > 0) this.holeRevealT--;
    if (this.floodMsgT > 0) this.floodMsgT--;
    const hole = this.hole;
    if (!hole) return;
    if (!this.holeSprung) {
      if (this.input.pressedCodes.includes('KeyH')) this.holeRevealT = HOLE_REVEAL_TICKS;
      if (this.dirt.pointOpen(hole.x + CELL / 2, hole.y + CELL / 2)) this.springHole(hole);
      return;
    }
    if (this.floodDelay > 0) {
      if (--this.floodDelay === 0) this.flood.start(hole.kind, hole.x, hole.y);
      return;
    }
    const flood = this.flood;
    flood.update();
    if (!flood.active) return;
    const p = this.player;
    if (p.state === 'alive' && flood.submerged(p.x, p.y)) this.killPlayer(flood.kind);
    // Each enemy holds its ground until the fluid touches the bottom edge of the row it's on.
    for (const e of this.enemies) {
      if (!e.active || e.isFleeing) continue;
      const levelBottom = (Math.round(e.y / CELL) + 1) * CELL - 1;
      if (flood.reachedY(levelBottom)) e.startFlee(this);
    }
    for (const e of this.enemies) {
      if (!DROWNABLE.has(e.state) || !flood.submerged(e.x, e.y)) continue;
      e.state = 'dead';
      this.fx.shards(e.cx, e.cy, FLUID_SHARDS[flood.kind], 30, 1);
    }
  }

  private springHole(hole: HoleSpawn): void {
    this.holeSprung = true;
    this.holeRevealT = 0;
    this.floodDelay = FLOOD_DELAY_TICKS;
    this.floodMsgT = FLOOD_DELAY_TICKS + FLOOD_MSG_TICKS;
    this.fx.shards(hole.x + CELL / 2, hole.y + CELL / 2, FLUID_SHARDS[hole.kind], 40, 1.4);
    this.fx.shake(0.3);
    audio.sfx('rockCrush');
  }

  /** DEV: open this round's hidden hole under its cell so the flood starts now. */
  debugSpringHole(kind?: FluidKind): void {
    if (!this.hole) return;
    if (kind) this.hole.kind = kind;
    this.dirt.carveBox(this.hole.x, this.hole.y);
  }

  /** Uncover buried gems whose cell is now open from digging or a falling rock. */
  private revealGems(): void {
    if (!this.buriedGems.length) return;
    const left: GemSpawn[] = [];
    for (const g of this.buriedGems) {
      const c = Math.round(g.x / CELL);
      const r = Math.round(g.y / CELL);
      if (!this.dirt.cellOpen(c, r)) {
        left.push(g);
        continue;
      }
      const gem = new Pickup('gem', g.x, g.y, 1, this.round, g.stratum);
      if (this.bonusKind === 'rainbow') gem.tintGem((Math.round(g.x / CELL) + Math.round(g.y / CELL)) % 4);
      this.pickups.push(gem);
      this.fx.shards(gem.cx, gem.cy, GEM_SHARDS[gem.gem] ?? GEM_SHARDS.gold, 18, 0.8);
    }
    this.buriedGems = left;
  }

  private updatePickups(): void {
    const p = this.player;
    if (!this.pickSpawned && ((this.pops >= 1 && this.roundT > 480) || this.roundT > 1500)) this.spawnPick();
    for (const k of this.pickups) {
      k.update();
      if (p.state === 'alive' && !k.expired && boxesOverlap(p, k, 3)) {
        if (k.flying) continue;
        k.life = 0;
        if (k.kind === 'vegetable') {
          this.award(vegetablePoints(this.round), k.cx, k.cy - 4, 0x9cff8a);
          audio.sfx('bonus');
          this.fx.shards(k.cx, k.cy, [0xffe14a, 0x9cff8a, 0xffffff], 30, 1);
        } else if (k.kind === 'gem') {
          const pts = gemPoints(k.gemStratum) * (this.bonusKind === 'rainbow' ? 2 : 1);
          const color = k.gem === 'ruby' ? 0xff6a7a : k.gem === 'gold' ? 0xffe14a : k.gem === 'silver' ? 0xd0d8e8 : 0xf0b070;
          this.award(pts, k.cx, k.cy - 4, color);
          audio.sfx('gem');
          this.fx.shards(k.cx, k.cy, GEM_SHARDS[k.gem] ?? GEM_SHARDS.gold, 28, 1.1);
          this.gemsTaken++;
        } else if (k.kind === 'loot' && k.loot) {
          const pts = lootPoints(k.loot);
          this.award(pts, k.cx, k.cy - 4, LOOT_POPUP[k.loot]);
          audio.sfx('gem');
          this.fx.shards(k.cx, k.cy, LOOT_SHARDS[k.loot], k.loot === 'superDiamond' ? 48 : 28, k.loot === 'superDiamond' ? 1.4 : 1.1);
          if (k.loot === 'superDiamond') {
            this.fx.popup(k.cx, k.cy - 16, 'SUPER DIAMOND!', 0xffffff);
            this.fx.shake(0.22);
          }
        } else {
          this.overdrive = OVERDRIVE_TICKS;
          audio.sfx('powerup');
          audio.playMusic('overdrive');
          this.fx.popup(k.cx, k.cy - 4, 'OVERDRIVE!', 0xff3cc8);
          this.fx.shards(k.cx, k.cy, [0xff3cc8, 0xfff04a, 0xffffff], 40, 1.3);
          this.fx.shake(0.12);
        }
      }
    }
    for (const k of this.pickups) {
      if (k.flying && k.escaped && !k.harvested) {
        this.harvestEscaped++;
        k.harvested = true;
      }
    }
    this.pickups = this.pickups.filter((k) => !k.expired);
  }

  private spawnPick(): void {
    this.pickSpawned = true;
    const p = this.player;
    const cands: [number, number][] = [];
    for (let r = 2; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const x = c * CELL;
        const y = r * CELL;
        if (!this.dirt.passable(x, y) || this.rockBlocks(x, y)) continue;
        if (Math.hypot(x - p.x, y - p.y) < 64) continue;
        if (x === START_X && y === START_Y) continue;
        cands.push([x, y]);
      }
    }
    if (!cands.length) return;
    const [x, y] = cands[Math.floor(Math.random() * cands.length)];
    this.pickups.push(new Pickup('overdrive', x, y, 720, this.round));
  }

  // ---- per frame ----
  render(alpha: number): void {
    this.renderer.render(this, this.paused ? 1 : alpha);
    const hud = this.hud;
    hud.setScore(this.score);
    hud.setHigh(this.hi);
    hud.setRound(this.round);
    hud.setBiome(biomeForRound(this.round).name);
    const attract = this.inAttract ? this.attract : null;
    hud.setLives(this.mode === 'title' || attract ? 2 : Math.max(0, this.lives - 1));
    hud.setCombo(this.combo, this.mode === 'playing' && this.tick - this.lastPopTick < COMBO_WINDOW);
    hud.setOverdrive(this.bonusKind && this.bonusLayout?.startOverdrive ? Math.max(this.overdrive, 1) / Math.max(this.bonusLayout.spec.duration, 1) : this.overdrive / OVERDRIVE_TICKS);
    hud.setCheats(anyCheat(this.cheats));
    const bonusHud =
      this.bonusKind && this.bonusLayout && (this.mode === 'bonusReady' || this.mode === 'bonus' || this.mode === 'bonusEnd')
        ? {
            title: this.bonusLayout.spec.title,
            objective: this.bonusLayout.quarry
              ? `${this.bonusLayout.spec.objective}  ${this.quarryCrushed()}/${this.bonusLayout.enemies.length}`
              : this.bonusLayout.spec.objective,
            seconds: Math.ceil(this.bonusLeft / 60),
          }
        : null;
    hud.setBonus(bonusHud);
    hud.showTitle(this.mode === 'title');
    hud.showAttract(attract?.caption ?? null);
    this.renderer.setLabels(attract?.labels ?? []);
    const flash = Math.floor(this.tick / 10) % 2 === 0;
    hud.showScores(this.mode === 'scores' ? this.highScores.entries : null, this.lastRank, flash);
    hud.showEntry(
      this.mode === 'enterName' ? { initials: this.initials, cursor: this.cursor, score: this.score, flashOn: flash } : null,
    );
    if (this.levelEntry !== null) {
      hud.message('GO TO LEVEL', `${this.levelEntry}_  ENTER`, '#ff3cc8');
      return;
    }
    switch (this.mode) {
      case 'title':
      case 'cast':
      case 'demo':
      case 'dying':
      case 'scores':
      case 'enterName':
        hud.message(null);
        break;
      case 'ready':
        hud.message(
          this.intro ? `ROUND ${this.round}` : 'PLAYER 1',
          this.intro ? biomeForRound(this.round).name : 'READY!',
        );
        break;
      case 'bonusReady':
        {
          const hint = this.bonusLayout?.spec.hint;
          if (hint && this.modeT >= BONUS_CARD_TICKS) hud.message(hint[0], hint[1], '#ffe14a');
          else hud.message('BONUS!', this.bonusLayout?.spec.title ?? 'BONUS', '#ff3cc8');
        }
        break;
      case 'playing':
      case 'bonus':
        if (!this.paused && this.floodMsgT > 0) {
          const magma = (this.hole?.kind ?? this.flood.kind) === 'magma';
          hud.message(magma ? "YOU'VE HIT MAGMA!" : "YOU'VE HIT WATER!", 'GET TO THE SURFACE!', magma ? '#ff7a1a' : '#5fe0ff');
          break;
        }
        hud.message(this.paused ? 'PAUSED' : null, this.paused ? (this.input.padConnected ? 'START TO RESUME' : 'P TO RESUME') : null);
        break;
      case 'roundClear':
        hud.message('ROUND CLEAR!', null, '#ffe14a');
        break;
      case 'bonusEnd':
        hud.message(
          this.bonusResult === 'perfect' ? 'PERFECT!' : this.bonusResult === 'miss' ? 'BONUS OVER' : 'TIME UP',
          this.bonusResult === 'perfect' ? 'BONUS CLEAR' : 'NO LIFE LOST',
          this.bonusResult === 'perfect' ? '#ffe14a' : '#5fe0ff',
        );
        break;
      case 'gameOver':
        hud.message('GAME OVER', null, '#ff4a3a');
        break;
    }
  }
}

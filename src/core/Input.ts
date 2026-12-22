import { DOWN, LEFT, RIGHT, UP, type Dir } from './constants';

const DIR_KEYS: Record<string, Dir> = {
  ArrowRight: RIGHT,
  KeyD: RIGHT,
  ArrowUp: UP,
  KeyW: UP,
  ArrowLeft: LEFT,
  KeyA: LEFT,
  ArrowDown: DOWN,
  KeyS: DOWN,
};
const FIRE_KEYS = new Set(['Space', 'ControlLeft', 'ControlRight']);
const EDGE_KEYS = new Set(['Enter', 'NumpadEnter', 'KeyP', 'Escape', 'KeyM', 'KeyC', 'KeyO', 'Backspace']);
/** Arrow presses are also recorded as edges (including key repeat) for menu navigation. */
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
/** Arrow key code for each Dir (indexed RIGHT, UP, LEFT, DOWN). */
const DIR_ARROW = ['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown'] as const;

/** W3C "standard" gamepad layout button indices. */
const PAD_A = 0;
const PAD_B = 1;
const PAD_X = 2;
const PAD_Y = 3;
const PAD_SELECT = 8;
const PAD_START = 9;
const PAD_DPAD: [number, Dir][] = [
  [12, UP],
  [13, DOWN],
  [14, LEFT],
  [15, RIGHT],
];
const PAD_FIRE = [PAD_A, PAD_X];
/** Edge codes raised by a pad button press, matching the keyboard codes the game reads. */
const PAD_EDGES: [number, string[]][] = [
  [PAD_A, ['PadA']],
  [PAD_B, ['Backspace']],
  [PAD_Y, ['KeyO']],
  [PAD_SELECT, ['KeyM']],
  [PAD_START, ['Enter', 'KeyP']],
];
const STICK_DEADZONE = 0.5;
/** Held pad direction repeats as an arrow edge for menus, in ticks (like keyboard repeat). */
const REPEAT_DELAY = 18;
const REPEAT_EVERY = 6;

/** What the hero reads each tick: the keyboard, or the attract demo's scripted stick. */
export interface Pad {
  readonly dir: Dir | null;
  readonly fire: boolean;
  readonly firePressed: boolean;
}

/**
 * Keyboard and gamepad state. Edge presses are latched until a simulation
 * tick consumes them so a quick tap between ticks is never lost. Gamepads
 * have no events for buttons, so `poll()` samples them once per tick.
 */
export class Input implements Pad {
  private held: Dir[] = [];
  private fireDown = false;
  private firePressLatch = false;
  private edges = new Set<string>();
  private typedChars: string[] = [];
  private downCodes: string[] = [];
  private padIndex: number | null = null;
  private padDir: Dir | null = null;
  private padFire = false;
  private padPrev: boolean[] = [];
  private padRepeat = 0;
  onAnyKey: (() => void) | null = null;
  onPadChange: ((connected: boolean) => void) | null = null;

  constructor(target: Window = window) {
    target.addEventListener('keydown', this.onDown, { passive: false });
    target.addEventListener('keyup', this.onUp, { passive: false });
    target.addEventListener('blur', () => {
      this.held = [];
      this.fireDown = false;
    });
    target.addEventListener('gamepadconnected', (e) => {
      if (this.padIndex === null) this.padIndex = e.gamepad.index;
      this.onPadChange?.(true);
    });
    target.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad.index !== this.padIndex) return;
      this.padIndex = null;
      this.clearPad();
      this.onPadChange?.(this.findPad() !== null);
    });
  }

  get padConnected(): boolean {
    return this.findPad() !== null;
  }

  private clearPad(): void {
    this.padDir = null;
    this.padFire = false;
    this.padPrev = [];
    this.padRepeat = 0;
  }

  /** The active pad: the one last connected if still present, else the first standard-mapped (or any) pad. */
  private findPad(): Gamepad | null {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    if (this.padIndex !== null) {
      const p = pads[this.padIndex];
      if (p?.connected) return p;
    }
    let any: Gamepad | null = null;
    for (const p of pads) {
      if (!p?.connected) continue;
      if (p.mapping === 'standard') return p;
      any ??= p;
    }
    return any;
  }

  /** Sample the gamepad; call at the start of each simulation tick. */
  poll(): void {
    const pad = this.findPad();
    if (!pad) {
      if (this.padPrev.length) this.clearPad();
      return;
    }
    this.padIndex = pad.index;
    const down = pad.buttons.map((b) => b.pressed || b.value > 0.5);
    const was = (i: number): boolean => this.padPrev[i] ?? false;
    const now = (i: number): boolean => down[i] ?? false;
    let anyPress = false;
    for (let i = 0; i < down.length; i++) if (now(i) && !was(i)) anyPress = true;

    let dir: Dir | null = null;
    for (const [b, d] of PAD_DPAD) if (now(b)) dir = d;
    if (dir === null) {
      const ax = pad.axes[0] ?? 0;
      const ay = pad.axes[1] ?? 0;
      if (Math.max(Math.abs(ax), Math.abs(ay)) >= STICK_DEADZONE) {
        dir = Math.abs(ax) >= Math.abs(ay) ? (ax > 0 ? RIGHT : LEFT) : ay > 0 ? DOWN : UP;
      }
    }
    if (dir !== null && dir !== this.padDir) {
      this.edges.add(DIR_ARROW[dir]);
      this.padRepeat = REPEAT_DELAY;
      if (this.padDir === null) anyPress = true;
    } else if (dir !== null && --this.padRepeat <= 0) {
      this.edges.add(DIR_ARROW[dir]);
      this.padRepeat = REPEAT_EVERY;
    }
    this.padDir = dir;

    const fire = PAD_FIRE.some(now);
    if (fire && !this.padFire && !this.fireDown) this.firePressLatch = true;
    this.padFire = fire;
    for (const [b, codes] of PAD_EDGES) {
      if (now(b) && !was(b)) for (const c of codes) this.edges.add(c);
    }
    this.padPrev = down;
    if (anyPress) this.onAnyKey?.();
  }

  private onDown = (e: KeyboardEvent): void => {
    const code = e.code;
    const dir = DIR_KEYS[code];
    const gameKey = dir !== undefined || FIRE_KEYS.has(code) || EDGE_KEYS.has(code);
    // Swallow browser shortcuts (Ctrl+D, Ctrl+S, space scroll...) while playing.
    if (gameKey || e.ctrlKey) e.preventDefault();
    this.onAnyKey?.();
    if (!e.repeat) this.downCodes.push(code);
    if (ARROWS.has(code)) this.edges.add(code);
    if (e.key.length === 1 && /[a-z0-9!?.* #]/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.typedChars.push(e.key.toUpperCase());
    }
    if (dir !== undefined) {
      if (!this.held.includes(dir)) this.held.push(dir);
    } else if (FIRE_KEYS.has(code)) {
      if (!this.fireDown && !this.padFire) this.firePressLatch = true;
      this.fireDown = true;
    } else if (EDGE_KEYS.has(code) && !e.repeat) {
      this.edges.add(code === 'NumpadEnter' ? 'Enter' : code);
    }
  };

  private onUp = (e: KeyboardEvent): void => {
    const dir = DIR_KEYS[e.code];
    if (dir !== undefined) {
      this.held = this.held.filter((d) => d !== dir);
      e.preventDefault();
    } else if (FIRE_KEYS.has(e.code)) {
      this.fireDown = false;
      e.preventDefault();
    }
  };

  /** Most recently pressed held key direction, else the pad direction, or null. */
  get dir(): Dir | null {
    return this.held.length ? this.held[this.held.length - 1] : this.padDir;
  }
  get fire(): boolean {
    return this.fireDown || this.padFire;
  }
  get firePressed(): boolean {
    return this.firePressLatch;
  }
  pressed(code: string): boolean {
    return this.edges.has(code);
  }
  /** Initials characters typed since the last tick, uppercased. */
  get typed(): readonly string[] {
    return this.typedChars;
  }
  /** Non-repeat keydown codes since the last tick, in press order. */
  get pressedCodes(): readonly string[] {
    return this.downCodes;
  }
  /** Called at the end of each simulation tick. */
  consume(): void {
    this.firePressLatch = false;
    this.edges.clear();
    this.typedChars = [];
    this.downCodes = [];
  }
}

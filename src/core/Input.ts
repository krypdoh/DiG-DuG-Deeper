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
const EDGE_KEYS = new Set(['Enter', 'NumpadEnter', 'KeyP', 'Escape', 'KeyM', 'KeyC', 'Backspace']);
/** Arrow presses are also recorded as edges (including key repeat) for menu navigation. */
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** What the hero reads each tick: the keyboard, or the attract demo's scripted stick. */
export interface Pad {
  readonly dir: Dir | null;
  readonly fire: boolean;
  readonly firePressed: boolean;
}

/**
 * Keyboard state. Edge presses are latched until a simulation tick consumes
 * them so a quick tap between ticks is never lost.
 */
export class Input implements Pad {
  private held: Dir[] = [];
  private fireDown = false;
  private firePressLatch = false;
  private edges = new Set<string>();
  private typedChars: string[] = [];
  private downCodes: string[] = [];
  onAnyKey: (() => void) | null = null;

  constructor(target: Window = window) {
    target.addEventListener('keydown', this.onDown, { passive: false });
    target.addEventListener('keyup', this.onUp, { passive: false });
    target.addEventListener('blur', () => {
      this.held = [];
      this.fireDown = false;
    });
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
    if (e.key.length === 1 && /[a-z0-9]/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.typedChars.push(e.key.toUpperCase());
    }
    if (dir !== undefined) {
      if (!this.held.includes(dir)) this.held.push(dir);
    } else if (FIRE_KEYS.has(code)) {
      if (!this.fireDown) this.firePressLatch = true;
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

  /** Most recently pressed held direction, or null. */
  get dir(): Dir | null {
    return this.held.length ? this.held[this.held.length - 1] : null;
  }
  get fire(): boolean {
    return this.fireDown;
  }
  get firePressed(): boolean {
    return this.firePressLatch;
  }
  pressed(code: string): boolean {
    return this.edges.has(code);
  }
  /** Letters/digits typed since the last tick, uppercased. */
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

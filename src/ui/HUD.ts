import { HERO_ICON } from '../render/models/sprites';
import { MAX_SCORES, type ScoreEntry } from '../core/HighScores';
import { drawPixelText } from './PixelFont';

const ORDINALS = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH', '9TH', '10TH'];

class PixelLabel {
  readonly el: HTMLCanvasElement;
  private text = '\u0000';
  private color: string;
  constructor(parent: HTMLElement, color: string, private readonly scale: number, cls = '') {
    this.el = document.createElement('canvas');
    this.el.className = `px ${cls}`;
    this.color = color;
    parent.appendChild(this.el);
  }
  set(text: string, color = this.color): void {
    if (text === this.text && color === this.color) return;
    this.text = text;
    this.color = color;
    drawPixelText(this.el, text, color, this.scale);
  }
}

function div(parent: HTMLElement, cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  parent.appendChild(d);
  return d;
}

function heroIcon(scale: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const rows = HERO_ICON.rows;
  c.width = 12 * scale;
  c.height = rows.length * scale;
  c.className = 'px life';
  const g = c.getContext('2d')!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const col = HERO_ICON.palette[ch];
      if (col === undefined) return;
      g.fillStyle = `#${col.toString(16).padStart(6, '0')}`;
      g.fillRect(x * scale, y * scale, scale, scale);
    }),
  );
  return c;
}

const RED = '#ff4a3a';
const WHITE = '#f4f4ff';
const YELLOW = '#ffe14a';
const CYAN = '#5fe0ff';
const PINK = '#ff3cc8';

/** DOM overlay: score panels, lives, round, combo/overdrive meters, and center messages. */
export class HUD {
  private readonly root: HTMLDivElement;
  private readonly score: PixelLabel;
  private readonly hi: PixelLabel;
  private readonly round: PixelLabel;
  private readonly biome: PixelLabel;
  private readonly lives: HTMLDivElement;
  private readonly combo: PixelLabel;
  private readonly odWrap: HTMLDivElement;
  private readonly odBar: HTMLDivElement;
  private readonly mute: PixelLabel;
  private readonly cheats: PixelLabel;
  private readonly msg1: PixelLabel;
  private readonly msg2: PixelLabel;
  private readonly bonusWrap: HTMLDivElement;
  private readonly bonusTitle: PixelLabel;
  private readonly bonusObj: PixelLabel;
  private readonly bonusTime: PixelLabel;
  private readonly title: HTMLDivElement;
  private readonly titleHi: PixelLabel;
  private readonly pressStart: PixelLabel;
  private livesShown = -1;
  private readonly crt: HTMLDivElement;
  private readonly scores: HTMLDivElement;
  private readonly scoreRows: PixelLabel[] = [];
  private readonly scoresHint: PixelLabel;
  private readonly entry: HTMLDivElement;
  private readonly entryLetters: PixelLabel[] = [];
  private readonly entryScore: PixelLabel;
  private readonly entryHint: PixelLabel;
  private readonly attract: HTMLDivElement;
  private readonly attractCaption: PixelLabel;
  private readonly attractPrompt: PixelLabel;
  /** Prompts say START instead of ENTER while a gamepad is connected. */
  private padMode = false;

  constructor(parent: HTMLElement) {
    this.root = div(parent, 'hud');
    const left = div(this.root, 'panel left');
    new PixelLabel(left, RED, 3).set('1UP');
    this.score = new PixelLabel(left, WHITE, 4, 'big');
    new PixelLabel(left, RED, 3, 'gap').set('HI-SCORE');
    this.hi = new PixelLabel(left, WHITE, 4, 'big');

    const right = div(this.root, 'panel right');
    new PixelLabel(right, RED, 3).set('ROUND');
    this.round = new PixelLabel(right, WHITE, 4, 'big');
    this.biome = new PixelLabel(right, CYAN, 2);
    this.biome.set('TOPSOIL');
    new PixelLabel(right, RED, 3, 'gap').set('LIVES');
    this.lives = div(right, 'lives');
    this.combo = new PixelLabel(right, YELLOW, 4, 'gap combo');
    this.odWrap = div(right, 'od');
    new PixelLabel(this.odWrap, PINK, 2).set('OVERDRIVE');
    const track = div(this.odWrap, 'od-track');
    this.odBar = div(track, 'od-bar');
    this.mute = new PixelLabel(right, '#8890a8', 2, 'gap');
    this.cheats = new PixelLabel(right, PINK, 2);
    this.cheats.set('CHEATS ON');
    this.setCheats(false);

    const center = div(this.root, 'center');
    this.msg1 = new PixelLabel(center, CYAN, 5);
    this.msg2 = new PixelLabel(center, YELLOW, 4);

    this.bonusWrap = div(this.root, 'bonus-banner');
    this.bonusTitle = new PixelLabel(this.bonusWrap, PINK, 2);
    this.bonusObj = new PixelLabel(this.bonusWrap, YELLOW, 2);
    this.bonusTime = new PixelLabel(this.bonusWrap, CYAN, 2);
    this.setBonus(null);

    this.attract = div(this.root, 'attract');
    this.attractCaption = new PixelLabel(this.attract, YELLOW, 3);
    this.attractPrompt = new PixelLabel(this.attract, WHITE, 3, 'blink');
    this.attractPrompt.set('PRESS ENTER');
    this.showAttract(null);

    this.title = div(this.root, 'title');
    const spacer = div(this.title, 'title-spacer');
    spacer.textContent = '';
    this.pressStart = new PixelLabel(this.title, WHITE, 5, 'blink');
    this.pressStart.set('PRESS ENTER');
    const help = div(this.title, 'help');
    const lines: [string, string][] = [
      ['ARROWS/WASD', 'MOVE + DIG'],
      ['SPACE/CTRL', 'PUMP'],
      ['P/ESC', 'PAUSE'],
      ['M', 'MUTE'],
      ['C', 'CRT'],
      ['O/PAD Y', 'OPTIONS'],
      ['PAD', 'STICK MOVE  A PUMP  START'],
    ];
    for (const [k, v] of lines) {
      const row = div(help, 'help-row');
      new PixelLabel(row, YELLOW, 2).set(k);
      new PixelLabel(row, WHITE, 2).set(v);
    }
    const tip = div(this.title, 'tip');
    new PixelLabel(tip, PINK, 2).set('GRAB THE GUITAR PICK FOR OVERDRIVE!');
    this.titleHi = new PixelLabel(this.title, RED, 3, 'gap');

    this.scores = div(this.root, 'scores');
    new PixelLabel(this.scores, YELLOW, 5, 'scores-title').set('HIGH SCORES');
    const table = div(this.scores, 'scores-table');
    for (let i = 0; i < MAX_SCORES; i++) this.scoreRows.push(new PixelLabel(table, WHITE, 3));
    this.scoresHint = new PixelLabel(this.scores, CYAN, 2, 'blink');
    this.scoresHint.set('PRESS ENTER TO PLAY');

    this.entry = div(this.root, 'entry');
    new PixelLabel(this.entry, YELLOW, 5, 'blink').set('NEW HIGH SCORE!');
    this.entryScore = new PixelLabel(this.entry, WHITE, 4);
    new PixelLabel(this.entry, CYAN, 3).set('ENTER YOUR INITIALS');
    const letters = div(this.entry, 'entry-letters');
    for (let i = 0; i < 3; i++) this.entryLetters.push(new PixelLabel(letters, WHITE, 10, 'entry-letter'));
    this.entryHint = new PixelLabel(this.entry, '#8890a8', 2);
    const hint2 = new PixelLabel(this.entry, '#8890a8', 2);
    hint2.set('ARROWS: CHANGE/MOVE  BACKSPACE: BACK');
    this.showScores(null);
    this.showEntry(null);

    this.crt = div(parent, 'crt');
    this.setCrt(localStorage.getItem('dd_crt') !== '0');
  }

  setScore(n: number): void {
    this.score.set(String(n).padStart(6, '0'));
  }
  setHigh(n: number): void {
    this.hi.set(String(n).padStart(6, '0'));
    this.titleHi.set(`HI-SCORE ${String(n).padStart(6, '0')}`);
  }
  setRound(n: number): void {
    this.round.set(String(n));
  }
  setBiome(name: string): void {
    this.biome.set(name);
  }
  setLives(reserve: number): void {
    if (reserve === this.livesShown) return;
    this.livesShown = reserve;
    this.lives.replaceChildren();
    for (let i = 0; i < Math.min(reserve, 6); i++) this.lives.appendChild(heroIcon(3));
  }
  setCombo(mult: number, visible: boolean): void {
    this.combo.el.style.visibility = visible && mult > 1 ? 'visible' : 'hidden';
    if (mult > 1) this.combo.set(`COMBO x${mult}`, mult >= 4 ? PINK : YELLOW);
  }
  setOverdrive(frac: number): void {
    this.odWrap.style.visibility = frac > 0 ? 'visible' : 'hidden';
    this.odBar.style.width = `${Math.round(frac * 100)}%`;
  }
  setMuted(m: boolean): void {
    this.mute.set(m ? 'SOUND OFF (M)' : 'SOUND ON (M)');
  }
  setCheats(on: boolean): void {
    this.cheats.el.style.display = on ? 'block' : 'none';
  }
  setBonus(info: { title: string; objective: string; seconds: number } | null): void {
    this.bonusWrap.style.display = info ? 'flex' : 'none';
    if (!info) return;
    this.bonusTitle.set(info.title, PINK);
    this.bonusObj.set(info.objective, YELLOW);
    this.bonusTime.set(`TIME ${String(Math.max(0, info.seconds)).padStart(2, '0')}`, info.seconds <= 5 ? RED : CYAN);
  }
  message(line1: string | null, line2: string | null = null, color1 = CYAN): void {
    this.msg1.el.style.display = line1 ? 'block' : 'none';
    this.msg2.el.style.display = line2 ? 'block' : 'none';
    if (line1) this.msg1.set(line1, color1);
    if (line2) this.msg2.set(line2);
  }
  showTitle(v: boolean): void {
    this.title.style.display = v ? 'flex' : 'none';
    this.root.classList.toggle('on-title', v);
  }
  /** Attract roll call / demo caption with the start prompt (null hides it). */
  showAttract(caption: string | null): void {
    this.attract.style.display = caption ? 'flex' : 'none';
    if (caption) this.attractCaption.set(caption);
  }
  /** Show the high score table (null hides it); `highlight` is the rank to flash. */
  showScores(entries: readonly ScoreEntry[] | null, highlight = -1, flashOn = true): void {
    this.scores.style.display = entries ? 'flex' : 'none';
    if (!entries) return;
    this.scoreRows.forEach((row, i) => {
      const e = entries[i];
      if (!e) {
        row.el.style.visibility = 'hidden';
        return;
      }
      row.el.style.visibility = i === highlight && !flashOn ? 'hidden' : 'visible';
      const text = `${ORDINALS[i]?.padEnd(4, ' ')}  ${e.name}  ${String(e.score).padStart(7, ' ')}  R${String(e.round).padEnd(2, ' ')}`;
      const color = i === highlight ? PINK : i === 0 ? YELLOW : i < 3 ? CYAN : WHITE;
      row.set(text, color);
    });
  }

  /** Show the initials entry screen (null hides it). */
  showEntry(state: { initials: readonly string[]; cursor: number; score: number; flashOn: boolean } | null): void {
    this.entry.style.display = state ? 'flex' : 'none';
    if (!state) return;
    this.entryScore.set(String(state.score).padStart(6, '0'));
    this.entryLetters.forEach((l, i) => {
      const ch = state.initials[i] ?? 'A';
      const active = i === state.cursor;
      // Blank letters show as an underscore-like dash so the slot is visible.
      l.set(ch === ' ' ? '-' : ch, active ? (state.flashOn ? YELLOW : PINK) : WHITE);
      l.el.classList.toggle('active', active);
    });
    const save = this.padMode ? 'PRESS START TO SAVE' : 'PRESS ENTER TO SAVE';
    const pick = this.padMode ? 'UP/DOWN PICKS A LETTER' : 'TYPE A-Z OR 0-9';
    this.entryHint.set(state.cursor >= 2 ? save : pick);
  }

  /** Switch on-screen prompts between keyboard (ENTER) and gamepad (START) wording. */
  setPadMode(on: boolean): void {
    this.padMode = on;
    const key = on ? 'START' : 'ENTER';
    this.pressStart.set(`PRESS ${key}`);
    this.attractPrompt.set(`PRESS ${key}`);
    this.scoresHint.set(`PRESS ${key} TO PLAY`);
  }

  toggleCrt(): void {
    this.setCrt(!this.crt.classList.contains('on'));
  }
  private setCrt(on: boolean): void {
    this.crt.classList.toggle('on', on);
    localStorage.setItem('dd_crt', on ? '1' : '0');
  }
}

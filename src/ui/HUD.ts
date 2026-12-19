import { HERO_ICON } from '../render/models/sprites';
import { drawPixelText } from './PixelFont';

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
  private readonly lives: HTMLDivElement;
  private readonly combo: PixelLabel;
  private readonly odWrap: HTMLDivElement;
  private readonly odBar: HTMLDivElement;
  private readonly mute: PixelLabel;
  private readonly msg1: PixelLabel;
  private readonly msg2: PixelLabel;
  private readonly title: HTMLDivElement;
  private readonly titleHi: PixelLabel;
  private readonly pressStart: PixelLabel;
  private livesShown = -1;
  private readonly crt: HTMLDivElement;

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
    new PixelLabel(right, RED, 3, 'gap').set('LIVES');
    this.lives = div(right, 'lives');
    this.combo = new PixelLabel(right, YELLOW, 4, 'gap combo');
    this.odWrap = div(right, 'od');
    new PixelLabel(this.odWrap, PINK, 2).set('OVERDRIVE');
    const track = div(this.odWrap, 'od-track');
    this.odBar = div(track, 'od-bar');
    this.mute = new PixelLabel(right, '#8890a8', 2, 'gap');

    const center = div(this.root, 'center');
    this.msg1 = new PixelLabel(center, CYAN, 5);
    this.msg2 = new PixelLabel(center, YELLOW, 4);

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
    ];
    for (const [k, v] of lines) {
      const row = div(help, 'help-row');
      new PixelLabel(row, YELLOW, 2).set(k);
      new PixelLabel(row, WHITE, 2).set(v);
    }
    const tip = div(this.title, 'tip');
    new PixelLabel(tip, PINK, 2).set('GRAB THE GUITAR PICK FOR OVERDRIVE!');
    this.titleHi = new PixelLabel(this.title, RED, 3, 'gap');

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
  toggleCrt(): void {
    this.setCrt(!this.crt.classList.contains('on'));
  }
  private setCrt(on: boolean): void {
    this.crt.classList.toggle('on', on);
    localStorage.setItem('dd_crt', on ? '1' : '0');
  }
}

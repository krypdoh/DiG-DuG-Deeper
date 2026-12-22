import { ADVANCE, GLYPH_H, drawPixelText } from './PixelFont';

const ON = '#5fe0ff';
const OFF = '#8890a8';
const BAR_EMPTY = '#2a2f5a';
const SCALE = 3;
/** Every row is this many characters wide, so the column of values lines up. */
const ROW_CHARS = 19;
/** Characters of label before a level row's bar; the bar fills the rest. */
const LEVEL_LABEL_CHARS = 9;
export const LEVEL_MAX = 10;

/** An ON/OFF option, or a 0..LEVEL_MAX slider. */
export type MenuRow =
  | { label: string; get: () => boolean; toggle: () => void }
  | { label: string; level: () => number; set: (v: number) => void };

const isLevel = (r: MenuRow): r is Extract<MenuRow, { level: () => number }> => 'level' in r;

/**
 * A boxed list of options plus CLOSE. Clickable, so it opts back into
 * pointer events; `move`, `adjust` and `activate` drive it from the keyboard
 * or a pad.
 */
export class ToggleMenu {
  private readonly root: HTMLDivElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly labels: HTMLCanvasElement[] = [];
  private sel = 0;

  constructor(
    parent: HTMLElement,
    title: string,
    titleColor: string,
    cls: string,
    private readonly rows: readonly MenuRow[],
    private readonly onClose: () => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = `menu ${cls}`;
    const heading = document.createElement('canvas');
    heading.className = 'px';
    drawPixelText(heading, title, titleColor, 5);
    this.root.appendChild(heading);

    rows.forEach((row) => {
      const label = document.createElement('canvas');
      label.className = 'px';
      this.labels.push(label);
      this.addButton(label, '', (ev) => {
        if (!isLevel(row)) row.toggle();
        else row.set(this.levelAt(label, ev.clientX) ?? (row.level() + 1) % (LEVEL_MAX + 1));
        this.refresh();
      });
    });

    const closeLabel = document.createElement('canvas');
    closeLabel.className = 'px';
    drawPixelText(closeLabel, 'CLOSE', '#ffe14a', SCALE);
    this.addButton(closeLabel, 'menu-close', () => this.onClose());

    parent.appendChild(this.root);
    this.refresh();
  }

  private addButton(label: HTMLCanvasElement, cls: string, onClick: (ev: MouseEvent) => void): void {
    const btn = document.createElement('button');
    btn.className = `menu-opt ${cls}`;
    btn.appendChild(label);
    btn.addEventListener('click', onClick);
    btn.addEventListener('mouseenter', () => this.select(this.buttons.indexOf(btn)));
    this.buttons.push(btn);
    this.root.appendChild(btn);
  }

  /** Level for a click on a slider's bar, or null when the click missed the bar. */
  private levelAt(label: HTMLCanvasElement, clientX: number): number | null {
    const rect = label.getBoundingClientRect();
    if (rect.width === 0) return null;
    const fontPx = ((clientX - rect.left) / rect.width) * (label.width / SCALE);
    const bar0 = LEVEL_LABEL_CHARS * ADVANCE;
    if (fontPx < bar0 - ADVANCE / 2) return null;
    const seg = ((ROW_CHARS - LEVEL_LABEL_CHARS) * ADVANCE) / LEVEL_MAX;
    return Math.max(0, Math.min(LEVEL_MAX, Math.round((fontPx - bar0) / seg)));
  }

  get open(): boolean {
    return this.root.classList.contains('on');
  }

  setOpen(v: boolean): void {
    this.root.classList.toggle('on', v);
    if (v) {
      this.select(0);
      this.refresh();
    }
  }

  /** Move the highlight up (-1) or down (+1), wrapping. */
  move(delta: number): void {
    const n = this.buttons.length;
    this.select((this.sel + delta + n) % n);
  }

  /** Nudge the highlighted slider left (-1) or right (+1). */
  adjust(delta: number): void {
    const row = this.rows[this.sel];
    if (!row || !isLevel(row)) return;
    row.set(Math.max(0, Math.min(LEVEL_MAX, row.level() + delta)));
    this.refresh();
  }

  /** Press the highlighted option (a slider steps up, wrapping to 0). */
  activate(): void {
    const row = this.rows[this.sel];
    if (row && isLevel(row)) {
      row.set((row.level() + 1) % (LEVEL_MAX + 1));
      this.refresh();
    } else if (row) {
      row.toggle();
      this.refresh();
    } else this.onClose();
  }

  private select(i: number): void {
    this.sel = i;
    this.buttons.forEach((b, j) => b.classList.toggle('sel', j === i));
  }

  refresh(): void {
    this.rows.forEach((row, i) => {
      const canvas = this.labels[i];
      if (!isLevel(row)) {
        const on = row.get();
        drawPixelText(canvas, `${row.label.padEnd(ROW_CHARS - 3, ' ')}${on ? ' ON' : 'OFF'}`, on ? ON : OFF, SCALE);
        return;
      }
      const level = row.level();
      drawPixelText(canvas, row.label.padEnd(ROW_CHARS, ' '), level > 0 ? ON : OFF, SCALE);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const bar0 = LEVEL_LABEL_CHARS * ADVANCE;
      const seg = ((ROW_CHARS - LEVEL_LABEL_CHARS) * ADVANCE) / LEVEL_MAX;
      for (let s = 0; s < LEVEL_MAX; s++) {
        ctx.fillStyle = s < level ? ON : BAR_EMPTY;
        ctx.fillRect(Math.round((bar0 + s * seg) * SCALE), SCALE, Math.round((seg - 1) * SCALE), (GLYPH_H - 2) * SCALE);
      }
    });
  }
}

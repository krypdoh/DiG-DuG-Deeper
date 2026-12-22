import { drawPixelText } from './PixelFont';

const ON = '#5fe0ff';
const OFF = '#8890a8';

export interface ToggleRow {
  label: string;
  get: () => boolean;
}

/**
 * A boxed list of ON/OFF options plus CLOSE. Clickable, so it opts back into
 * pointer events; `move` and `activate` drive it from the keyboard or a pad.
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
    private readonly rows: readonly ToggleRow[],
    private readonly onToggle: (index: number) => void,
    private readonly onClose: () => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = `menu ${cls}`;
    const heading = document.createElement('canvas');
    heading.className = 'px';
    drawPixelText(heading, title, titleColor, 5);
    this.root.appendChild(heading);

    rows.forEach((_, i) => {
      const label = document.createElement('canvas');
      label.className = 'px';
      this.labels.push(label);
      this.addButton(label, '', () => this.onToggle(i));
    });

    const closeLabel = document.createElement('canvas');
    closeLabel.className = 'px';
    drawPixelText(closeLabel, 'CLOSE', '#ffe14a', 3);
    this.addButton(closeLabel, 'menu-close', () => this.onClose());

    parent.appendChild(this.root);
    this.refresh();
  }

  private addButton(label: HTMLCanvasElement, cls: string, onClick: () => void): void {
    const btn = document.createElement('button');
    btn.className = `menu-opt ${cls}`;
    btn.appendChild(label);
    btn.addEventListener('click', onClick);
    btn.addEventListener('mouseenter', () => this.select(this.buttons.indexOf(btn)));
    this.buttons.push(btn);
    this.root.appendChild(btn);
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

  /** Press the highlighted option. */
  activate(): void {
    this.buttons[this.sel]?.click();
  }

  private select(i: number): void {
    this.sel = i;
    this.buttons.forEach((b, j) => b.classList.toggle('sel', j === i));
  }

  refresh(): void {
    this.rows.forEach((row, i) => {
      const on = row.get();
      drawPixelText(this.labels[i], `${row.label.padEnd(16, ' ')}${on ? ' ON' : 'OFF'}`, on ? ON : OFF, 3);
    });
  }
}

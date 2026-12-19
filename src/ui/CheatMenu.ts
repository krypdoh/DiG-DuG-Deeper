import { CHEAT_LABELS, type CheatName, type Cheats } from '../core/Cheats';
import { drawPixelText } from './PixelFont';

const ON = '#5fe0ff';
const OFF = '#8890a8';

/** Secret cheat toggles. Clickable, so it opts back into pointer events. */
export class CheatMenu {
  private readonly root: HTMLDivElement;
  private readonly rows = new Map<CheatName, HTMLCanvasElement>();

  constructor(
    parent: HTMLElement,
    private readonly cheats: Cheats,
    private readonly onToggle: (name: CheatName) => void,
    onClose: () => void,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'cheats';
    const title = document.createElement('canvas');
    title.className = 'px';
    drawPixelText(title, 'CHEAT MENU', '#ff3cc8', 5);
    this.root.appendChild(title);

    for (const name of Object.keys(CHEAT_LABELS) as CheatName[]) {
      const btn = document.createElement('button');
      btn.className = 'cheat-opt';
      const label = document.createElement('canvas');
      label.className = 'px';
      btn.appendChild(label);
      btn.addEventListener('click', () => this.onToggle(name));
      this.rows.set(name, label);
      this.root.appendChild(btn);
    }

    const close = document.createElement('button');
    close.className = 'cheat-opt cheat-close';
    const closeLabel = document.createElement('canvas');
    closeLabel.className = 'px';
    drawPixelText(closeLabel, 'CLOSE', '#ffe14a', 3);
    close.appendChild(closeLabel);
    close.addEventListener('click', onClose);
    this.root.appendChild(close);

    parent.appendChild(this.root);
    this.refresh();
  }

  get open(): boolean {
    return this.root.classList.contains('on');
  }

  setOpen(v: boolean): void {
    this.root.classList.toggle('on', v);
    if (v) this.refresh();
  }

  refresh(): void {
    for (const [name, canvas] of this.rows) {
      const on = this.cheats[name];
      drawPixelText(canvas, `${CHEAT_LABELS[name].padEnd(16, ' ')}${on ? ' ON' : 'OFF'}`, on ? ON : OFF, 3);
    }
  }
}

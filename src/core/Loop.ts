import { STEP } from './constants';

/** Fixed 60Hz simulation with interpolated rendering. */
export class Loop {
  private acc = 0;
  private last = 0;

  constructor(
    private readonly step: () => void,
    private readonly render: (alpha: number, frameDt: number) => void,
  ) {}

  start(): void {
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private frame = (t: number): void => {
    let dt = (t - this.last) / 1000;
    this.last = t;
    if (dt > 0.25) dt = 0.25;
    if (dt < 0) dt = 0;
    this.acc += dt;
    let n = 0;
    while (this.acc >= STEP && n < 8) {
      this.step();
      this.acc -= STEP;
      n++;
    }
    if (n === 8) this.acc = 0;
    this.render(this.acc / STEP, dt);
    requestAnimationFrame(this.frame);
  };
}

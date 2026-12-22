import { STEP } from './constants';

/** Frame interval while capped; the slack keeps a jittery 60Hz display from skipping every other frame. */
const CAP_INTERVAL = 1 / 60;
const CAP_SLACK = 0.002;

/** Fixed 60Hz simulation with interpolated rendering. */
export class Loop {
  private acc = 0;
  private last = 0;
  private sinceDraw = 0;

  constructor(
    private readonly step: () => void,
    private readonly render: (alpha: number, frameDt: number) => void,
    /** Skip drawing frames beyond 60 a second (the simulation still runs on time). */
    private readonly capped: () => boolean = () => false,
  ) {}

  start(): void {
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private frame = (t: number): void => {
    requestAnimationFrame(this.frame);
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
    this.sinceDraw += dt;
    const frameDt = this.sinceDraw;
    if (this.capped()) {
      if (this.sinceDraw < CAP_INTERVAL - CAP_SLACK) return;
      this.sinceDraw = Math.min(CAP_INTERVAL, Math.max(0, this.sinceDraw - CAP_INTERVAL));
    } else this.sinceDraw = 0;
    this.render(this.acc / STEP, frameDt);
  };
}

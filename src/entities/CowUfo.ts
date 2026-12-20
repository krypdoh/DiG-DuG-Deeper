import { CELL, SURFACE_ROW } from '../core/constants';

export type CowPhase = 'off' | 'walk' | 'graze' | 'arrive' | 'beam' | 'depart';

const SURFACE_Y = SURFACE_ROW * CELL;
const GRAZE_X = 3.4 * CELL;
const WALK_SPEED = 0.52;
const GRAZE_TICKS = 110;
const ARRIVE_TICKS = 72;
const BEAM_TICKS = 96;
const DEPART_TICKS = 36;

/** Surface spectacle: a cow walks in, grazes, then a UFO beams it up and leaves. */
export class CowUfo {
  phase: CowPhase = 'off';
  cowX = -CELL;
  cowY = SURFACE_Y;
  cowPx = -CELL;
  cowPy = SURFACE_Y;
  ufoX = 0;
  ufoY = 0;
  ufoPx = 0;
  ufoPy = 0;
  animT = 0;
  phaseT = 0;
  /** 0 = standing, 1 = fully beamed into the ship. */
  lift = 0;
  beam = 0;
  /** Horizontal stretch while the saucer leaves at light speed. */
  warp = 0;
  cowVisible = false;
  ufoVisible = false;

  get active(): boolean {
    return this.phase !== 'off';
  }

  reset(): void {
    this.phase = 'off';
    this.phaseT = 0;
    this.animT = 0;
    this.lift = 0;
    this.beam = 0;
    this.warp = 0;
    this.cowVisible = false;
    this.ufoVisible = false;
    this.cowX = this.cowPx = -CELL * 1.4;
    this.cowY = this.cowPy = SURFACE_Y;
    this.ufoX = this.ufoPx = 0;
    this.ufoY = this.ufoPy = 0;
  }

  start(): void {
    if (this.active) return;
    this.reset();
    this.phase = 'walk';
    this.cowVisible = true;
    this.cowX = this.cowPx = -CELL * 1.4;
    this.cowY = this.cowPy = SURFACE_Y;
  }

  savePrev(): void {
    this.cowPx = this.cowX;
    this.cowPy = this.cowY;
    this.ufoPx = this.ufoX;
    this.ufoPy = this.ufoY;
  }

  update(): void {
    if (!this.active) return;
    this.savePrev();
    this.animT++;
    this.phaseT++;
    switch (this.phase) {
      case 'walk':
        this.cowX += WALK_SPEED;
        this.cowY = SURFACE_Y;
        if (this.cowX >= GRAZE_X) {
          this.cowX = GRAZE_X;
          this.phase = 'graze';
          this.phaseT = 0;
        }
        break;
      case 'graze':
        if (this.phaseT >= GRAZE_TICKS) {
          this.phase = 'arrive';
          this.phaseT = 0;
          this.ufoVisible = true;
          this.ufoX = this.ufoPx = GRAZE_X + 10 * CELL;
          this.ufoY = this.ufoPy = -CELL * 2.2;
        }
        break;
      case 'arrive': {
        const t = Math.min(1, this.phaseT / ARRIVE_TICKS);
        const ease = 1 - (1 - t) * (1 - t);
        const startX = GRAZE_X + 10 * CELL;
        const startY = -CELL * 2.2;
        const endX = GRAZE_X + 8;
        const endY = -CELL * 0.6;
        this.ufoX = startX + (endX - startX) * ease;
        this.ufoY = startY + (endY - startY) * ease;
        if (this.phaseT >= ARRIVE_TICKS) {
          this.ufoX = endX;
          this.ufoY = endY;
          this.phase = 'beam';
          this.phaseT = 0;
        }
        break;
      }
      case 'beam': {
        this.beam = Math.min(1, this.phaseT / 18);
        const t = Math.min(1, Math.max(0, (this.phaseT - 12) / (BEAM_TICKS - 12)));
        this.lift = t * t * (3 - 2 * t);
        this.cowY = SURFACE_Y - this.lift * (SURFACE_Y - this.ufoY + 6);
        this.cowX = GRAZE_X + (this.ufoX - GRAZE_X) * this.lift;
        if (this.phaseT >= BEAM_TICKS) {
          this.cowVisible = false;
          this.lift = 1;
          this.beam = 0;
          this.phase = 'depart';
          this.phaseT = 0;
        }
        break;
      }
      case 'depart': {
        this.warp = Math.min(1, this.phaseT / 8);
        this.ufoX += 18 + this.phaseT * 6;
        this.ufoY -= 1.4;
        if (this.phaseT >= DEPART_TICKS) this.reset();
        break;
      }
      default:
        break;
    }
  }
}

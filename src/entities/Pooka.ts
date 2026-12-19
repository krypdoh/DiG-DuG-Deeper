import type { Dir } from '../core/constants';
import { Enemy } from './Enemy';

/** Round red goggled enemy; all behaviour lives in the shared Enemy brain. */
export class Pooka extends Enemy {
  constructor(x: number, y: number, dir: Dir) {
    super('pooka', x, y, dir);
  }
}

let nextId = 1;

/** A 16x16 logical-pixel body. `px/py` hold the previous tick for render interpolation. */
export abstract class Entity {
  readonly id = nextId++;
  x: number;
  y: number;
  px: number;
  py: number;
  constructor(x: number, y: number) {
    this.x = this.px = x;
    this.y = this.py = y;
  }
  savePrev(): void {
    this.px = this.x;
    this.py = this.y;
  }
  teleport(x: number, y: number): void {
    this.x = this.px = x;
    this.y = this.py = y;
  }
  get cx(): number {
    return this.x + 8;
  }
  get cy(): number {
    return this.y + 8;
  }
}

import type { DirtGrid } from '../world/DirtGrid';
import type { Player } from '../entities/Player';
import type { Enemy } from '../entities/Enemy';
import type { Rock } from '../entities/Rock';
import type { SfxName } from './sound';

/** Render-side effects the simulation can trigger. Positions are logical pixels. */
export interface Effects {
  shards(px: number, py: number, colors: readonly number[], count: number, power: number): void;
  debris(px: number, py: number): void;
  popup(px: number, py: number, text: string, color: number): void;
  shake(amount: number): void;
}

export type DeathCause = 'enemy' | 'fire' | 'rock';

export type GameMode = 'title' | 'ready' | 'playing' | 'dying' | 'roundClear' | 'gameOver' | 'enterName' | 'scores';

/** What entities may see and call on the running game. */
export interface GameCtx {
  readonly dirt: DirtGrid;
  readonly player: Player;
  readonly enemies: readonly Enemy[];
  readonly rocks: readonly Rock[];
  readonly round: number;
  readonly tick: number;
  readonly overdrive: number;
  readonly fx: Effects;
  sfx(name: SfxName): void;
  rockBlocks(x: number, y: number, self?: Rock): boolean;
  killPlayer(cause: DeathCause): void;
  enemyPopped(e: Enemy, horizontal: boolean): void;
  rockLanded(r: Rock, crushed: Enemy[]): void;
  activeEnemyCount(): number;
}

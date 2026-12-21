import type { DirtGrid } from '../world/DirtGrid';
import type { Player } from '../entities/Player';
import type { Enemy } from '../entities/Enemy';
import type { Rock } from '../entities/Rock';
import type { Pickup } from '../entities/Bonus';
import type { SfxName } from './sound';
import type { Cheats } from './Cheats';
import type { BonusKind } from '../world/BonusRounds';

/** Render-side effects the simulation can trigger. Positions are logical pixels. */
export interface Effects {
  shards(px: number, py: number, colors: readonly number[], count: number, power: number): void;
  debris(px: number, py: number): void;
  popup(px: number, py: number, text: string, color: number): void;
  shake(amount: number): void;
}

export type DeathCause = 'enemy' | 'fire' | 'rock' | 'water' | 'magma';

export type GameMode =
  | 'title'
  /** Attract: the character roll call. */
  | 'cast'
  /** Attract: scripted play showing each way to kill. */
  | 'demo'
  | 'ready'
  | 'playing'
  | 'dying'
  | 'roundClear'
  | 'bonusReady'
  | 'bonus'
  | 'bonusEnd'
  | 'gameOver'
  | 'enterName'
  | 'scores';

/** What entities may see and call on the running game. */
export interface GameCtx {
  readonly dirt: DirtGrid;
  readonly player: Player;
  readonly enemies: readonly Enemy[];
  readonly rocks: readonly Rock[];
  readonly pickups: readonly Pickup[];
  readonly bonusKind: BonusKind | null;
  readonly round: number;
  readonly tick: number;
  /** Ticks of play in the current round (drives the enemies' speed creep). */
  readonly roundT: number;
  readonly overdrive: number;
  readonly fx: Effects;
  readonly cheats: Readonly<Cheats>;
  sfx(name: SfxName): void;
  rockBlocks(x: number, y: number, self?: Rock): boolean;
  /** Returns false if the hero couldn't die right now (already dying, invulnerable...). */
  killPlayer(cause: DeathCause): boolean;
  enemyPopped(e: Enemy, horizontal: boolean): void;
  rockLanded(r: Rock, crushed: Enemy[]): void;
  /** Boulder finished crumbling; may leave a collectible behind. */
  rockCrumpled(r: Rock): void;
  activeEnemyCount(): number;
  harvestHit(p: Pickup): void;
}

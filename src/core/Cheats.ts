const KEY = 'dd_cheats';

export interface Cheats {
  unlimitedLives: boolean;
  invulnerable: boolean;
  /** Hero moves faster; enemies keep their speed. */
  speedup: boolean;
}

export type CheatName = keyof Cheats;

export const CHEAT_LABELS: Record<CheatName, string> = {
  unlimitedLives: 'UNLIMITED LIVES',
  invulnerable: 'INVULNERABLE',
  speedup: 'SPEEDUP',
};

/** Hero speed multiplier while SPEEDUP is on. */
export const SPEEDUP_FACTOR = 1.7;

export function loadCheats(): Cheats {
  const c: Cheats = { unlimitedLives: false, invulnerable: false, speedup: false };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Cheats>;
    for (const k of Object.keys(c) as CheatName[]) c[k] = saved[k] === true;
  } catch {
    // Corrupt entry: start with everything off.
  }
  return c;
}

export function saveCheats(c: Cheats): void {
  localStorage.setItem(KEY, JSON.stringify(c));
}

export function anyCheat(c: Cheats): boolean {
  return c.unlimitedLives || c.invulnerable || c.speedup;
}

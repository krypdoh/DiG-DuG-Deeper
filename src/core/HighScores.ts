export interface ScoreEntry {
  name: string;
  score: number;
  round: number;
}

const KEY = 'digdugreloaded.scores';
const LEGACY_KEY = 'digdugdeeper.scores';
export const MAX_SCORES = 10;

const DEFAULTS: ScoreEntry[] = [
  { name: 'DIG', score: 10000, round: 5 },
  { name: 'DUG', score: 8000, round: 4 },
  { name: 'REL', score: 6000, round: 4 },
  { name: 'OAD', score: 5000, round: 3 },
  { name: 'ED ', score: 4500, round: 3 },
  { name: 'KHC', score: 4000, round: 3 },
  { name: 'HRH', score: 3000, round: 2 },
  { name: 'PRC', score: 2500, round: 2 },
  { name: 'DOH', score: 2000, round: 2 },
  { name: 'PRL', score: 1500, round: 1 },
];

function valid(e: unknown): e is ScoreEntry {
  if (typeof e !== 'object' || e === null) return false;
  const o = e as Record<string, unknown>;
  return typeof o.name === 'string' && typeof o.score === 'number' && typeof o.round === 'number';
}

/** Top-10 table persisted in localStorage. */
export class HighScores {
  entries: ScoreEntry[];

  constructor() {
    this.entries = this.load();
  }

  private load(): ScoreEntry[] {
    try {
      const raw = localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const list = parsed.filter(valid).map((e) => ({
            name: e.name.toUpperCase().slice(0, 3).padEnd(3, ' '),
            score: Math.max(0, Math.floor(e.score)),
            round: Math.max(1, Math.floor(e.round)),
          }));
          if (list.length) return list.sort((a, b) => b.score - a.score).slice(0, MAX_SCORES);
        }
      }
    } catch {
      /* corrupt or unavailable storage: fall back to defaults */
    }
    return DEFAULTS.map((e) => ({ ...e }));
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.entries));
    } catch {
      /* storage full or blocked */
    }
  }

  get top(): number {
    return this.entries[0]?.score ?? 0;
  }

  qualifies(score: number): boolean {
    if (score <= 0) return false;
    if (this.entries.length < MAX_SCORES) return true;
    return score > (this.entries[this.entries.length - 1]?.score ?? 0);
  }

  /** Insert a score and persist; returns its 0-based rank, or -1 if it didn't place. */
  add(name: string, score: number, round: number): number {
    if (!this.qualifies(score)) return -1;
    const entry: ScoreEntry = { name: name.toUpperCase().slice(0, 3).padEnd(3, ' '), score, round };
    // Ties go below existing entries, like the arcade.
    let i = this.entries.findIndex((e) => score > e.score);
    if (i < 0) i = this.entries.length;
    this.entries.splice(i, 0, entry);
    this.entries.length = Math.min(this.entries.length, MAX_SCORES);
    this.save();
    return i;
  }
}

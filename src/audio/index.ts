import { AudioEngine } from './AudioEngine';
import { calibrateLatency } from './Guitar';
import { Music } from './Music';
import { Sfx } from './Sfx';

export type SfxName = 'pump' | 'inflate' | 'pop' | 'rockWobble' | 'rockFall' | 'rockCrush' | 'fire' | 'death' | 'bonus' | 'powerup' | 'extraLife' | 'dig' | 'gem' | 'firework';
export type MusicTrack = 'title' | 'roundStart' | 'main' | 'overdrive' | 'roundClear' | 'gameOver';

const MUTE_KEY = 'dd_muted';
const LOOPING: ReadonlySet<MusicTrack> = new Set<MusicTrack>(['title', 'main', 'overdrive']);
const GESTURES = ['pointerdown', 'mousedown', 'touchend', 'keydown'] as const;

function readMuted(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuted(m: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}

const VOLUME_KEY = 'dd_volume';

function readVolumes(): { music: number; sfx: number } {
  const v = { music: 1, sfx: 1 };
  try {
    const saved = JSON.parse(localStorage.getItem(VOLUME_KEY) ?? '{}') as Partial<typeof v>;
    for (const k of ['music', 'sfx'] as const) {
      const n = saved[k];
      if (typeof n === 'number' && n >= 0 && n <= 1) v[k] = n;
    }
  } catch {
    /* corrupt or unavailable: full volume */
  }
  return v;
}

function writeVolumes(v: { music: number; sfx: number }): void {
  try {
    localStorage.setItem(VOLUME_KEY, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
}

export class AudioManager {
  private engine: AudioEngine;
  private music: Music;
  private fx: Sfx;
  private muted: boolean;
  private readonly volumes = readVolumes();
  /** Looping track requested before the context was running. */
  private pending: MusicTrack | null = null;

  constructor() {
    this.muted = readMuted();
    this.engine = new AudioEngine(this.muted, this.volumes.music, this.volumes.sfx);
    this.music = new Music(this.engine);
    this.fx = new Sfx(this.engine);
    this.installGestureUnlock();
  }

  async unlock(): Promise<void> {
    try {
      await this.engine.unlock();
      const ctx = this.engine.ctx;
      if (ctx) await calibrateLatency(ctx.sampleRate);
      if (this.engine.ready && this.pending) {
        const p = this.pending;
        this.pending = null;
        this.music.play(p);
      }
    } catch {
      /* never throw */
    }
  }

  playMusic(track: MusicTrack): void {
    try {
      if (!this.engine.ready) {
        this.pending = LOOPING.has(track) ? track : null;
        return;
      }
      // Re-requesting the looping track that's already playing is a no-op.
      if (LOOPING.has(track) && this.music.current === track) return;
      this.pending = null;
      this.music.play(track);
    } catch {
      /* never throw */
    }
  }

  stopMusic(): void {
    try {
      this.pending = null;
      this.music.stop();
    } catch {
      /* never throw */
    }
  }

  setWalking(walking: boolean): void {
    this.music.setWalking(walking);
  }

  sfx(name: SfxName): void {
    try {
      if (this.engine.ready) this.fx.play(name);
    } catch {
      /* never throw */
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    writeMuted(m);
    try {
      this.engine.setMuted(m);
    } catch {
      /* never throw */
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** Music volume, 0..1. */
  get musicVolume(): number {
    return this.volumes.music;
  }

  /** Sound effects volume, 0..1. */
  get sfxVolume(): number {
    return this.volumes.sfx;
  }

  setVolumes(music: number, sfx: number): void {
    this.volumes.music = Math.min(1, Math.max(0, music));
    this.volumes.sfx = Math.min(1, Math.max(0, sfx));
    writeVolumes(this.volumes);
    try {
      this.engine.setVolumes(this.volumes.music, this.volumes.sfx);
    } catch {
      /* never throw */
    }
  }

  /** Any first click/key/touch unlocks audio, in case the game forgets to. */
  private installGestureUnlock(): void {
    if (typeof window === 'undefined') return;
    const handler = (): void => {
      void this.unlock().then(() => {
        if (this.engine.ready) {
          for (const ev of GESTURES) window.removeEventListener(ev, handler, true);
        }
      });
    };
    for (const ev of GESTURES) window.addEventListener(ev, handler, true);
  }
}

export const audio: AudioManager = new AudioManager();

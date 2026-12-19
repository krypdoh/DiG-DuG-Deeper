type AudioContextCtor = typeof AudioContext;

export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/**
 * Owns the AudioContext and the bus graph:
 *   musicBus ┐
 *            ├─> master -> compressor -> destination
 *   sfxBus   ┘
 * The context is only created inside unlock() so browsers never warn about
 * an AudioContext started without a user gesture.
 */
export class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  musicBus: GainNode | null = null;
  sfxBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted: boolean;
  private readonly masterLevel = 0.8;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  private init(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof window === 'undefined') return null;
    const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor({ latencyHint: 'interactive' });
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 10;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.2;
      comp.connect(ctx.destination);

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.masterLevel;
      master.connect(comp);

      const musicBus = ctx.createGain();
      musicBus.gain.value = 0.5;
      musicBus.connect(master);

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = 1.0;
      sfxBus.connect(master);

      this.ctx = ctx;
      this.master = master;
      this.musicBus = musicBus;
      this.sfxBus = sfxBus;
      return ctx;
    } catch {
      return null;
    }
  }

  async unlock(): Promise<void> {
    const ctx = this.init();
    if (!ctx) return;
    if (ctx.state !== 'running') {
      // resume() can stay pending forever outside a gesture; never hang the caller.
      await Promise.race([
        ctx.resume().catch(() => undefined),
        new Promise<void>((r) => setTimeout(r, 800)),
      ]);
    }
    try {
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
    } catch {
      /* ignore */
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const g = this.master.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setTargetAtTime(m ? 0 : this.masterLevel, ctx.currentTime, 0.02);
  }

  /** 2 seconds of cached white noise. */
  noiseBuffer(): AudioBuffer | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (this.noise) return this.noise;
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    return buf;
  }

  /** A noise source starting at a random offset, playing for `dur` seconds. */
  noiseSource(t: number, dur: number): AudioBufferSourceNode | null {
    const ctx = this.ctx;
    const buf = this.noiseBuffer();
    if (!ctx || !buf) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur);
    return src;
  }
}

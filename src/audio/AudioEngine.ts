type AudioContextCtor = typeof AudioContext;

export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/**
 * Owns the AudioContext and the bus graph:
 *   musicBus ┐
 *            ├─> master -> compressor -> destination
 *   sfxBus   ┘
 * The live context is only created inside unlock() so browsers never warn
 * about an AudioContext started without a user gesture.
 */
export class AudioEngine {
  ctx: BaseAudioContext | null = null;
  master: GainNode | null = null;
  musicBus: GainNode | null = null;
  sfxBus: GainNode | null = null;
  private live: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private muted: boolean;
  private readonly masterLevel = 0.8;
  /** Mix levels at full volume; the player's volume settings scale these. */
  private readonly musicLevel = 0.4;
  private readonly sfxLevel = 1.0;
  private musicVol: number;
  private sfxVol: number;

  constructor(muted: boolean, musicVol = 1, sfxVol = 1) {
    this.muted = muted;
    this.musicVol = musicVol;
    this.sfxVol = sfxVol;
  }

  get ready(): boolean {
    return this.live !== null && this.live.state === 'running';
  }

  private init(): AudioContext | null {
    if (this.live) return this.live;
    if (typeof window === 'undefined') return null;
    const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor({ latencyHint: 'interactive' });
      this.live = ctx;
      this.attach(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  /** Build the bus graph on a context (also used to render offline for testing). */
  attach(ctx: BaseAudioContext): void {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    comp.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.masterLevel;
    master.connect(comp);

    const musicBus = ctx.createGain();
    musicBus.gain.value = this.musicLevel * this.musicVol;
    musicBus.connect(master);

    const sfxBus = ctx.createGain();
    sfxBus.gain.value = this.sfxLevel * this.sfxVol;
    sfxBus.connect(master);

    this.ctx = ctx;
    this.master = master;
    this.musicBus = musicBus;
    this.sfxBus = sfxBus;
    this.noise = null;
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

  /** Player volume for music and effects, each 0..1. */
  setVolumes(music: number, sfx: number): void {
    this.musicVol = music;
    this.sfxVol = sfx;
    const ctx = this.ctx;
    if (!ctx || !this.musicBus || !this.sfxBus) return;
    for (const [bus, level] of [
      [this.musicBus, this.musicLevel * music],
      [this.sfxBus, this.sfxLevel * sfx],
    ] as const) {
      bus.gain.cancelScheduledValues(ctx.currentTime);
      bus.gain.setTargetAtTime(level, ctx.currentTime, 0.02);
    }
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

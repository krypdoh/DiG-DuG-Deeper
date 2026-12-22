import { mtof, type AudioEngine } from './AudioEngine';

const makeCurve = (k: number, hard: boolean) => {
  const n = 4096;
  const c = new Float32Array(n);
  const norm = hard ? 1 : Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    // Slight asymmetry adds even harmonics, like a tube stage.
    const y = k * (x + 0.06 * x * x);
    c[i] = hard ? Math.max(-1, Math.min(1, y / Math.pow(1 + Math.pow(Math.abs(y), 2.5), 1 / 2.5))) : Math.tanh(y) / norm;
  }
  return c;
};
const curves = new Map<string, ReturnType<typeof makeCurve>>();
const curveFor = (k: number, hard = false) => {
  const key = `${k}:${hard}`;
  let c = curves.get(key);
  if (!c) {
    c = makeCurve(k, hard);
    curves.set(key, c);
  }
  return c;
};

function biquad(ctx: BaseAudioContext, type: BiquadFilterType, f: number, q: number, gainDb = 0): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  b.gain.value = gainDb;
  return b;
}

/** RBJ cookbook biquad run over a buffer in place (for building impulse responses). */
export function applyBiquad(x: Float32Array, sr: number, type: 'lowpass' | 'highpass' | 'peaking', f: number, q: number, gainDb = 0): void {
  const w = (2 * Math.PI * f) / sr;
  const cw = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  const A = Math.pow(10, gainDb / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (type === 'peaking') {
    [b0, b1, b2] = [1 + alpha * A, -2 * cw, 1 - alpha * A];
    [a0, a1, a2] = [1 + alpha / A, -2 * cw, 1 - alpha / A];
  } else {
    const s = type === 'lowpass' ? 1 - cw : 1 + cw;
    [b0, b1, b2] = [s / 2, type === 'lowpass' ? s : -s, s / 2];
    [a0, a1, a2] = [1 + alpha, -2 * cw, 1 - alpha];
  }
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = y;
    x[i] = y;
  }
}

/**
 * A synthetic closed-back 4x12 impulse response: resonant low end, low-mid dip,
 * speaker presence peak, cone-breakup notch, steep top roll-off, plus two very
 * short mic/cabinet reflections that give the comb-like unevenness of a real cab.
 * Normalised to unity gain at 1 kHz.
 */
const cabIRs = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();
function cabIR(ctx: BaseAudioContext, tone: number): AudioBuffer {
  let byTone = cabIRs.get(ctx);
  if (!byTone) cabIRs.set(ctx, (byTone = new Map()));
  const cached = byTone.get(tone);
  if (cached) return cached;

  const sr = ctx.sampleRate;
  const n = Math.round(sr * 0.04);
  const x = new Float32Array(n);
  x[0] = 1;
  x[Math.round(sr * 0.00025)] += -0.3;
  x[Math.round(sr * 0.0009)] += 0.15;
  applyBiquad(x, sr, 'highpass', 75, 1.2);
  applyBiquad(x, sr, 'peaking', 120, 1.2, 2);
  applyBiquad(x, sr, 'peaking', 320, 0.9, -3);
  applyBiquad(x, sr, 'peaking', 2400, 1.4, 4);
  applyBiquad(x, sr, 'peaking', 4300, 3, -6);
  applyBiquad(x, sr, 'lowpass', tone, 0.9);
  applyBiquad(x, sr, 'lowpass', tone * 1.1, 0.6);
  applyBiquad(x, sr, 'lowpass', tone * 1.3, 0.55);
  const fadeFrom = Math.floor(n * 0.6);
  for (let i = fadeFrom; i < n; i++) x[i] *= 0.5 + 0.5 * Math.cos((Math.PI * (i - fadeFrom)) / (n - fadeFrom));

  let re = 0, im = 0;
  const w = (2 * Math.PI * 1000) / sr;
  for (let i = 0; i < n; i++) {
    re += x[i] * Math.cos(w * i);
    im -= x[i] * Math.sin(w * i);
  }
  const norm = 1 / Math.hypot(re, im);
  for (let i = 0; i < n; i++) x[i] *= norm;

  const buf = ctx.createBuffer(1, n, sr);
  buf.copyToChannel(x, 0);
  byTone.set(tone, buf);
  return buf;
}

export interface AmpOpts {
  /** Multiplier on the default gain staging. */
  drive?: number;
  /** Cabinet cutoff in Hz. */
  tone?: number;
  /** Stereo position, -1..1. */
  pan?: number;
  level?: number;
  /** Level of a short delayed copy on the opposite side, for width. */
  width?: number;
}

/**
 * A persistent high-gain amp + 4x12-style cab. Voices plug into `input`;
 * every note played through the same amp intermodulates like a real rig.
 *
 *   in -> HP -> drive1 -> soft clip -> mid boost + tighten -> drive2 -> hard clip
 *      -> scoop / presence -> cab IR -> low cut + mud cut -> pan -> out
 *
 * Gain is deliberately moderate: more saturation flattens chords into mush.
 */
export class GuitarAmp {
  readonly ctx: BaseAudioContext;
  readonly input: GainNode;
  /** Post-cab, pre-pan signal, for effect sends. */
  readonly output: GainNode;

  constructor(ctx: BaseAudioContext, dest: AudioNode, o: AmpOpts = {}) {
    this.ctx = ctx;
    const drive = o.drive ?? 1;
    const tone = o.tone ?? 5000;
    this.input = ctx.createGain();

    const hp = biquad(ctx, 'highpass', 110, 0.7);
    const pre1 = ctx.createGain();
    pre1.gain.value = 4 * drive;
    const sh1 = ctx.createWaveShaper();
    sh1.curve = curveFor(1.2);
    sh1.oversample = '4x';
    const midBoost = biquad(ctx, 'peaking', 800, 0.8, 9);
    const tighten = biquad(ctx, 'highpass', 160, 0.6);
    const pre2 = ctx.createGain();
    pre2.gain.value = 3.5 * drive;
    const sh2 = ctx.createWaveShaper();
    sh2.curve = curveFor(2, true);
    sh2.oversample = '4x';

    const scoop = biquad(ctx, 'peaking', 480, 1.0, -4);
    const presence = biquad(ctx, 'peaking', 1900, 1.2, 2);
    const cab = ctx.createConvolver();
    cab.normalize = false;
    cab.buffer = cabIR(ctx, tone);
    const lowCut = biquad(ctx, 'highpass', 100, 0.7);
    const mudCut = biquad(ctx, 'peaking', 250, 1.0, -3);
    const out = ctx.createGain();
    out.gain.value = o.level ?? 0.3;
    this.output = out;
    const pan = ctx.createStereoPanner();
    pan.pan.value = o.pan ?? 0;

    this.input.connect(hp).connect(pre1).connect(sh1).connect(midBoost).connect(tighten)
      .connect(pre2).connect(sh2).connect(scoop).connect(presence)
      .connect(cab).connect(lowCut).connect(mudCut).connect(out).connect(pan).connect(dest);

    if (o.width) {
      const d = ctx.createDelay(0.1);
      d.delayTime.value = 0.017;
      const g = ctx.createGain();
      g.gain.value = o.width;
      const p = ctx.createStereoPanner();
      p.pan.value = -(o.pan ?? 0.6) || -0.6;
      out.connect(d).connect(g).connect(p).connect(dest);
    }
  }
}

/**
 * Processing delay of the guitar amp and bass drive, in seconds, per sample rate.
 * Oversampled WaveShapers add resampler latency (about 4 ms per 4x stage in
 * Chrome) that differs between browsers, so it's measured rather than assumed,
 * and notes are scheduled that much early to land on the drums.
 */
const latencies = new Map<number, { amp: number; bass: number }>();

const onsetOf = (x: Float32Array): number => {
  let peak = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < x.length; i++) if (Math.abs(x[i]) > peak * 0.05) return i;
  return 0;
};

async function probeDelay(sampleRate: number, build: (ctx: OfflineAudioContext) => AudioNode): Promise<number> {
  const ctx = new OfflineAudioContext(1, Math.round(sampleRate * 0.1), sampleRate);
  const click = ctx.createBuffer(1, 1, sampleRate);
  click.getChannelData(0)[0] = 0.5;
  const src = ctx.createBufferSource();
  src.buffer = click;
  src.connect(build(ctx));
  src.start(0);
  const out = await ctx.startRendering();
  return onsetOf(out.getChannelData(0)) / sampleRate;
}

/** Measure the amp and bass delays for a sample rate (once; failures leave them at 0). */
export async function calibrateLatency(sampleRate: number): Promise<void> {
  if (latencies.has(sampleRate) || typeof OfflineAudioContext === 'undefined') return;
  try {
    const amp = await probeDelay(sampleRate, (ctx) => new GuitarAmp(ctx, ctx.destination).input);
    const bass = await probeDelay(sampleRate, (ctx) => {
      const s = ctx.createWaveShaper();
      s.curve = curveFor(1.5);
      s.oversample = '2x';
      s.connect(ctx.destination);
      return s;
    });
    latencies.set(sampleRate, { amp, bass });
  } catch {
    /* leave uncompensated */
  }
}

/** Measured processing delays for this context (0 until calibrated). */
export function chainLatency(ctx: BaseAudioContext): { amp: number; bass: number } {
  return latencies.get(ctx.sampleRate) ?? { amp: 0, bass: 0 };
}

/** Schedule early by `delay`, but never into the past. */
const early = (ctx: BaseAudioContext, t: number, delay: number): number =>
  Math.max(ctx.currentTime, t - delay);

const pickNoise = new WeakMap<BaseAudioContext, AudioBuffer>();
function pickNoiseFor(ctx: BaseAudioContext): AudioBuffer {
  let buf = pickNoise.get(ctx);
  if (!buf) {
    const n = Math.round(ctx.sampleRate * 0.5);
    buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    pickNoise.set(ctx, buf);
  }
  return buf;
}

/** The pick hitting the string: a few ms of band-passed scrape ahead of the pitch. */
function pickAttack(amp: GuitarAmp, t: number, palmMute: boolean, strength: number): void {
  const ctx = amp.ctx;
  const src = ctx.createBufferSource();
  src.buffer = pickNoiseFor(ctx);
  const bp = biquad(ctx, 'bandpass', palmMute ? 1800 : 3200, palmMute ? 0.9 : 0.7);
  const g = ctx.createGain();
  const decay = palmMute ? 0.005 : 0.008;
  g.gain.setValueAtTime(strength, t);
  g.gain.exponentialRampToValueAtTime(strength * 0.001, t + decay);
  src.connect(bp).connect(g).connect(amp.input);
  src.start(t, Math.random() * 0.4);
  src.stop(t + decay + 0.005);
  src.onended = () => g.disconnect();
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export interface PluckOpts {
  /** Short choke and darker string: the chug. */
  palmMute?: boolean;
  /** Delayed vibrato for sustained notes. */
  vibrato?: boolean;
  /** Start this many semitones flat and bend up into the note. */
  bendFrom?: number;
  /** Bend by this many semitones over the back half of the note. */
  bendTo?: number;
  /** Signal level into the amp (affects saturation more than loudness). */
  level?: number;
  /** Extra detune in cents (used to separate double-tracked takes). */
  detune?: number;
  /** Pick-noise strength multiplier; 0 for none. */
  pick?: number;
}

/**
 * One picked note or chord into an amp. Envelopes sit before the distortion
 * so the amp compresses sustain naturally and palm-mutes stay tight.
 */
export function pluck(amp: GuitarAmp, at: number, midis: number[], dur: number, o: PluckOpts = {}): void {
  const ctx = amp.ctx;
  if (midis.length === 0) return;
  const t = early(ctx, at, chainLatency(ctx).amp);
  const pm = o.palmMute === true;
  const len = pm ? Math.min(dur, 0.12) : Math.max(dur, 0.03);
  const end = t + len + (pm ? 0.03 : 0.07);
  const level = (o.level ?? 0.5) / Math.sqrt(midis.length);
  const det = o.detune ?? 0;

  // String brightness follows pitch, so high notes keep as many harmonics as low ones.
  const f0 = mtof(Math.min(...midis));
  const damp = ctx.createBiquadFilter();
  damp.type = 'lowpass';
  damp.Q.value = 0.7;
  if (pm) {
    damp.frequency.setValueAtTime(clamp(f0 * 20, 900, 2600), t);
    damp.frequency.exponentialRampToValueAtTime(clamp(f0 * 7, 350, 1100), t + 0.06);
  } else {
    damp.frequency.setValueAtTime(clamp(f0 * 60, 3000, 8000), t);
    damp.frequency.exponentialRampToValueAtTime(clamp(f0 * 30, 1800, 5000), t + 0.4);
  }

  const pick = (o.pick ?? 1) * (o.level ?? 0.5) * (pm ? 0.35 : 0.5);
  if (pick > 0) pickAttack(amp, t, pm, pick);
  // A picked string starts slightly sharp and settles.
  const settle = pm ? 5 : 8;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(level, t + 0.003);
  if (pm) {
    env.gain.exponentialRampToValueAtTime(level * 0.004, t + len);
  } else {
    env.gain.exponentialRampToValueAtTime(level * 0.45, t + Math.max(0.005, Math.min(0.3, len)));
    env.gain.linearRampToValueAtTime(level * 0.3, t + len);
  }
  env.gain.exponentialRampToValueAtTime(0.0001, end);
  damp.connect(env).connect(amp.input);

  const sources: OscillatorNode[] = [];
  let vib: GainNode | null = null;
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.8;
    vib = ctx.createGain();
    vib.gain.setValueAtTime(0, t);
    vib.gain.linearRampToValueAtTime(0, t + 0.15);
    vib.gain.linearRampToValueAtTime(35, t + 0.45);
    lfo.connect(vib);
    sources.push(lfo);
  }

  for (const m of midis) {
    const f = mtof(m);
    for (const spread of [-6, 6]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      const base = det + spread;
      if (o.bendFrom) {
        osc.detune.setValueAtTime(base - o.bendFrom * 100, t);
        osc.detune.linearRampToValueAtTime(base, t + Math.min(0.1, len * 0.5));
      } else {
        osc.detune.setValueAtTime(base + settle, t);
        osc.detune.setTargetAtTime(base, t, 0.007);
      }
      if (o.bendTo) {
        osc.detune.setValueAtTime(base, t + len * 0.4);
        osc.detune.linearRampToValueAtTime(base + o.bendTo * 100, t + len * 0.9);
      }
      if (vib) vib.connect(osc.detune);
      osc.connect(damp);
      sources.push(osc);
    }
  }

  for (const s of sources) {
    s.start(t);
    s.stop(end + 0.02);
  }
  const last = sources[sources.length - 1];
  if (last) last.onended = () => env.disconnect();
}

/** Picked electric bass: saw + sine through a mild drive and enveloped low-pass. */
export function playBass(eng: AudioEngine, dest: AudioNode, at: number, midi: number, dur: number, gain = 0.4): void {
  const ctx = eng.ctx;
  if (!ctx) return;
  const t = early(ctx, at, chainLatency(ctx).bass);
  const f = mtof(midi);
  const len = Math.max(dur, 0.05);
  const end = t + len + 0.05;

  const saw = ctx.createOscillator();
  saw.type = 'sawtooth';
  saw.frequency.value = f;
  const sine = ctx.createOscillator();
  sine.type = 'sine';
  sine.frequency.value = f;

  const sawG = ctx.createGain();
  sawG.gain.value = 0.5;
  const sineG = ctx.createGain();
  sineG.gain.value = 0.55;

  const pre = ctx.createGain();
  pre.gain.value = 2.5;
  const shaper = ctx.createWaveShaper();
  shaper.curve = curveFor(1.5);
  shaper.oversample = '2x';

  const lp = biquad(ctx, 'lowpass', 1400, 1.5);
  lp.frequency.setValueAtTime(1400, t);
  lp.frequency.exponentialRampToValueAtTime(600, t + 0.12);
  const rumble = biquad(ctx, 'highpass', 40, 0.7);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  amp.gain.exponentialRampToValueAtTime(gain * 0.6, t + Math.min(0.15, len));
  amp.gain.linearRampToValueAtTime(gain * 0.5, t + len);
  amp.gain.exponentialRampToValueAtTime(0.0001, end);

  saw.connect(sawG).connect(pre);
  sine.connect(sineG).connect(pre);
  pre.connect(shaper).connect(lp).connect(rumble).connect(amp).connect(dest);

  saw.start(t);
  sine.start(t);
  saw.stop(end + 0.02);
  sine.stop(end + 0.02);
  sine.onended = () => amp.disconnect();
}

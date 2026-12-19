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
 *      -> low-mid thump / scoop / presence -> two cab low-passes -> fizz shelf -> pan -> out
 */
export class GuitarAmp {
  readonly ctx: BaseAudioContext;
  readonly input: GainNode;

  constructor(ctx: BaseAudioContext, dest: AudioNode, o: AmpOpts = {}) {
    this.ctx = ctx;
    const drive = o.drive ?? 1;
    const tone = o.tone ?? 5000;
    this.input = ctx.createGain();

    const hp = biquad(ctx, 'highpass', 80, 0.7);
    const pre1 = ctx.createGain();
    pre1.gain.value = 7 * drive;
    const sh1 = ctx.createWaveShaper();
    sh1.curve = curveFor(1.2);
    sh1.oversample = '4x';
    const midBoost = biquad(ctx, 'peaking', 800, 0.8, 9);
    const tighten = biquad(ctx, 'highpass', 160, 0.6);
    const pre2 = ctx.createGain();
    pre2.gain.value = 6 * drive;
    const sh2 = ctx.createWaveShaper();
    sh2.curve = curveFor(2, true);
    sh2.oversample = '4x';

    const thump = biquad(ctx, 'peaking', 110, 1.1, 7);
    const scoop = biquad(ctx, 'peaking', 480, 1.0, -5);
    const presence = biquad(ctx, 'peaking', 1900, 1.2, 3);
    const cab1 = biquad(ctx, 'lowpass', tone, 1.0);
    const cab2 = biquad(ctx, 'lowpass', tone * 1.2, 0.6);
    const fizz = biquad(ctx, 'highshelf', 3500, 0.7, -9);
    const out = ctx.createGain();
    out.gain.value = o.level ?? 0.3;
    const pan = ctx.createStereoPanner();
    pan.pan.value = o.pan ?? 0;

    this.input.connect(hp).connect(pre1).connect(sh1).connect(midBoost).connect(tighten)
      .connect(pre2).connect(sh2).connect(thump).connect(scoop).connect(presence)
      .connect(cab1).connect(cab2).connect(fizz).connect(out).connect(pan).connect(dest);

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
}

/**
 * One picked note or chord into an amp. Envelopes sit before the distortion
 * so the amp compresses sustain naturally and palm-mutes stay tight.
 */
export function pluck(amp: GuitarAmp, t: number, midis: number[], dur: number, o: PluckOpts = {}): void {
  const ctx = amp.ctx;
  if (midis.length === 0) return;
  const pm = o.palmMute === true;
  const len = pm ? Math.min(dur, 0.12) : Math.max(dur, 0.03);
  const end = t + len + (pm ? 0.03 : 0.07);
  const level = (o.level ?? 0.5) / Math.sqrt(midis.length);
  const det = o.detune ?? 0;

  const damp = ctx.createBiquadFilter();
  damp.type = 'lowpass';
  damp.Q.value = 0.7;
  if (pm) {
    damp.frequency.setValueAtTime(1500, t);
    damp.frequency.exponentialRampToValueAtTime(500, t + 0.06);
  } else {
    damp.frequency.setValueAtTime(4500, t);
    damp.frequency.exponentialRampToValueAtTime(2200, t + 0.4);
  }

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
        osc.detune.setValueAtTime(base, t);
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
export function playBass(eng: AudioEngine, dest: AudioNode, t: number, midi: number, dur: number, gain = 0.4): void {
  const ctx = eng.ctx;
  if (!ctx) return;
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
  sawG.gain.value = 0.45;
  const sineG = ctx.createGain();
  sineG.gain.value = 0.9;

  const pre = ctx.createGain();
  pre.gain.value = 2.5;
  const shaper = ctx.createWaveShaper();
  shaper.curve = curveFor(1.5);
  shaper.oversample = '2x';

  const lp = biquad(ctx, 'lowpass', 1400, 1.5);
  lp.frequency.setValueAtTime(1400, t);
  lp.frequency.exponentialRampToValueAtTime(380, t + 0.12);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  amp.gain.exponentialRampToValueAtTime(gain * 0.6, t + Math.min(0.15, len));
  amp.gain.linearRampToValueAtTime(gain * 0.5, t + len);
  amp.gain.exponentialRampToValueAtTime(0.0001, end);

  saw.connect(sawG).connect(pre);
  sine.connect(sineG).connect(pre);
  pre.connect(shaper).connect(lp).connect(amp).connect(dest);

  saw.start(t);
  sine.start(t);
  saw.stop(end + 0.02);
  sine.stop(end + 0.02);
  sine.onended = () => amp.disconnect();
}

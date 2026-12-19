import { mtof, type AudioEngine } from './AudioEngine';

export interface GuitarOpts {
  /** Short decay, darker cab: the chugging rhythm tone. */
  palmMute?: boolean;
  /** Delayed vibrato for sustained lead notes. */
  vibrato?: boolean;
  /** Peak output level (post-distortion). */
  gain?: number;
  /** Pre-shaper gain; higher = more saturation. */
  drive?: number;
  /** Bend in semitones, ramped over the back 70% of the note. */
  bend?: number;
  /** Cabinet low-pass cutoff in Hz. */
  tone?: number;
}

const makeCurve = (k: number) => {
  const n = 2048;
  const c = new Float32Array(n);
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    // Slight asymmetry adds even harmonics, like a tube stage.
    c[i] = Math.tanh(k * (x + 0.08 * x * x)) / norm;
  }
  return c;
};
const curves = new Map<number, ReturnType<typeof makeCurve>>();
const curveFor = (k: number) => {
  let c = curves.get(k);
  if (!c) {
    c = makeCurve(k);
    curves.set(k, c);
  }
  return c;
};

function peaking(ctx: AudioContext, f: number, gainDb: number, q: number): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = 'peaking';
  b.frequency.value = f;
  b.gain.value = gainDb;
  b.Q.value = q;
  return b;
}

function filter(ctx: AudioContext, type: BiquadFilterType, f: number, q: number): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  return b;
}

const VOICE: ReadonlyArray<readonly [OscillatorType, number, number]> = [
  ['sawtooth', -7, 0.5],
  ['sawtooth', 7, 0.5],
  ['square', 0, 0.28],
];

/**
 * Distorted electric guitar. Pass one MIDI note for a lead, or several
 * (e.g. root/fifth/octave) for a power chord through one shared amp so the
 * notes intermodulate like a real distorted chord.
 */
export function playGuitar(
  eng: AudioEngine,
  dest: AudioNode,
  t: number,
  midis: number[],
  dur: number,
  o: GuitarOpts = {},
): void {
  const ctx = eng.ctx;
  if (!ctx || midis.length === 0) return;
  const pm = o.palmMute === true;
  const peak = o.gain ?? 0.3;
  const drive = o.drive ?? (pm ? 7 : 10);
  const noteLen = pm ? Math.min(dur, 0.14) : Math.max(dur, 0.02);
  const release = pm ? 0.05 : 0.18;
  const end = t + noteLen + release;

  const mix = ctx.createGain();
  mix.gain.value = 0.45 / Math.sqrt(midis.length);

  let vib: GainNode | null = null;
  const sources: OscillatorNode[] = [];
  if (o.vibrato) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.6;
    vib = ctx.createGain();
    vib.gain.setValueAtTime(0, t);
    vib.gain.linearRampToValueAtTime(0, t + 0.12);
    vib.gain.linearRampToValueAtTime(28, t + 0.4);
    lfo.connect(vib);
    sources.push(lfo);
  }

  for (const m of midis) {
    const f = mtof(m);
    for (const [type, det, g] of VOICE) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(f, t);
      osc.detune.setValueAtTime(det, t);
      if (o.bend) {
        osc.detune.setValueAtTime(det, t + noteLen * 0.3);
        osc.detune.linearRampToValueAtTime(det + o.bend * 100, t + noteLen);
      }
      if (vib) vib.connect(osc.detune);
      const og = ctx.createGain();
      og.gain.value = g;
      osc.connect(og).connect(mix);
      sources.push(osc);
    }
  }

  // Pre-EQ: tighten lows, push mids into the drive.
  const hp = filter(ctx, 'highpass', pm ? 80 : 110, 0.7);
  const mid = peaking(ctx, 850, 5, 0.8);

  // Pick attack hits the drive harder, then settles.
  const pre = ctx.createGain();
  pre.gain.setValueAtTime(drive * 1.6, t);
  pre.gain.exponentialRampToValueAtTime(drive, t + 0.06);

  const shaper = ctx.createWaveShaper();
  shaper.curve = curveFor(2.5);
  shaper.oversample = '4x';

  // Cabinet: steep roll-off around 4-5 kHz, scooped low-mids, presence bump.
  const cab1 = filter(ctx, 'lowpass', o.tone ?? (pm ? 1700 : 4600), 0.9);
  const cab2 = filter(ctx, 'lowpass', pm ? 3000 : 6500, 0.5);
  const thump = peaking(ctx, 120, pm ? 6 : 3, 1);
  const scoop = peaking(ctx, 420, -4, 1);
  const presence = peaking(ctx, 2300, pm ? 0 : 3, 1.4);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(peak, t + 0.004);
  if (pm) {
    amp.gain.exponentialRampToValueAtTime(peak * 0.06, t + noteLen);
  } else {
    amp.gain.exponentialRampToValueAtTime(peak * 0.55, t + Math.max(0.006, Math.min(0.25, noteLen)));
    amp.gain.linearRampToValueAtTime(peak * 0.42, t + noteLen);
  }
  amp.gain.exponentialRampToValueAtTime(0.0001, end);

  mix.connect(hp).connect(mid).connect(pre).connect(shaper)
    .connect(cab1).connect(cab2).connect(thump).connect(scoop).connect(presence)
    .connect(amp).connect(dest);

  for (const s of sources) {
    s.start(t);
    s.stop(end + 0.02);
  }
  const lastSrc = sources[sources.length - 1];
  if (lastSrc) lastSrc.onended = () => amp.disconnect();
}

/** Picked electric bass: saw + sine through a mild drive and enveloped low-pass. */
export function playBass(eng: AudioEngine, dest: AudioNode, t: number, midi: number, dur: number, gain = 0.4): void {
  const ctx = eng.ctx;
  if (!ctx) return;
  const f = mtof(midi);
  const len = Math.max(dur, 0.05);
  const end = t + len + 0.08;

  const saw = ctx.createOscillator();
  saw.type = 'sawtooth';
  saw.frequency.value = f;
  const sine = ctx.createOscillator();
  sine.type = 'sine';
  sine.frequency.value = f;

  const sawG = ctx.createGain();
  sawG.gain.value = 0.5;
  const sineG = ctx.createGain();
  sineG.gain.value = 0.8;

  const pre = ctx.createGain();
  pre.gain.value = 2;
  const shaper = ctx.createWaveShaper();
  shaper.curve = curveFor(1.5);
  shaper.oversample = '2x';

  const lp = filter(ctx, 'lowpass', 1800, 2);
  lp.frequency.setValueAtTime(1800, t);
  lp.frequency.exponentialRampToValueAtTime(450, t + 0.15);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, t);
  amp.gain.exponentialRampToValueAtTime(gain, t + 0.005);
  amp.gain.exponentialRampToValueAtTime(gain * 0.6, t + Math.min(0.2, len));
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

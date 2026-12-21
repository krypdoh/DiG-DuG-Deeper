import type { AudioEngine } from './AudioEngine';
import { GuitarAmp, pluck } from './Guitar';
import { kick } from './Drums';
import type { SfxName } from './index';

interface SfxRig {
  ctx: BaseAudioContext;
  lead: GuitarAmp;
  chordL: GuitarAmp;
  chordR: GuitarAmp;
}

export class Sfx {
  private eng: AudioEngine;
  private inflateStep = 0;
  private lastInflate = -10;
  private lastDig = -10;
  private guitars: SfxRig | null = null;

  constructor(eng: AudioEngine) {
    this.eng = eng;
  }

  /** Amps for guitar-based effects, built once per context on the SFX bus. */
  private rig(out: AudioNode): SfxRig | null {
    const ctx = this.eng.ctx;
    if (!ctx) return null;
    if (!this.guitars || this.guitars.ctx !== ctx) {
      this.guitars = {
        ctx,
        lead: new GuitarAmp(ctx, out, { level: 0.32, drive: 1.3, tone: 4800, width: 0.3 }),
        chordL: new GuitarAmp(ctx, out, { pan: -0.8, level: 0.26 }),
        chordR: new GuitarAmp(ctx, out, { pan: 0.8, level: 0.26 }),
      };
    }
    return this.guitars;
  }

  private chord(out: AudioNode, t: number, root: number, dur: number): void {
    const g = this.rig(out);
    if (!g) return;
    const notes = [root, root + 7, root + 12];
    pluck(g.chordL, t, notes, dur, { level: 0.55, detune: -4 });
    pluck(g.chordR, t + 0.009, notes, dur, { level: 0.55, detune: 5 });
  }

  private lick(out: AudioNode, t: number, notes: number[], step: number, last: number, bendTo = 0): void {
    const g = this.rig(out);
    if (!g) return;
    notes.forEach((m, i) => {
      const final = i === notes.length - 1;
      pluck(g.lead, t + i * step, [m], final ? last : step * 0.98, {
        level: 0.6,
        vibrato: final && last > 0.3,
        bendTo: final ? bendTo : 0,
      });
    });
  }

  play(name: SfxName): void {
    const ctx = this.eng.ctx;
    const out = this.eng.sfxBus;
    if (!ctx || !out) return;
    const t = ctx.currentTime + 0.005;
    switch (name) {
      case 'pump': return this.pump(out, t);
      case 'inflate': return this.inflate(out, t);
      case 'pop': return this.pop(out, t);
      case 'rockWobble': return this.rockWobble(out, t);
      case 'rockFall': return this.rockFall(out, t);
      case 'rockCrush': return this.rockCrush(out, t);
      case 'fire': return this.fire(out, t);
      case 'death': return this.death(out, t);
      case 'bonus': return this.bonus(out, t);
      case 'powerup': return this.powerup(out, t);
      case 'extraLife': return this.extraLife(out, t);
      case 'dig': return this.dig(out, t);
      case 'gem': return this.gem(out, t);
      case 'firework': return this.firework(out, t);
    }
  }

  // --- building blocks ------------------------------------------------------

  private tone(
    dest: AudioNode, type: OscillatorType, f0: number, f1: number,
    t: number, dur: number, gain: number, attack = 0.003,
  ): void {
    const ctx = this.eng.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(
    dest: AudioNode, type: BiquadFilterType, f0: number, f1: number,
    t: number, dur: number, gain: number, q = 1, attack = 0.003,
  ): void {
    const ctx = this.eng.ctx;
    const src = this.eng.noiseSource(t, dur + 0.02);
    if (!ctx || !src) return;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(dest);
  }

  // --- effects --------------------------------------------------------------

  private pump(out: AudioNode, t: number): void {
    // Bright air blast + snappy click, a rising zap with a fifth riding on top, and a little kick.
    this.noise(out, 'bandpass', 700, 4800, t, 0.12, 5.5, 2.2);
    this.noise(out, 'highpass', 3000, 6000, t, 0.03, 2.0, 0.7);
    this.tone(out, 'square', 330, 1320, t, 0.1, 0.3);
    this.tone(out, 'sawtooth', 495, 1980, t + 0.012, 0.09, 0.22);
    this.tone(out, 'sine', 160, 70, t, 0.07, 0.5);
  }

  private inflate(out: AudioNode, t: number): void {
    // Each successive pump within a second climbs higher.
    this.inflateStep = t - this.lastInflate < 1.0 ? Math.min(this.inflateStep + 1, 10) : 0;
    this.lastInflate = t;
    const f = 240 * Math.pow(2, (this.inflateStep * 3) / 12);
    this.tone(out, 'square', f, f * 1.6, t, 0.11, 0.13);
    this.tone(out, 'triangle', f * 2, f * 3.2, t, 0.1, 0.1);
  }

  private pop(out: AudioNode, t: number): void {
    this.inflateStep = 0;
    this.noise(out, 'lowpass', 7000, 300, t, 0.3, 0.8, 0.8, 0.001);
    this.tone(out, 'sine', 320, 40, t, 0.22, 0.7, 0.001);
    this.tone(out, 'square', 1200, 600, t, 0.04, 0.12, 0.001);
  }

  private rockWobble(out: AudioNode, t: number): void {
    const ctx = this.eng.ctx;
    if (!ctx) return;
    const dur = 0.5;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 70;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 14;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.25;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25, t);
    g.gain.linearRampToValueAtTime(0, t + dur);
    lfo.connect(lfoDepth).connect(g.gain);
    osc.connect(g).connect(out);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur);
    lfo.stop(t + dur);
    this.noise(out, 'lowpass', 350, 250, t, dur, 0.15, 1, 0.05);
  }

  private rockFall(out: AudioNode, t: number): void {
    this.tone(out, 'square', 700, 90, t, 0.7, 0.1, 0.01);
    this.tone(out, 'triangle', 350, 45, t, 0.7, 0.2, 0.01);
  }

  private rockCrush(out: AudioNode, t: number): void {
    this.noise(out, 'lowpass', 1400, 150, t, 0.5, 0.9, 0.7, 0.002);
    kick(this.eng, out, t, 1.0);
    this.tone(out, 'sawtooth', 90, 30, t, 0.35, 0.25, 0.002);
  }

  private fire(out: AudioNode, t: number): void {
    const ctx = this.eng.ctx;
    const dur = 0.8;
    const src = this.eng.noiseSource(t, dur + 0.02);
    if (!ctx || !src) return;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    lp.Q.value = 3;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 9;
    const depth = ctx.createGain();
    depth.gain.value = 450;
    lfo.connect(depth).connect(lp.frequency);
    const shaper = ctx.createWaveShaper();
    const c = new Float32Array(1024);
    for (let i = 0; i < c.length; i++) c[i] = Math.tanh(4 * ((i / (c.length - 1)) * 2 - 1));
    shaper.curve = c;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.06);
    g.gain.setValueAtTime(0.35, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(lp).connect(shaper).connect(g).connect(out);
    lfo.start(t);
    lfo.stop(t + dur);
  }

  private death(out: AudioNode, t: number): void {
    // Chromatic slide down the E minor shape, last note droops a whole step.
    this.lick(out, t, [64, 63, 62, 61, 59], 0.15, 1.0, -2);
    this.chord(out, t + 0.6, 40, 1.1);
  }

  private bonus(out: AudioNode, t: number): void {
    // Quick high pentatonic flurry.
    this.lick(out, t, [71, 74, 76, 79, 83], 0.055, 0.3);
  }

  private powerup(out: AudioNode, t: number): void {
    const ctx = this.eng.ctx;
    const g = this.rig(out);
    const slide = 0.35;
    const src = this.eng.noiseSource(t, slide + 0.02);
    if (ctx && g && src) {
      // Pick scraped down the wound strings, straight into the amps.
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 6;
      bp.frequency.setValueAtTime(2600, t);
      bp.frequency.exponentialRampToValueAtTime(220, t + slide);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
      env.gain.exponentialRampToValueAtTime(0.05, t + slide);
      src.connect(bp).connect(env);
      env.connect(g.chordL.input);
      env.connect(g.chordR.input);
    }
    const hit = t + slide - 0.02;
    this.chord(out, hit, 40, 1.2);
    this.lick(out, hit + 0.05, [76], 0, 1.0);
    kick(this.eng, out, hit, 0.8);
  }

  private extraLife(out: AudioNode, t: number): void {
    // Ascending E minor pentatonic run into a held, vibrato'd high note over a chord.
    this.lick(out, t, [64, 67, 69, 71, 74, 76, 79], 0.06, 0.7);
    this.chord(out, t + 0.36, 40, 0.8);
  }

  private dig(out: AudioNode, t: number): void {
    if (t - this.lastDig < 0.09) return;
    this.lastDig = t;
    const f = 2500 + Math.random() * 2000;
    this.noise(out, 'bandpass', f, f, t, 0.02, 0.06, 3, 0.001);
  }

  private firework(out: AudioNode, t: number): void {
    // Muffled boom, then a spray of crackles as the sparks spread.
    this.noise(out, 'lowpass', 900, 120, t, 0.45, 0.6, 0.7, 0.002);
    this.tone(out, 'sine', 110, 38, t, 0.3, 0.35, 0.002);
    for (let i = 0; i < 7; i++) {
      const at = t + 0.12 + Math.random() * 0.45;
      const f = 3500 + Math.random() * 3500;
      this.noise(out, 'bandpass', f, f, at, 0.025, 0.25, 4, 0.001);
    }
  }

  private gem(out: AudioNode, t: number): void {
    this.tone(out, 'sine', 980, 1760, t, 0.11, 0.2);
    this.tone(out, 'triangle', 1470, 2200, t + 0.035, 0.09, 0.1);
    this.noise(out, 'highpass', 4200, 7400, t, 0.035, 0.7, 0.7, 0.001);
  }
}

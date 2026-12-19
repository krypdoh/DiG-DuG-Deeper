import type { AudioEngine } from './AudioEngine';

export function kick(eng: AudioEngine, dest: AudioNode, t: number, gain = 0.9): void {
  const ctx = eng.ctx;
  if (!ctx) return;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(160, t);
  osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
  osc.connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + 0.4);

  // Beater click.
  const click = eng.noiseSource(t, 0.01);
  if (click) {
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(gain * 0.25, t);
    cg.gain.exponentialRampToValueAtTime(0.001, t + 0.01);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3000;
    click.connect(lp).connect(cg).connect(dest);
  }
}

export function snare(eng: AudioEngine, dest: AudioNode, t: number, gain = 0.5): void {
  const ctx = eng.ctx;
  if (!ctx) return;
  const n = eng.noiseSource(t, 0.2);
  if (n) {
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
    n.connect(hp).connect(g).connect(dest);
  }
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(210, t);
  osc.frequency.exponentialRampToValueAtTime(160, t + 0.08);
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(gain * 0.8, t);
  tg.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
  osc.connect(tg).connect(dest);
  osc.start(t);
  osc.stop(t + 0.1);
}

export function hat(eng: AudioEngine, dest: AudioNode, t: number, open = false, gain = 0.16): void {
  const ctx = eng.ctx;
  if (!ctx) return;
  const len = open ? 0.25 : 0.04;
  const n = eng.noiseSource(t, len + 0.01);
  if (!n) return;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 7000;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  n.connect(hp).connect(g).connect(dest);
}

export function crash(eng: AudioEngine, dest: AudioNode, t: number, gain = 0.22): void {
  const ctx = eng.ctx;
  if (!ctx) return;
  const n = eng.noiseSource(t, 1.3);
  if (!n) return;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 4500;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
  n.connect(hp).connect(g).connect(dest);
}

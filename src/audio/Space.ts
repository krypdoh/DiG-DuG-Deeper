import { applyBiquad } from './Guitar';

/** Stereo room IR: decorrelated noise with an exponential tail, dark and thin at the bottom. */
const roomIRs = new WeakMap<BaseAudioContext, AudioBuffer>();
function roomIR(ctx: BaseAudioContext): AudioBuffer {
  const cached = roomIRs.get(ctx);
  if (cached) return cached;
  const sr = ctx.sampleRate;
  const rt60 = 1.2;
  const n = Math.round(sr * rt60);
  const pre = Math.round(sr * 0.012);
  const buf = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) {
    const x = new Float32Array(n);
    for (let i = pre; i < n; i++) {
      x[i] = (Math.random() * 2 - 1) * Math.exp((-6.9 * (i - pre)) / (n - pre));
    }
    applyBiquad(x, sr, 'highpass', 250, 0.7);
    applyBiquad(x, sr, 'lowpass', 5000, 0.7);
    applyBiquad(x, sr, 'lowpass', 7000, 0.5);
    buf.copyToChannel(x, c);
  }
  roomIRs.set(ctx, buf);
  return buf;
}

/**
 * Lead-only ambience: a room reverb plus a filtered eighth-note ping-pong delay.
 * Rhythm guitars stay dry so the chugs remain tight.
 */
export class LeadSpace {
  readonly input: GainNode;
  private readonly nodes: AudioNode[];

  constructor(ctx: BaseAudioContext, dest: AudioNode, bpm: number, reverb = 0.22, echo = 0.16) {
    this.input = ctx.createGain();

    const verb = ctx.createConvolver();
    verb.buffer = roomIR(ctx);
    const verbG = ctx.createGain();
    verbG.gain.value = reverb;
    this.input.connect(verb).connect(verbG).connect(dest);

    const eighth = 30 / bpm;
    const tone = ctx.createBiquadFilter();
    tone.type = 'bandpass';
    tone.frequency.value = 1400;
    tone.Q.value = 0.5;
    const dL = ctx.createDelay(1);
    const dR = ctx.createDelay(1);
    dL.delayTime.value = eighth;
    dR.delayTime.value = eighth;
    const fbLR = ctx.createGain();
    const fbRL = ctx.createGain();
    fbLR.gain.value = 0.35;
    fbRL.gain.value = 0.35;
    const panL = ctx.createStereoPanner();
    const panR = ctx.createStereoPanner();
    panL.pan.value = -0.6;
    panR.pan.value = 0.6;
    const echoG = ctx.createGain();
    echoG.gain.value = echo;

    this.input.connect(tone).connect(dL);
    dL.connect(fbLR).connect(dR);
    dR.connect(fbRL).connect(dL);
    dL.connect(panL).connect(echoG);
    dR.connect(panR).connect(echoG);
    echoG.connect(dest);

    this.nodes = [this.input, verb, verbG, tone, dL, dR, fbLR, fbRL, panL, panR, echoG];
  }

  /** Break the feedback loop so the graph can be collected. */
  dispose(): void {
    for (const n of this.nodes) n.disconnect();
  }
}

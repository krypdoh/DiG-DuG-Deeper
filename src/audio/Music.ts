import type { AudioEngine } from './AudioEngine';
import { GuitarAmp, playBass, pluck } from './Guitar';
import { crash, hat, kick, snare } from './Drums';
import { LeadSpace } from './Space';
import type { MusicTrack } from './index';

interface Note {
  midi: number;
  len: number;
  /** Rhythm: let the power chord ring instead of palm-muting. */
  open: boolean;
  /** Lead: bend up a whole step into the note. */
  bend: boolean;
}
type Part = (Note | null)[];

interface TrackDef {
  bpm: number;
  /** Sequencer steps per beat (2 = eighths, 4 = sixteenths). */
  spb: number;
  loop: boolean;
  /** Only advances while the hero is walking. */
  gated: boolean;
  lead: Part;
  rhythm: Part;
  bass: Part;
  /** Per step: any of k(ick) s(nare) h(at) o(pen hat) c(rash). */
  drums: string[];
  /** Fraction of the notated length a lead note sounds (1 = legato). */
  leadGate: number;
}

// ---------------------------------------------------------------------------
// Notation: whitespace-separated tokens, one per step.
//   E4 / F#4 / Bb2  note    .  rest    -  tie (extend previous note)    |  ignored
//   suffix *  open (ringing) power chord in rhythm parts
//   suffix ^  lead note bent up a whole step into pitch
// ---------------------------------------------------------------------------

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteToMidi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) return 64;
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (Number(m[3]) + 1) * 12 + (PC[m[1] ?? 'C'] ?? 0) + acc;
}

function parsePart(src: string): Part {
  const out: Part = [];
  let last: Note | null = null;
  for (const tok of src.split(/\s+/)) {
    if (!tok || tok === '|') continue;
    if (tok === '.') {
      out.push(null);
      last = null;
    } else if (tok === '-') {
      if (last) last.len++;
      out.push(null);
    } else {
      const m = /^([^*^]+)([*^]*)$/.exec(tok);
      const flags = m?.[2] ?? '';
      last = { midi: noteToMidi(m?.[1] ?? tok), len: 1, open: flags.includes('*'), bend: flags.includes('^') };
      out.push(last);
    }
  }
  return out;
}

function parseDrums(src: string): string[] {
  return src.split(/\s+/).filter((s) => s && s !== '|').map((s) => (s === '.' ? '' : s));
}

const n = (midi: number, len = 1, open = false): Note => ({ midi, len, open, bend: false });

/** Bass doubles the rhythm guitar an octave down. */
const bassFrom = (rhythm: Part): Part => rhythm.map((r) => (r ? n(r.midi - 12, r.len) : null));

/** Power-chord root in drop-D range (D2..C#3). */
const rootMidi = (pc: string): number => 38 + ((noteToMidi(pc + '4') - 62 + 120) % 12);

/** E minor pentatonic, for shred runs. */
const PENT = [2, 4, 7, 9, 11];
function pent(m: number, steps: number): number {
  let oct = Math.floor(m / 12);
  let idx = 0;
  for (let i = 0; i < PENT.length; i++) if ((PENT[i] ?? 0) <= m % 12) idx = i;
  if ((PENT[0] ?? 0) > m % 12) { oct--; idx = PENT.length - 1; }
  const k = idx + steps;
  oct += Math.floor(k / PENT.length);
  return oct * 12 + (PENT[((k % PENT.length) + PENT.length) % PENT.length] ?? 0);
}

// ---------------------------------------------------------------------------
// MAIN — an original arcade-style walking hook in E (minor pentatonic with a
// mixolydian lift), played as a legato overdriven lead over driving drop-D
// chugs locked to the kick, with a rock backbeat.
// ---------------------------------------------------------------------------

const MAIN_LEAD = `
  E4 - G4 A4 B4 - A4 G4 | A4 - B4 - G4 - E4 - | D5 - B4 D5 E5 - D5 B4 | A4 - - - B4^ - - - |
  E4 - G4 A4 B4 - A4 G4 | A4 - B4 - D5 - E5 - | G5 - E5 D5 B4 - A4 G4 | A4 - B4 - - - - . |
  E5 - - D5 E5 - G5 - | F#5 - E5 - D5 - B4 - | C5 - D5 E5 - D5 C5 B4 | A4 - - - D5^ - - - |
  E5 - G5 - E5 D5 B4 - | D5 - - B4 A4 - G4 A4 | B4 - - - G4 - A4 - | B4 - - - - . A4 B4 |`;
const MAIN_ROOTS = ['E', 'E', 'G', 'A', 'E', 'E', 'C', 'D', 'A', 'G', 'C', 'D', 'E', 'D', 'C', 'B'];

function buildMain(): TrackDef {
  const rhythm: Part = [];
  const drums: string[] = [];
  MAIN_ROOTS.forEach((r, bar) => {
    const R = rootMidi(r);
    const phraseEnd = bar % 4 === 3;
    if (phraseEnd) {
      rhythm.push(n(R, 1, true), n(R), n(R), n(R), n(R, 4, true), null, null, null);
      drums.push(...parseDrums('kh kh sh kh kh . s s'));
    } else {
      rhythm.push(n(R, 1, true), n(R), n(R), n(R), n(R), n(R), n(R), n(R));
      drums.push(...parseDrums('kh kh sh kh kh kh sh h'));
    }
    if (bar % 4 === 0) drums[bar * 8] += 'c';
  });
  return {
    bpm: 160, spb: 2, loop: true, gated: true,
    lead: parsePart(MAIN_LEAD), rhythm, bass: bassFrom(rhythm), drums,
    leadGate: 0.98,
  };
}

// ---------------------------------------------------------------------------
// OVERDRIVE — full shred: the hook as 16th-note pentatonic runs, machine-gun
// 16th chugs, double-kick throughout.
// ---------------------------------------------------------------------------

function buildOverdrive(main: TrackDef): TrackDef {
  const sounding: number[] = [];
  let cur = 64;
  for (const note of main.lead) {
    if (note) cur = note.midi;
    sounding.push(cur);
  }
  const lead: Part = [];
  for (let i = 0; i < sounding.length; i += 2) {
    const c = sounding[i] ?? 64;
    const dir = (i / 2) % 2 === 0 ? 1 : -1;
    lead.push(n(c), n(pent(c, dir)), n(pent(c, 2 * dir)), n(pent(c, dir)));
  }
  const rhythm: Part = [];
  const drums: string[] = [];
  MAIN_ROOTS.forEach((r, bar) => {
    const R = rootMidi(r);
    for (let i = 0; i < 16; i++) {
      rhythm.push(i === 0 ? n(R, 2, true) : i === 1 ? null : n(R));
      let d = 'k';
      if (i === 4 || i === 12) d += 's';
      if (i % 2 === 0) d += 'h';
      if (i === 0 && bar % 2 === 0) d += 'c';
      drums.push(d);
    }
  });
  const bass: Part = [];
  for (let i = 0; i < rhythm.length; i += 2) {
    const r = rhythm[i] ?? null;
    bass.push(r ? n(r.midi - 12, 2) : null, null);
  }
  return {
    bpm: 170, spb: 4, loop: true, gated: false,
    lead, rhythm, bass, drums,
    leadGate: 0.95,
  };
}

// ---------------------------------------------------------------------------
// TITLE — a heavy E riff (with a flat-five crunch), then the hook on top.
// ---------------------------------------------------------------------------

const TITLE_RIFF = `
  E2 E2 G2* - E2 E2 A2* - | E2 E2 Bb2* A2* - G2* - - |
  E2 E2 G2* - E2 E2 A2* - | E2 E2 D3* - C3* - B2* - |`;
const TITLE_LEAD = `
  . . . . . . . . | . . . . . . . . | . . . . . . . . | . . . . . . . . |
  E4 - G4 A4 B4 - A4 G4 | Bb4 - A4 - G4 - E4 - | E4 - G4 A4 B4 - D5 - | E5^ - - - D5 - B4 - |`;

function buildTitle(): TrackDef {
  const riff = parsePart(TITLE_RIFF);
  const rhythm = [...riff, ...riff.map((x) => (x ? { ...x } : null))];
  const drums: string[] = [];
  for (let bar = 0; bar < 8; bar++) {
    drums.push(...parseDrums(bar % 4 === 3 ? 'kh kh sh kh k s s s' : 'kh kh sh h kh kh sh h'));
    if (bar % 4 === 0) drums[bar * 8] += 'c';
  }
  return {
    bpm: 150, spb: 2, loop: true, gated: false,
    lead: parsePart(TITLE_LEAD), rhythm, bass: bassFrom(rhythm), drums,
    leadGate: 0.98,
  };
}

// ---------------------------------------------------------------------------
// Stingers
// ---------------------------------------------------------------------------

function stinger(bpm: number, lead: string, rhythm: string, drums: string): TrackDef {
  const r = parsePart(rhythm);
  return {
    bpm, spb: 2, loop: false, gated: false,
    lead: parsePart(lead), rhythm: r, bass: bassFrom(r), drums: parseDrums(drums),
    leadGate: 0.98,
  };
}

const MAIN = buildMain();

const TRACKS: Record<MusicTrack, TrackDef> = {
  title: buildTitle(),
  main: MAIN,
  overdrive: buildOverdrive(MAIN),
  roundStart: stinger(160,
    'E4 G4 A4 B4 - D5 E5^ - | - - - - - - - .',
    'E2 E2 E2 E2 G2* - A2* - | E2* - - - - - - .',
    'kc k k k ks . ks . | kc . . . . . . .'),
  roundClear: stinger(160,
    'G4 A4 B4 D5 - E5 G5 - | E5^ - - - - - - .',
    'G2* - A2* - B2* - D3* - | E2* - - - - - - .',
    'kc . kc . kc . kcs . | kc . . . . . . .'),
  gameOver: stinger(90,
    'B4 - A4 G4 - E4 - . | G4 - F#4 E4 - D4 - . | E4 - - - - - - - | - - - - - - . .',
    'C3* - - - - - - . | D3* - - - - - - . | E2* - - - - - - - | - - - - - - . .',
    'kc . . . s . . . | k . . . s . k k | kc . . . . . . . | . . . . . . . .'),
};

const trackLength = (t: TrackDef): number =>
  Math.max(t.lead.length, t.rhythm.length, t.bass.length, t.drums.length);

/** Per-play signal chain: double-tracked rhythm hard L/R, centered lead with width and ambience. */
interface Rig {
  bus: GainNode;
  /** Bass goes through here so it can duck under each kick. */
  bassBus: GainNode;
  rhythmL: GuitarAmp;
  rhythmR: GuitarAmp;
  lead: GuitarAmp;
  space: LeadSpace;
}

function makeRig(ctx: BaseAudioContext, out: AudioNode, bpm: number): Rig {
  const bus = ctx.createGain();
  bus.connect(out);
  const bassBus = ctx.createGain();
  bassBus.connect(bus);
  const lead = new GuitarAmp(ctx, bus, { pan: 0, level: 0.3, drive: 1.3, tone: 4600, width: 0.35 });
  const space = new LeadSpace(ctx, bus, bpm);
  lead.output.connect(space.input);
  return {
    bus,
    bassBus,
    rhythmL: new GuitarAmp(ctx, bus, { pan: -0.9, level: 0.3, tone: 4800 }),
    rhythmR: new GuitarAmp(ctx, bus, { pan: 0.9, level: 0.3, tone: 5100 }),
    lead,
    space,
  };
}

function disposeRig(rig: Rig): void {
  rig.bus.disconnect();
  rig.space.dispose();
}

/** Uniform random in [-amt, amt]. */
const jitter = (amt: number): number => (Math.random() * 2 - 1) * amt;

function scheduleStep(eng: AudioEngine, rig: Rig, tr: TrackDef, step: number, t: number, stepDur: number): void {
  const at = <T>(arr: T[]): T | undefined =>
    arr.length === 0 ? undefined : tr.loop ? arr[step % arr.length] : arr[step];

  const lead = at(tr.lead);
  if (lead) {
    pluck(rig.lead, t, [lead.midi], lead.len * stepDur * tr.leadGate, {
      vibrato: lead.len >= 2,
      bendFrom: lead.bend ? 2 : 0,
      level: 0.6,
    });
  }

  const chord = at(tr.rhythm);
  if (chord) {
    const r = chord.midi;
    const notes = chord.open ? [r, r + 7, r + 12] : [r, r + 7];
    const dur = chord.len * stepDur * 0.97;
    // Two "takes" that never line up exactly: independent timing, tuning and pick strength per hit.
    const palmMute = !chord.open;
    pluck(rig.rhythmL, t + 0.003 + jitter(0.003), notes, dur,
      { palmMute, level: 0.55 * (1 + jitter(0.1)), detune: -4 + jitter(3) });
    pluck(rig.rhythmR, t + 0.009 + jitter(0.003), notes, dur,
      { palmMute, level: 0.55 * (1 + jitter(0.1)), detune: 5 + jitter(3) });
  }

  const b = at(tr.bass);
  if (b) playBass(eng, rig.bassBus, t, b.midi, b.len * stepDur * 0.85, 0.24);

  const d = at(tr.drums);
  if (d) {
    if (d.includes('k')) {
      kick(eng, rig.bus, t, tr.spb === 4 ? 0.45 : 0.75);
      const g = rig.bassBus.gain;
      g.setValueAtTime(1, t);
      g.linearRampToValueAtTime(0.45, t + 0.004);
      g.setTargetAtTime(1, t + 0.02, Math.min(0.05, stepDur * 0.4));
    }
    if (d.includes('s')) snare(eng, rig.bus, t, 0.5);
    if (d.includes('h')) hat(eng, rig.bus, t, false, 0.07);
    if (d.includes('o')) hat(eng, rig.bus, t, true, 0.08);
    if (d.includes('c')) crash(eng, rig.bus, t, 0.16);
  }
}

/** Testing aid: schedule `seconds` of a track from time 0 on the engine's current context. */
export function renderTrack(eng: AudioEngine, name: MusicTrack, seconds: number): void {
  const ctx = eng.ctx;
  const out = eng.musicBus;
  if (!ctx || !out) return;
  const tr = TRACKS[name];
  const rig = makeRig(ctx, out, tr.bpm);
  const len = trackLength(tr);
  const stepDur = 60 / tr.bpm / tr.spb;
  for (let step = 0, t = 0.05; t < seconds; step++, t += stepDur) {
    if (!tr.loop && step >= len) break;
    scheduleStep(eng, rig, tr, step % len, t, stepDur);
  }
}

const LOOKAHEAD = 0.08;
const TICK_MS = 25;

/**
 * Lookahead step sequencer: a setTimeout loop schedules any steps falling in
 * the next LOOKAHEAD seconds at exact AudioContext times. Gated tracks simply
 * stop scheduling while not walking and resume at the held step.
 */
export class Music {
  private eng: AudioEngine;
  private track: TrackDef | null = null;
  private name: MusicTrack | null = null;
  private rig: Rig | null = null;
  private step = 0;
  private length = 0;
  private nextTime = 0;
  private held = true;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private walking = false;

  constructor(eng: AudioEngine) {
    this.eng = eng;
  }

  get current(): MusicTrack | null {
    return this.name;
  }

  setWalking(w: boolean): void {
    this.walking = w;
  }

  play(name: MusicTrack): void {
    const ctx = this.eng.ctx;
    const out = this.eng.musicBus;
    if (!ctx || !out) return;
    this.stop();
    this.track = TRACKS[name];
    this.rig = makeRig(ctx, out, this.track.bpm);
    this.name = name;
    this.length = trackLength(this.track);
    this.step = 0;
    this.held = true;
    this.tick();
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.track = null;
    this.name = null;
    const rig = this.rig;
    this.rig = null;
    const ctx = this.eng.ctx;
    if (rig && ctx) {
      // Silences notes already scheduled into the lookahead window.
      rig.bus.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      setTimeout(() => disposeRig(rig), 400);
    }
  }

  private tick = (): void => {
    this.timer = null;
    const ctx = this.eng.ctx;
    const tr = this.track;
    const rig = this.rig;
    if (!ctx || !tr || !rig) return;

    if (this.eng.ready && !(tr.gated && !this.walking)) {
      // Resume after a hold, or skip ahead after timer throttling instead of bursting.
      if (this.held || this.nextTime < ctx.currentTime - 0.05) {
        this.nextTime = ctx.currentTime + 0.02;
        this.held = false;
      }
      const stepDur = 60 / tr.bpm / tr.spb;
      while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
        scheduleStep(this.eng, rig, tr, this.step, this.nextTime, stepDur);
        this.nextTime += stepDur;
        this.step++;
        if (this.step >= this.length) {
          if (tr.loop) {
            this.step = 0;
          } else {
            this.finish(rig);
            return;
          }
        }
      }
    } else {
      this.held = true;
    }
    this.timer = setTimeout(this.tick, TICK_MS);
  };

  /** Stinger done: drop the sequencer but let the last notes ring out. */
  private finish(rig: Rig): void {
    this.track = null;
    this.name = null;
    this.rig = null;
    setTimeout(() => disposeRig(rig), 4000);
  }
}

import type { AudioEngine } from './AudioEngine';
import { playBass, playGuitar } from './Guitar';
import { crash, hat, kick, snare } from './Drums';
import type { MusicTrack } from './index';

interface Note {
  midi: number;
  len: number;
  /** Rhythm part only: let the power chord ring instead of palm-muting. */
  open: boolean;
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
  leadGain: number;
  leadDrive: number;
  /** Fraction of the notated length a lead note actually sounds. */
  leadGate: number;
}

// ---------------------------------------------------------------------------
// Notation: whitespace-separated tokens, one per step.
//   C5 / F#4 / Bb3  note     .  rest     -  tie (extend previous note)
//   trailing *      open (ringing) power chord in rhythm parts     |  ignored
// ---------------------------------------------------------------------------

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteToMidi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) return 60;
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
      const open = tok.endsWith('*');
      last = { midi: noteToMidi(open ? tok.slice(0, -1) : tok), len: 1, open };
      out.push(last);
    }
  }
  return out;
}

function parseDrums(src: string): string[] {
  return src.split(/\s+/).filter((s) => s && s !== '|').map((s) => (s === '.' ? '' : s));
}

const n = (midi: number, len = 1, open = false): Note => ({ midi, len, open });

/** Power-chord root in the low-E-string range (E2..D#3). */
const rootMidi = (pc: string): number => 40 + ((noteToMidi(pc + '4') - 64 + 120) % 12);

const SCALE = [0, 2, 4, 5, 7, 9, 11];
/** Move `deg` scale degrees within C major (chromatic notes fall back to whole steps). */
function dia(m: number, deg: number): number {
  const idx = SCALE.indexOf(m % 12);
  if (idx < 0) return m + deg * 2;
  const k = idx + deg;
  return (Math.floor(m / 12) + Math.floor(k / 7)) * 12 + (SCALE[((k % 7) + 7) % 7] ?? 0);
}

// ---------------------------------------------------------------------------
// MAIN — original bouncy C-major walking tune: staccato eighth-note lead,
// bass on the downbeats, palm-muted chugs on the off-beats ("oom-pah").
// ---------------------------------------------------------------------------

const MAIN_LEAD = `
  C5 . G4 . C5 E5 G5 . | F5 . E5 . D5 . C5 . | D5 . A4 . D5 F5 A5 . | G5 . F5 . E5 . D5 . |
  E5 . C5 . E5 G5 C6 . | B5 . A5 . G5 . F5 . | E5 . D5 . G4 . B4 . | C5 . . . C5 . . . |
  A4 . C5 . F5 . A5 . | G5 . F5 . E5 . F5 . | G5 . E5 . C5 . E5 . | G5 - . . C6 . . . |
  F5 . E5 . D5 . A4 . | B4 . D5 . G5 . F5 . | E5 . D5 . C5 . B4 . | C5 . E5 . C5 . . . |`;
const MAIN_ROOTS = ['C', 'F', 'D', 'G', 'C', 'G', 'G', 'C', 'F', 'F', 'C', 'C', 'D', 'G', 'G', 'C'];

function buildMain(): TrackDef {
  const rhythm: Part = [];
  const bass: Part = [];
  const drums: string[] = [];
  MAIN_ROOTS.forEach((r, bar) => {
    const root = rootMidi(r);
    const b = root - 12;
    rhythm.push(null, n(root), null, n(root), null, n(root), null, n(root));
    bass.push(n(b), null, n(b + 7), null, n(b), null, n(b + 7), null);
    const fill = bar % 8 === 7;
    drums.push(...parseDrums(fill ? 'kh h sh h s s ks s' : 'kh h sh h kh kh sh h'));
  });
  drums[0] = 'khc';
  drums[64] = 'khc';
  return {
    bpm: 150, spb: 2, loop: true, gated: true,
    lead: parsePart(MAIN_LEAD), rhythm, bass, drums,
    leadGain: 0.3, leadDrive: 9, leadGate: 0.7,
  };
}

// ---------------------------------------------------------------------------
// OVERDRIVE — the main tune doubled into sixteenth-note shred arpeggios,
// all-palm-muted machine-gun rhythm, driving bass and busier drums.
// ---------------------------------------------------------------------------

function buildOverdrive(main: TrackDef): TrackDef {
  const lead: Part = [];
  let prev = 60;
  for (const note of main.lead) {
    if (note) {
      prev = note.midi;
      lead.push(n(prev), n(dia(prev, 2)));
    } else {
      lead.push(n(dia(prev, 4)), n(dia(prev, 2)));
    }
  }
  const rhythm: Part = [];
  const bass: Part = [];
  const drums: string[] = [];
  MAIN_ROOTS.forEach((r, bar) => {
    const root = rootMidi(r);
    for (let i = 0; i < 16; i++) {
      rhythm.push(i === 0 ? n(root, 2, true) : i === 1 ? null : n(root));
      bass.push(i % 2 === 0 ? n(root - 12, 2) : null);
      let d = 'h';
      if (i === 4 || i === 12) d += 's';
      else if (i % 2 === 0) d += 'k';
      if (bar % 4 === 0 && i === 0) d += 'c';
      if (bar % 8 === 7 && i >= 12) d = 'sk';
      drums.push(d);
    }
  });
  return {
    bpm: 165, spb: 4, loop: true, gated: false,
    lead, rhythm, bass, drums,
    leadGain: 0.24, leadDrive: 13, leadGate: 0.9,
  };
}

// ---------------------------------------------------------------------------
// TITLE — a heavier G-major riff with ringing power chords.
// ---------------------------------------------------------------------------

const TITLE_LEAD = `
  G4 B4 D5 G5 - - F#5 G5 | A5 - G5 E5 - - D5 . | C5 E5 G5 C6 - - B5 A5 | B5 - - D6 - - - . |
  G4 B4 D5 G5 - - F#5 G5 | A5 - B5 C6 - - B5 A5 | G5 - E5 D5 - - F#5 . | G5 - - - . . . . |`;
const TITLE_ROOTS = ['G', 'C', 'C', 'D', 'G', 'D', 'C', 'G'];

function buildTitle(): TrackDef {
  const rhythm: Part = [];
  const bass: Part = [];
  const drums: string[] = [];
  TITLE_ROOTS.forEach((r, bar) => {
    const root = rootMidi(r);
    rhythm.push(n(root, 3, true), null, null, null, n(root), n(root), null, n(root));
    for (let i = 0; i < 8; i++) bass.push(n(root - 12));
    drums.push(...parseDrums(bar % 4 === 0 ? 'khc h sh h kh kh sh h' : 'kh h sh h kh kh sh o'));
  });
  return {
    bpm: 132, spb: 2, loop: true, gated: false,
    lead: parsePart(TITLE_LEAD), rhythm, bass, drums,
    leadGain: 0.3, leadDrive: 11, leadGate: 0.92,
  };
}

// ---------------------------------------------------------------------------
// Stingers
// ---------------------------------------------------------------------------

function stinger(bpm: number, lead: string, rhythm: string, bass: string, drums: string): TrackDef {
  return {
    bpm, spb: 2, loop: false, gated: false,
    lead: parsePart(lead), rhythm: parsePart(rhythm), bass: parsePart(bass), drums: parseDrums(drums),
    leadGain: 0.3, leadDrive: 11, leadGate: 0.92,
  };
}

const MAIN = buildMain();

const TRACKS: Record<MusicTrack, TrackDef> = {
  title: buildTitle(),
  main: MAIN,
  overdrive: buildOverdrive(MAIN),
  roundStart: stinger(150,
    'C5 E5 G5 C6 - . G5 C6 | - - - - - . . .',
    'C3* - . . G2* - . . | C3* - - - - - - .',
    'C2 . . . G1 . . . | C2 - - - - - - .',
    'khc h sh h kh h s s | khc . . . . . . .'),
  roundClear: stinger(160,
    'C5 D5 E5 G5 - E5 G5 A5 | C6 - - - - - . .',
    'C3 . C3 . F2* - G2* - | C3* - - - - - - .',
    'C2 . C2 . F1 - G1 - | C2 - - - - - - .',
    'kh h sh h kc . kc . | khc . . . . . . .'),
  gameOver: stinger(96,
    'E5 - C5 - A4 - - . | F5 - D5 - B4 - - . | G4 A4 B4 D5 C5 - - - | - - - - . . . .',
    'A2* - - - - - - . | G2* - - - - - - . | C3* - - - - - - - | - - - - . . . .',
    'A1 - - - - - - . | G1 - - - - - - . | C2 - - - - - - - | - - - - . . . .',
    'kc . . . s . . . | k . . . s . . . | k . s . k . s s | kc . . . . . . .'),
};

const trackLength = (t: TrackDef): number =>
  Math.max(t.lead.length, t.rhythm.length, t.bass.length, t.drums.length);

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
  private bus: GainNode | null = null;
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
    const bus = ctx.createGain();
    bus.connect(out);
    this.bus = bus;
    this.track = TRACKS[name];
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
    const bus = this.bus;
    this.bus = null;
    const ctx = this.eng.ctx;
    if (bus && ctx) {
      // Silences notes already scheduled into the lookahead window.
      bus.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      setTimeout(() => bus.disconnect(), 400);
    }
  }

  private tick = (): void => {
    this.timer = null;
    const ctx = this.eng.ctx;
    const tr = this.track;
    const bus = this.bus;
    if (!ctx || !tr || !bus) return;

    if (ctx.state === 'running' && !(tr.gated && !this.walking)) {
      // Resume after a hold, or skip ahead after timer throttling instead of bursting.
      if (this.held || this.nextTime < ctx.currentTime - 0.05) {
        this.nextTime = ctx.currentTime + 0.02;
        this.held = false;
      }
      const stepDur = 60 / tr.bpm / tr.spb;
      while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
        this.scheduleStep(tr, bus, this.step, this.nextTime, stepDur);
        this.nextTime += stepDur;
        this.step++;
        if (this.step >= this.length) {
          if (tr.loop) {
            this.step = 0;
          } else {
            this.finish(bus);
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
  private finish(bus: GainNode): void {
    this.track = null;
    this.name = null;
    this.bus = null;
    setTimeout(() => bus.disconnect(), 4000);
  }

  private scheduleStep(tr: TrackDef, bus: GainNode, step: number, t: number, stepDur: number): void {
    const at = <T>(arr: T[]): T | undefined =>
      arr.length === 0 ? undefined : tr.loop ? arr[step % arr.length] : arr[step];

    const lead = at(tr.lead);
    if (lead) {
      playGuitar(this.eng, bus, t, [lead.midi], lead.len * stepDur * tr.leadGate, {
        gain: tr.leadGain,
        drive: tr.leadDrive,
        vibrato: lead.len >= 2,
        tone: 5000,
      });
    }

    const chord = at(tr.rhythm);
    if (chord) {
      const r = chord.midi;
      playGuitar(this.eng, bus, t, [r, r + 7, r + 12], chord.len * stepDur * 0.95, {
        palmMute: !chord.open,
        gain: chord.open ? 0.2 : 0.24,
      });
    }

    const b = at(tr.bass);
    if (b) playBass(this.eng, bus, t, b.midi, b.len * stepDur * 0.9, 0.42);

    const d = at(tr.drums);
    if (d) {
      if (d.includes('k')) kick(this.eng, bus, t, 0.85);
      if (d.includes('s')) snare(this.eng, bus, t, 0.45);
      if (d.includes('h')) hat(this.eng, bus, t, false, 0.12);
      if (d.includes('o')) hat(this.eng, bus, t, true, 0.12);
      if (d.includes('c')) crash(this.eng, bus, t, 0.2);
    }
  }
}

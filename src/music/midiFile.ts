/**
 * Standard MIDI File (SMF) writer and minimal reader.
 * Spec: MIDI 1.0 "Standard MIDI Files 1.0" (MIDI Manufacturers Association).
 *
 * Writer: format 0, one track, PPQ ticks per quarter note at one tempo, so
 * seconds map to ticks exactly: ticks = seconds * PPQ * 1e6 / tempoUs.
 * Reader: formats 0/1, note on/off on any channel, tempo changes honoured.
 * readMidi gives seconds; readMidiBeats gives quarter-note positions straight
 * from the ticks (independent of tempo) plus the first tempo, for editing.
 * A file's parts (midiParts) are its track and channel pairs, each with its
 * instrument; both readers can take just some of them.
 */
export interface MidiNote {
  midi: number;
  /** Seconds. */
  start: number;
  /** Seconds. */
  duration: number;
  /** 1..127 */
  velocity: number;
  /** Read from a file: the part it is in (`track:channel`). */
  part?: string;
}

const PPQ = 480;
const DEFAULT_BPM = 120; // SMF default tempo when a file has no tempo event

function varLen(n: number): number[] {
  const bytes = [n & 0x7f];
  while ((n >>= 7) > 0) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

/** Notes in seconds; bpm sets the tempo event, so beats in the file line up with the song's beats. */
export function writeMidi(notes: readonly MidiNote[], bpm = DEFAULT_BPM): Uint8Array<ArrayBuffer> {
  const tempoUs = Math.round(60e6 / bpm);
  const toTicks = (s: number) => Math.max(0, Math.round((s * PPQ * 1e6) / tempoUs));
  type Ev = { tick: number; order: number; bytes: number[] };
  const evs: Ev[] = [
    { tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (tempoUs >> 16) & 0xff, (tempoUs >> 8) & 0xff, tempoUs & 0xff] },
    { tick: 0, order: 0, bytes: [0xc0, 0x00] }, // program 0: Acoustic Grand Piano
  ];
  for (const n of notes) {
    const on = toTicks(n.start);
    const off = Math.max(on + 1, toTicks(n.start + n.duration));
    const vel = Math.max(1, Math.min(127, Math.round(n.velocity)));
    evs.push({ tick: on, order: 2, bytes: [0x90, n.midi & 0x7f, vel] });
    evs.push({ tick: off, order: 1, bytes: [0x80, n.midi & 0x7f, 0] }); // offs before ons at equal ticks
  }
  evs.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const track: number[] = [];
  let last = 0;
  for (const e of evs) {
    track.push(...varLen(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  track.push(0x00, 0xff, 0x2f, 0x00); // end of track
  const len = track.length;
  return Uint8Array.from([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (PPQ >> 8) & 0xff, PPQ & 0xff,
    0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff,
    ...track,
  ]);
}

/**
 * General MIDI 1 instrument names by program number (0-based), from the MIDI Manufacturers
 * Association's GM 1 sound set. Channel 10 is percussion: its keys are drum sounds, not pitches.
 */
const GM_NAMES = [
  'Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano', 'Honky-tonk Piano', 'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavinet',
  'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer',
  'Drawbar Organ', 'Percussive Organ', 'Rock Organ', 'Church Organ', 'Reed Organ', 'Accordion', 'Harmonica', 'Tango Accordion',
  'Acoustic Guitar (nylon)', 'Acoustic Guitar (steel)', 'Electric Guitar (jazz)', 'Electric Guitar (clean)', 'Electric Guitar (muted)', 'Overdriven Guitar', 'Distortion Guitar', 'Guitar Harmonics',
  'Acoustic Bass', 'Electric Bass (finger)', 'Electric Bass (pick)', 'Fretless Bass', 'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2',
  'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato Strings', 'Orchestral Harp', 'Timpani',
  'String Ensemble 1', 'String Ensemble 2', 'Synth Strings 1', 'Synth Strings 2', 'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit',
  'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section', 'Synth Brass 1', 'Synth Brass 2',
  'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet',
  'Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi', 'Whistle', 'Ocarina',
  'Lead 1 (square)', 'Lead 2 (sawtooth)', 'Lead 3 (calliope)', 'Lead 4 (chiff)', 'Lead 5 (charang)', 'Lead 6 (voice)', 'Lead 7 (fifths)', 'Lead 8 (bass + lead)',
  'Pad 1 (new age)', 'Pad 2 (warm)', 'Pad 3 (polysynth)', 'Pad 4 (choir)', 'Pad 5 (bowed)', 'Pad 6 (metallic)', 'Pad 7 (halo)', 'Pad 8 (sweep)',
  'FX 1 (rain)', 'FX 2 (soundtrack)', 'FX 3 (crystal)', 'FX 4 (atmosphere)', 'FX 5 (brightness)', 'FX 6 (goblins)', 'FX 7 (echoes)', 'FX 8 (sci-fi)',
  'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bagpipe', 'Fiddle', 'Shanai',
  'Tinkle Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko Drum', 'Melodic Tom', 'Synth Drum', 'Reverse Cymbal',
  'Guitar Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet', 'Telephone Ring', 'Helicopter', 'Applause', 'Gunshot',
];
const DRUM_CHANNEL = 9; // channel 10, counted from 0

/** One part of a file: the notes of one channel in one track. */
export interface MidiPart {
  /** `track:channel` */
  id: string;
  /** The instrument (General MIDI), or Drums. */
  name: string;
  /** The track's name, if it has one. */
  track: string;
  /** GM program, 0..127 (0 when the file sets none). */
  program: number;
  drums: boolean;
  notes: number;
  low: number;
  high: number;
  /** The middle note (half the notes are at or below it). */
  median: number;
  /** Share of its notes that start together with another of its notes (0: a single line, 1: all chords). */
  chords: number;
}

type Raw = { tick: number; kind: 'on' | 'off' | 'tempo'; part?: string; key?: number; vel?: number; tempo?: number };
type PartInfo = { track: string; program: number | null; ch: number };

function parseMidi(data: Uint8Array): { division: number; raws: Raw[]; parts: Map<string, PartInfo> } {
  let p = 0;
  const u32 = () => ((data[p++] << 24) | (data[p++] << 16) | (data[p++] << 8) | data[p++]) >>> 0;
  const u16 = () => (data[p++] << 8) | data[p++];
  const vlq = () => { let v = 0, b; do { b = data[p++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
  if (u32() !== 0x4d546864) throw new Error('Not a MIDI file');
  const hlen = u32();
  const hstart = p;
  u16(); // format
  const ntracks = u16();
  const division = u16();
  if (division & 0x8000) throw new Error('SMPTE time division not supported');
  p = hstart + hlen;

  // Collect (tick, event) across tracks, plus tempo map and each part's instrument.
  const raws: Raw[] = [];
  const parts = new Map<string, PartInfo>();
  for (let t = 0; t < ntracks; t++) {
    if (u32() !== 0x4d54726b) throw new Error('Bad track chunk');
    const len = u32(); // read before computing end: u32() advances p
    const end = p + len;
    let tick = 0, status = 0, name = '';
    const program = new Map<number, number>(); // channel -> program set in this track
    while (p < end) {
      tick += vlq();
      const b = data[p];
      if (b === 0xff) {
        // Meta event. Only channel messages set running status.
        p++;
        const meta = data[p++];
        const len = vlq();
        if (meta === 0x51) raws.push({ tick, kind: 'tempo', tempo: (data[p] << 16) | (data[p + 1] << 8) | data[p + 2] });
        if (meta === 0x03) name = new TextDecoder('latin1').decode(data.subarray(p, p + len)).trim(); // track name
        p += len;
        continue;
      }
      if (b === 0xf0 || b === 0xf7) {
        p++;
        p += vlq();
        continue;
      }
      if (b & 0x80) { status = b; p++; }
      if (!(status & 0x80)) throw new Error('Data byte without running status');
      const type = status & 0xf0;
      const ch = status & 0x0f;
      if (type === 0x90 || type === 0x80) {
        const key = data[p++], vel = data[p++];
        const part = `${t}:${ch}`;
        // A part's instrument: the program set on its channel before its first note.
        if (!parts.has(part)) parts.set(part, { track: '', program: program.get(ch) ?? null, ch });
        raws.push({ tick, kind: type === 0x90 && vel > 0 ? 'on' : 'off', part, key, vel });
      } else if (type === 0xc0) {
        program.set(ch, data[p++]);
      } else if (type === 0xd0) {
        p += 1;
      } else {
        p += 2;
      }
    }
    for (const [id, info] of parts) if (id.startsWith(`${t}:`)) info.track = name;
    p = end;
  }
  raws.sort((a, b) => a.tick - b.tick || (a.kind === 'tempo' ? -1 : 0));
  return { division, raws, parts };
}

/** The file's parts, in file order, with how many notes each has and their range. */
export function midiParts(data: Uint8Array): MidiPart[] {
  const { division, raws, parts } = parseMidi(data);
  const together = Math.max(1, Math.round(division / 48)); // notes this close (a 1/48 beat) start together
  return [...parts].map(([id, info]) => {
    const ons = raws.filter((r) => r.part === id && r.kind === 'on');
    const keys = ons.map((r) => r.key!).sort((a, b) => a - b);
    const at = new Map<number, number>();
    for (const r of ons) { const t = Math.round(r.tick / together); at.set(t, (at.get(t) ?? 0) + 1); }
    const chords = ons.filter((r) => at.get(Math.round(r.tick / together))! > 1).length / Math.max(ons.length, 1);
    const drums = info.ch === DRUM_CHANNEL;
    const program = info.program ?? 0;
    return { id, name: drums ? 'Drums' : GM_NAMES[program], track: info.track, program, drums, notes: keys.length,
      low: keys[0], high: keys[keys.length - 1], median: keys[keys.length >> 1], chords };
  }).filter((p) => p.notes > 0);
}

/** The events of these parts only (tempo events kept); all of them when parts is not given. */
function only(raws: readonly Raw[], parts?: ReadonlySet<string>): readonly Raw[] {
  return parts ? raws.filter((r) => r.kind === 'tempo' || parts.has(r.part!)) : raws;
}

/** Pair note-ons with note-offs; `at` maps a raw event to the time unit wanted. */
function pairNotes(raws: readonly Raw[], at: (r: Raw) => number): MidiNote[] {
  const open = new Map<string, { start: number; vel: number }[]>();
  const notes: MidiNote[] = [];
  for (const r of raws) {
    const t = at(r);
    if (r.kind === 'tempo') continue;
    const id = `${r.part}:${r.key}`;
    if (r.kind === 'on') {
      const list = open.get(id) ?? [];
      list.push({ start: t, vel: r.vel! });
      open.set(id, list);
    } else {
      const s = open.get(id)?.shift();
      if (s) notes.push({ midi: r.key!, start: s.start, duration: t - s.start, velocity: s.vel, part: r.part });
    }
  }
  return notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

/** Notes with start and duration in seconds (tempo map applied). */
export function readMidi(data: Uint8Array, parts?: ReadonlySet<string>): MidiNote[] {
  const { division, raws } = parseMidi(data);
  let tempo = 500_000, lastTick = 0, seconds = 0;
  return pairNotes(only(raws, parts), (r) => {
    seconds += ((r.tick - lastTick) * tempo) / 1e6 / division;
    lastTick = r.tick;
    if (r.kind === 'tempo') tempo = r.tempo!;
    return seconds;
  });
}

/** Notes with start and duration in quarter notes, and the file's first tempo. */
export function readMidiBeats(data: Uint8Array, parts?: ReadonlySet<string>): { bpm: number; notes: MidiNote[] } {
  const { division, raws } = parseMidi(data);
  const tempo = raws.find((r) => r.kind === 'tempo')?.tempo;
  return { bpm: tempo ? 60e6 / tempo : DEFAULT_BPM, notes: pairNotes(only(raws, parts), (r) => r.tick / division) };
}

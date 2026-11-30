/**
 * Standard MIDI File (SMF) writer and minimal reader.
 * Spec: MIDI 1.0 "Standard MIDI Files 1.0" (MIDI Manufacturers Association).
 *
 * Writer: format 0, one track, PPQ ticks per quarter note at one tempo, so
 * seconds map to ticks exactly: ticks = seconds * PPQ * 1e6 / tempoUs.
 * Reader: formats 0/1, note on/off on any channel, tempo changes honoured.
 * readMidi gives seconds; readMidiBeats gives quarter-note positions straight
 * from the ticks (independent of tempo) plus the first tempo, for editing.
 */
export interface MidiNote {
  midi: number;
  /** Seconds. */
  start: number;
  /** Seconds. */
  duration: number;
  /** 1..127 */
  velocity: number;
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

type Raw = { tick: number; kind: 'on' | 'off' | 'tempo'; ch?: number; key?: number; vel?: number; tempo?: number };

function parseMidi(data: Uint8Array): { division: number; raws: Raw[] } {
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

  // Collect (tick, event) across tracks, plus tempo map.
  const raws: Raw[] = [];
  for (let t = 0; t < ntracks; t++) {
    if (u32() !== 0x4d54726b) throw new Error('Bad track chunk');
    const len = u32(); // read before computing end: u32() advances p
    const end = p + len;
    let tick = 0, status = 0;
    while (p < end) {
      tick += vlq();
      const b = data[p];
      if (b === 0xff) {
        // Meta event. Only channel messages set running status.
        p++;
        const meta = data[p++];
        const len = vlq();
        if (meta === 0x51) raws.push({ tick, kind: 'tempo', tempo: (data[p] << 16) | (data[p + 1] << 8) | data[p + 2] });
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
      if (type === 0x90 || type === 0x80) {
        const key = data[p++], vel = data[p++];
        raws.push({ tick, kind: type === 0x90 && vel > 0 ? 'on' : 'off', ch: status & 0x0f, key, vel });
      } else if (type === 0xc0 || type === 0xd0) {
        p += 1;
      } else {
        p += 2;
      }
    }
    p = end;
  }
  raws.sort((a, b) => a.tick - b.tick || (a.kind === 'tempo' ? -1 : 0));
  return { division, raws };
}

/** Pair note-ons with note-offs; `at` maps a raw event to the time unit wanted. */
function pairNotes(raws: readonly Raw[], at: (r: Raw) => number): MidiNote[] {
  const open = new Map<string, { start: number; vel: number }[]>();
  const notes: MidiNote[] = [];
  for (const r of raws) {
    const t = at(r);
    if (r.kind === 'tempo') continue;
    const id = `${r.ch}:${r.key}`;
    if (r.kind === 'on') {
      const list = open.get(id) ?? [];
      list.push({ start: t, vel: r.vel! });
      open.set(id, list);
    } else {
      const s = open.get(id)?.shift();
      if (s) notes.push({ midi: r.key!, start: s.start, duration: t - s.start, velocity: s.vel });
    }
  }
  return notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

/** Notes with start and duration in seconds (tempo map applied). */
export function readMidi(data: Uint8Array): MidiNote[] {
  const { division, raws } = parseMidi(data);
  let tempo = 500_000, lastTick = 0, seconds = 0;
  return pairNotes(raws, (r) => {
    seconds += ((r.tick - lastTick) * tempo) / 1e6 / division;
    lastTick = r.tick;
    if (r.kind === 'tempo') tempo = r.tempo!;
    return seconds;
  });
}

/** Notes with start and duration in quarter notes, and the file's first tempo. */
export function readMidiBeats(data: Uint8Array): { bpm: number; notes: MidiNote[] } {
  const { division, raws } = parseMidi(data);
  const tempo = raws.find((r) => r.kind === 'tempo')?.tempo;
  return { bpm: tempo ? 60e6 / tempo : DEFAULT_BPM, notes: pairNotes(raws, (r) => r.tick / division) };
}

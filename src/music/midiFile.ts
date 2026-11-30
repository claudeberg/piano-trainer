/**
 * Standard MIDI File (SMF) writer and minimal reader.
 * Spec: MIDI 1.0 "Standard MIDI Files 1.0" (MIDI Manufacturers Association).
 *
 * Writer: format 0, one track, PPQ ticks per quarter note at a fixed tempo,
 * so seconds map to ticks exactly: ticks = seconds * PPQ * 1e6 / TEMPO_US.
 * Reader: formats 0/1, note on/off on any channel, tempo changes honoured;
 * enough to read reference transcriptions in tests.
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
const TEMPO_US = 500_000; // 120 BPM

function varLen(n: number): number[] {
  const bytes = [n & 0x7f];
  while ((n >>= 7) > 0) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

export function writeMidi(notes: readonly MidiNote[]): Uint8Array<ArrayBuffer> {
  const toTicks = (s: number) => Math.max(0, Math.round((s * PPQ * 1e6) / TEMPO_US));
  type Ev = { tick: number; order: number; bytes: number[] };
  const evs: Ev[] = [
    { tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (TEMPO_US >> 16) & 0xff, (TEMPO_US >> 8) & 0xff, TEMPO_US & 0xff] },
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

export function readMidi(data: Uint8Array): MidiNote[] {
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
  type Raw = { tick: number; kind: 'on' | 'off' | 'tempo'; ch?: number; key?: number; vel?: number; tempo?: number };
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

  let tempo = 500_000, lastTick = 0, seconds = 0;
  const open = new Map<string, { start: number; vel: number }[]>();
  const notes: MidiNote[] = [];
  for (const r of raws) {
    seconds += ((r.tick - lastTick) * tempo) / 1e6 / division;
    lastTick = r.tick;
    if (r.kind === 'tempo') { tempo = r.tempo!; continue; }
    const id = `${r.ch}:${r.key}`;
    if (r.kind === 'on') {
      const list = open.get(id) ?? [];
      list.push({ start: seconds, vel: r.vel! });
      open.set(id, list);
    } else {
      const s = open.get(id)?.shift();
      if (s) notes.push({ midi: r.key!, start: s.start, duration: seconds - s.start, velocity: s.vel });
    }
  }
  return notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

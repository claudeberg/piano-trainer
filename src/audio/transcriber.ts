import { NoteDictionary } from '../../vendor/piano-listener/src/nmf/nmf';
import { LiveTranscriber } from '../../vendor/piano-listener/src/nmf/liveTranscriber';
import type { MidiNote } from '../music/midiFile';

export interface TranscribeOptions {
  dict?: NoteDictionary;
  /** Called with 0..1 while working. */
  onProgress?: (fraction: number) => void;
}

/** A recording to notes: the live transcriber (liveTranscriber.ts) run over the whole buffer. */
export function transcribe(audio: Float32Array, opts: TranscribeOptions = {}): MidiNote[] {
  const live = new LiveTranscriber(opts.dict ?? new NoteDictionary());
  const open = new Map<number, { start: number; velocity: number }>();
  const out: MidiNote[] = [];
  const take = (events: ReturnType<LiveTranscriber['push']>) => {
    for (const e of events) {
      if (e.type === 'on') { open.set(e.midi, { start: e.t, velocity: e.velocity }); continue; }
      const s = open.get(e.midi);
      if (!s) continue;
      open.delete(e.midi);
      out.push({ midi: e.midi, start: s.start, duration: Math.max(MIN_DURATION_S, e.t - s.start), velocity: s.velocity });
    }
  };
  const CHUNK = 4096;
  for (let i = 0; i < audio.length; i += CHUNK) {
    take(live.push(audio.subarray(i, i + CHUNK)));
    if (opts.onProgress && (i / CHUNK) % 25 === 0) opts.onProgress(i / audio.length);
  }
  take(live.flush());
  opts.onProgress?.(1);
  return out.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

const MIN_DURATION_S = 0.05;

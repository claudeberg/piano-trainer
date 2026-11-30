import { Spectrogram, SpectralFlux, SAMPLE_RATE, HOP, FFT_SIZE, N_BINS } from './spectrum';
import { NoteDictionary, solveActivations, FIRST_MIDI, LAST_MIDI } from './nmf';
import { NoteDetector, type NoteOnset } from './noteDetector';
import type { MidiNote } from '../music/midiFile';

/**
 * Offline transcription of a recording to notes (record -> MIDI).
 *
 * Without a score every key is a candidate, so the same onset detector
 * (spectral-flux timing + gain NMF) runs on all 88 templates, and two rules
 * replace the score's guidance:
 *  - neighbourhood: at one onset a note is kept only if it has the most gain
 *    within NEIGHBOUR semitones (bass gain spills onto adjacent keys);
 *  - overtone ghosts: a note one octave, octave + fifth or two octaves above
 *    a kept note at the same onset is dropped unless its gain is at least
 *    GHOST_KEEP of that note's (its partials are a subset of the lower one's).
 * Note ends come from frame-wise NMF of the spectrum itself: a note ends when
 * its activation falls below END_FRACTION of its peak since the onset, or at
 * the next onset of the same key.
 *
 * Measured onset F1 (50 ms tolerance), tests/transcribe.real.test.ts:
 *   gain >= 0.12: Liszt 0.19 | twinkle 0.93, fur-elise 0.96, ode-to-joy 0.89
 *   gain >= 0.08: Liszt 0.27 | twinkle 0.91, fur-elise 0.92, ode-to-joy 0.86  <- chosen
 *   gain >= 0.05: Liszt 0.37 | twinkle 0.79, fur-elise 0.75, ode-to-joy 0.75
 * (songs rendered from the same piano as the default templates; Liszt is a
 * real pedalled performance on another piano: a neural model, Spotify Basic
 * Pitch, reached 0.60 there. The neighbourhood rule adds 0.2-0.4 on songs.)
 */
export const ONSET_GAIN = 0.08;
const NEIGHBOUR = 2;
const GHOST_INTERVALS = [12, 19, 24];
const GHOST_KEEP = 0.6;
const SAME_ONSET_S = 0.03;
const END_FRACTION = 0.1;
const MIN_DURATION_S = 0.05;

const ALL_KEYS = Array.from({ length: LAST_MIDI - FIRST_MIDI + 1 }, (_, i) => FIRST_MIDI + i);

export interface TranscribeOptions {
  dict?: NoteDictionary;
  /** Called with 0..1 while working. */
  onProgress?: (fraction: number) => void;
}

/** @param audio mono audio at SAMPLE_RATE (22050 Hz) */
export function transcribe(audio: Float32Array, opts: TranscribeOptions = {}): MidiNote[] {
  const dict = opts.dict ?? new NoteDictionary();
  const sg = new Spectrogram();
  const sf = new SpectralFlux();
  const detector = new NoteDetector(dict);

  // Pass 1: frame-wise spectra, onsets, and per-key activations.
  const onsets: NoteOnset[] = [];
  const times: number[] = [];
  const acts: Float64Array[] = []; // [frame][key index]
  const W = [...ALL_KEYS.map((m) => dict.get(m)), dict.noise];
  let h = new Float64Array(W.length);
  const nFrames = Math.max(0, Math.floor((audio.length - FFT_SIZE) / HOP) + 1);
  for (let f = 0; f < nFrames; f++) {
    const frame = audio.subarray(f * HOP, f * HOP + FFT_SIZE);
    const spec = sg.frame(frame);
    const t = (f * HOP + FFT_SIZE / 2) / SAMPLE_RATE;
    times.push(t);
    onsets.push(...detector.process(spec, sf.next(frame), t, ALL_KEYS).onsets);

    let total = 0;
    for (let b = 0; b < N_BINS; b++) total += spec[b];
    const init = Math.max(total, 1e-9) / W.length;
    const next = new Float64Array(W.length);
    for (let k = 0; k < W.length; k++) next[k] = Math.max(h[k], init * 1e-3);
    solveActivations(spec, W, next, 20);
    h = next;
    acts.push(h.slice(0, ALL_KEYS.length));
    if (opts.onProgress && f % 50 === 0) opts.onProgress(f / nFrames);
  }

  // Pass 2: keep plausible onsets.
  const kept = onsets.filter((o) => o.gain >= ONSET_GAIN).filter((o, _, all) =>
    !all.some((x) => x !== o && Math.abs(x.t - o.t) <= SAME_ONSET_S && Math.abs(x.midi - o.midi) <= NEIGHBOUR && x.gain > o.gain));
  const notesOn = kept.filter((o, _, all) =>
    !all.some((x) => Math.abs(x.t - o.t) <= SAME_ONSET_S && GHOST_INTERVALS.includes(o.midi - x.midi) && o.gain < GHOST_KEEP * x.gain));

  // Pass 3: durations from the activations.
  const frameOf = (t: number) => Math.max(0, Math.min(times.length - 1, Math.round((t * SAMPLE_RATE - FFT_SIZE / 2) / HOP)));
  const byKey = new Map<number, NoteOnset[]>();
  for (const o of notesOn) byKey.set(o.midi, [...(byKey.get(o.midi) ?? []), o]);
  const out: MidiNote[] = [];
  for (const [m, list] of byKey) {
    list.sort((a, b) => a.t - b.t);
    const k = m - FIRST_MIDI;
    list.forEach((o, j) => {
      const f0 = frameOf(o.t);
      const limit = j + 1 < list.length ? frameOf(list[j + 1].t) : times.length;
      let peak = 0, end = f0;
      for (let f = f0; f < limit; f++) {
        const a = acts[f][k];
        if (a > peak) peak = a;
        if (f > f0 + 2 && a < END_FRACTION * peak) break;
        end = f;
      }
      const duration = Math.max(MIN_DURATION_S, times[end] - o.t);
      // Velocity from onset gain (0.08..1 -> 30..120), a coarse loudness proxy.
      const velocity = Math.round(30 + 90 * Math.min(1, Math.max(0, (o.gain - 0.08) / 0.92)));
      out.push({ midi: m, start: o.t, duration, velocity });
    });
  }
  opts.onProgress?.(1);
  return out.sort((a, b) => a.start - b.start || a.midi - b.midi);
}

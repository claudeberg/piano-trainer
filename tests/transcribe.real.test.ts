// Record -> MIDI accuracy. Needs `npm run fixtures`.
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { transcribe } from '../src/audio/transcriber';
import { SAMPLE_RATE } from '../src/audio/spectrum';
import { writeMidi, readMidi } from '../src/music/midiFile';
import { SONGS } from '../src/music/songs';
import { decode, FIXTURES, haveFixtures, readMidiNotes, onsetF1, SalamanderPiano } from './real';

describe.runIf(haveFixtures)('transcription (record -> MIDI)', { timeout: 300_000 }, () => {
  // Same piano as the default templates: optimistic.
  // Regression floors a little under the measured F1 (0.93 / 0.96 / 0.90).
  for (const [id, bpm, floor] of [['twinkle', 100, 0.91], ['fur-elise', 140, 0.93], ['ode-to-joy', 100, 0.87]] as const) {
    it(`${id}, both hands, rendered from real piano samples`, () => {
      const song = SONGS.find((s) => s.id === id)!;
      const beat = 60 / bpm;
      const strikes = song.events.map((e) => ({ midi: e.midi, at: 0.5 + e.start * beat, until: 0.5 + (e.start + e.dur) * beat - 0.03, gain: e.hand === 'L' ? 0.2 : 0.3 }));
      const audio = new SalamanderPiano(SAMPLE_RATE).render(strikes, Math.max(...strikes.map((s) => s.until)) + 1);
      const notes = transcribe(audio);
      const score = onsetF1(strikes.map((s) => ({ midi: s.midi, start: s.at, end: s.until })), notes.map((n) => ({ midi: n.midi, start: n.start, end: n.start + n.duration })));
      console.log(id, JSON.stringify(score));
      expect(score.f1).toBeGreaterThanOrEqual(floor);
    });
  }

  // Real performance on a different piano (Lang Lang, Liszt excerpt, pedal);
  // reference = ByteDance high-resolution transcription model.
  it('real performance (Liszt excerpt)', () => {
    const audio = decode(join(FIXTURES, 'cut_liszt.mp3'), SAMPLE_RATE);
    const notes = transcribe(audio);
    const score = onsetF1(readMidiNotes(join(FIXTURES, 'cut_liszt.mid')), notes.map((n) => ({ midi: n.midi, start: n.start, end: n.start + n.duration })));
    console.log('liszt', JSON.stringify(score));
    expect(score.f1).toBeGreaterThanOrEqual(0.25); // measured 0.286
  });

  it('output is a valid MIDI file', () => {
    const notes = [{ midi: 60, start: 0.5, duration: 0.4, velocity: 80 }];
    expect(readMidi(writeMidi(notes)).map((n) => n.midi)).toEqual([60]);
  });
});

import { describe, it, expect } from 'vitest';
import { WaitDriver } from '../src/audio/waitDriver';
import { PracticeSession } from '../src/practice';
import { buildSteps, parseVoice } from '../src/music/score';

const both = new Set(['L', 'R'] as const);
const session = (rh: string, lh: string) => new PracticeSession(buildSteps([...parseVoice(rh, 'R'), ...parseVoice(lh, 'L')], both), { ignoreOctave: false });
const on = (midi: number, t: number, gain: number) => ({ midi, t, gain });

describe('WaitDriver', () => {
  it('one strike credits a key once: octave-inferred C4 is not credited again to the next step', () => {
    const s = session('C4 C4', 'C3:2');
    const d = new WaitDriver(s);
    d.feed([on(48, 1.0, 0.43), on(60, 1.0, 0.63)]); // C3+C4 struck together; C4 also inferred from C3
    expect(s.position).toBe(1);
    d.feed([on(60, 1.75, 0.6)]); // the second C4
    expect(s.finished).toBe(true);
  });
  it('the strongest note in a +/-2 semitone neighbourhood wins (bass spill is not a mistake)', () => {
    const s = session('E4', 'C3');
    const d = new WaitDriver(s);
    d.feed([on(47, 1, 0.41), on(48, 1, 0.55), on(49, 1, 0.22), on(64, 1, 0.23)]);
    expect([s.finished, s.mistakes]).toEqual([true, 0]);
  });
  it('a clear wrong note is a mistake', () => {
    const s = session('E4', 'r');
    const d = new WaitDriver(s);
    d.feed([on(66, 1, 0.7)]);
    expect([s.position, s.mistakes]).toEqual([0, 1]);
  });
});

// Exact mode: note decisions from the neural listener (gain 1, no NMF rules).
describe('WaitDriver, exact (neural listener)', () => {
  const rh = (notes: string) => new PracticeSession(buildSteps(parseVoice(notes, 'R'), new Set(['R'] as const)), { ignoreOctave: false });
  it('an overtone ghost heard with a played note does not play the next step', () => {
    const s = rh('E4 E5 D#5');
    const d = new WaitDriver(s, undefined, true);
    d.feed([on(64, 1, 1), on(76, 1, 1)]); // E4 + its octave ghost in one hop
    expect([s.position, s.mistakes]).toEqual([1, 0]);
    d.feed([on(76, 1.2, 1)]); // the real E5
    expect([s.position, s.mistakes]).toEqual([2, 0]);
  });
  it('a ghost arriving one call later is not a mistake', () => {
    const s = rh('C4 D4');
    const d = new WaitDriver(s, undefined, true);
    d.feed([on(60, 1, 1)]);
    d.feed([on(72, 1.06, 1)]);
    expect([s.position, s.mistakes]).toEqual([1, 0]);
  });
  it('a chord with an octave is completed by its upper note', () => {
    const s = new PracticeSession(buildSteps([...parseVoice('C4', 'R'), ...parseVoice('C3', 'L')], both), { ignoreOctave: false });
    const d = new WaitDriver(s, undefined, true);
    d.feed([on(48, 1, 1), on(60, 1, 1)]);
    expect([s.finished, s.mistakes]).toEqual([true, 0]);
  });
  it('the octave alone is not credited, and a wrong octave played on its own is a mistake', () => {
    const s = new PracticeSession(buildSteps([...parseVoice('C4', 'R'), ...parseVoice('C3', 'L')], both), { ignoreOctave: false });
    const d = new WaitDriver(s, undefined, true);
    d.feed([on(48, 1, 1)]);
    expect(s.position).toBe(0);
    const t = rh('C4');
    const e = new WaitDriver(t, undefined, true);
    e.feed([on(72, 1, 1)]);
    expect([t.position, t.mistakes]).toEqual([0, 1]);
  });
  it('a neighbouring key played with the right one is a mistake', () => {
    const s = rh('E4 G4');
    const d = new WaitDriver(s, undefined, true);
    d.feed([on(64, 1, 1), on(65, 1, 1)]);
    expect(s.mistakes).toBe(1);
  });
});

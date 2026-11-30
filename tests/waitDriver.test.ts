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

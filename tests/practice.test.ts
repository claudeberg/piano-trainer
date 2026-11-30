import { describe, it, expect } from 'vitest';
import { PracticeSession } from '../src/practice';
import { parseVoice, buildSteps } from '../src/music/score';

const both = new Set(['L', 'R'] as const);
const steps = (rh: string, lh = 'r:100') => buildSteps([...parseVoice(rh, 'R'), ...parseVoice(lh, 'L')], both);

describe('PracticeSession', () => {
  it('waits for the right note', () => {
    const s = new PracticeSession(steps('C4 D4 E4'), { ignoreOctave: false });
    expect(s.remaining).toEqual([60]);
    expect(s.play(61)).toBe('wrong');
    expect(s.play(60)).toBe('step');
    expect(s.play(62)).toBe('step');
    expect(s.play(64)).toBe('done');
    expect(s.finished).toBe(true);
    expect(s.play(64)).toBe('ignored');
    expect(s.mistakes).toBe(1);
  });
  it('needs every note of a two-hand step, in any order', () => {
    const s = new PracticeSession(steps('E4 F4', 'C3 r'), { ignoreOctave: false });
    expect(s.remaining).toEqual([48, 64]);
    expect(s.play(64)).toBe('partial');
    expect(s.play(64)).toBe('repeat');
    expect(s.remaining).toEqual([48]);
    expect(s.play(48)).toBe('step');
    expect(s.play(65)).toBe('done');
    expect(s.mistakes).toBe(0);
  });
  it('octave rule, including two Cs in one step', () => {
    expect(new PracticeSession(steps('C4'), { ignoreOctave: false }).play(72)).toBe('wrong');
    const s = new PracticeSession(steps('C4', 'C3'), { ignoreOctave: true });
    expect(s.play(72)).toBe('partial');
    expect(s.play(72)).toBe('done');
  });
  it('restarts', () => {
    const s = new PracticeSession(steps('C4 D4', 'C3'), { ignoreOctave: false });
    s.play(60); s.play(1);
    s.restart();
    expect([s.position, s.mistakes, s.remaining]).toEqual([0, 0, [48, 60]]);
  });
  it('an empty song (new, or no notes for the chosen hand) is finished and ignores keys', () => {
    const s = new PracticeSession([], { ignoreOctave: false });
    expect([s.finished, s.current, s.remaining, s.play(60), s.mistakes]).toEqual([true, null, [], 'ignored', 0]);
  });
});

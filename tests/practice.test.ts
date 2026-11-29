import { describe, it, expect } from 'vitest';
import { PracticeSession } from '../src/practice';

describe('PracticeSession', () => {
  it('waits for the right note', () => {
    const s = new PracticeSession([60, 62, 64], { ignoreOctave: false });
    expect(s.target).toBe(60);
    expect(s.play(61)).toBe('wrong');
    expect(s.target).toBe(60);
    expect(s.play(60)).toBe('correct');
    expect(s.play(62)).toBe('correct');
    expect(s.play(64)).toBe('done');
    expect(s.finished).toBe(true);
    expect(s.target).toBeNull();
    expect(s.play(64)).toBe('ignored');
    expect(s.mistakes).toBe(1);
  });
  it('octave rule', () => {
    const strict = new PracticeSession([60], { ignoreOctave: false });
    expect(strict.play(72)).toBe('wrong');
    const loose = new PracticeSession([60], { ignoreOctave: true });
    expect(loose.play(48)).toBe('done');
  });
  it('restarts', () => {
    const s = new PracticeSession([60, 62], { ignoreOctave: false });
    s.play(60); s.play(1);
    s.restart();
    expect(s.position).toBe(0);
    expect(s.mistakes).toBe(0);
  });
  it('rejects empty songs', () => {
    expect(() => new PracticeSession([], { ignoreOctave: false })).toThrow();
  });
});

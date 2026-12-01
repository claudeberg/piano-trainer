import { describe, expect, it, vi, afterEach } from 'vitest';
import { Player } from '../src/audio/player';
import type { Synth } from '../src/audio/synth';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Frames every 16 ms on fake timers (node has no requestAnimationFrame). */
function fakeFrames(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
}

function fakeSynth(log: string[]): Synth {
  return { noteOn: (m: number) => log.push(`on ${m}`), noteOff: (m: number) => log.push(`off ${m}`) } as unknown as Synth;
}

describe('Player', () => {
  it('reports each note sounding and ending, also when stopped early', () => {
    fakeFrames();
    const synth: string[] = [], keys: string[] = [];
    const p = new Player(fakeSynth(synth), (m, on) => keys.push(`${on ? 'on' : 'off'} ${m}`));
    const ended = vi.fn();
    p.play([
      { midi: 60, start: 0, duration: 0.5, velocity: 100 },
      { midi: 64, start: 1, duration: 2, velocity: 100 },
      { midi: 67, start: 5, duration: 1, velocity: 100 },
    ], 0, () => {}, ended);
    vi.advanceTimersByTime(1500); // C ended, E sounding, G not yet
    expect(keys).toEqual(['on 60', 'off 60', 'on 64']);
    p.stop();
    expect(keys).toEqual(['on 60', 'off 60', 'on 64', 'off 64']);
    expect(synth).toEqual(keys);
    expect(ended).toHaveBeenCalledOnce();
    expect(p.playing).toBe(false);
  });

  it('starts from `from`: earlier notes are not played', () => {
    fakeFrames();
    const keys: number[] = [];
    const p = new Player(fakeSynth([]), (m, on) => { if (on) keys.push(m); });
    p.play([{ midi: 60, start: 0, duration: 1, velocity: 100 }, { midi: 62, start: 2, duration: 1, velocity: 100 }], 1.5, () => {}, () => {});
    vi.advanceTimersByTime(2000);
    expect(keys).toEqual([62]);
  });
});

import { describe, it, expect } from 'vitest';
import { SustainPedal, type PedalMode } from '../src/audio/sustain';

const make = (mode: PedalMode) => {
  const ended: number[] = [];
  return { p: new SustainPedal(mode, (m) => ended.push(m)), ended };
};

describe('SustainPedal', () => {
  it('sustain mode: a released key ends at once without the pedal', () => {
    const { p, ended } = make('sustain');
    p.keyDown(60); p.keyUp(60);
    expect(ended).toEqual([60]);
  });

  it('sustain mode: with the pedal down released keys ring until it comes up', () => {
    const { p, ended } = make('sustain');
    p.press(true);
    p.keyDown(60); p.keyUp(60); p.keyDown(64); p.keyUp(64);
    expect(ended).toEqual([]);
    p.press(false);
    expect(ended.sort()).toEqual([60, 64]);
  });

  it('a key held when the pedal comes up is not ended by it', () => {
    const { p, ended } = make('sustain');
    p.press(true);
    p.keyDown(60);
    p.press(false);
    expect(ended).toEqual([]);
    p.keyUp(60);
    expect(ended).toEqual([60]);
  });

  it('striking a ringing key again ends its ringing note first, once', () => {
    const { p, ended } = make('sustain');
    p.press(true);
    p.keyDown(60); p.keyUp(60);
    p.keyDown(60);
    expect(ended).toEqual([60]);
    p.press(false); // held again: not ended by the pedal
    expect(ended).toEqual([60]);
  });

  it('mute mode: released keys ring by default; pressing the pedal cuts them', () => {
    const { p, ended } = make('mute');
    expect(p.sustaining).toBe(true);
    p.keyDown(60); p.keyUp(60);
    expect(ended).toEqual([]);
    p.press(true);
    expect(ended).toEqual([60]);
    p.keyDown(62); p.keyUp(62); // while pressed: ends at release
    expect(ended).toEqual([60, 62]);
  });

  it('switching mode applies at once', () => {
    const { p, ended } = make('mute');
    p.keyDown(60); p.keyUp(60);
    p.setMode('sustain'); // pedal not pressed: damper down
    expect(ended).toEqual([60]);
  });
});

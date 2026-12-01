import { describe, it, expect } from 'vitest';
import { SustainPedal, type PedalMode } from '../src/audio/sustain';

const make = (mode: PedalMode) => {
  const ended: number[] = [];
  const damped: [number, number][] = [];
  return { p: new SustainPedal(mode, (m) => ended.push(m), (m, a) => damped.push([m, a])), ended, damped };
};

describe('SustainPedal', () => {
  it('sustain mode: a released key ends at once without the pedal', () => {
    const { p, ended } = make('sustain');
    p.keyDown(60); p.keyUp(60);
    expect(ended).toEqual([60]);
  });

  it('sustain mode: with the pedal down released keys ring until it comes up', () => {
    const { p, ended } = make('sustain');
    p.press(1);
    p.keyDown(60); p.keyUp(60); p.keyDown(64); p.keyUp(64);
    expect(ended).toEqual([]);
    p.press(0);
    expect(ended.sort()).toEqual([60, 64]);
  });

  it('a key held when the pedal comes up is not ended by it', () => {
    const { p, ended } = make('sustain');
    p.press(1);
    p.keyDown(60);
    p.press(0);
    expect(ended).toEqual([]);
    p.keyUp(60);
    expect(ended).toEqual([60]);
  });

  it('striking a ringing key again ends its ringing note first, once', () => {
    const { p, ended } = make('sustain');
    p.press(1);
    p.keyDown(60); p.keyUp(60);
    p.keyDown(60);
    expect(ended).toEqual([60]);
    p.press(0); // held again: not ended by the pedal
    expect(ended).toEqual([60]);
  });

  it('mute mode: released keys ring by default; pressing the pedal cuts them', () => {
    const { p, ended } = make('mute');
    expect(p.sustaining).toBe(true);
    p.keyDown(60); p.keyUp(60);
    expect(ended).toEqual([]);
    p.press(1);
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

  it('half-pedal (sustain): a released note is damped by how far the pedal is up, and follows the pedal', () => {
    const { p, ended, damped } = make('sustain');
    p.press(0.75);
    p.keyDown(60); p.keyUp(60);
    expect(ended).toEqual([]);
    expect(damped).toEqual([[60, 0.25]]);
    p.press(0.4); // lifted a bit: damped more
    expect(damped.at(-1)?.[0]).toBe(60);
    expect(damped.at(-1)?.[1]).toBeCloseTo(0.6);
    p.press(1); // all the way down: rings freely
    expect(damped.at(-1)).toEqual([60, 0]);
    p.press(0); // up: ends
    expect(ended).toEqual([60]);
  });

  it('half-pedal (mute): the further it is pressed the more it damps; all the way, it ends', () => {
    const { p, ended, damped } = make('mute');
    p.keyDown(60); p.keyUp(60);
    expect(damped).toEqual([[60, 0]]); // pedal up: rings freely
    p.press(0.5);
    expect(damped.at(-1)).toEqual([60, 0.5]);
    expect(ended).toEqual([]);
    p.press(1);
    expect(ended).toEqual([60]);
  });

  it('depth is clamped to 0..1', () => {
    const { p } = make('sustain');
    p.press(2);
    expect(p.damping).toBe(0);
    p.press(-1);
    expect(p.damping).toBe(1);
  });
});

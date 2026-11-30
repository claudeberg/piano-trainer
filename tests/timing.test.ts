import { describe, it, expect } from 'vitest';
import { Conductor, DEFAULT_TIMING, type TimingOptions } from '../src/timing';
import { PracticeSession } from '../src/practice';
import { buildSteps, parseVoice, type Hand } from '../src/music/score';
import { nameToMidi } from '../src/music/notes';

// 60 bpm so 1 beat = 1 s; 4 beats per bar, so the lead-in is 4 s.
const BPM = 60;
const DT = 1 / 120;
const R = new Set<Hand>(['R']);

function setup(voice: string, opts: Partial<TimingOptions> = {}) {
  const session = new PracticeSession(buildSteps(parseVoice(voice, 'R'), R), { ignoreOctave: false });
  const missed: number[][] = [];
  let clock = 0;
  const c = new Conductor(session, BPM, 4, { ...DEFAULT_TIMING, ...opts }, (m) => missed.push(m), () => clock);
  session.timing = c;
  const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds / DT); i++) { clock += DT; c.tick(DT); } };
  /** Time passes with no frames (the app stops animating while a step waits forever). */
  const idle = (seconds: number) => { clock += seconds; };
  const play = (name: string, latencyS = 0) => session.play(nameToMidi(name), latencyS);
  return { session, c, run, idle, play, missed };
}

describe('Conductor clock', () => {
  it('rolls the one-bar lead-in at tempo, then stops at the first note', () => {
    const { c, run } = setup('C4 D4');
    expect(c.beat).toBe(-4);
    run(2);
    expect(c.beat).toBeCloseTo(-2, 6);
    run(3);
    expect(c.beat).toBe(0);
  });

  it('speed scales the clock', () => {
    const { c, run } = setup('C4 D4', { speed: 2 });
    run(1);
    expect(c.beat).toBeCloseTo(-2, 6);
  });
});

describe('early press', () => {
  it('nothing: ignored before the window, counted on time inside it', () => {
    const { session, c, run, play } = setup('C4 D4', { early: 'nothing' });
    run(3.5); // C4 arrives in 0.5 s
    expect(play('C4')).toBe('ignored');
    expect(session.position).toBe(0);
    run(0.35); // 0.15 s early: inside ±0.2 s
    expect(play('C4')).toBe('step');
    expect(c.stats).toEqual({ early: 0, ontime: 1, late: 0, missed: 0 });
  });

  it('miss: too early skips the step as missed', () => {
    const { session, c, run, play, missed } = setup('C4 D4', { early: 'miss' });
    run(3.5);
    expect(play('C4')).toBe('missed');
    expect(session.position).toBe(1);
    expect(c.stats.missed).toBe(1);
    expect(missed).toEqual([[nameToMidi('C4')]]);
  });

  it('catch-up: counted as early and the clock speeds up to the next step', () => {
    const { c, run, play } = setup('C4 D4 E4', { early: 'catchup' });
    run(2); // beat -2: C4 is 2 s away
    expect(play('C4')).toBe('step');
    expect(c.stats.early).toBe(1);
    run(1); // at tempo alone it would be at -1
    expect(c.beat).toBeGreaterThan(-0.6);
  });

  it('wrong keys are mistakes whatever the timing', () => {
    const { session, run, play } = setup('C4 D4');
    run(1);
    expect(play('F#4')).toBe('wrong');
    expect(session.mistakes).toBe(1);
  });
});

describe('late note', () => {
  it('wait: holds at the keys indefinitely; a late press counts as late', () => {
    const { session, c, run, play } = setup('C4 D4', { late: 'wait' });
    run(4 + 3);
    expect(c.beat).toBe(0);
    expect(c.moving).toBe(false); // nothing to animate while waiting
    expect(play('C4')).toBe('step');
    expect(c.stats.late).toBe(1);
    expect(session.position).toBe(1);
  });

  it('wait 1 beat: holds one beat, then the step is missed and rolling resumes', () => {
    const { session, c, run, missed } = setup('C4 D4 E4', { late: 'wait1' });
    run(4 + 0.9);
    expect(c.beat).toBe(0);
    expect(session.position).toBe(0);
    run(0.2);
    expect(session.position).toBe(1);
    expect(missed.length).toBe(1);
    run(0.5);
    expect(c.beat).toBeGreaterThan(0.3); // rolling towards D4 at beat 1
  });

  it('miss: never stops; the step is missed once its window has closed', () => {
    const { session, c, run } = setup('C4 D4 E4', { late: 'miss', windowS: 0.2 });
    run(4 + 0.15);
    expect(session.position).toBe(0);
    expect(c.beat).toBeGreaterThan(0.1);
    run(0.1);
    expect(session.position).toBe(1);
    expect(c.stats.missed).toBe(1);
  });

  it('miss: a press inside the window after arrival counts as on time', () => {
    const { run, play, c } = setup('C4 D4', { late: 'miss' });
    run(4 + 0.1);
    expect(play('C4')).toBe('step');
    expect(c.stats.ontime).toBe(1);
  });

  it('a half-played chord that runs out counts its unplayed notes as missed', () => {
    const { c, run, play } = setup('C4+E4+G4 C5', { late: 'wait1' });
    run(4);
    expect(play('E4')).toBe('partial');
    run(1.1);
    expect(c.stats.missed).toBe(2);
  });
});

describe('waiting without frames', () => {
  it('a step that waited with the animation stopped is still judged late', () => {
    const { c, run, idle, play } = setup('C4 D4', { late: 'wait' });
    run(4.02); // arrives (one frame of float slack); the app then stops animating
    expect(c.moving).toBe(false);
    idle(1.5);
    expect(play('C4')).toBe('step');
    expect(c.stats.late).toBe(1);
  });

  it('catch-up arriving at a step starts its wait', () => {
    const { c, run, idle, play } = setup('C4 D4', { early: 'catchup', late: 'wait' });
    play('C4');            // far early
    run(3);                // catches up to D4 and waits
    expect(c.beat).toBe(1);
    idle(1);
    expect(play('D4')).toBe('done');
    expect(c.stats).toMatchObject({ early: 1, late: 1 });
  });
});

describe('microphone latency', () => {
  it('a note heard 0.15 s after it was struck is judged at the strike', () => {
    const { run, play, c } = setup('C4 D4', { early: 'nothing', late: 'wait' });
    run(4 + 0.3); // held 0.3 s: struck 0.15 s ago = 0.15 s late, inside ±0.2 s
    expect(play('C4', 0.15)).toBe('step');
    expect(c.stats.ontime).toBe(1);
  });
});

describe('calibration (lenient)', () => {
  it('accepts any time and never misses', () => {
    const { session, c, run, play } = setup('C4 D4', { early: 'miss', late: 'miss' });
    c.lenient = true;
    expect(play('C4')).toBe('step');
    run(10);
    expect(session.position).toBe(1);
    expect(c.stats.missed).toBe(0);
  });
});

describe('restart', () => {
  it('resets stats and rolls in again', () => {
    const { session, c, run, play } = setup('C4 D4', { late: 'wait' });
    run(5);
    play('C4');
    session.restart();
    c.restart();
    expect(c.beat).toBe(-4);
    expect(c.stats).toEqual({ early: 0, ontime: 0, late: 0, missed: 0 });
  });
});

describe('quick successive presses', () => {
  it('a step played right after the previous one, before the next frame, is judged against its own arrival', () => {
    const { run, play, c } = setup('C4:0.25 D4', { early: 'nothing', late: 'wait', windowS: 0.4 });
    run(4 + 2); // held 2 s on C4
    expect(play('C4')).toBe('step');   // 2 s late
    // D4 is 0.25 beat = 0.25 s after C4's arrival: inside ±0.4 s, not judged with C4's 2 s wait.
    expect(play('D4')).toBe('done');
    expect(c.stats).toEqual({ early: 0, ontime: 1, late: 1, missed: 0 });
  });
});

describe('dragging the notes', () => {
  it('stops the clock, follows the finger, and continues from the first step at the keys', () => {
    const { session, c, run, play } = setup('C4 D4 E4 F4 G4', { late: 'wait' });
    run(4.02);
    play('C4');            // one mistake-free note; counts are kept
    c.scrubStart();
    c.scrubTo(2.5);
    run(1);
    expect(c.beat).toBe(2.5); // no rolling while dragging
    c.scrubEnd();
    expect(session.position).toBe(3); // F4 at beat 3 is the first step at/after 2.5
    run(0.25);
    expect(c.beat).toBeCloseTo(2.75, 6); // rolls on at tempo
    expect(c.stats.ontime).toBe(1);
  });

  it('dragging back re-opens earlier steps, clamped to the lead-in', () => {
    const { session, c, run, play } = setup('C4 D4 E4', { late: 'wait' });
    run(4.02);
    play('C4'); play('D4');
    c.scrubStart();
    c.scrubTo(-100);
    expect(c.beat).toBe(-4);
    c.scrubEnd();
    expect(session.position).toBe(0);
  });
});

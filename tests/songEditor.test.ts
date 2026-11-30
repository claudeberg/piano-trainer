import { describe, it, expect } from 'vitest';
import { SongEditor, snap, MIN_DUR } from '../src/music/songEditor';
import {
  fromRecording, toSong, exportMidi, importMidi, toTimed, CHORD_S, type UserSong,
} from '../src/music/userSongs';
import { buildSteps } from '../src/music/score';
import { readMidi, writeMidi } from '../src/music/midiFile';

const empty = (): UserSong => ({ id: 'user-t', title: 'T', bpm: 100, beatsPerBar: 4, notes: [] });
const pitches = (ed: SongEditor) => ed.notes.map((n) => [n.midi, n.start, n.dur]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);

describe('snap', () => {
  it('rounds to the grid and makes triplet positions compare equal', () => {
    expect(snap(0.9, 1)).toBe(1);
    expect(snap(0.3, 0)).toBe(0.3);
    expect(snap(1 / 3 + 1 / 3, 1 / 3)).toBe(snap(2 / 3, 1 / 3));
  });
});

describe('step input', () => {
  it('advances the cursor per chord and groups held keys into one chord', () => {
    const ed = new SongEditor(empty());
    ed.stepPress(60, false, 1);
    ed.stepPress(64, true, 1);   // held with C: same chord
    ed.stepPress(67, false, 0.5);
    expect(pitches(ed)).toEqual([[60, 0, 1], [64, 0, 1], [67, 1, 0.5]]);
    expect(ed.cursor).toBe(1.5);
    expect(ed.selection.map((n) => n.midi)).toEqual([67]);
  });

  it('a rest moves the cursor without a note', () => {
    const ed = new SongEditor(empty());
    ed.stepPress(60, false, 1);
    ed.rest(2);
    ed.stepPress(62, false, 1);
    expect(pitches(ed)).toEqual([[60, 0, 1], [62, 3, 1]]);
  });

  it('deleting the chord just entered steps the cursor back', () => {
    const ed = new SongEditor(empty());
    ed.stepPress(60, false, 1);
    ed.stepPress(62, false, 1);
    ed.deleteSelected();
    expect(ed.cursor).toBe(1);
    expect(pitches(ed)).toEqual([[60, 0, 1]]);
  });

  it('the same key at the same position is not added twice', () => {
    const ed = new SongEditor(empty());
    ed.addNote(60, 0, 1);
    ed.addNote(60, 0, 1);
    expect(ed.notes).toHaveLength(1);
  });

  it('chords entered by step input are one practice step', () => {
    const ed = new SongEditor(empty());
    ed.stepPress(48, false, 1 / 3);
    ed.stepPress(64, true, 1 / 3);
    ed.stepPress(50, false, 1 / 3);
    ed.stepPress(65, true, 1 / 3);
    const steps = buildSteps(toSong(ed.song).events, new Set(['L', 'R']));
    expect(steps.map((s) => s.events.map((e) => e.midi))).toEqual([[48, 64], [50, 65]]);
  });
});

describe('live take', () => {
  it('adds notes as played, grows held ones, and is one undo step', () => {
    const ed = new SongEditor(empty());
    ed.addNote(55, 0, 1);
    ed.beginTake();
    const a = ed.takeNote(60, 1);
    const b = ed.takeNote(64, 1);
    ed.takeHold([[a, 0.5], [b, 0.5]]);
    ed.takeHold([[a, 2]]);
    ed.endTake();
    expect(pitches(ed)).toEqual([[55, 0, 1], [60, 1, 2], [64, 1, 0.5]]);
    expect(ed.selection.map((n) => n.midi)).toEqual([60, 64]);
    ed.undo();
    expect(pitches(ed)).toEqual([[55, 0, 1]]);
  });

  it('a take with nothing played leaves no undo step', () => {
    const ed = new SongEditor(empty());
    ed.beginTake();
    ed.endTake();
    expect(ed.canUndo).toBe(false);
  });
});

describe('undo / redo', () => {
  it('undoes and redoes edits, restoring the selection', () => {
    const ed = new SongEditor(empty());
    ed.stepPress(60, false, 1);
    ed.stepPress(62, false, 1);
    ed.transpose(12);
    expect(pitches(ed)).toEqual([[60, 0, 1], [74, 1, 1]]);
    ed.undo();
    expect(pitches(ed)).toEqual([[60, 0, 1], [62, 1, 1]]);
    expect(ed.selection.map((n) => n.midi)).toEqual([62]);
    ed.undo();
    expect(pitches(ed)).toEqual([[60, 0, 1]]);
    ed.redo();
    ed.redo();
    expect(pitches(ed)).toEqual([[60, 0, 1], [74, 1, 1]]);
    expect(ed.canRedo).toBe(false);
  });

  it('a drag is one undo step; a drag that changed nothing is none and keeps redo', () => {
    const ed = new SongEditor(empty());
    ed.addNote(60, 0, 1);
    ed.undo();
    ed.redo();
    ed.dragStart(); ed.dragEnd();               // tap without moving
    expect(ed.canRedo).toBe(false);             // redo was used up by redo() above
    ed.addNote(62, 2, 1);
    ed.undo();
    ed.dragStart(); ed.dragEnd();
    expect(ed.canRedo).toBe(true);              // tap kept the redo
    ed.selectOnly(ed.notes[0].id);
    ed.dragStart();
    ed.dragMove(0.5, 1); ed.dragMove(1, 2); ed.dragMove(2, 3);
    ed.dragEnd();
    expect(pitches(ed)).toEqual([[63, 2, 1]]);
    ed.undo();
    expect(pitches(ed)).toEqual([[60, 0, 1]]);
  });
});

describe('selection edits', () => {
  const three = () => {
    const ed = new SongEditor(empty());
    ed.stepPress(60, false, 1);
    ed.stepPress(64, false, 1);
    ed.stepPress(67, false, 2);
    return ed;
  };

  it('drag moves from the original positions, never below beat 0 or off the piano', () => {
    const ed = three();
    ed.selectAll();
    ed.dragStart();
    ed.dragMove(-5, 100);
    ed.dragEnd();
    // Clamped: earliest note stays at 0; highest note (67) stops at C8 = 108.
    expect(pitches(ed)).toEqual([[101, 0, 1], [105, 1, 1], [108, 2, 2]]);
  });

  it('resize changes every selected length by the same amount, not below the minimum', () => {
    const ed = three();
    ed.selectAll();
    ed.dragStart();
    ed.dragResize(-1.5);
    ed.dragEnd();
    expect(ed.notes.map((n) => n.dur)).toEqual([MIN_DUR, MIN_DUR, 0.5]);
  });

  it('copy and paste at the cursor keeps spacing; the cursor moves past the paste', () => {
    const ed = three();
    ed.selectRect(0, 1.5, 0, 127, false); // first two notes
    ed.copy();
    ed.setCursor(8);
    ed.paste();
    expect(pitches(ed).slice(3)).toEqual([[60, 8, 1], [64, 9, 1]]);
    expect(ed.cursor).toBe(10);
  });

  it('duplicate places the copy after the selection, span rounded up to the grid', () => {
    const ed = three();
    ed.selectRect(0, 0.5, 0, 127, false); // first note: 1 beat
    ed.duplicate(4);
    expect(pitches(ed)).toContainEqual([60, 4, 1]);
    expect(ed.selection.map((n) => n.start)).toEqual([4]);
  });

  it('transpose refuses to leave the piano', () => {
    const ed = three();
    ed.selectAll();
    expect(ed.transpose(48)).toBe(false);
    expect(pitches(ed)[2][0]).toBe(67);
  });

  it('quantize snaps starts and lengths (whole song when nothing is selected)', () => {
    const ed = new SongEditor({ ...empty(), notes: [
      { id: 1, midi: 60, start: 0.1, dur: 0.9, vel: 90, hand: 'R' },
      { id: 2, midi: 62, start: 1.2, dur: 0.1, vel: 90, hand: 'R' },
    ] });
    ed.quantize(0.5);
    expect(pitches(ed)).toEqual([[60, 0, 1], [62, 1, 0.5]]);
  });

  it('marquee selects notes overlapping the rectangle; add keeps the old selection', () => {
    const ed = three();
    ed.selectRect(0.5, 0.6, 59, 61, false);
    expect(ed.selection.map((n) => n.midi)).toEqual([60]);
    ed.selectRect(2.5, 3, 0, 127, true);
    expect(ed.selection.map((n) => n.midi)).toEqual([60, 67]);
  });
});

describe('recordings and MIDI files', () => {
  it('a recording becomes beats; near-simultaneous onsets become one chord', () => {
    const notes = fromRecording([
      { midi: 64, start: 2.03, duration: 0.4, velocity: 80 },
      { midi: 48, start: 2.0, duration: 0.9, velocity: 70 },
      { midi: 67, start: 2.0 + CHORD_S + 0.01, duration: 0.4, velocity: 80 },
    ], 120);
    expect(notes.map((n) => [n.midi, n.start, n.hand])).toEqual([[48, 0, 'L'], [64, 0, 'R'], [67, 0.12, 'R']]);
    expect(notes[0].dur).toBeCloseTo(1.8, 6);
  });

  it('writes the song tempo, so beats survive a MIDI round trip at any tempo', () => {
    const u: UserSong = { ...empty(), bpm: 90, notes: [
      { id: 1, midi: 60, start: 0, dur: 1, vel: 100, hand: 'R' },
      { id: 2, midi: 43, start: 1.5, dur: 0.5, vel: 64, hand: 'L' },
    ] };
    const back = importMidi(exportMidi(u), 'x');
    expect(back.bpm).toBe(90);
    expect(back.notes.map((n) => [n.midi, n.start, n.dur, n.vel])).toEqual([[60, 0, 1, 100], [43, 1.5, 0.5, 64]]);
    // Seconds also agree with the song's tempo, to the format's resolution: SMF
    // stores tempo as whole microseconds per beat (90 BPM -> 666 667 us), so
    // the error is under 0.5 us per beat; 5 us covers these few beats.
    const secs = readMidi(exportMidi(u)).map((n) => n.start);
    const want = toTimed(u).map((n) => n.start).sort((a, b) => a - b);
    secs.forEach((t, i) => expect(Math.abs(t - want[i])).toBeLessThan(5e-6));
  });

  it('writeMidi defaults to 120 BPM', () => {
    const secs = readMidi(writeMidi([{ midi: 60, start: 1.5, duration: 0.5, velocity: 90 }]));
    expect(secs[0].start).toBeCloseTo(1.5, 6);
  });
});

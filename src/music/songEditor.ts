// Editing operations on a user song, independent of the UI. Every operation
// that changes notes records an undo snapshot first. Drags record one
// snapshot at the start and apply offsets from the notes' original positions,
// so a drag is one undo step and rounding never accumulates.
import {
  clean, handFor, songEnd, DEFAULT_VELOCITY, LOWEST, HIGHEST,
  type EditNote, type UserSong,
} from './userSongs';
import type { Hand } from './score';

/** Shortest note: a 64th note, in beats. */
export const MIN_DUR = 1 / 16;
const MAX_UNDO = 200;

interface Snapshot { notes: EditNote[]; selected: number[]; cursor: number }

/** Round to the grid; grid 0 means no snapping. */
export function snap(beat: number, grid: number): number {
  return clean(grid > 0 ? Math.round(beat / grid) * grid : beat);
}

export class SongEditor {
  readonly selected = new Set<number>();
  /** Step-input position in beats. */
  cursor = 0;
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private clipboard: Omit<EditNote, 'id'>[] = [];
  private nextId: number;
  private drag: Map<number, EditNote> | null = null;
  /** State before the drag; recorded for undo on the drag's first change. */
  private dragBefore: Snapshot | null = null;
  private chordStart = 0;

  constructor(readonly song: UserSong, private readonly onChange: () => void = () => {}) {
    this.nextId = song.notes.reduce((m, n) => Math.max(m, n.id), 0) + 1;
  }

  get notes(): readonly EditNote[] { return this.song.notes; }
  get selection(): EditNote[] { return this.song.notes.filter((n) => this.selected.has(n.id)); }
  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }
  get end(): number { return songEnd(this.song.notes); }

  // ---- history ----
  private snapshot(): Snapshot {
    return { notes: this.song.notes.map((n) => ({ ...n })), selected: [...this.selected], cursor: this.cursor };
  }

  private restore(s: Snapshot): void {
    this.song.notes = s.notes;
    this.selected.clear();
    for (const id of s.selected) this.selected.add(id);
    this.cursor = s.cursor;
  }

  /** Record the state before a change. */
  private checkpoint(before: Snapshot = this.snapshot()): void {
    this.undoStack.push(before);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  private changed(): void { this.onChange(); }

  undo(): void {
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(this.snapshot());
    this.restore(s);
    this.changed();
  }

  redo(): void {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(this.snapshot());
    this.restore(s);
    this.changed();
  }

  // ---- selection (not undoable, like in DAWs) ----
  selectOnly(id: number): void { this.selected.clear(); this.selected.add(id); this.changed(); }
  toggle(id: number): void {
    if (!this.selected.delete(id)) this.selected.add(id);
    this.changed();
  }
  selectAll(): void { for (const n of this.song.notes) this.selected.add(n.id); this.changed(); }
  selectNone(): void { this.selected.clear(); this.changed(); }
  /** Notes overlapping beats [t0, t1] with pitch in [m0, m1]. */
  selectRect(t0: number, t1: number, m0: number, m1: number, add: boolean): void {
    if (!add) this.selected.clear();
    for (const n of this.song.notes) {
      if (n.midi >= m0 && n.midi <= m1 && n.start <= t1 && n.start + n.dur >= t0) this.selected.add(n.id);
    }
    this.changed();
  }
  /** These notes, added to the selection or as the new selection. */
  selectIds(ids: Iterable<number>, add: boolean): void {
    if (!add) this.selected.clear();
    for (const id of ids) this.selected.add(id);
    this.changed();
  }
  setCursor(beat: number): void { this.cursor = Math.max(0, clean(beat)); this.changed(); }

  // ---- adding ----
  /** Adds a note unless the same key already starts there; returns its id. */
  private insert(midi: number, start: number, dur: number, vel = DEFAULT_VELOCITY, hand: Hand = handFor(midi)): number {
    start = clean(Math.max(0, start));
    const same = this.song.notes.find((n) => n.midi === midi && n.start === start);
    if (same) return same.id;
    const id = this.nextId++;
    this.song.notes.push({ id, midi, start, dur: clean(Math.max(MIN_DUR, dur)), vel, hand });
    return id;
  }

  addNote(midi: number, start: number, dur: number): void {
    this.checkpoint();
    this.selectOnlySilently(this.insert(midi, start, dur));
    this.changed();
  }

  private selectOnlySilently(id: number): void { this.selected.clear(); this.selected.add(id); }

  /**
   * Step input. A key pressed while no other key is held starts a new chord at
   * the cursor and moves the cursor on by `len`; keys pressed while one is held
   * join that chord. The notes of the chord are selected.
   */
  stepPress(midi: number, othersHeld: boolean, len: number): void {
    this.checkpoint();
    if (!othersHeld) {
      this.chordStart = this.cursor;
      this.cursor = clean(this.cursor + len);
      this.selected.clear();
    }
    this.selected.add(this.insert(midi, this.chordStart, len));
    this.changed();
  }

  /** Step input rest: move the cursor on without a note. */
  rest(len: number): void {
    this.cursor = clean(this.cursor + len);
    this.selected.clear();
    this.changed();
  }

  // ---- live recording (a "take") ----
  private takeBefore: Snapshot | null = null;

  /** Start a take: the whole take becomes one undo step (none if nothing is played). */
  beginTake(): void {
    this.takeBefore = this.snapshot();
    this.selected.clear();
    this.changed();
  }

  /** A key went down during the take; returns the new note's id. Its length grows via takeHold. */
  takeNote(midi: number, start: number, vel = DEFAULT_VELOCITY): number {
    if (this.takeBefore) { this.checkpoint(this.takeBefore); this.takeBefore = null; }
    const id = this.insert(midi, start, MIN_DUR, vel);
    this.selected.add(id);
    this.changed();
    return id;
  }

  /** Set the lengths of notes being held: [id, beats] pairs, one change notification. */
  takeHold(lengths: Iterable<[number, number]>): void {
    for (const [id, dur] of lengths) {
      const n = this.song.notes.find((x) => x.id === id);
      if (n) n.dur = clean(Math.max(MIN_DUR, dur));
    }
    this.changed();
  }

  endTake(): void { this.takeBefore = null; }

  // ---- changing the selection ----
  deleteSelected(): void {
    const sel = this.selection;
    if (!sel.length) return;
    this.checkpoint();
    // Deleting what step input just entered steps the cursor back, like backspace.
    const first = Math.min(...sel.map((n) => n.start));
    if (Math.abs(this.cursor - Math.max(...sel.map((n) => n.start + n.dur))) < 1e-9) this.cursor = first;
    this.song.notes = this.song.notes.filter((n) => !this.selected.has(n.id));
    this.selected.clear();
    this.changed();
  }

  copy(): void {
    const sel = this.selection;
    if (!sel.length) return;
    const t0 = Math.min(...sel.map((n) => n.start));
    this.clipboard = sel.map(({ id: _, ...n }) => ({ ...n, start: clean(n.start - t0) }));
  }

  cut(): void { this.copy(); this.deleteSelected(); }

  get canPaste(): boolean { return this.clipboard.length > 0; }

  /** Paste at the cursor; the cursor moves to the end of the pasted notes. */
  paste(): void {
    if (!this.clipboard.length) return;
    this.checkpoint();
    this.selected.clear();
    for (const n of this.clipboard) this.selected.add(this.insert(n.midi, this.cursor + n.start, n.dur, n.vel, n.hand));
    this.cursor = clean(this.cursor + Math.max(...this.clipboard.map((n) => n.start + n.dur)));
    this.changed();
  }

  /** Copy of the selection right after it; its span is rounded up to the grid. The copy is selected. */
  duplicate(grid: number): void {
    const sel = this.selection;
    if (!sel.length) return;
    this.checkpoint();
    const t0 = Math.min(...sel.map((n) => n.start));
    let span = Math.max(...sel.map((n) => n.start + n.dur)) - t0;
    if (grid > 0) span = Math.ceil(span / grid - 1e-9) * grid;
    this.selected.clear();
    for (const n of sel) this.selected.add(this.insert(n.midi, n.start + span, n.dur, n.vel, n.hand));
    this.changed();
  }

  /** False (and no change) if any note would leave the piano's range. */
  transpose(semitones: number): boolean {
    const sel = this.selection;
    if (!sel.length || sel.some((n) => n.midi + semitones < LOWEST || n.midi + semitones > HIGHEST)) return false;
    this.checkpoint();
    for (const n of sel) n.midi += semitones;
    this.changed();
    return true;
  }

  /** Starts and lengths to the grid; the whole song if nothing is selected. */
  quantize(grid: number): void {
    if (!(grid > 0)) return;
    const notes = this.selected.size ? this.selection : this.song.notes;
    if (!notes.length) return;
    this.checkpoint();
    for (const n of notes) {
      n.start = snap(n.start, grid);
      n.dur = clean(Math.max(grid, snap(n.dur, grid)));
    }
    this.changed();
  }

  setHand(hand: Hand): void { this.setField((n) => { n.hand = hand; }); }
  setVelocity(vel: number): void { this.setField((n) => { n.vel = Math.max(1, Math.min(127, Math.round(vel))); }); }

  private setField(f: (n: EditNote) => void): void {
    const sel = this.selection;
    if (!sel.length) return;
    this.checkpoint();
    sel.forEach(f);
    this.changed();
  }

  // ---- dragging the selection ----
  dragStart(): void {
    this.drag = new Map(this.selection.map((n) => [n.id, { ...n }]));
    this.dragBefore = this.snapshot();
  }

  private dragChange(): void {
    if (this.dragBefore) { this.checkpoint(this.dragBefore); this.dragBefore = null; }
  }

  /** Move by beats and semitones from where the drag started; pitch stays on the piano. */
  dragMove(beats: number, semitones: number): void {
    if (!this.drag) return;
    const orig = [...this.drag.values()];
    const lo = Math.min(...orig.map((n) => n.midi)), hi = Math.max(...orig.map((n) => n.midi));
    semitones = Math.max(LOWEST - lo, Math.min(HIGHEST - hi, semitones));
    beats = Math.max(-Math.min(...orig.map((n) => n.start)), beats);
    if (beats !== 0 || semitones !== 0) this.dragChange();
    for (const n of this.selection) {
      const o = this.drag.get(n.id)!;
      n.start = clean(o.start + beats);
      n.midi = o.midi + semitones;
    }
    this.changed();
  }

  /** Lengthen or shorten every selected note by the same amount. */
  dragResize(beats: number): void {
    if (!this.drag) return;
    if (beats !== 0) this.dragChange();
    for (const n of this.selection) n.dur = clean(Math.max(MIN_DUR, this.drag.get(n.id)!.dur + beats));
    this.changed();
  }

  /** A drag that changed nothing leaves no undo step and keeps redo. */
  dragEnd(): void {
    this.drag = null;
    this.dragBefore = null;
  }
}

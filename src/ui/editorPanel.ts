import { SongEditor, snap } from '../music/songEditor';
import { exportMidi, importMidi, toTimed, LOWEST, HIGHEST, CHORD_S, type UserSong } from '../music/userSongs';
import { Player } from '../audio/player';
import type { Synth } from '../audio/synth';
import { PianoRoll } from './pianoRoll';
import { rangeFor } from './layout';
import { download, fileStamp } from './download';

/** Snap values in beats (quarter notes); 0 = no snapping. T = triplet. */
const GRIDS: [string, number][] = [
  ['1/1', 4], ['1/2', 2], ['1/4', 1], ['1/8', 0.5], ['1/16', 0.25],
  ['1/8T', 1 / 3], ['1/16T', 1 / 6], ['Off', 0],
];
/** Note lengths for step input and double tap, in beats. */
const LENGTHS: [string, number][] = [
  ['1/1', 4], ['1/2.', 3], ['1/2', 2], ['1/4.', 1.5], ['1/4', 1], ['1/8.', 0.75],
  ['1/8', 0.5], ['1/16', 0.25], ['1/8T', 1 / 3], ['1/16T', 1 / 6],
];
/** Range shown when a song is opened: C3..B5 plus whatever the song uses. */
const DEFAULT_LOW = 48, DEFAULT_HIGH = 83;
const MIN_KEYS = 24;
/** Saving is deferred while dragging; this is the delay after the last change. */
const SAVE_DELAY_MS = 300;

export interface EditorHost {
  synth(): Synth;
  /** Persist the song (it is already in the host's list). */
  save(song: UserSong): void;
  /** A new song from an imported file; the host adds it and calls open(). */
  imported(song: UserSong): void;
  deleted(song: UserSong): void;
  closed(song: UserSong): void;
  /** The on-screen keyboard must show the same keys as the roll. */
  setKeys(low: number, high: number): void;
  error(msg: string | null): void;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class EditorPanel {
  private editor: SongEditor | null = null;
  private roll: PianoRoll | null = null;
  private player: Player | null = null;
  private low = DEFAULT_LOW;
  private high = DEFAULT_HIGH;
  private grid = 1;
  private length = 1;
  private multi = false;
  private held = new Set<number>();
  private saveTimer = 0;
  /** Live take: notes are added as keys go down and grow while held. */
  private rec: {
    /** performance.now() of the first note; null until something is played. */
    t0: number | null;
    /** Beat of the green line when recording started: the first note lands here. */
    startBeat: number;
    held: Map<number, { id: number; start: number }>;
    /** Onset that later notes within CHORD_S join (so a chord is one practice step). */
    chord: { ms: number; beat: number } | null;
    /** Notes of this take. */
    ids: Set<number>;
    raf: number;
  } | null = null;

  constructor(private readonly host: EditorHost) {
    const grid = $<HTMLSelectElement>('edGrid'), len = $<HTMLSelectElement>('edLen');
    GRIDS.forEach(([name], i) => grid.add(new Option(name, String(i))));
    LENGTHS.forEach(([name], i) => len.add(new Option(name, String(i))));
    grid.value = String(GRIDS.findIndex(([, v]) => v === this.grid));
    len.value = String(LENGTHS.findIndex(([, v]) => v === this.length));
    grid.addEventListener('change', () => { this.grid = GRIDS[+grid.value][1]; this.roll?.setGrid(this.grid); });
    len.addEventListener('change', () => { this.length = LENGTHS[+len.value][1]; });

    const on = (id: string, f: () => void) => $(id).addEventListener('click', () => { if (this.editor) f(); });
    on('edDone', () => this.close());
    on('edUndo', () => this.ed.undo());
    on('edRedo', () => this.ed.redo());
    on('edPlay', () => this.togglePlay());
    on('edRec', () => (this.rec ? this.stopRecording() : this.startRecording()));
    on('edMulti', () => { this.multi = !this.multi; this.roll!.setMulti(this.multi); this.refresh(); });
    on('edAll', () => this.ed.selectAll());
    on('edRest', () => { this.ed.rest(this.length); this.roll!.ensureVisible(this.ed.cursor); });
    on('edCut', () => this.ed.cut());
    on('edCopy', () => { this.ed.copy(); this.refresh(); });
    on('edPaste', () => { this.ed.paste(); this.roll!.ensureVisible(this.ed.cursor); });
    on('edDup', () => this.ed.duplicate(this.grid));
    on('edDel', () => this.ed.deleteSelected());
    on('edOctDown', () => this.transpose(-12));
    on('edDown', () => this.transpose(-1));
    on('edUp', () => this.transpose(1));
    on('edOctUp', () => this.transpose(12));
    on('edQuant', () => this.ed.quantize(this.grid));
    on('edHandL', () => this.ed.setHand('L'));
    on('edHandR', () => this.ed.setHand('R'));
    on('edKeysDown', () => this.shiftKeys(-12));
    on('edKeysUp', () => this.shiftKeys(12));
    on('edKeysLess', () => this.resizeKeys(-12));
    on('edKeysMore', () => this.resizeKeys(12));
    on('edExport', () => download(exportMidi(this.ed.song), 'audio/midi', `${fileStamp(this.ed.song.title)}.mid`));
    on('edImport', () => $<HTMLInputElement>('edFile').click());
    on('edDelete', () => {
      const s = this.ed.song;
      if (!confirm(`Delete "${s.title}"? This cannot be undone.`)) return;
      this.teardown();
      this.host.deleted(s);
    });

    const vel = $<HTMLInputElement>('edVel');
    vel.addEventListener('input', () => { $('edVelVal').textContent = vel.value; });
    vel.addEventListener('change', () => this.editor?.setVelocity(+vel.value)); // on release: one undo step

    const title = $<HTMLInputElement>('edTitle');
    title.addEventListener('change', () => {
      if (!this.editor) return;
      this.ed.song.title = title.value.trim() || 'Untitled';
      this.saveSoon();
    });
    const number = (id: string, lo: number, hi: number, set: (v: number) => void) => {
      const el = $<HTMLInputElement>(id);
      el.addEventListener('change', () => {
        if (!this.editor) return;
        const v = Math.round(+el.value);
        if (Number.isFinite(v)) set(Math.max(lo, Math.min(hi, v)));
        this.refresh();
        this.saveSoon();
      });
    };
    number('edBpm', 20, 300, (v) => { this.ed.song.bpm = v; });
    number('edBeats', 1, 12, (v) => { this.ed.song.beatsPerBar = v; this.roll?.invalidate(); });

    $<HTMLInputElement>('edFile').addEventListener('change', async (e) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      input.value = '';
      if (!file) return;
      try {
        this.host.imported(importMidi(new Uint8Array(await file.arrayBuffer()), file.name.replace(/\.midi?$/i, '')));
        this.host.error(null);
      } catch (err) {
        this.host.error(`Could not read ${file.name}: ${(err as Error).message}`);
      }
    });

    document.addEventListener('keydown', (e) => this.shortcut(e));
  }

  get active(): boolean { return this.editor !== null; }
  private get ed(): SongEditor { return this.editor!; }

  open(song: UserSong, stage: HTMLElement): void {
    this.flushSave();
    this.teardown();
    this.editor = new SongEditor(song, () => { this.refresh(); this.saveSoon(); });
    // Green line after the last note, on the grid, so step input continues the song in time.
    this.editor.cursor = this.gridCeil(this.editor.end);
    this.roll?.el.remove();
    this.roll = new PianoRoll(this.editor, () => this.length, (m) => this.preview(m));
    this.roll.setGrid(this.grid);
    this.roll.setMulti(this.multi);
    stage.prepend(this.roll.el);
    const [lo, hi] = rangeFor([...song.notes.map((n) => n.midi), DEFAULT_LOW, DEFAULT_HIGH]);
    this.setKeys(lo, hi);
    $<HTMLInputElement>('edTitle').value = song.title;
    this.refresh();
    requestAnimationFrame(() => this.roll?.ensureVisible(this.editor?.cursor ?? 0));
  }

  close(): void {
    if (!this.editor) return;
    this.flushSave();
    const s = this.editor.song;
    this.teardown();
    this.host.closed(s);
  }

  private teardown(): void {
    this.stopRecording();
    this.stopPlayback();
    clearTimeout(this.saveTimer);
    this.editor = null;
    this.held.clear();
    this.roll?.el.remove();
    this.roll = null;
  }

  /** Step input from the on-screen keyboard (the host plays the sound). */
  keyDown(midi: number): void {
    if (!this.editor) return;
    if (this.rec) { this.recordDown(midi); return; }
    this.ed.stepPress(midi, this.held.size > 0, this.length);
    this.held.add(midi);
    this.roll!.ensureVisible(this.ed.cursor);
  }

  keyUp(midi: number): void {
    this.held.delete(midi);
    const h = this.rec?.held.get(midi);
    if (!h || this.rec?.t0 == null) return;
    this.rec.held.delete(midi);
    this.ed.takeHold([[h.id, this.beatAt(performance.now()) - h.start]]);
  }

  // ---- live recording ----
  startRecording(): void {
    if (!this.editor || this.rec) return;
    this.stopPlayback();
    this.ed.beginTake();
    this.rec = { t0: null, startBeat: this.ed.cursor, held: new Map(), chord: null, ids: new Set(), raf: 0 };
    this.roll?.ensureVisible(this.ed.cursor);
    const frame = () => {
      const r = this.rec;
      if (!r) return;
      if (r.t0 !== null) {
        const now = this.beatAt(performance.now());
        if (r.held.size) this.ed.takeHold([...r.held.values()].map((h) => [h.id, now - h.start] as [number, number]));
        this.roll?.setPlayhead(now);
      }
      r.raf = requestAnimationFrame(frame);
    };
    this.rec.raf = requestAnimationFrame(frame);
    this.refresh();
  }

  stopRecording(): void {
    const r = this.rec;
    if (!r || !this.editor) return;
    cancelAnimationFrame(r.raf);
    if (r.t0 !== null) {
      const now = this.beatAt(performance.now());
      this.ed.takeHold([...r.held.values()].map((h) => [h.id, now - h.start] as [number, number]));
    }
    this.ed.endTake();
    this.rec = null;
    this.roll?.setPlayhead(null);
    // Green line after the take, on the grid, ready for the next one.
    const take = this.ed.notes.filter((n) => r.ids.has(n.id));
    if (take.length) this.ed.setCursor(this.gridCeil(Math.max(...take.map((n) => n.start + n.dur))));
    this.refresh();
  }

  /** Beat of a moment in the take; the clock starts at the first note. */
  private beatAt(ms: number): number {
    const r = this.rec!;
    return r.startBeat + ((ms - (r.t0 ?? ms)) / 1000) * (this.ed.song.bpm / 60);
  }

  private recordDown(midi: number): void {
    const r = this.rec!;
    const ms = performance.now();
    if (r.t0 === null) r.t0 = ms;
    let beat = this.beatAt(ms);
    if (r.chord && ms - r.chord.ms <= CHORD_S * 1000) beat = r.chord.beat;
    else r.chord = { ms, beat };
    const id = this.ed.takeNote(midi, beat);
    r.ids.add(id);
    r.held.set(midi, { id, start: beat });
  }

  /** Smallest grid position at or after the beat (the beat itself when snapping is off). */
  private gridCeil(beat: number): number {
    const g = this.grid || 1;
    return snap(Math.ceil(beat / g - 1e-9) * g, this.grid);
  }

  private preview(midi: number): void {
    const s = this.host.synth();
    s.noteOn(midi);
    window.setTimeout(() => s.noteOff(midi), 250);
  }

  private transpose(semitones: number): void {
    if (!this.ed.transpose(semitones)) return;
    const sel = this.ed.selection;
    if (sel.length === 1) this.preview(sel[0].midi);
    // Keep moved notes on screen.
    const lo = Math.min(this.low, ...sel.map((n) => n.midi)), hi = Math.max(this.high, ...sel.map((n) => n.midi));
    if (lo < this.low || hi > this.high) this.setKeys(...rangeFor([lo, hi, this.low, this.high]));
  }

  private setKeys(low: number, high: number): void {
    this.low = Math.max(LOWEST, low);
    this.high = Math.min(HIGHEST, high);
    this.roll?.setRange(this.low, this.high);
    this.host.setKeys(this.low, this.high);
    this.refresh();
  }

  /** Move the visible keys by an octave, keeping the span. */
  private shiftKeys(by: number): void {
    const span = this.high - this.low;
    const low = Math.max(LOWEST, Math.min(HIGHEST - span, this.low + by));
    this.setKeys(low, low + span);
  }

  private resizeKeys(by: number): void {
    const high = Math.max(this.low + MIN_KEYS - 1, Math.min(HIGHEST, this.high + by));
    this.setKeys(this.low, high);
  }

  private togglePlay(): void {
    if (this.rec) return;
    if (this.player?.playing) { this.stopPlayback(); return; }
    const song = this.ed.song;
    const spb = 60 / song.bpm;
    this.player ??= new Player(this.host.synth());
    // From the green line, or from the start when no note starts at or after it.
    const from = this.ed.notes.some((n) => n.start >= this.ed.cursor) ? this.ed.cursor : 0;
    this.player.play(toTimed(song), from * spb, (s) => this.roll?.setPlayhead(s / spb), () => {
      this.roll?.setPlayhead(null);
      this.refresh();
    });
    this.refresh();
  }

  private stopPlayback(): void { this.player?.stop(); }

  private shortcut(e: KeyboardEvent): void {
    if (!this.editor) return;
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key.toLowerCase();
    // Text fields keep all their keys. Other controls (Snap, Length, Velocity,
    // buttons) keep only plain keys they use; shortcuts with ⌘/ctrl still work,
    // so ⌘Z is not lost after touching a control.
    const t = e.target as HTMLElement;
    if (t.matches?.("input[type='text'], input[type='number'], textarea")) return;
    if (t.matches?.('select, input') && !mod && k !== 'escape') return;
    const run = (f: () => void) => { e.preventDefault(); f(); };
    if (mod && k === 'z') run(() => (e.shiftKey ? this.ed.redo() : this.ed.undo()));
    else if (mod && k === 'y') run(() => this.ed.redo());
    else if (mod && k === 'a') run(() => this.ed.selectAll());
    else if (mod && k === 'c') run(() => { this.ed.copy(); this.refresh(); });
    else if (mod && k === 'x') run(() => this.ed.cut());
    else if (mod && k === 'v') run(() => this.ed.paste());
    else if (mod && k === 'd') run(() => this.ed.duplicate(this.grid));
    else if (k === 'backspace' || k === 'delete') run(() => this.ed.deleteSelected());
    else if (k === 'escape') run(() => this.ed.selectNone());
    else if (k === ' ') run(() => (this.rec ? this.stopRecording() : this.togglePlay()));
    else if (k === 'r' && !mod) run(() => (this.rec ? this.stopRecording() : this.startRecording()));
    // Arrows follow the screen: pitch runs across (as on the keyboard), time runs up.
    else if (k === 'arrowleft' || k === 'arrowright') run(() => this.transpose((k === 'arrowright' ? 1 : -1) * (e.shiftKey ? 12 : 1)));
    else if ((k === 'arrowup' || k === 'arrowdown') && this.ed.selected.size) {
      run(() => {
        // Nudge by one snap step (a 1/16 when snapping is off); up is later.
        const step = (this.grid || 0.25) * (k === 'arrowup' ? 1 : -1);
        this.ed.dragStart();
        this.ed.dragMove(step, 0);
        this.ed.dragEnd();
      });
    }
  }

  private saveSoon(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.flushSave(), SAVE_DELAY_MS);
  }

  flushSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = 0;
    if (this.editor) this.host.save(this.editor.song);
  }

  private refresh(): void {
    if (!this.editor) return;
    const ed = this.editor;
    const sel = ed.selection;
    this.roll?.invalidate();
    $<HTMLButtonElement>('edUndo').disabled = !ed.canUndo;
    $<HTMLButtonElement>('edRedo').disabled = !ed.canRedo;
    $<HTMLButtonElement>('edPaste').disabled = !ed.canPaste;
    $<HTMLButtonElement>('edQuant').disabled = this.grid === 0 || !ed.notes.length;
    $<HTMLButtonElement>('edKeysLess').disabled = this.high - this.low + 1 <= MIN_KEYS;
    $<HTMLButtonElement>('edKeysDown').disabled = this.low <= LOWEST;
    $<HTMLButtonElement>('edKeysUp').disabled = this.high >= HIGHEST;
    $<HTMLButtonElement>('edKeysMore').disabled = this.high >= HIGHEST;
    for (const el of document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('.edtools [data-sel]')) el.disabled = sel.length === 0;
    $('edMulti').setAttribute('aria-pressed', String(this.multi));
    $('edPlay').textContent = this.player?.playing ? '■ Stop' : '▶ Playback';
    $<HTMLButtonElement>('edPlay').disabled = !!this.rec;
    $('edRec').textContent = this.rec ? '■ Stop' : '● Record';
    $('edRec').setAttribute('aria-pressed', String(!!this.rec));
    $<HTMLInputElement>('edBpm').value = String(ed.song.bpm);
    $<HTMLInputElement>('edBeats').value = String(ed.song.beatsPerBar);
    if (sel.length) {
      const v = Math.round(sel.reduce((s, n) => s + n.vel, 0) / sel.length);
      $<HTMLInputElement>('edVel').value = String(v);
      $('edVelVal').textContent = String(v);
    } else {
      $('edVelVal').textContent = '';
    }
    $('edInfo').textContent = this.rec
      ? (this.rec.t0 === null ? 'Recording: starts at your first note' : 'Recording…')
      : sel.length
      ? `${sel.length} selected`
      : ed.notes.length ? 'Play keys to add notes at the green line' : 'Play keys to add notes at the green line, or double-tap the grid';
  }
}

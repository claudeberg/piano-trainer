import type { KeyRect } from './layout';
import { SongEditor, snap } from '../music/songEditor';
import { midiParts, readMidi, type MidiPart } from '../music/midiFile';
import { midiToName } from '../music/notes';
import { exportMidi, importMidi, toTimed, LOWEST, HIGHEST, CHORD_S, type UserSong } from '../music/userSongs';
import { Player } from '../audio/player';
import type { Synth } from '../audio/synth';
import type { LiveEvent } from '../../vendor/piano-listener/src/nmf/liveTranscriber';
import type { RecordSource } from '../settings';
import { PianoRoll } from './pianoRoll';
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
const WHITE = new Set([0, 2, 4, 5, 7, 9, 11]);
const isWhite = (m: number) => WHITE.has(m % 12);
/** White keys from low to high inclusive. */
function whitesIn(low: number, high: number): number {
  let n = 0;
  for (let m = low; m <= high; m++) if (isWhite(m)) n++;
  return n;
}
/** Longest a selection is heard when selected (s): a big selection would play on. */
const SELECTION_PREVIEW_S = 2;
/** Saving is deferred while dragging; this is the delay after the last change. */
const SAVE_DELAY_MS = 300;

export interface EditorHost {
  synth(): Synth;
  /** Stage the edited song (the draft; it survives a reload). The song list is written only by saveSong. */
  save(song: UserSong): void;
  /** Save (⌘S): write the draft to the song list (a song not saved yet asks for a name). */
  saveSong(): void;
  /** The draft has changes that are not saved. */
  unsaved(): boolean;
  /** A new song from an imported file; the host adds it and calls open(). */
  imported(song: UserSong): void;
  deleted(song: UserSong): void;
  closed(song: UserSong): void;
  /**
   * The keys: the same keyboard as practice (key size, labels, strip). The host
   * shows the keys practice would show for these notes, and reports the keys
   * shown to keysShown() whenever they change (the roll lines up with them).
   */
  showSong(notes: readonly number[], first: readonly number[]): void;
  /** Move the keys shown by this many white keys (positive: higher); returns how many they moved (less at an end of the piano). */
  moveKeys(whites: number): number;
  /** Bring these notes into the keys shown, moving as little as possible. */
  keepVisible(notes: readonly number[]): void;
  error(msg: string | null): void;
  /**
   * Start transcribing the microphone live; notes arrive with performance.now()
   * times. Resolves false if the microphone is unavailable.
   */
  listen(onEvent: (e: LiveEvent, ms: number) => void): Promise<boolean>;
  stopListening(): void;
  /** What Record records: the screen keys or the piano (microphone). */
  recordSource(): RecordSource;
  /** Pressing keys adds notes at the green line (stored by the host). */
  addNotes(): boolean;
  setAddNotes(on: boolean): void;
  /** A note heard from the piano while listening starts or ends: light its key. */
  heard(midi: number, on: boolean): void;
  /** True while the app's own sound may be heard by the microphone (playback, screen keys). */
  soundingItself(): boolean;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export class EditorPanel {
  private editor: SongEditor | null = null;
  private roll: PianoRoll | null = null;
  private player: Player | null = null;
  /** Keys shown (from the host). */
  private low = 48;
  private high = 71;
  private grid = 1;
  private length = 1;
  private multi = false;
  private held = new Set<number>();
  private saveTimer = 0;
  /**
   * The selection that step input made (each entered note is selected), as
   * note ids: while it is unchanged the input row stays, since the player is
   * entering notes, not working on a selection.
   */
  private stepSel = '';
  /**
   * Listening to the piano outside a take: heard notes light their keys and,
   * with "Add notes" on, are added at the green line like screen keys.
   * `chordMs`: onset that later notes within CHORD_S join as one chord.
   */
  private listening: { ready: boolean; chordMs: number; lit: Set<number> } | null = null;
  /** Live take: notes are added as keys go down and grow while held. */
  private rec: {
    /** performance.now() of the first note; null until something is played. */
    t0: number | null;
    /** Beat of the green line when recording started: the first note lands here. */
    startBeat: number;
    /** The screen keys or the piano, fixed for the take. */
    source: RecordSource;
    /** Notes being held, by key. */
    held: Map<number, { id: number; start: number }>;
    /** Piano: null while the microphone is starting. */
    micReady: boolean | null;
    /** Onset that later notes within CHORD_S join (so a chord is one practice step). */
    chord: { ms: number; beat: number } | null;
    /** Notes of this take. */
    ids: Set<number>;
    raf: number;
  } | null = null;

  /**
   * Import MIDI (a file picked, or a link opened): the song opens unsaved, titled from the file name.
   * Drums are left out (their keys are drum sounds, not pitches); a file with several instruments
   * asks which parts to take.
   */
  importMidi(data: Uint8Array, name: string): void {
    let parts: MidiPart[];
    try { parts = midiParts(data).filter((p) => !p.drums); } catch (err) { this.host.error(`Could not read ${name}: ${(err as Error).message}`); return; }
    if (!parts.length) { this.host.error(`${name} has no notes to play (only drums, or none)`); return; }
    if (parts.length === 1) this.finishImport(data, name, new Set([parts[0].id]));
    else this.chooseParts(data, name, parts);
  }

  private finishImport(data: Uint8Array, name: string, parts: ReadonlySet<string>): void {
    try {
      this.host.imported(importMidi(data, name.replace(/\.midi?$/i, ''), parts));
      this.host.error(null);
    } catch (err) {
      this.host.error(`Could not read ${name}: ${(err as Error).message}`);
    }
  }

  /** The part being heard on the Parts sheet. */
  private partPlayer: Player | null = null;

  /** The Parts sheet: piano parts are ticked to start with (all the parts when there are none); ▶ plays a part. */
  private chooseParts(data: Uint8Array, name: string, parts: readonly MidiPart[]): void {
    const PIANOS = 8; // GM programs 0-7: the piano family
    const pianos = parts.some((p) => p.program < PIANOS);
    $('edPartsTitle').textContent = name.replace(/\.midi?$/i, '');
    const list = $('edPartList');
    list.replaceChildren();
    const boxes = new Map<string, HTMLInputElement>();
    const ok = $<HTMLButtonElement>('edPartsOk');
    const update = () => { ok.disabled = ![...boxes.values()].some((b) => b.checked); };
    const stopHearing = () => {
      this.partPlayer?.stop();
      this.partPlayer = null;
      for (const b of list.querySelectorAll<HTMLButtonElement>('.part-play')) { b.setAttribute('aria-pressed', 'false'); b.textContent = '▶'; }
    };
    for (const p of parts) {
      const row = document.createElement('label');
      row.className = 'part-row';
      const play = document.createElement('button');
      play.type = 'button';
      play.className = 'icon part-play';
      play.textContent = '▶';
      play.title = `Hear the ${p.name} part`;
      play.setAttribute('aria-pressed', 'false');
      play.addEventListener('click', (e) => {
        e.preventDefault(); // inside the label: does not tick the part
        const on = play.getAttribute('aria-pressed') !== 'true';
        stopHearing();
        if (!on) return;
        const notes = readMidi(data, new Set([p.id]));
        this.partPlayer = new Player(this.host.synth());
        play.setAttribute('aria-pressed', 'true');
        play.textContent = '■';
        this.partPlayer.play(notes, notes[0]?.start ?? 0, () => {}, () => { play.setAttribute('aria-pressed', 'false'); play.textContent = '▶'; });
      });
      const what = document.createElement('span');
      what.className = 'part-what';
      what.textContent = p.name;
      const detail = document.createElement('small');
      detail.textContent = `${p.notes} notes, ${midiToName(p.low)}–${midiToName(p.high)}${p.track ? ` · ${p.track}` : ''}`;
      what.append(detail);
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'switch';
      box.checked = !pianos || p.program < PIANOS;
      box.addEventListener('change', update);
      boxes.set(p.id, box);
      row.append(play, what, box);
      list.append(row);
    }
    update();
    const close = () => { stopHearing(); $('edParts').hidden = true; ok.onclick = null; $('edPartsCancel').onclick = null; };
    ok.onclick = () => { const take = new Set([...boxes].filter(([, b]) => b.checked).map(([id]) => id)); close(); this.finishImport(data, name, take); };
    $('edPartsCancel').onclick = close;
    this.songSheet(false);
    $('edParts').hidden = false;
  }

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
    on('edListen', () => (this.listening ? this.stopListen() : this.startListen()));
    on('edAdd', () => { this.host.setAddNotes(!this.host.addNotes()); this.refresh(); });
    on('edMulti', () => { this.multi = !this.multi; this.roll!.setMulti(this.multi); this.refresh(); });
    on('edAll', () => { this.stepSel = ''; this.ed.selectAll(); this.refresh(); this.previewSelection(); });
    on('edNone', () => this.ed.selectNone());
    // The song's own settings: a sheet over the roll (title button opens it; Done, Esc or a tap on the roll closes it).
    on('edSongBtn', () => this.songSheet($('edSheet').hidden !== false));
    for (const b of document.querySelectorAll<HTMLButtonElement>('#edSheet [data-close]')) b.addEventListener('click', () => this.songSheet(false));
    $('stage').addEventListener('pointerdown', (e) => {
      if (this.editor && !$('edSheet').hidden && !(e.target as HTMLElement).closest('.sheet')) this.songSheet(false);
    }, { capture: true });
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
    title.addEventListener('input', () => { $('edTitleShow').textContent = `${this.host.unsaved() ? '• ' : ''}${title.value.trim() || 'Untitled'}`; });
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
      if (file) this.importMidi(new Uint8Array(await file.arrayBuffer()), file.name);
    });

    document.addEventListener('keydown', (e) => this.shortcut(e));
  }

  get active(): boolean { return this.editor !== null; }
  /** The song open in the editor. */
  get current(): UserSong | null { return this.editor?.song ?? null; }
  /** The green line (beats). */
  get cursor(): number { return this.editor?.cursor ?? 0; }
  /** Put the green line back (restoring the view after a reload). */
  restoreCursor(beat: number): void {
    if (!this.editor) return;
    this.ed.setCursor(beat);
    this.roll?.ensureVisible(beat);
  }
  /** The song changed outside the editor (saved under a new name, changes discarded): show it. */
  songChanged(): void {
    if (!this.editor) return;
    $<HTMLInputElement>('edTitle').value = this.ed.song.title;
    this.refresh();
  }
  /** The song sheet is open. */
  get sheetOpen(): boolean { return !$('edSheet').hidden; }
  openSongSheet(): void { if (this.editor) this.songSheet(true); }
  /** A take is in progress (its source is fixed until it stops). */
  get recording(): boolean { return this.rec !== null; }
  private get ed(): SongEditor { return this.editor!; }

  open(song: UserSong, stage: HTMLElement): void {
    this.flushSave();
    this.teardown();
    this.editor = new SongEditor(song, () => { this.refresh(); this.saveSoon(); });
    // Green line after the last note, on the grid, so step input continues the song in time.
    this.editor.cursor = this.gridCeil(this.editor.end);
    this.roll?.el.remove();
    this.roll = new PianoRoll(this.editor, () => this.length, (m) => this.preview(m), {
      pan: (dx) => this.panKeys(dx),
      selected: () => this.previewSelection(),
    });
    this.roll.setGrid(this.grid);
    this.roll.setMulti(this.multi);
    stage.prepend(this.roll.el);
    // Touching the roll (select, drag, multi-select) is working on a selection, not entering notes.
    this.roll.el.addEventListener('pointerdown', () => { this.stepSel = ''; }, { capture: true });
    // The keys start where practice's do: at the song's first notes.
    const t0 = Math.min(...song.notes.map((n) => n.start));
    this.host.showSong(song.notes.map((n) => n.midi), song.notes.filter((n) => n.start === t0).map((n) => n.midi));
    $<HTMLInputElement>('edTitle').value = song.title;
    this.refresh();
    requestAnimationFrame(() => this.roll?.ensureVisible(this.editor?.cursor ?? 0, false)); // placed, not scrolled: the song has just opened
  }

  private songSheet(open: boolean): void {
    $('edSheet').hidden = !open;
    $('edSongBtn').setAttribute('aria-pressed', String(open));
  }

  close(): void {
    if (!this.editor) return;
    this.songSheet(false);
    this.flushSave();
    const s = this.editor.song;
    this.teardown();
    this.host.closed(s);
  }

  private teardown(): void {
    this.stopListen();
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
    if (this.rec) {
      // Recording the piano: screen keys only sound.
      if (this.rec.source === 'keys') this.noteDown(midi, performance.now());
      return;
    }
    if (!this.host.addNotes()) return; // keys only sound
    this.ed.stepPress(midi, this.held.size > 0, this.length);
    this.stepSel = [...this.ed.selected].join();
    this.refresh(); // it already redrew inside stepPress, before stepSel was known
    this.held.add(midi);
    this.roll!.ensureVisible(this.ed.cursor);
  }

  keyUp(midi: number): void {
    this.held.delete(midi);
    if (this.rec?.source === 'keys') this.noteUp(midi, performance.now());
  }

  /** A note from the live transcription of the microphone. */
  private micEvent(e: LiveEvent, ms: number): void {
    const r = this.rec;
    if (!r || !this.editor) return;
    if (r.source !== 'mic') return;
    if (e.type === 'off') this.noteUp(e.midi, ms);
    else this.noteDown(e.midi, ms, e.velocity);
  }

  // ---- listening (no take) ----
  startListen(): void {
    if (!this.editor || this.listening || this.rec) return;
    const l = { ready: false, chordMs: -Infinity, lit: new Set<number>() };
    this.listening = l;
    void this.host.listen((e, ms) => this.listenEvent(e, ms)).then((ok) => {
      if (this.listening !== l) { if (ok) this.host.stopListening(); return; } // stopped meanwhile
      if (!ok) { this.listening = null; this.refresh(); return; } // no microphone: the host has shown why
      l.ready = true;
      this.refresh();
    });
    this.refresh();
  }

  stopListen(): void {
    const l = this.listening;
    if (!l) return;
    this.listening = null;
    if (l.ready) this.host.stopListening();
    for (const m of l.lit) this.host.heard(m, false);
    this.refresh();
  }

  private listenEvent(e: LiveEvent, ms: number): void {
    const l = this.listening;
    if (!l || !this.editor) return;
    if (e.type === 'off') {
      if (l.lit.delete(e.midi)) this.host.heard(e.midi, false);
      return;
    }
    // The microphone hears the app's own sound too (playback, screen keys): not the piano.
    if (this.host.soundingItself()) return;
    l.lit.add(e.midi);
    this.host.heard(e.midi, true);
    if (!this.host.addNotes()) return;
    // Notes struck within CHORD_S of the chord's first note are added with it.
    const chord = ms - l.chordMs <= CHORD_S * 1000;
    if (!chord) l.chordMs = ms;
    this.ed.stepPress(e.midi, chord, this.length);
    this.stepSel = [...this.ed.selected].join();
    this.refresh(); // it already redrew inside stepPress, before stepSel was known
    this.roll!.ensureVisible(this.ed.cursor);
  }

  // ---- live recording ----
  startRecording(): void {
    if (!this.editor || this.rec) return;
    this.stopListen(); // a take records its own source; listening would add notes as well
    this.stopPlayback();
    this.ed.beginTake();
    const source = this.host.recordSource();
    this.rec = { t0: null, startBeat: this.ed.cursor, source, held: new Map(), micReady: null, chord: null, ids: new Set(), raf: 0 };
    const rec = this.rec;
    if (source === 'mic') {
      void this.host.listen((e, ms) => this.micEvent(e, ms)).then((ok) => {
        if (this.rec !== rec) { if (ok) this.host.stopListening(); return; } // stopped meanwhile
        if (!ok) { this.stopRecording(); return; } // no microphone: the host has shown why
        rec.micReady = true;
        this.refresh();
      });
    }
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
    if (r.source === 'mic') this.host.stopListening();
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

  /** A note starts at time ms (performance.now(); piano notes arrive a little after they were played). */
  private noteDown(midi: number, ms: number, vel?: number): void {
    const r = this.rec!;
    if (r.t0 === null) r.t0 = ms;
    let beat = this.beatAt(ms);
    if (r.chord && Math.abs(ms - r.chord.ms) <= CHORD_S * 1000) beat = r.chord.beat;
    else r.chord = { ms, beat };
    const id = this.ed.takeNote(midi, beat, vel);
    r.ids.add(id);
    r.held.set(midi, { id, start: beat });
  }

  private noteUp(midi: number, ms: number): void {
    const r = this.rec;
    const h = r?.held.get(midi);
    if (!r || !h || r.t0 === null) return;
    r.held.delete(midi);
    this.ed.takeHold([[h.id, this.beatAt(ms) - h.start]]);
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

  /**
   * Hear the selection, as a tapped note is heard: its notes in time from the
   * first, for at most SELECTION_PREVIEW_S (a big selection would play on).
   */
  private previewSelection(): void {
    const sel = this.ed.selection;
    if (!sel.length) return;
    if (sel.length === 1) { this.preview(sel[0].midi); return; }
    const spb = 60 / this.ed.song.bpm;
    const t0 = Math.min(...sel.map((n) => n.start));
    this.selPlayer?.stop();
    const p = new Player(this.host.synth());
    this.selPlayer = p;
    p.play(sel.map((n) => ({ midi: n.midi, start: (n.start - t0) * spb, duration: n.dur * spb, velocity: n.vel })), 0, () => {}, () => {});
    window.setTimeout(() => p.stop(), SELECTION_PREVIEW_S * 1000);
  }
  private selPlayer: Player | null = null;

  private transpose(semitones: number): void {
    if (!this.ed.transpose(semitones)) return;
    const sel = this.ed.selection;
    this.previewSelection(); // one note or several: heard where they moved to
    // Keep moved notes on screen.
    this.host.keepVisible(sel.map((n) => n.midi));
  }

  /** The host's keyboard changed the keys shown: the roll lines up with them. */
  keysShown(low: number, high: number): void {
    this.low = low;
    this.high = high;
    if (this.editor) this.refresh();
  }

  /** Where the host's keyboard draws its keys, every frame while they move: the roll lines up with them. */
  keysLaidOut(keys: readonly KeyRect[]): void { this.roll?.setLayout(keys); }

  // ---- which keys are shown: moved by whole white keys ----
  private panRest = 0;

  /** Sideways scroll: whole white keys, with the remainder carried to the next move. */
  private panKeys(dx: number): void {
    const w = this.roll?.el.clientWidth ?? 0;
    if (!w) return;
    this.panRest += dx;
    // At an end of the piano, movement further that way is dropped, not stored up.
    if ((this.panRest > 0 && this.low <= LOWEST) || (this.panRest < 0 && this.high >= HIGHEST)) { this.panRest = 0; return; }
    const keyW = w / whitesIn(this.low, this.high);
    const n = Math.trunc(this.panRest / keyW);
    if (!n) return;
    this.panRest -= n * keyW;
    // Finger moving right pulls lower keys into view.
    if (this.host.moveKeys(-n) !== -n) this.panRest = 0; // hit an end: the rest of the fling is dropped
  }

  private togglePlay(): void {
    if (this.rec) return;
    if (this.player?.playing) { this.stopPlayback(); return; }
    const song = this.ed.song;
    const spb = 60 / song.bpm;
    // A new player each time: the synth is rebuilt after the screen has been locked.
    this.player = new Player(this.host.synth());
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
    // ⌘S saves from anywhere, a text field included (leaving it commits what was typed).
    if (mod && k === 's') { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur?.(); this.flushSave(); this.host.saveSong(); return; }
    if (t.matches?.("input[type='text'], input[type='number'], textarea")) return;
    if (t.matches?.('select, input') && !mod && k !== 'escape') return;
    const run = (f: () => void) => { e.preventDefault(); f(); };
    if (mod && k === 'z') run(() => (e.shiftKey ? this.ed.redo() : this.ed.undo()));
    else if (mod && k === 'y') run(() => this.ed.redo());
    else if (mod && k === 'a') run(() => { this.stepSel = ''; this.ed.selectAll(); this.refresh(); this.previewSelection(); }); // as the All button
    else if (mod && k === 'c') run(() => { this.ed.copy(); this.refresh(); });
    else if (mod && k === 'x') run(() => this.ed.cut());
    else if (mod && k === 'v') run(() => this.ed.paste());
    else if (mod && k === 'd') run(() => this.ed.duplicate(this.grid));
    else if (k === 'backspace' || k === 'delete') run(() => this.ed.deleteSelected());
    else if (k === 'escape') run(() => ($('edSheet').hidden ? this.ed.selectNone() : this.songSheet(false)));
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
    $<HTMLButtonElement>('edQuant').disabled = this.grid === 0;
    // Notes the player selected: the selection bar replaces the input row (not for the note step input just selected).
    const chosen = sel.length > 0 && [...ed.selected].join() !== this.stepSel;
    $('edSelCount').innerHTML = `${sel.length}<span class="wide"> selected</span>`; // "64 ✕" on a phone
    // Both share one place in the toolbar (style.css): swapping them does not change its height.
    $('edSelBar').hidden = !chosen;
    $('edInputBar').hidden = chosen;
    // • : changes not saved yet (Save / Save as in the song sheet, ⌘S).
    const unsaved = this.host.unsaved();
    $('edTitleShow').textContent = `${unsaved ? '• ' : ''}${ed.song.title}`;
    $('edSongBtn').title = unsaved ? 'Song: changes not saved' : 'Song';
    $<HTMLButtonElement>('edSave').disabled = !unsaved;
    $<HTMLButtonElement>('edRevert').disabled = !unsaved;
    $('edMulti').setAttribute('aria-pressed', String(this.multi));
    const label = (id: string, icon: string, text: string) => {
      $(id).querySelector('.ic')!.textContent = icon;
      $(id).querySelector('.lbl')!.textContent = ` ${text}`;
    };
    label('edPlay', this.player?.playing ? '■' : '▶', this.player?.playing ? 'Stop' : 'Playback');
    $<HTMLButtonElement>('edPlay').disabled = !!this.rec;
    label('edRec', this.rec ? '■' : '●', this.rec ? 'Stop' : 'Record');
    $('edRec').setAttribute('aria-pressed', String(!!this.rec));
    $('edListen').setAttribute('aria-pressed', String(!!this.listening));
    $<HTMLButtonElement>('edListen').disabled = !!this.rec;
    $('edAdd').setAttribute('aria-pressed', String(this.host.addNotes()));
    $<HTMLInputElement>('edBpm').value = String(ed.song.bpm);
    $<HTMLInputElement>('edBeats').value = String(ed.song.beatsPerBar);
    if (sel.length) {
      const v = Math.round(sel.reduce((s, n) => s + n.vel, 0) / sel.length);
      $<HTMLInputElement>('edVel').value = String(v);
      $('edVelVal').textContent = String(v);
    } else {
      $('edVelVal').textContent = '';
    }
  }
}

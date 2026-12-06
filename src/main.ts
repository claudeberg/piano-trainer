import './style.css';
import { SONGS, FREE_PLAY, DEFAULT_BPM, type Song, CHILDREN_SONGS } from './music/songs';
import { LIBRARY } from './music/library';
import { SONGBOOK } from './music/songbook';
import { COURSE_SONGS, buildCourse, learned } from './music/course';
import { buildSteps, type Hand } from './music/score';
import type { MidiNote } from './music/midiFile';
import {
  loadUserSongs, saveUserSongs, toSong, copyOf, newSongId,
  type UserSong,
} from './music/userSongs';
import { PracticeSession } from './practice';
import { StreamClock } from './audio/streamClock';
import { RecordSourceMenu } from './ui/recordMenu';
import { loadView, saveView, type ViewState, type OpenSheet } from './viewState';
import { initAsk, askYes, askText } from './ui/ask';
import { loadDraft, saveDraft, isDirty, type Draft } from './music/draft';
import { keepPlay, playsOf, beatAt, playedNotes, playSummary, BEAT_SAMPLE_S, type Play, type PlayEvent } from './attempts';
import { micDeniedHelpHere } from './ui/micHelp';
import { Keyboard } from './ui/keyboard';
import { FallingNotes } from './ui/fallingNotes';
import { RisingNotes } from './ui/risingNotes';
import { PedalPanel } from './ui/pedalPanel';
import { SustainPedal } from './audio/sustain';
import { bindPointers } from './ui/pointers';
import { rangeFor, PIANO_LOW, PIANO_HIGH } from './ui/layout';
import { RangePicker } from './ui/rangePicker';
import { KeyStrip, MIN_WHITE_PX, whitesOf, windowRange, clampWindow, follow, type KeyWindow } from './ui/keyWindow';
import { TimingPanel } from './ui/timingPanel';
import { Conductor, type Timing } from './timing';
import { SOUNDS, DEFAULT_SOUND, builtInSound, VELOCITY_REF, type SoundDef } from './audio/synth';
import { Player } from './audio/player';
import { KeyMotion } from './ui/keyMotion';
import { SongLibraryView, type LibraryEntry } from './ui/songLibrary';
import { setShown, morphSize, fadeIn, easeOut, MOTION_MS } from './ui/motion';
import { loadInstruments, saveInstruments, newInstrumentId, cloneSound } from './audio/instruments';
import { InstrumentPanel } from './ui/instrumentPanel';
import { loadPianoSamples } from './audio/pianoSamples';
import { AudioEngine, IOS } from './audio/engine';
import { StreamResampler } from '../vendor/piano-listener/src/resample';
import { Listener } from '../vendor/piano-listener/src/nmf/listener';
import { NoteDictionary } from '../vendor/piano-listener/src/nmf/nmf';
import { SAMPLE_RATE } from '../vendor/piano-listener/src/nmf/spectrum';
import { WaitDriver, CalibrationDriver, type DriverMove } from './audio/waitDriver';
import { loadSettings, saveSettings, loadTemplates, saveTemplates, handsOf, type HandChoice, type RecordSource, type ListenerChoice } from './settings';
import { disableZoom } from './ui/noZoom';
import { EditorPanel } from './ui/editorPanel';
import type { LiveEvent } from '../vendor/piano-listener/src/nmf/liveTranscriber';
import { NeuralListener, type NoteEvent } from './audio/neural/neuralListener';
import type { NoteOnset } from '../vendor/piano-listener/src/nmf/noteDetector';

disableZoom();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const songList = $('songList');
const octaveBox = $<HTMLInputElement>('octave');
const listenBtn = $<HTMLButtonElement>('listen');
const calBtn = $<HTMLButtonElement>('calibrate');
const recBtn = $<HTMLButtonElement>('record');
const handBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-hands]')];
/** Screen | Piano: one choice, shown in the practice header and in the editor. */
/** Tempo of songs made by recording: the MIDI default, so a beat is 0.5 s. */
const RECORDING_BPM = 120;

/** ?debug logs every detection and move to the console (for diagnosing a real piano). */
const DEBUG = new URLSearchParams(location.search).has('debug');

declare const __BUILD__: string;
$('build').textContent = `build ${__BUILD__}`;

const settings = loadSettings();
const stored = loadTemplates();
let dict = stored ? new NoteDictionary(stored) : new NoteDictionary();
let calibrated = stored !== null;

// ---- sounds: built-in plus the user's own instruments (instrument builder) ----
let instruments = loadInstruments();
const soundOf = (id: string): SoundDef | undefined => instruments.find((x) => x.id === id)?.def ?? builtInSound(id);
const isOwnSound = (id: string) => instruments.some((x) => x.id === id);
if (!soundOf(settings.sound)) settings.sound = DEFAULT_SOUND; // a deleted or damaged instrument

// ---- audio: one context for the visit, see audio/engine.ts ----
const engine = new AudioEngine(soundOf(settings.sound)!, (chunk, atMs) => onChunk(chunk, atMs), () => {
  // iOS stopped the microphone (another app took it, an interruption): stop what used it, say so.
  if (mode !== 'idle') void setMode('idle');
  if (editor.recording) editor.stopRecording();
  editor.stopListen();
  showError('The microphone stopped (another app may be using it). Tap Listen or Record to start it again.');
});
const audio = () => engine.get();

// "Sound is off: tap OK". Only where it is needed: on touch screens, where a key
// pressed while sound is off cannot start it (a finger going down is no gesture
// to the browser; a mouse click is, so it starts sound by itself), and only
// while sound is really off and the page is in view. OK is the tap that turns it
// on (the engine starts sound on any finished tap); it shows again if that failed.
const soundGate = $('soundGate');
const touchScreen = matchMedia('(pointer: coarse)').matches || IOS;
engine.onSoundOff = (off) => { soundGate.hidden = !(off && touchScreen && !document.hidden); };
$('soundOk').addEventListener('click', () => { soundGate.hidden = true; }); // the engine checks again after the tap
document.addEventListener('visibilitychange', () => { if (document.hidden) soundGate.hidden = true; }); // checked again on return
engine.checkSound();

// Start loading the recorded piano now, so it is ready by the first key press.
// An offline context decodes without the user gesture a live one needs.
if (soundOf(settings.sound)!.sampled) {
  void loadPianoSamples(new OfflineAudioContext(1, 1, 44100)).catch(() => { /* the synthesised piano plays instead */ });
}

// ---- microphone state (declared before first render) ----
let listener: Listener | null = null;
let resampler: StreamResampler | null = null;
/** Sample rate of the microphone context (set when it starts). */
let micRate = 48000;
/** Velocity given to notes recorded by the neural listener: it reports no loudness. */
const NEURAL_VELOCITY = 80;
const neural = new NeuralListener(onNeuralEvents, (msg) => showError(`Neural listener: ${msg}`));
const useNeural = () => settings.listener === 'neural';
/** Live transcription of the microphone while the editor records (a worker), and where its notes go. */
let liveWorker: Worker | null = null;
let liveSink: ((e: LiveEvent, ms: number) => void) | null = null;
/** Audio sent to the live worker (22050 Hz): maps its event times back to performance.now(). */
const liveClock = new StreamClock();

// ---- songs: built-in plus the user's own ----
let userSongs = loadUserSongs();
const findSong = (id: string): Song | undefined => {
  if (id === FREE_PLAY.id) return FREE_PLAY;
  const u = userSongs.find((x) => x.id === id);
  return u ? toSong(u) : [...SONGS, ...SONGBOOK, ...COURSE_SONGS, ...LIBRARY].find((x) => x.id === id);
};
const isFree = () => song.id === FREE_PLAY.id;

/** Every song for the library: the short songs, the pieces from scores, then the user's own. */
function libraryEntries(): LibraryEntry[] {
  const seconds = (x: Song) => (Math.max(0, ...x.events.map((e) => e.start + e.dur)) * 60) / x.bpm;
  return [
    ...SONGS.map((x): LibraryEntry => ({ id: x.id, title: x.title, group: 'songs', children: CHILDREN_SONGS.has(x.id), seconds: seconds(x) })),
    ...COURSE_SONGS.map((x): LibraryEntry => ({ id: x.id, title: x.title, group: 'songs', lesson: true, oneHand: !x.events.some((e) => e.hand === 'L') || !x.events.some((e) => e.hand === 'R'), seconds: seconds(x) })),
    ...SONGBOOK.map((x): LibraryEntry => ({ id: x.id, title: x.title, group: 'songs', children: x.category === 'children', folk: x.category === 'folk', oneHand: true, seconds: seconds(x) })),
    ...LIBRARY.map((x): LibraryEntry => ({ id: x.id, title: x.title, group: 'pieces', by: x.by, work: x.work, style: x.style, children: x.children, level: x.level ?? undefined, seconds: seconds(x) })),
    ...userSongs.map((u): LibraryEntry => { const x = toSong(u); return { id: x.id, title: x.title, group: 'mine', seconds: seconds(x) }; }),
  ];
}
/** The library in practice's Song sheet (choose to practise) and in the editor's (choose to edit; no Free play). */
/** Learn to play: the songs and melodies placed in lessons by their notes, then Henle's level 1 pieces (not the finger exercises). */
const COURSE = buildCourse([...SONGS, ...SONGBOOK], LIBRARY.filter((x) => x.level === 1 && x.style !== 'Exercises'));
const library = new SongLibraryView(libraryEntries, pickSong, FREE_PLAY, {
  lessons: () => COURSE,
  done: (i) => learned(playsOf(i.id), i.hands),
  hands: () => settings.hands,
});
const editorLibrary = new SongLibraryView(libraryEntries, (id) => editFromLibrary(id), null);
songList.append(library.el);
$('edSongList').append(editorLibrary.el);
// The editor's Song sheet opens its library where the song being edited is (once the editor's own handler, added later, has opened it).
$('edSongBtn').addEventListener('click', () => queueMicrotask(() => { if (!$('edSheet').hidden) editorLibrary.reveal(draft?.base ?? ''); }));

function fillSongList(): void {
  library.setCurrent(song.id);
  fillPlayList();
}

function persistSongs(): void {
  if (!saveUserSongs(userSongs)) showError('Could not save your songs on this device (storage full, or private browsing).');
  if (editor.active) fillEditorSongList(); // titles and the list of your songs
}

/**
 * A song picked in the library (from a lesson: with its hands): the keys fit it again (Fit song back on, also
 * after the range was set by hand under Keys), then it loads.
 */
function pickSong(id: string, hands?: HandChoice): void {
  if (hands) settings.hands = hands; // a lesson's song: with the lesson's hands
  const notes = (findSong(id) ?? SONGS[0]).events.map((e) => e.midi);
  // Only when its notes are not all on the range set by hand.
  if (!settings.keys.fit && !notes.every((m) => m >= settings.keys.low && m <= settings.keys.high)) {
    settings.keys = { ...settings.keys, fit: true }; // the hand-set range is kept for when Fit song is turned off again
    if (keysBtn.getAttribute('aria-pressed') === 'true') picker.show(settings.keys, rangeFor(notes));
  }
  selectSong(id);
}

function selectSong(id: string): void {
  settings.songId = id;
  saveSettings(settings);
  loadSong(findSong(id) ?? SONGS[0], true);
  fillSongList();
}

// ---- song / session ----
let song: Song = SONGS[0];
let session: PracticeSession;
type Mode = 'idle' | 'listen' | 'calibrate';
let mode: Mode = 'idle';
let driver: WaitDriver | CalibrationDriver | null = null;
/** Playback of the song (see startPlayback); null before the first. */
let player: Player<MidiNote & { hand: Hand }> | null = null; // the song played back
const playBtn = $<HTMLButtonElement>('playSong');

const falling = new FallingNotes();
$('stage').prepend(falling.el);
const rising = new RisingNotes();
$('stage').prepend(rising.el);
let conductor: Conductor;

// Drag the falling notes to move through the song (like scrolling the editor):
// they follow the finger, and practice continues from the first note at the keys.
/** Finger travel (CSS px) before a touch on the notes becomes a drag. */
const SCRUB_SLOP_PX = 8;
let scrub: { id: number; y0: number; beat0: number; active: boolean } | null = null;
bindPointers(falling.el, {
  down: (e) => {
    if (scrub || replay) return; // one finger; a playback moves the notes itself
    e.preventDefault();
    stopPlayback(); // the finger takes the notes over
    if (run === 'running') pauseRun(); // dragging the notes in a run pauses it
    else if (run === 'over') toReady();
    scrub = { id: e.pointerId, y0: e.clientY, beat0: conductor.beat, active: false };
  },
  move: (e) => {
    if (scrub?.id !== e.pointerId) return;
    const dy = e.clientY - scrub.y0;
    if (!scrub.active) {
      if (Math.abs(dy) < SCRUB_SLOP_PX) return;
      scrub.active = true;
      conductor.scrubStart();
      kick(); // drawn by the frame loop: drawing from the touch handler did not show on iPad until the touch ended
    }
    conductor.scrubTo(scrub.beat0 + dy * falling.beatsPerPx); // finger down: later notes come down
  },
  up: (e) => {
    if (scrub?.id !== e.pointerId) return;
    const was = scrub.active;
    scrub = null;
    if (!was) return;
    conductor.scrubEnd();
    makeDriver();
    render();
  },
});

// Scroll wheel / two-finger trackpad scroll on the notes moves through the
// song like the editor's piano roll (same direction and scale); practice
// continues from the notes at the keys once scrolling stops.
/** Quiet time (ms) after the last wheel event that ends a scroll. */
const WHEEL_END_MS = 200;
/** CSS px per line when the browser reports wheel deltas in lines. */
const WHEEL_LINE_PX = 16;
let wheelTimer = 0;
falling.el.addEventListener('wheel', (e) => {
  if (e.ctrlKey) return; // pinch: handled (blocked) by disableZoom
  e.preventDefault();
  if (scrub || replay) return; // a finger is already dragging; a playback moves the notes itself
  stopPlayback();
  if (run === 'running') pauseRun();
  else if (run === 'over') toReady();
  if (!wheelTimer) { conductor.scrubStart(); kick(); }
  clearTimeout(wheelTimer);
  const dy = e.deltaMode === 1 ? e.deltaY * WHEEL_LINE_PX : e.deltaY;
  conductor.scrubTo(conductor.beat - dy * falling.beatsPerPx);
  wheelTimer = window.setTimeout(() => {
    wheelTimer = 0;
    conductor.scrubEnd();
    makeDriver();
    render();
  }, WHEEL_END_MS);
}, { passive: false });
/**
 * Screen keys pressed before their note was in the timing window (the press
 * did nothing) and still held: they count when the note arrives, as if
 * pressed then. A key that already counted is not in here, so holding it
 * does not also play the next note on that key.
 */
const heldEarly = new Set<number>();

function countHeldEarly(): void {
  for (const m of heldEarly) {
    const due = session.remaining.some((r) => r === m || (settings.ignoreOctave && r % 12 === m % 12));
    if (!due) continue;
    const result = session.play(m);
    if (result === 'ignored') continue; // still too early
    heldEarly.delete(m);
    // The press was recorded when the key went down; it counts now.
    const evs = current?.play.events ?? [];
    for (let i = evs.length - 1; i >= 0; i--) {
      const e = evs[i];
      if (e.type === 'on' && e.midi === m && e.source === 'keys') { Object.assign(e, verdict(result, session.lastTiming)); break; }
    }
    applyMoves([{ midi: m, t: 0, result, timing: session.lastTiming }]);
  }
}

/** Pending end of the sound picker's preview note (middle C), cancelled when that key is played. */
let previewEnd = 0;
const PREVIEW_MIDI = 60;

/** The pedal decides when and how fast a released screen key's note ends (half-pedalling: it dies away). */
const pedal = new SustainPedal(settings.pedalMode, (midi) => {
  engine.current?.noteOff(midi);
  rising.noteOff(midi, 'keys');
}, (midi, amount) => engine.current?.damp(midi, amount), (midi, level) => engine.current?.holdLevel(midi, level));

const keyboard = new Keyboard(
  (midi) => {
    if (midi === PREVIEW_MIDI) clearTimeout(previewEnd); // the key now owns the note: don't cut it off
    pedal.keyDown(midi);
    audio().synth.noteOn(midi);
    pedal.struck(midi);
    if (editor.active) editor.keyDown(midi);
    else if (isFree()) rising.noteOn(midi, 'keys');
    else if (run === 'running') {
      const result = session.play(midi);
      if (result === 'ignored') heldEarly.add(midi);
      note({ type: 'on', midi, source: 'keys', ...verdict(result, session.lastTiming) });
      applyMoves([{ midi, t: 0, result, timing: session.lastTiming }]);
    } else if (replay === null) stopPlayback(); // not practising: the key only sounds (and takes over from the playback)
  },
  (midi) => {
    heldEarly.delete(midi);
    if (run === 'running' && !editor.active) note({ type: 'off', midi });
    // The window waited for the keys to be let go; this runs while the finger is still being released.
    queueMicrotask(followNotes);
    editor.keyUp(midi); // recordings keep the key's length, not the pedal's
    pedal.keyUp(midi); // first: a half-pedal damps the note, which shortens how long it rings
    if (pedal.sustaining) {
      // Rings on until the pedal ends it or it dies away (seconds -> ms; Infinity for organ-like sounds).
      rising.keyUp(midi, 'keys', performance.now() + (engine.current?.ringsFor(midi) ?? 0) * 1000);
    }
  },
  (midi, semitones) => engine.current?.bend(midi, semitones),
);
$('kbd').append(keyboard.el);

const pedalSwitch = $<HTMLInputElement>('pedalBtn');
const pedalPanel = new PedalPanel({
  wheel: (semitones) => engine.current?.setWheel(semitones),
  pedal: (depth) => pedal.press(depth),
  wah: (pos) => engine.current?.setWah(pos),
  vibrato: (amount) => engine.current?.setVibrato(amount),
  mode: (m) => { settings.pedalMode = m; saveSettings(settings); pedal.setMode(m); },
}, settings.pedalMode);
$('play').prepend(pedalPanel.el);
function showPedalPanel(): void {
  setShown(pedalPanel.el, settings.pedalsShown, 'width');
  pedalSwitch.checked = settings.pedalsShown;
}
pedalSwitch.addEventListener('change', () => {
  settings.pedalsShown = pedalSwitch.checked;
  saveSettings(settings);
  showPedalPanel();
});
showPedalPanel();


// ---- sheets (song, settings, instrument builder): over the notes, never pushing the keyboard ----
const songBtn = $<HTMLButtonElement>('songBtn');
const settingsBtn = $<HTMLButtonElement>('settingsBtn');
const songSheet = $('songSheet'), settingsSheet = $('settingsSheet');
/** The open sheet, if any. */
let sheet: HTMLElement | null = null;
function openSheet(s: HTMLElement | null): void {
  if (sheet && sheet !== s) {
    if (sheet === builder.el) builder.hide(); else sheet.hidden = true;
  }
  sheet = s;
  if (s === settingsSheet) timingPanel.show({ timing: settings.timing, marks: settings.timingMarks });
  // Wide screens: the song popover opens under its button, wherever the notes start (the pedal panel moves them right).
  if (s === songSheet) songSheet.style.left = matchMedia('(min-width: 760px)').matches
    ? `${songBtn.getBoundingClientRect().left - $('stage').getBoundingClientRect().left}px` : '';
  if (s && s !== builder.el) s.hidden = false;
  if (s === songSheet && songSheet.hidden === false && songBtn.getAttribute('aria-pressed') !== 'true') library.reveal(song.id); // opens where the song is
  songBtn.setAttribute('aria-pressed', String(s === songSheet));
  settingsBtn.setAttribute('aria-pressed', String(s === settingsSheet));
}
songBtn.addEventListener('click', () => openSheet(sheet === songSheet ? null : songSheet));
// Esc closes the open sheet (keyboard and desktop); the editor has its own shortcuts.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sheet && !editor.active) { openSheet(null); e.preventDefault(); }
});
settingsBtn.addEventListener('click', () => openSheet(sheet === settingsSheet ? null : settingsSheet));
for (const b of document.querySelectorAll<HTMLButtonElement>('.sheet [data-close]')) b.addEventListener('click', () => openSheet(null));
// A tap on the notes (outside the open sheet) closes it.
$('stage').addEventListener('pointerdown', (e) => {
  if (sheet && !(e.target as HTMLElement).closest('.sheet, .askbox')) openSheet(null);
}, { capture: true });

const keysBtn = $<HTMLButtonElement>('keys');
const picker = new RangePicker(
  (r) => { settings.keys = r; saveSettings(settings); applyRange(); },
  () => { picker.hide(); keysBtn.setAttribute('aria-pressed', 'false'); },
);
$('kbd').before(picker.el);
picker.el.classList.add('practice'); // range picking is for practice; the editor has its own key controls

const timingPanel = new TimingPanel(
  (c) => {
    settings.timing = c.timing;
    settings.timingMarks = c.marks;
    saveSettings(settings);
    conductor.options = settings.timing;
    kick();
    render();
  },
  () => openSheet(null),
);
$('timingHost').append(timingPanel.el);
timingPanel.el.classList.add('embedded'); // part of the settings sheet (no Done of its own)

// ---- song clock: one animation loop advances the conductor and redraws the notes ----
let raf = 0;
let lastFrame = 0;
let shownStep = -1;
/**
 * A jump of the song position (restart, playback from the start) is drawn as
 * a quick scroll there: how far the notes still have to go, and since when.
 */
let jump: { beats: number; t0: number } | null = null;
/** Duration of that scroll (ms): longer than a UI move, it can cross a whole song. */
const JUMP_MS = 2 * MOTION_MS;
/** The notes were at `from` (beats) and the conductor has just jumped: scroll there. */
function scrollFrom(from: number): void {
  if (from === conductor.beat) return;
  jump = { beats: from - conductor.beat, t0: performance.now() };
  kick();
}
/** Beats the drawn notes are still away from the song position (0 when not scrolling). */
function jumpOffset(now: number): number {
  if (!jump) return 0;
  const t = (now - jump.t0) / JUMP_MS;
  if (t >= 1) { jump = null; return 0; }
  return jump.beats * (1 - easeOut(t));
}
function kick(): void {
  if (!raf) { lastFrame = performance.now(); raf = requestAnimationFrame(frame); }
}
function frame(now: number): void {
  const dt = Math.min(0.1, (now - lastFrame) / 1000); // a stalled tab must not skip notes
  lastFrame = now;
  if (run === 'running' || mode === 'calibrate') conductor.tick(dt);
  if (run === 'running') sampleBeat();
  if (heldEarly.size) countHeldEarly();
  if (session.position !== shownStep) render(); // a step was missed by timing
  else if (conductor.over && $('done').hidden) render(); // the last note has run its length
  const j = jumpOffset(now);
  falling.draw(conductor.beat + j);
  // Drawn every frame while something moves the notes: a run (or calibration), the song playing back, a finger or wheel scroll, a jump.
  const moving = ((run === 'running' || mode === 'calibrate') && conductor.moving) || player?.playing || scrub || wheelTimer || j;
  raf = moving ? requestAnimationFrame(frame) : 0;
}

/** Notes the timing rules gave up on: show them as wrong. */
function onMissed(midis: number[]): void {
  note({ type: 'missed', midis: [...midis] });
  for (const m of midis) keyboard.flash(m, 'wrong');
  if (session.finished) onSongDone();
}

/** stay: the keys stay where they are if the song's notes are on them (another song, other hands). */
function loadSong(s: Song, stay = false): void {
  stopPlayback();
  closeReplay();
  if (run === 'running' || run === 'paused') finishRun(false); // a play of the song before: kept as stopped
  run = 'ready';
  const wasFree = isFree();
  song = s;
  morphSize(songSheet, 'height', () => document.body.classList.toggle('free', isFree())); // the Song sheet gains or loses its Hands row
  if (!isFree()) rising.clear();
  const hands = handsOf(settings.hands);
  session = new PracticeSession(buildSteps(s.events, hands), { ignoreOctave: settings.ignoreOctave });
  conductor = new Conductor(session, s.bpm, s.beatsPerBar, settings.timing, onMissed);
  conductor.lenient = mode === 'calibrate';
  session.timing = conductor;
  falling.setSong(s.events.filter((e) => hands.has(e.hand)), s.barStarts, s.beatsPerBar);
  jump = null; // another song: its notes fade in, they do not scroll from the last one's
  fadeIn(falling.el);
  makeDriver();
  applyRange(stay);
  // Listening follows the song in free play and judges it otherwise: switch over.
  if (mode !== 'idle' && wasFree !== isFree()) void setMode(mode);
}

/** Range that fits the whole song (both hands, so switching hands keeps the keyboard still). */
function songRange(): [number, number] {
  return rangeFor(song.events.map((e) => e.midi));
}

// ---- keys shown: the chosen range, or a finger-sized window of it with a strip to move along ----
// One keyboard for practice and the editor. In the editor the strip spans the whole piano (notes
// can go anywhere), and the window shows as many keys as practice would for the song being edited,
// so the keys have the same size, labels and height in both.
/** The range the strip spans: in practice the range chosen (fitted to the song, or set under Keys); in the editor the piano. */
let fullRange: [number, number] = [48, 71];
/** Editor: the range practice would show for the song being edited; null in practice. */
let editorSpan: [number, number] | null = null;
/** Editor: the song's first notes (the keys start at them, as practice's do). */
let editorFirst: readonly number[] = [];
/** The part of it shown when it does not fit at MIN_WHITE_PX per white key; null: all of it. */
let keyWin: KeyWindow | null = null;
let shownRange = '';
/** The window was moved by the player (strip, dragging the roll): a new size keeps it there. Otherwise it is placed by the rule again. */
let keyWinMoved = false;
const strip = new KeyStrip((w) => { keyWin = w; keyWinMoved = true; showKeys(); });
/** The keys, the notes above them and the editor's roll slide to the keys shown. */
const keyMotion = new KeyMotion((keys, whites) => {
  keyboard.setLayout(keys, whites);
  falling.setLayout(keys);
  rising.setLayout(keys);
  if (editor.active) editor.keysLaidOut(keys);
});
$('kbd').before(strip.el);
keyboard.onStates = (states) => strip.setStates(states);

/** Notes the player is to play now (the window keeps them on screen). */
function notesDue(): number[] {
  const step = session.current;
  if (!step) return [];
  const due = step.events.filter((e) => !session.isPlayed(e.midi));
  // While a song plays back (Play, or Play back of a play) both hands come by in turn: the keys
  // stay with the right hand while it has notes due, sounding or starting within a bar, instead
  // of jumping to each left-hand note and back. Practising, the keys show the notes to play.
  if (player?.playing || replay) {
    const dueRight = due.filter((e) => e.hand === 'R');
    if (dueRight.length) return dueRight.map((e) => e.midi); // a chord of both hands: the right hand's part
    const hands = handsOf(settings.hands);
    const t = step.start;
    const right = hands.has('R') ? song.events.filter((e) => e.hand === 'R') : [];
    const sounding = right.filter((e) => e.start <= t && e.start + e.dur > t);
    // Not sounding: the right hand's next notes, if they come within a bar.
    const next = right.filter((e) => e.start > t && e.start < t + song.beatsPerBar).reduce((m, e) => Math.min(m, e.start), Infinity);
    const focus = sounding.length ? sounding : right.filter((e) => e.start === next);
    if (focus.length) return focus.map((e) => e.midi);
  }
  return due.map((e) => e.midi);
}

/** The range chosen for a song's notes: fitted to them, or the fixed range set under Keys. */
function chosenRange(notes: readonly number[]): [number, number] {
  return settings.keys.fit ? rangeFor(notes) : [settings.keys.low, settings.keys.high];
}

/** How many white keys fit; whether the range needs a window, and where it starts. */
function fitWindow(stay = false): void {
  const whites = whitesOf(...fullRange);
  const avail = keyboard.el.clientWidth || $('kbd').clientWidth;
  // Whole range (finger-sized keys off): every key of the range, however narrow.
  const fit = settings.fingerKeys ? Math.max(7, Math.floor(avail / MIN_WHITE_PX)) : Infinity;
  // Practice shows the whole range when it fits; the editor shows what practice would, out of the whole piano.
  const count = editorSpan ? Math.min(whitesOf(...editorSpan).length, fit) : fit;
  if (!avail || (!editorSpan && whites.length <= fit)) { keyWin = null; return; }
  // First fit: around middle C (or the range's middle); then the notes due (editor: the song's first notes) pull it along.
  const centre = whites.indexOf(60) >= 0 ? whites.indexOf(60) : whites.length / 2;
  // Until the player moves it, the window is placed by this rule at every size (the width settles after load).
  // stay: where it is (a new song whose notes are on the keys).
  const w = keyWin && (keyWinMoved || stay) ? { start: keyWin.start, count } : { start: centre - count / 2, count };
  keyWin = follow(whites, clampWindow(whites, w), editorSpan ? editorFirst : notesDue());
}

/** Show the window (or the whole range) on the keys, the notes and the strip. */
function showKeys(): void {
  const whites = whitesOf(...fullRange);
  const [lo, hi] = keyWin ? windowRange(whites, keyWin) : fullRange;
  setShown(strip.el, !!keyWin);
  if (keyWin) strip.set(...fullRange, keyWin);
  if (shownRange === `${lo}-${hi}`) return;
  shownRange = `${lo}-${hi}`;
  keyMotion.show(lo, hi);
  if (editor.active) editor.keysShown(lo, hi);
}

/** Editor: the keys practice would show for these notes, on a strip over the whole piano. */
function showEditorKeys(notes: readonly number[], first: readonly number[]): void {
  editorSpan = chosenRange(notes);
  editorFirst = first;
  fullRange = [PIANO_LOW, PIANO_HIGH];
  keyWin = null;
  keyWinMoved = false;
  shownRange = '';
  keyboard.setTargets(new Map());
  fitWindow();
  showKeys();
}

/** Editor: move the keys by whole white keys, or just enough to show notes; returns the white keys moved. */
function moveEditorKeys(to: (whites: number[], w: KeyWindow) => KeyWindow): number {
  if (!keyWin) return 0;
  const w = to(whitesOf(...fullRange), keyWin);
  const moved = w.start - keyWin.start;
  if (!moved) return 0;
  keyWin = w;
  keyWinMoved = true;
  showKeys();
  return moved;
}

/** Keep the notes due on screen (not while a key is held: moving the keys would release it). */
function followNotes(): void {
  if (!keyWin || keyboard.pressed || editor.active) return;
  const w = follow(whitesOf(...fullRange), keyWin, notesDue());
  if (w.start === keyWin.start) return;
  keyWin = w;
  showKeys();
}

new ResizeObserver(() => { fitWindow(); showKeys(); }).observe($('kbd'));

/**
 * Lay out the keys for the song. stay: the keyboard does not move unless it has to: when the song's
 * notes are all on the range shown, it stays, and a window moves only as far as the notes due need.
 */
function applyRange(stay = false): void {
  picker.setFitted(songRange());
  const notes = song.events.map((e) => e.midi);
  const onKeys = stay && editorSpan === null && shownRange !== '' && notes.every((m) => m >= fullRange[0] && m <= fullRange[1]);
  editorSpan = null;
  if (!onKeys) {
    fullRange = chosenRange(notes);
    keyWin = null;
    keyWinMoved = false;
    shownRange = '';
  }
  fitWindow(onKeys);
  showKeys();
  render();
}

function makeDriver(): void {
  listener?.detector.reset();
  // Nothing is judged while the song plays back: the microphone hears the speaker.
  if (player?.playing) { driver = null; return; }
  // The neural listener does not use the templates, so it neither adapts them nor needs the NMF rules.
  if (mode === 'listen') driver = run !== 'running' ? null : useNeural() ? new WaitDriver(session, undefined, true) : new WaitDriver(session, learn);
  else if (isFree()) driver = null; // nothing to judge: free play listens through startListening
  else if (mode === 'calibrate') driver = new CalibrationDriver(session, learn);
  else driver = null;
}

function applyMoves(moves: DriverMove[]): void {
  if (!moves.length) return;
  for (const m of moves) {
    if (m.result === 'ignored' || m.result === 'repeat' || m.result === 'missed') continue; // misses flash in onMissed
    const timed = settings.timingMarks && m.timing && m.timing !== 'ontime' ? m.timing : null;
    keyboard.flash(m.midi, m.result === 'wrong' ? 'wrong' : timed ?? 'correct');
  }
  if (session.finished) onSongDone();
  render();
}

function onSongDone(): void {
  // Templates learned in this run (calibration, or adaptation while listening) are kept on this device.
  if (mode === 'calibrate' || (mode === 'listen' && !useNeural())) {
    saveTemplates(dict.rows());
    calibrated = true;
  }
  if (mode === 'calibrate') void setMode('idle');
}

/** What the app is doing, over the notes; '' hides it (the text stays while it fades out). */
function showMode(text: string): void {
  const el = $('mode');
  if (text) el.textContent = text;
  el.hidden = !text;
}

function render(): void {
  const step = session.current;
  const targets = new Map<number, Hand>();
  if (step) for (const e of step.events) if (!session.isPlayed(e.midi)) targets.set(e.midi, e.hand);
  keyboard.setTargets(targets);
  followNotes();
  const played = new Set(step?.events.filter((e) => session.isPlayed(e.midi)).map((e) => e.midi));
  falling.setPosition(step?.events ?? [], step?.start ?? Infinity, played);
  shownStep = session.position;
  kick();

  $('progress').textContent = session.steps.length
    ? `${Math.min(session.position, session.steps.length)} / ${session.steps.length}`
    : song.events.length ? 'No notes for this hand: choose Left, Right or Both' : 'This song has no notes yet: ✎ to add some';
  $('mistakes').textContent = `Mistakes: ${session.mistakes}`;
  $('missed').hidden = conductor.stats.missed === 0;
  $('missed').textContent = `Missed: ${conductor.stats.missed}`;
  showMode(mode === 'listen' ? 'Listening' : mode === 'calibrate' ? 'Calibrating: play the shown notes' : '');
  // Calibration tunes the built-in listener's templates: nothing to tune for the neural one.
  $('calib').textContent = calibrated && !useNeural() ? 'Tuned to your piano' : '';
  $('resetCal').hidden = !calibrated || useNeural();
  calBtn.hidden = useNeural();
  handBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.hands === settings.hands)));
  const hands = ` · ${{ L: 'Left', R: 'Right', LR: 'Both' }[settings.hands]}`;
  if ($('songTitle').textContent !== song.title || $('songHands').textContent !== hands) {
    morphSize(songBtn, 'width', () => { // the buttons beside it slide along
      $('songTitle').textContent = song.title;
      $('songHands').textContent = hands;
    });
  }
  listenBtn.setAttribute('aria-pressed', String(mode === 'listen'));
  const on = player?.playing ?? false;
  playBtn.querySelector('.ic')!.textContent = on ? '■' : '▶';
  playBtn.querySelector('.lbl')!.textContent = on ? 'Stop' : 'Play';
  playBtn.setAttribute('aria-pressed', String(on));
  playBtn.disabled = session.steps.length === 0;
  calBtn.setAttribute('aria-pressed', String(mode === 'calibrate'));
  $('meter').hidden = !engine.micRunning;

  // A run ends once the last note has run its length, not when its key is pressed.
  if (run === 'running' && conductor.over) finishRun(true);
  showRun();
  if (run === 'over') {
    const m = session.mistakes, st = conductor.stats;
    let text = m === 0 && st.missed === 0 ? 'Done, no mistakes!'
      : `Done, ${m} mistake${m === 1 ? '' : 's'}${st.missed ? `, ${st.missed} missed` : ''}.`;
    if (settings.timingMarks) text += ` On time ${st.ontime} · early ${st.early} · late ${st.late}`;
    $('doneText').textContent = text;
  }
}

// ---- practice runs: ready -> running (judged, everything recorded) <-> paused -> over ----
// Nothing is judged and the song does not move until Start; a run is kept as a play (attempts.ts).
type Run = 'ready' | 'running' | 'paused' | 'over';
let run: Run = 'ready';
/** The play being recorded, its start (performance.now() ms), time paused so far (ms), and since when. */
let current: { play: Play; t0: number; pausedMs: number; pausedAt: number; lastSample: number } | null = null;
/** The last play finished (for Play back). */
let lastPlay: Play | null = null;

/** Play time now (s since Start, pauses left out). */
function playTime(): number {
  if (!current) return 0;
  const now = current.pausedAt || performance.now();
  return (now - current.t0 - current.pausedMs) / 1000;
}
/** Record something in the running play. */
type NewEvent = PlayEvent extends infer E ? (E extends PlayEvent ? Omit<E, 't'> : never) : never;
function note(e: NewEvent): void {
  if (run !== 'running' || !current) return;
  current.play.events.push({ ...e, t: +playTime().toFixed(3) } as PlayEvent);
  sampleBeat(true);
}
/** What a judged press counted as (for the record). */
function verdict(result: string, timing: Timing | null): { result?: 'right' | 'wrong'; timing?: Timing } {
  if (result === 'wrong') return { result: 'wrong' };
  if (result === 'partial' || result === 'step' || result === 'done') return { result: 'right', ...(timing ? { timing } : {}) };
  return {};
}
/** Song position for playback: every BEAT_SAMPLE_S of play time, and at each event. */
function sampleBeat(force = false): void {
  if (!current) return;
  const t = playTime();
  if (!force && t - current.lastSample < BEAT_SAMPLE_S) return;
  current.lastSample = t;
  current.play.beats.push([+t.toFixed(3), +conductor.beat.toFixed(3)]);
}
const calDriver = () => (mode === 'calibrate' ? driver : null);

function startRun(): void {
  if (isFree() || !session.steps.length || editor.active || run === 'running' || run === 'paused') return;
  stopPlayback();
  closeReplay();
  if (run === 'over' || session.finished) toReady();
  heldEarly.clear();
  current = {
    play: {
      id: `p${Date.now().toString(36)}`, songId: song.id, at: new Date().toISOString(), hands: settings.hands,
      speed: settings.timing.speed, duration: 0, finished: false, steps: session.steps.length, reached: 0,
      mistakes: 0, missed: 0, timing: { early: 0, ontime: 0, late: 0 }, events: [], beats: [],
    },
    t0: performance.now(), pausedMs: 0, pausedAt: 0, lastSample: -Infinity,
  };
  run = 'running';
  sampleBeat(true);
  conductor.scrubStart(); // rolls in at tempo from where the notes stand
  conductor.scrubEnd();
  makeDriver();
  render();
}

function pauseRun(): void {
  if (run !== 'running' || !current) return;
  sampleBeat(true);
  current.pausedAt = performance.now();
  run = 'paused';
  heldEarly.clear();
  makeDriver();
  render();
}

function resumeRun(): void {
  if (run !== 'paused' || !current) return;
  current.pausedMs += performance.now() - current.pausedAt;
  current.pausedAt = 0;
  run = 'running';
  // Timed waits start afresh: the pause does not count against the note at the keys.
  conductor.scrubStart();
  conductor.scrubEnd();
  makeDriver();
  render();
}

/** End the run (finished: played to the end; else stopped) and keep it as a play. */
function finishRun(finished: boolean): void {
  if (!current) { run = 'over'; return; }
  if (run === 'running') sampleBeat(true);
  const p = current.play;
  p.duration = +playTime().toFixed(3);
  p.finished = finished;
  p.reached = Math.min(session.position, session.steps.length);
  p.mistakes = session.mistakes;
  p.missed = conductor.stats.missed;
  p.timing = { early: conductor.stats.early, ontime: conductor.stats.ontime, late: conductor.stats.late };
  current = null;
  run = 'over';
  makeDriver();
  // A play with nothing played is not kept.
  if (!p.events.some((e) => e.type === 'on')) { lastPlay = null; return; }
  lastPlay = p;
  if (!keepPlay(p)) showError('Could not keep this play on this device (storage full, or private browsing).');
  fillPlayList();
}

/** Back to the start of the song, ready to Start. */
function toReady(): void {
  const from = conductor.beat;
  session.restart();
  conductor.restart();
  scrollFrom(from);
  run = 'ready';
  makeDriver();
  render();
}

/** Start / Pause / Resume / Stop and the result, for the run's state. */
function showRun(): void {
  const practising = !isFree() && session.steps.length > 0 && !editor.active;
  const replaying = replay !== null;
  $('runBar').hidden = !practising || replaying || (run !== 'ready' && run !== 'paused');
  $('startBtn').hidden = run !== 'ready';
  $('resumeBtn').hidden = $('stopBtn').hidden = run !== 'paused';
  $('pauseBtn').hidden = run !== 'running';
  $('done').hidden = run !== 'over' || !practising || replaying;
  $<HTMLButtonElement>('playBack').hidden = lastPlay === null;
  $('replayBar').hidden = !replaying;
  // A playback shows its own time; the practice count would describe the notes being scrolled, not the play.
  $('readoutBtn').hidden = replaying;
}

// The buttons let go of the focus: Space must not click a button that has just faded out.
const runButton = (id: string, f: () => void) => $(id).addEventListener('click', () => { $(id).blur(); f(); });
runButton('startBtn', startRun);
runButton('pauseBtn', pauseRun);
runButton('resumeBtn', resumeRun);
runButton('stopBtn', () => { finishRun(false); render(); });
// Space: Start / Pause / Resume (practice; the editor has its own Space).
document.addEventListener('keydown', (e) => {
  if (e.key !== ' ' || editor.active || isFree() || e.repeat) return;
  if ((e.target as HTMLElement).matches?.('input, select, textarea, button')) return;
  e.preventDefault();
  if (replay) toggleReplay();
  else if (run === 'ready') startRun();
  else if (run === 'running') pauseRun();
  else if (run === 'paused') resumeRun();
});

// ---- playing back a play: your notes sound, the song's notes move as they did ----
let replay: { play: Play; player: Player; t: number; shown: number; paused: boolean } | null = null;

function playBack(p: Play): void {
  if (run === 'running') pauseRun();
  if (run === 'paused') { finishRun(false); }
  stopPlayback();
  closeReplay();
  openSheet(null);
  replay = { play: p, player: new Player(audio().synth, (m, on) => keyboard.setSounding(m, on)), t: 0, shown: 0, paused: false };
  conductor.scrubStart();
  runReplay();
  render();
}

function runReplay(): void {
  const r = replay;
  if (!r) return;
  const notes = playedNotes(r.play).map((n) => ({ ...n, velocity: VELOCITY_REF }));
  r.paused = false;
  r.player = new Player(audio().synth, (m, on) => keyboard.setSounding(m, on)); // the synth may have been rebuilt
  r.player.play(notes, r.t, (s) => {
    r.t = s;
    conductor.scrubTo(beatAt(r.play.beats, s));
    // Wrong notes and misses flash as they did.
    for (const e of r.play.events) {
      if (e.t <= r.shown || e.t > s) continue;
      if (e.type === 'on' && e.result === 'wrong') keyboard.flash(e.midi, 'wrong');
      else if (e.type === 'missed') for (const m of e.midis) keyboard.flash(m, 'wrong');
    }
    r.shown = s;
    falling.draw(conductor.beat);
    showReplayText();
  }, () => {
    if (replay !== r || r.paused) return;
    if (r.t >= r.play.duration - 0.05 || !notes.length) { r.t = r.play.duration; r.paused = true; showReplayText(); render(); }
  });
  showReplayText();
}

function showReplayText(): void {
  if (!replay) return;
  const f = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  $('replayText').textContent = `Your play · ${f(replay.t)} / ${f(replay.play.duration)}`;
  $('replayPause').textContent = replay.paused ? '▶' : '⏸';
  $('replayPause').setAttribute('aria-label', replay.paused ? 'Go on' : 'Pause playback');
}

function pauseReplay(): void {
  const r = replay;
  if (!r || r.paused) return;
  r.paused = true;
  r.player.stop();
  showReplayText();
}

function toggleReplay(): void {
  const r = replay;
  if (!r) return;
  if (!r.paused) { pauseReplay(); return; }
  if (r.t >= r.play.duration - 0.05) { r.t = 0; r.shown = 0; } // at the end: from the start
  runReplay();
}

function closeReplay(): void {
  const r = replay;
  if (!r) return;
  replay = null;
  r.paused = true;
  r.player.stop();
  conductor.scrubEnd();
  toReady();
}

$('playBack').addEventListener('click', () => { if (lastPlay) playBack(lastPlay); });
$('replayPause').addEventListener('click', toggleReplay);
$('replayClose').addEventListener('click', closeReplay);

/** Your last plays of this song, in the Song sheet. */
function fillPlayList(): void {
  const plays = isFree() ? [] : playsOf(song.id);
  $('playsHead').hidden = plays.length === 0;
  $('playList').replaceChildren(...plays.map((p) => {
    const row = document.createElement('div');
    row.className = 'play-row';
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: '▶' });
    b.setAttribute('aria-label', 'Play back');
    b.addEventListener('click', () => playBack(p));
    row.append(Object.assign(document.createElement('span'), { textContent: playSummary(p) }), b);
    return row;
  }));
}

// ---- playback: hear the song (the hands shown) from the notes at the keys ----
/**
 * Play the song from where the notes stand (from the start once it is
 * finished), at its tempo times Speed. The notes move as for scrubbing, so
 * practice continues from where playback stops; keys light while their note sounds.
 */
function startPlayback(): void {
  if (isFree() || !session.steps.length) return;
  if (run === 'running') pauseRun();
  if (run === 'over') toReady();
  heldEarly.clear();
  const bps = conductor.beatsPerS;
  const hands = handsOf(settings.hands);
  const notes = song.events.filter((e) => hands.has(e.hand))
    .map((e) => ({ midi: e.midi, start: e.start / bps, duration: e.dur / bps, velocity: VELOCITY_REF, hand: e.hand }));
  conductor.scrubStart();
  // At the end (finished, or at the last note, where a playback to the end stops): from the start.
  const last = session.steps.at(-1)?.start ?? 0;
  if (session.finished || conductor.beat >= last - 1e-6) { const from = conductor.beat; conductor.scrubTo(-Infinity); scrollFrom(from); } // clamped to the lead-in
  // A new player each time: the synth is rebuilt after the screen has been locked.
  // Keys light in the hand colour of the note sounding.
  player = new Player(audio().synth, (m, on, n) => keyboard.setSounding(m, on, n.hand));
  player.play(notes, conductor.beat / bps, (s) => conductor.scrubTo(s * bps), () => {
    conductor.scrubEnd();
    makeDriver();
    render();
  });
  makeDriver();
  render();
}

function stopPlayback(): void { player?.stop(); }

playBtn.addEventListener('click', () => (player?.playing ? stopPlayback() : startPlayback()));

// ---- microphone: listening, calibration and recording share one capture ----
function learn(notes: readonly number[], t: number, others: readonly number[], rate: number): void {
  listener?.detector.learn(notes, t, others, rate);
}

function onChunk(chunk: Float32Array, atMs: number): void {
  let sum = 0;
  for (const x of chunk) sum += x * x;
  const db = 10 * Math.log10(sum / chunk.length + 1e-12); // dBFS
  $('level').style.width = `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%`;

  if (neural.active) { neural.push(chunk, atMs); return; }
  const samples = resampler!.push(chunk);
  if (liveWorker) {
    liveClock.advance(samples.length / SAMPLE_RATE, atMs);
    liveWorker.postMessage({ audio: samples });
  }
  if (!driver || !listener) return;
  const d = driver;
  listener.push(samples, () => d.candidates(), (r) => {
    // The iPad hears its own speaker: ignore detections while the screen keyboard sounds.
    if (engine.current?.isSounding()) return;
    judge(d, r.onsets, listener!.time);
  });
}

/** Heard onsets -> practice moves (now: the listener's clock, same as the onset times). */
function judge(d: WaitDriver | CalibrationDriver, onsets: readonly NoteOnset[], now: number): void {
  const moves = d.feed(onsets, now);
  if (DEBUG && (onsets.length || moves.length)) {
    console.debug(`t=${now.toFixed(2)} step=${session.position} onsets=${onsets.map((o) => `${o.midi}:${o.gain.toFixed(2)}`).join(',')} moves=${moves.map((m) => `${m.result}:${m.midi}`).join(',')}`);
  }
  if (d !== calDriver()) for (const o of onsets) {
    const m = moves.find((x) => x.midi === o.midi);
    note({ type: 'on', midi: o.midi, source: 'mic', ...(m ? verdict(m.result, m.timing ?? null) : {}) });
  }
  applyMoves(moves);
  // Every note heard is shown, also those that did not count (already played,
  // too early, not judged): the moves above have flashed the ones that did.
  const judged = new Set(moves.filter((m) => m.result !== 'ignored' && m.result !== 'repeat' && m.result !== 'missed').map((m) => m.midi));
  for (const o of onsets) if (!judged.has(o.midi)) keyboard.flash(o.midi, 'heard');
}

/** Notes from the neural listener: to the recording, or judged in practice. */
function onNeuralEvents(events: NoteEvent[], processed: number): void {
  const clock = neural.clock;
  if (clock.sent - processed > 1) showError('This device is too slow to follow the piano live: notes may arrive late.');
  if (liveSink) {
    for (const e of events) {
      const ms = clock.msAt(e.time);
      liveSink(e.type === 'on' ? { type: 'on', midi: e.pitch, t: e.time, velocity: NEURAL_VELOCITY } : { type: 'off', midi: e.pitch, t: e.time }, ms);
    }
    return;
  }
  if (!driver) return;
  // The iPad hears its own speaker: ignore detections while the screen keyboard sounds.
  if (engine.current?.isSounding()) return;
  const onsets = events.filter((e) => e.type === 'on').map((e) => ({ midi: e.pitch, t: e.time, gain: 1 }));
  if (onsets.length) judge(driver, onsets, clock.sent);
}

/** Load the neural model (download on first use), showing progress; false if it failed. */
async function ensureNeural(): Promise<boolean> {
  if (neural.ready) return true;
  const mb = (b: number) => Math.round(b / 1e6);
  try {
    await neural.load((loaded, total) => {
      showMode(`Loading neural listener ${mb(Math.min(loaded, total))} / ${mb(total)} MB`);
    });
    showError(null);
    return true;
  } catch (e) {
    showError(`Could not load the neural listener: ${(e as Error).message}`);
    return false;
  }
}

async function ensureMic(): Promise<boolean> {
  if (engine.micRunning) return true;
  try {
    const rate = await engine.startMic();
    micRate = rate;
    resampler = new StreamResampler(rate, SAMPLE_RATE);
    listener = new Listener(dict);
    showError(null);
    return true;
  } catch (e) {
    const name = (e as DOMException).name;
    showError(name === 'NotAllowedError'
      ? micDeniedHelpHere()
      : `Could not start the microphone: ${(e as Error).message}`);
    return false;
  }
}

function releaseMicIfUnused(): void {
  if (mode === 'idle' && !liveSink) engine.stopMic();
}

async function setMode(m: Mode): Promise<void> {
  if (isFree() && m === 'calibrate') m = 'idle'; // calibration plays through a song
  endFreeListening();
  if (m !== 'idle' && !(await ensureMic())) m = 'idle';
  if (m === 'listen' && useNeural() && !(await ensureNeural())) m = 'idle';
  // Free play: the piano is transcribed live (notes with their lengths), as when recording.
  if (m === 'listen' && isFree() && !(await startListening(onFreeEvent))) m = 'idle';
  mode = m;
  if (m === 'listen' && useNeural() && !isFree()) neural.start(micRate);
  else if (!liveSink) neural.stop();
  conductor.lenient = m === 'calibrate';
  if (m === 'calibrate') { stopPlayback(); const from = conductor.beat; session.restart(); conductor.restart(); scrollFrom(from); }
  makeDriver();
  releaseMicIfUnused();
  render();
}

/**
 * A note heard from the piano in free play, at `ms`: when it actually started
 * or ended on the piano (performance.now() clock), from the listener's event
 * time. Its bar is drawn from those times, so it sits where the note was played
 * and is as long as it sounded (an end dated back to when the note's sound dropped
 * shortens it then). Its key is lit from when the start arrives to when the end
 * arrives (the listener's delay, ~0.2 s, after the piano): it cannot light up
 * in the past.
 */
function onFreeEvent(e: LiveEvent, ms: number): void {
  if (e.type === 'off') {
    rising.noteOff(e.midi, 'mic', ms);
    keyboard.setSounding(e.midi, false);
    return;
  }
  // The iPad hears its own speaker: a note heard while the screen keys sound is that.
  if (engine.current?.isSounding()) return;
  rising.noteOn(e.midi, 'mic', ms);
  keyboard.setSounding(e.midi, true);
}

/** Stop free play's listening, if on; notes still held end now. */
function endFreeListening(): void {
  if (liveSink !== onFreeEvent) return;
  stopListening();
  rising.releaseAll('mic');
  keyboard.clearSounding();
}

// ---- recording: live in the editor, from the screen keys and the piano ----
/** Record: a new song opens in the editor and records what is played, on screen or on the piano (Screen | Piano). */
async function record(): Promise<void> {
  if (!(await openDocument(blankSong(RECORDING_BPM, `Recording ${new Date().toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`), null, false))) return;
  editor.startRecording();
}

async function startListening(onEvent: (e: LiveEvent, ms: number) => void): Promise<boolean> {
  if (!(await ensureMic())) return false;
  if (useNeural()) {
    if (!(await ensureNeural())) return false;
    liveSink = onEvent;
    neural.start(micRate);
    return true;
  }
  liveWorker?.terminate();
  const w = new Worker(new URL('./audio/liveWorker.ts', import.meta.url), { type: 'module' });
  liveWorker = w;
  liveClock.reset();
  liveSink = onEvent;
  w.postMessage({ templates: calibrated ? dict.rows() : null });
  w.onmessage = (e: MessageEvent<{ events: LiveEvent[]; time: number }>) => {
    for (const ev of e.data.events) liveSink?.(ev, liveClock.msAt(ev.t));
    // The worker keeps up if it has processed (almost) everything sent.
    if (liveClock.sent - e.data.time > 1) showError('This device is too slow to follow the piano live: notes may arrive late.');
  };
  return true;
}

/** The editor ends notes still held itself when recording stops, so the worker is simply stopped. */
function stopListening(): void {
  liveWorker?.terminate();
  liveWorker = null;
  liveSink = null;
  if (mode !== 'listen') neural.stop();
  releaseMicIfUnused();
}

/** A new, empty song (not saved: it becomes the editor's draft). */
function blankSong(bpm: number, title: string): UserSong {
  return { id: newSongId(), title, bpm, beatsPerBar: 4, notes: [] };
}


// ---- song editor ----
const editor = new EditorPanel({
  synth: () => audio().synth,
  save: () => stage(),
  saveSong: () => saveDoc(),
  unsaved: () => draft !== null && isDirty(draft),
  imported: (u) => { openDocument(u, null, false); },
  deleted: () => {
    // Delete the saved song (a song not saved yet is just thrown away), and stay in the editor.
    const base = draft?.base;
    if (base) { userSongs = userSongs.filter((x) => x.id !== base); persistSongs(); }
    draft = null;
    const next = userSongs.at(-1);
    if (next) openDocument(next, next.id, true);
    else openDocument(blankSong(DEFAULT_BPM, 'New song'), null, false);
  },
  closed: () => {
    document.body.classList.remove('editing');
    // Practice the saved song (or the song before); unsaved changes stay staged for the next Open editor.
    const d = draft;
    if (d && !isDirty(d)) { draft = null; stage(); }
    selectSong(d?.base && findSong(d.base) ? d.base : d && findSong(d.from) ? d.from : FREE_PLAY.id);
  },
  showSong: showEditorKeys,
  moveKeys: (n) => moveEditorKeys((whites, w) => clampWindow(whites, { start: w.start + n, count: w.count })),
  keepVisible: (notes) => { moveEditorKeys((whites, w) => follow(whites, w, notes)); },
  error: showError,
  listen: startListening,
  stopListening,
  recordSource: () => settings.recSource,
  addNotes: () => settings.addNotes,
  setAddNotes: (on) => { settings.addNotes = on; saveSettings(settings); },
  heard: (midi, on) => keyboard.setSounding(midi, on),
  soundingItself: () => engine.current?.isSounding() ?? false,
});

function openEditor(u: UserSong): void {
  stopPlayback();
  openSheet(null); // it slides away rather than vanishing with the practice view
  void setMode('idle');
  document.body.classList.add('editing');
  editor.open(u, $('stage'));
}

// ---- the editor's document (music/draft.ts): edits are staged; Save / Save as write the song ----
let draft: Draft | null = loadDraft();
/** Stage the draft (or clear it). */
function stage(): void {
  if (!saveDraft(draft)) showError('Could not keep your changes on this device (storage full, or private browsing).');
}

/** Before unsaved changes are thrown away: ask. True: go ahead. */
async function mayDiscard(): Promise<boolean> {
  return !draft || !isDirty(draft) || askYes(`Discard the changes to "${draft.song.title}" that are not saved?`, 'Discard', true);
}

/**
 * Open a song in the editor as the document. base: the saved song it saves to (null: not saved
 * yet); opened: its content counts as saved (an opened song, a built-in one), not as new work
 * (a recording, an import). False if the player kept the unsaved changes instead.
 */
async function openDocument(doc: UserSong, base: string | null, opened: boolean): Promise<boolean> {
  if (editor.active) editor.flushSave();
  if (draft && draft.song !== doc && !(await mayDiscard())) return false;
  const from = draft && editor.active ? draft.from : song.id;
  draft = { song: structuredClone(doc), base, saved: opened ? structuredClone(doc) : null, from };
  stage();
  openEditor(draft.song);
  fillEditorSongList();
  return true;
}

/** Edit a song from the library: your own songs open; a built-in one opens as a copy, saved when you save it. */
function editFromLibrary(id: string): void {
  if (draft && editor.active && (draft.base === id || draft.song.id === id)) return; // already open
  const own = userSongs.find((x) => x.id === id);
  if (own) { openDocument(own, own.id, true); return; }
  const s = findSong(id);
  if (s && s.id !== FREE_PLAY.id) openDocument(copyOf(s), null, true);
}

/** Open editor (practice): unsaved work first; else this song (in Free play your newest song, or a new one). */
function openEditorHere(): void {
  openSheet(null);
  if (draft) { openEditor(draft.song); fillEditorSongList(); return; }
  if (!isFree()) { editFromLibrary(song.id); return; }
  const last = userSongs.at(-1);
  if (last) openDocument(last, last.id, true);
  else openDocument(blankSong(DEFAULT_BPM, 'New song'), null, false);
}

/** Save: write the draft over its song; a song not saved yet asks for a name. */
function saveDoc(): void {
  if (!draft) return;
  editor.flushSave();
  const i = draft.base ? userSongs.findIndex((u) => u.id === draft!.base) : -1;
  if (i < 0) { saveDocAs(); return; }
  userSongs[i] = structuredClone(draft.song);
  persistSongs();
  draft.saved = structuredClone(draft.song);
  stage();
  editor.songChanged();
}

/** Save as: a new song under a name the player gives. */
async function saveDocAs(): Promise<void> {
  if (!draft) return;
  editor.flushSave();
  const name = await askText('Save as', draft.base ? `${draft.song.title} (copy)` : draft.song.title, 'Save');
  if (!name || !draft) return;
  draft.song.id = newSongId();
  draft.song.title = name;
  userSongs.push(structuredClone(draft.song));
  persistSongs();
  draft.base = draft.song.id;
  draft.saved = structuredClone(draft.song);
  stage();
  editor.songChanged();
}

/** Discard changes: back to the saved version (a song never saved: empty again). */
async function discardChanges(): Promise<void> {
  if (!draft || !isDirty(draft) || !(await askYes(`Discard the changes to "${draft.song.title}" since it was last saved?`, 'Discard', true)) || !draft) return;
  draft.song = draft.saved ? structuredClone(draft.saved) : { ...draft.song, notes: [] };
  stage();
  openEditor(draft.song);
}

/** The editor's library marks the saved song the draft belongs to (a copy not saved yet: none). */
function fillEditorSongList(): void { editorLibrary.setCurrent(draft?.base ?? ''); }

function showError(msg: string | null): void {
  if (msg !== null) $('error').textContent = msg; // kept while it shrinks away
  setShown($('error'), msg !== null);
}

// ---- wiring ----
initAsk();
octaveBox.checked = settings.ignoreOctave;

const soundSel = $<HTMLSelectElement>('sound');
function fillSoundList(): void {
  soundSel.replaceChildren();
  const group = (label: string, list: [string, SoundDef][]) => {
    if (!list.length) return;
    const g = document.createElement('optgroup');
    g.label = label;
    for (const [id, d] of list) g.append(new Option(d.name, id));
    soundSel.append(g);
  };
  group('Instruments', Object.entries(SOUNDS));
  group('My instruments', instruments.map((x) => [x.id, x.def]));
  soundSel.value = settings.sound;
}

function useSound(id: string): void {
  settings.sound = id;
  saveSettings(settings);
  engine.setSound(soundOf(id)!);
}

/** Let the sound be heard: middle C for half a second. */
function previewSound(): void {
  const s = audio().synth;
  s.noteOn(PREVIEW_MIDI);
  clearTimeout(previewEnd);
  previewEnd = window.setTimeout(() => s.noteOff(PREVIEW_MIDI), 500);
}

function persistInstruments(): void {
  if (!saveInstruments(instruments)) showError('Could not save your instruments on this device (storage full, or private browsing).');
}

/** A new instrument of the user's, made the current sound. */
function addInstrument(def: SoundDef): void {
  const id = newInstrumentId();
  instruments.push({ id, def });
  persistInstruments();
  useSound(id);
  fillSoundList();
}

const soundEditBtn = $<HTMLButtonElement>('soundEdit');
const builder = new InstrumentPanel({
  change: (def) => {
    if (!isOwnSound(settings.sound)) {
      // A built-in sound is copied on its first change, like a built-in song.
      const orig = soundOf(settings.sound)!;
      if (def.name === orig.name) def.name = `${orig.name} (mine)`.slice(0, 60);
      addInstrument(def);
      builder.setOwn(true, def.name);
      return;
    }
    const inst = instruments.find((x) => x.id === settings.sound)!;
    const renamed = inst.def.name !== def.name;
    inst.def = def;
    persistInstruments();
    engine.setSound(def);
    if (renamed) fillSoundList();
  },
  copy: () => {
    const def = cloneSound(soundOf(settings.sound)!);
    def.name = `${def.name} copy`.slice(0, 60);
    addInstrument(def);
    builder.show(def, true);
  },
  remove: async () => {
    const inst = instruments.find((x) => x.id === settings.sound);
    if (!inst || !(await askYes(`Delete the instrument “${inst.def.name}”?`, 'Delete', true))) return;
    instruments = instruments.filter((x) => x !== inst);
    persistInstruments();
    useSound(DEFAULT_SOUND);
    fillSoundList();
    builder.show(soundOf(DEFAULT_SOUND)!, false);
  },
  done: () => openSheet(null),
});
$('stage').append(builder.el);
builder.el.classList.add('practice', 'sheet'); // the editor has no sound choice of its own
soundEditBtn.addEventListener('click', () => {
  openSheet(builder.el);
  builder.show(soundOf(settings.sound)!, isOwnSound(settings.sound));
});

fillSoundList();
soundSel.addEventListener('change', () => {
  useSound(soundSel.value);
  if (!builder.el.hidden) builder.show(soundOf(settings.sound)!, isOwnSound(settings.sound));
  previewSound();
});

handBtns.forEach((b) => b.addEventListener('click', () => {
  settings.hands = b.dataset.hands as HandChoice;
  saveSettings(settings);
  loadSong(song, true);
}));

$('openEditor').addEventListener('click', openEditorHere);
$('edNew').addEventListener('click', () => openDocument(blankSong(DEFAULT_BPM, 'New song'), null, false));
$('edSave').addEventListener('click', saveDoc);
$('edSaveAs').addEventListener('click', saveDocAs);
$('edRevert').addEventListener('click', discardChanges);
octaveBox.addEventListener('change', () => {
  settings.ignoreOctave = octaveBox.checked;
  session.options.ignoreOctave = octaveBox.checked;
  saveSettings(settings);
});
const restartBtn = $<HTMLButtonElement>('restart');
let restartTimer = 0;
function offerRestart(show: boolean): void {
  restartBtn.hidden = !show;
  $('readoutBtn').setAttribute('aria-expanded', String(show));
  clearTimeout(restartTimer);
  if (show) restartTimer = window.setTimeout(() => offerRestart(false), 4000);
}
$('readoutBtn').addEventListener('click', () => offerRestart(restartBtn.hidden !== false));
/** Back to the start, ready (a play in progress is kept as stopped). */
const restart = () => {
  stopPlayback();
  closeReplay();
  if (run === 'running' || run === 'paused') finishRun(false);
  toReady();
};
restartBtn.addEventListener('click', () => { offerRestart(false); restart(); });
$('again').addEventListener('click', restart);
const listenSel = $<HTMLSelectElement>('listenWith');
listenSel.value = settings.listener;
listenSel.addEventListener('change', () => {
  settings.listener = listenSel.value as ListenerChoice;
  saveSettings(settings);
  // Listening goes on with the new listener (the neural one loads first).
  if (mode === 'calibrate' && useNeural()) void setMode('idle');
  else if (mode === 'listen') void setMode('listen');
  else render();
});
listenBtn.addEventListener('click', () => void setMode(mode === 'listen' ? 'idle' : 'listen'));
calBtn.addEventListener('click', () => { openSheet(null); void setMode(mode === 'calibrate' ? 'idle' : 'calibrate'); });
recBtn.addEventListener('click', record);
// Hold Record (or right-click it) to choose what it records.
const recMenu = new RecordSourceMenu($('recMenu'), {
  get: () => settings.recSource,
  // A new choice answers any microphone message shown for the old one.
  set: (s: RecordSource) => { settings.recSource = s; saveSettings(settings); showError(null); },
  locked: () => editor.recording,
});
recMenu.attach(recBtn);
recMenu.attach($<HTMLButtonElement>('edRec'));
const fingerSwitch = $<HTMLInputElement>('fingerKeys');
fingerSwitch.checked = settings.fingerKeys;
fingerSwitch.addEventListener('change', () => {
  settings.fingerKeys = fingerSwitch.checked;
  saveSettings(settings);
  keyWin = null; // placed afresh at the new size
  keyWinMoved = false;
  shownRange = '';
  fitWindow();
  showKeys();
});
keysBtn.addEventListener('click', () => {
  // The range picker sits right above the keys it changes.
  openSheet(null);
  picker.show(settings.keys, songRange());
  keysBtn.setAttribute('aria-pressed', 'true');
});
$('resetCal').addEventListener('click', () => {
  saveTemplates(null);
  dict = new NoteDictionary();
  if (listener) listener = new Listener(dict);
  calibrated = false;
  makeDriver();
  render();
});

// Release the microphone when the page is hidden (iOS keeps its indicator on otherwise).
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  stopPlayback();
  if (run === 'running') pauseRun(); // the clock would run on meanwhile
  pauseReplay();
  void setMode('idle');
  engine.stopMic(); // the audio context itself is kept and resumed when visible again
  editor.stopRecording(); // timing would be meaningless across the pause
  editor.stopListen(); // the microphone is released
  editor.flushSave();
});

selectSong(findSong(settings.songId) ? settings.songId : FREE_PLAY.id);

// ---- where the player is, kept across reloads (viewState.ts) ----
function currentView(): ViewState {
  const open: OpenSheet = editor.active
    ? (editor.sheetOpen ? 'edSong' : null)
    : sheet === songSheet ? 'song' : sheet === settingsSheet ? 'settings' : sheet === builder.el ? 'builder' : null;
  return { editing: editor.current?.id ?? null, cursor: editor.cursor, beat: isFree() ? 0 : conductor.beat, sheet: open };
}
const keepView = () => saveView(currentView());
// A reload (or Safari evicting the tab) passes through these.
window.addEventListener('pagehide', keepView);
document.addEventListener('visibilitychange', () => { if (document.hidden) keepView(); });

function restoreView(v: ViewState): void {
  // The editor, on its draft (staged edits included).
  if (v.editing && draft && draft.song.id === v.editing) {
    openEditor(draft.song);
    fillEditorSongList();
    editor.restoreCursor(v.cursor);
    if (v.sheet === 'edSong') editor.openSongSheet();
    return;
  }
  if (!isFree() && v.beat > 0) {
    conductor.scrubStart();
    conductor.scrubTo(v.beat);
    conductor.scrubEnd();
    makeDriver();
    render();
  }
  if (v.sheet === 'song') openSheet(songSheet);
  else if (v.sheet === 'settings') openSheet(settingsSheet);
  else if (v.sheet === 'builder') soundEditBtn.click();
}
restoreView(loadView());

// ---- a link to a MIDI file: ?midi=<address of a .mid> opens it as Import MIDI does ----
{
  const link = new URLSearchParams(location.search).get('midi');
  if (link) void openMidiLink(link);
}
async function openMidiLink(link: string): Promise<void> {
  // Used once: a reload keeps the imported song (unsaved, as staged edits are) and does not import it again.
  const here = new URL(location.href);
  here.searchParams.delete('midi');
  history.replaceState(history.state, '', here);
  let url: URL;
  try { url = new URL(link, location.href); } catch { showError(`Not a link to a MIDI file: ${link}`); return; }
  const name = decodeURIComponent(url.pathname.split('/').pop() || url.hostname);
  let data: Uint8Array;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`the site answered ${r.status} ${r.statusText}`);
    data = new Uint8Array(await r.arrayBuffer());
  } catch (err) {
    // A site that does not allow other pages to load its files (no CORS header) fails as a TypeError.
    const why = err instanceof TypeError ? 'the site could not be reached, or does not let other pages load its files' : (err as Error).message;
    showError(`Could not open ${name}: ${why}`);
    return;
  }
  editor.importMidi(data, name);
}

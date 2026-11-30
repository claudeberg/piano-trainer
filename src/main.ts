import './style.css';
import { SONGS, DEFAULT_BPM, type Song } from './music/songs';
import { buildSteps, type Hand } from './music/score';
import {
  loadUserSongs, saveUserSongs, toSong, copyOf, newSongId,
  type UserSong,
} from './music/userSongs';
import { PracticeSession } from './practice';
import { Keyboard } from './ui/keyboard';
import { FallingNotes } from './ui/fallingNotes';
import { bindPointers } from './ui/pointers';
import { rangeFor } from './ui/layout';
import { RangePicker } from './ui/rangePicker';
import { TimingPanel } from './ui/timingPanel';
import { Conductor } from './timing';
import { midiToName } from './music/notes';
import { Synth, SOUNDS, type SoundId, type SoundDef } from './audio/synth';
import { loadPianoSamples } from './audio/pianoSamples';
import { MicCapture } from './audio/capture';
import { StreamResampler } from './audio/resample';
import { Listener } from './audio/listener';
import { NoteDictionary } from './audio/nmf';
import { SAMPLE_RATE } from './audio/spectrum';
import { WaitDriver, CalibrationDriver, type DriverMove } from './audio/waitDriver';
import { loadSettings, saveSettings, loadTemplates, saveTemplates, handsOf, type HandChoice, type RecordSource } from './settings';
import { disableZoom } from './ui/noZoom';
import { EditorPanel } from './ui/editorPanel';
import type { LiveEvent } from './audio/liveTranscriber';

disableZoom();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const songSel = $<HTMLSelectElement>('song');
const octaveBox = $<HTMLInputElement>('octave');
const listenBtn = $<HTMLButtonElement>('listen');
const calBtn = $<HTMLButtonElement>('calibrate');
const recBtn = $<HTMLButtonElement>('record');
const handBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-hands]')];
/** Screen | Piano: one choice, shown in the practice header and in the editor. */
const recSrcBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-rec]')];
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

// ---- audio (created on the first gesture: iOS only starts audio from one) ----
let ctx: AudioContext | null = null;
let synth: Synth | null = null;

/**
 * iPhone / iPad. iPadOS reports itself as a Mac ("MacIntel"), so it is told
 * apart by touch points (desktop Macs report 0). The audio workarounds below
 * are for iOS only: on a Mac they made Safari's audio stop until Safari was
 * restarted, and there is no silent switch or screen lock to work around.
 */
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * iOS 17+ Audio Session API. "playback" plays even in silent mode (the default
 * "auto" lets the silent switch mute it), but Safari refuses microphone capture
 * under it ("AudioSession category is not compatible with audio capture").
 * So on iOS: "play-and-record" while the mic is on, "playback" otherwise.
 * Elsewhere the session is left alone (macOS Safari also has the API).
 */
function setAudioSession(type: 'playback' | 'play-and-record'): void {
  if (!IOS) return;
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = type;
}

/** Stop the microphone and return to the playback session. */
function stopMic(): void {
  mic?.stop();
  void micCtx?.suspend(); // nothing to process until the mic is used again
  setAudioSession('playback');
}

/**
 * Set when the page was hidden (screen locked, app switched). iOS interrupts
 * audio then, and an AudioContext that lived through it can stay silent or
 * stuck after unlocking even when resume() is called, so the next key press
 * builds a fresh one.
 */
let audioStale = false;

// Start loading the recorded piano now, so it is ready by the first key press.
// An offline context decodes without the user gesture a live one needs.
if ((SOUNDS[settings.sound] as SoundDef).sampled) {
  void loadPianoSamples(new OfflineAudioContext(1, 1, 44100)).catch(() => { /* the synthesised piano plays instead */ });
}

function audio(): { ctx: AudioContext; synth: Synth } {
  if (ctx && (audioStale || ctx.state === 'closed')) {
    void ctx.close().catch(() => { /* already closed */ });
    ctx = null;
    synth = null;
  }
  audioStale = false;
  if (!ctx) {
    setAudioSession('playback');
    ctx = new AudioContext({ latencyHint: 'interactive' });
    synth = new Synth(ctx);
    synth.setSound(settings.sound);
  }
  // 'interrupted' (WebKit) or 'suspended': try to resume, and only if that
  // fails build a fresh context on the next touch. Rebuilding at once on every
  // touch while WebKit reports 'interrupted' closed each context before its
  // sound came out (silent Safari on macOS, where output runs ~1 s behind).
  if (ctx.state !== 'running') {
    const c = ctx;
    c.resume().catch(() => { if (ctx === c) audioStale = true; });
  }
  return { ctx, synth: synth! };
}

// ---- microphone state (declared before first render) ----
let mic: MicCapture | null = null;
let listener: Listener | null = null;
let resampler: StreamResampler | null = null;
/** Live transcription of the microphone while the editor records (a worker), and where its notes go. */
let liveWorker: Worker | null = null;
let liveSink: ((e: LiveEvent, ms: number) => void) | null = null;
/** Seconds of 22050 Hz audio sent to the worker: maps its audio times back to performance.now(). */
let liveSent = 0;

// ---- songs: built-in plus the user's own ----
let userSongs = loadUserSongs();
const findSong = (id: string): Song | undefined => {
  const u = userSongs.find((x) => x.id === id);
  return u ? toSong(u) : SONGS.find((x) => x.id === id);
};

function fillSongList(): void {
  songSel.replaceChildren();
  const group = (label: string, list: { id: string; title: string }[]) => {
    if (!list.length) return;
    const g = document.createElement('optgroup');
    g.label = label;
    for (const x of list) g.append(new Option(x.title, x.id));
    songSel.append(g);
  };
  group('Songs', SONGS);
  group('My songs', userSongs);
  songSel.value = song.id;
}

function persistSongs(): void {
  if (!saveUserSongs(userSongs)) showError('Could not save your songs on this device (storage full, or private browsing).');
}

function selectSong(id: string): void {
  settings.songId = id;
  saveSettings(settings);
  loadSong(findSong(id) ?? SONGS[0]);
  fillSongList();
}

// ---- song / session ----
let song: Song = SONGS[0];
let session: PracticeSession;
type Mode = 'idle' | 'listen' | 'calibrate';
let mode: Mode = 'idle';
let driver: WaitDriver | CalibrationDriver | null = null;

const falling = new FallingNotes();
$('stage').prepend(falling.el);
let conductor: Conductor;

// Drag the falling notes to move through the song (like scrolling the editor):
// they follow the finger, and practice continues from the first note at the keys.
/** Finger travel (CSS px) before a touch on the notes becomes a drag. */
const SCRUB_SLOP_PX = 8;
let scrub: { id: number; y0: number; beat0: number; active: boolean } | null = null;
bindPointers(falling.el, {
  down: (e) => {
    if (scrub) return; // one finger
    e.preventDefault();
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
  if (scrub) return; // a finger is already dragging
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
const keyboard = new Keyboard(
  (midi) => {
    audio().synth.noteOn(midi);
    if (editor.active) editor.keyDown(midi);
    else {
      const result = session.play(midi);
      applyMoves([{ midi, t: 0, result, timing: session.lastTiming }]);
    }
  },
  (midi) => {
    synth?.noteOff(midi);
    editor.keyUp(midi);
  },
);
$('kbd').append(keyboard.el);

// Start audio on the first touch anywhere (a song, a button, the stage), not
// on the first note: building and starting the context takes a moment on iOS,
// which delayed the first note. Safari allows it only in a user gesture, so a
// key pressed as the very first touch still waits. Also covers rebuilding the
// context after the screen was locked (audio() does that when it is stale).
document.addEventListener('pointerdown', () => { audio(); }, { capture: true });

const keysBtn = $<HTMLButtonElement>('keys');
const picker = new RangePicker(
  (r) => { settings.keys = r; saveSettings(settings); applyRange(); },
  () => { picker.hide(); keysBtn.setAttribute('aria-pressed', 'false'); },
);
$('kbd').before(picker.el);
picker.el.classList.add('practice'); // range picking is for practice; the editor has its own key controls

const timingBtn = $<HTMLButtonElement>('timingBtn');
const timingPanel = new TimingPanel(
  (c) => {
    settings.timing = c.timing;
    settings.timingMarks = c.marks;
    saveSettings(settings);
    conductor.options = settings.timing;
    kick();
    render();
  },
  () => { timingPanel.hide(); timingBtn.setAttribute('aria-pressed', 'false'); },
);
$('kbd').before(timingPanel.el);
timingPanel.el.classList.add('practice');

// ---- song clock: one animation loop advances the conductor and redraws the notes ----
let raf = 0;
let lastFrame = 0;
let shownStep = -1;
function kick(): void {
  if (!raf) { lastFrame = performance.now(); raf = requestAnimationFrame(frame); }
}
function frame(now: number): void {
  const dt = Math.min(0.1, (now - lastFrame) / 1000); // a stalled tab must not skip notes
  lastFrame = now;
  conductor.tick(dt);
  if (session.position !== shownStep) render(); // a step was missed by timing
  else if (conductor.over && $('done').hidden) render(); // the last note has run its length
  falling.draw(conductor.beat);
  raf = conductor.moving ? requestAnimationFrame(frame) : 0;
}

/** Notes the timing rules gave up on: show them as wrong. */
function onMissed(midis: number[]): void {
  for (const m of midis) keyboard.flash(m, 'wrong');
  if (session.finished) onSongDone();
}

function loadSong(s: Song): void {
  song = s;
  songSel.value = s.id;
  const hands = handsOf(settings.hands);
  session = new PracticeSession(buildSteps(s.events, hands), { ignoreOctave: settings.ignoreOctave });
  conductor = new Conductor(session, s.bpm, s.beatsPerBar, settings.timing, onMissed);
  conductor.lenient = mode === 'calibrate';
  session.timing = conductor;
  falling.setSong(s.events.filter((e) => hands.has(e.hand)), s.barStarts, s.beatsPerBar);
  makeDriver();
  applyRange();
}

/** Range that fits the whole song (both hands, so switching hands keeps the keyboard still). */
function songRange(): [number, number] {
  return rangeFor(song.events.map((e) => e.midi));
}

/** Show the keyboard range from settings: fitted to the song, or the user's fixed range. */
function applyRange(): void {
  const fitted = songRange();
  picker.setFitted(fitted);
  const [lo, hi] = settings.keys.fit ? fitted : [settings.keys.low, settings.keys.high];
  const hands = handsOf(settings.hands);
  const events = song.events.filter((e) => hands.has(e.hand));
  keyboard.setRange(lo, hi);
  falling.setRange(lo, hi);
  // Notes outside the shown keys cannot be seen or tapped: say so.
  const notes = events.map((e) => e.midi);
  const min = Math.min(...notes), max = Math.max(...notes);
  const outside = $('outside');
  outside.hidden = min >= lo && max <= hi;
  outside.textContent = `Song uses ${midiToName(min)}–${midiToName(max)}: some notes are outside the keys`;
  render();
}

function makeDriver(): void {
  listener?.detector.reset();
  if (mode === 'listen') driver = new WaitDriver(session, learn);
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
  if (mode === 'calibrate' || mode === 'listen') {
    saveTemplates(dict.rows());
    calibrated = true;
  }
  if (mode === 'calibrate') void setMode('idle');
}

function render(): void {
  const step = session.current;
  const targets = new Map<number, Hand>();
  if (step) for (const e of step.events) if (!session.isPlayed(e.midi)) targets.set(e.midi, e.hand);
  keyboard.setTargets(targets);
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
  $('mode').textContent = mode === 'listen' ? 'Listening' : mode === 'calibrate' ? 'Calibrating: play the shown notes' : '';
  $('calib').textContent = calibrated ? 'Tuned to your piano' : '';
  $('resetCal').hidden = !calibrated;
  handBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.hands === settings.hands)));
  listenBtn.setAttribute('aria-pressed', String(mode === 'listen'));
  calBtn.setAttribute('aria-pressed', String(mode === 'calibrate'));
  $('meter').hidden = !mic?.running;

  // Done once the last note has run its length, not when its key is pressed.
  $('done').hidden = !conductor.over || session.steps.length === 0;
  if (conductor.over) {
    const m = session.mistakes, st = conductor.stats;
    let text = m === 0 && st.missed === 0 ? 'Done, no mistakes!'
      : `Done, ${m} mistake${m === 1 ? '' : 's'}${st.missed ? `, ${st.missed} missed` : ''}.`;
    if (settings.timingMarks) text += ` On time ${st.ontime} · early ${st.early} · late ${st.late}`;
    $('doneText').textContent = text;
  }
}

// ---- microphone: listening, calibration and recording share one capture ----
function learn(notes: readonly number[], t: number, others: readonly number[], rate: number): void {
  listener?.detector.learn(notes, t, others, rate);
}

function onChunk(chunk: Float32Array): void {
  let sum = 0;
  for (const x of chunk) sum += x * x;
  const db = 10 * Math.log10(sum / chunk.length + 1e-12); // dBFS
  $('level').style.width = `${Math.max(0, Math.min(100, ((db + 60) / 60) * 100))}%`;

  const samples = resampler!.process(chunk);
  if (liveWorker) {
    liveSent += samples.length / SAMPLE_RATE;
    liveWorker.postMessage({ audio: samples });
  }
  if (!driver || !listener) return;
  const d = driver;
  listener.push(samples, () => d.candidates(), (r) => {
    // The iPad hears its own speaker: ignore detections while the screen keyboard sounds.
    if (synth?.isSounding()) return;
    const moves = d.feed(r.onsets, listener!.time);
    if (DEBUG && (r.onsets.length || moves.length)) {
      console.debug(`t=${listener!.time.toFixed(2)} step=${session.position} onsets=${r.onsets.map((o) => `${o.midi}:${o.gain.toFixed(2)}`).join(',')} moves=${moves.map((m) => `${m.result}:${m.midi}`).join(',')}`);
    }
    applyMoves(moves);
  });
}

/**
 * The microphone runs on its own AudioContext, not the synth's: in Safari,
 * starting capture on a context that is already playing can leave its output
 * buffered ~1 s ahead (WebKit bug 221334), so key presses would sound late.
 */
let micCtx: AudioContext | null = null;

async function ensureMic(): Promise<boolean> {
  audio(); // the synth's context first: it must exist for key sounds
  if (mic?.running) return true;
  try {
    setAudioSession('play-and-record'); // before capture starts: "playback" refuses it
    micCtx ??= new AudioContext();
    if (micCtx.state !== 'running') await micCtx.resume();
    const c = micCtx;
    mic ??= new MicCapture(c, onChunk);
    await mic.start();
    resampler = new StreamResampler(c.sampleRate, SAMPLE_RATE);
    listener = new Listener(dict);
    showError(null);
    return true;
  } catch (e) {
    setAudioSession('playback');
    const name = (e as DOMException).name;
    showError(name === 'NotAllowedError'
      ? 'Microphone permission was denied. Allow it in Settings › Safari › Microphone, then reload.'
      : `Could not start the microphone: ${(e as Error).message}`);
    return false;
  }
}

function releaseMicIfUnused(): void {
  if (mode === 'idle' && !liveWorker) stopMic();
}

async function setMode(m: Mode): Promise<void> {
  if (m !== 'idle' && !(await ensureMic())) m = 'idle';
  mode = m;
  conductor.lenient = m === 'calibrate';
  if (m === 'calibrate') { session.restart(); conductor.restart(); }
  makeDriver();
  releaseMicIfUnused();
  render();
}

// ---- recording: live in the editor, from the screen keys and the piano ----
/** Record: a new song opens in the editor and records what is played, on screen or on the piano (Screen | Piano). */
function record(): void {
  openEditor(newSongFrom([], RECORDING_BPM));
  editor.startRecording();
}

async function startListening(onEvent: (e: LiveEvent, ms: number) => void): Promise<boolean> {
  if (!(await ensureMic())) return false;
  liveWorker?.terminate();
  const w = new Worker(new URL('./audio/liveWorker.ts', import.meta.url), { type: 'module' });
  liveWorker = w;
  liveSent = 0;
  liveSink = onEvent;
  w.postMessage({ templates: calibrated ? dict.rows() : null });
  w.onmessage = (e: MessageEvent<{ events: LiveEvent[]; time: number }>) => {
    // An event at audio time t happened (liveSent - t) s before the audio sent so far, i.e. before now.
    const now = performance.now();
    for (const ev of e.data.events) liveSink?.(ev, now - (liveSent - ev.t) * 1000);
    // The worker keeps up if it has processed (almost) everything sent.
    if (liveSent - e.data.time > 1) showError('This device is too slow to follow the piano live: notes may arrive late.');
  };
  return true;
}

/** The editor ends notes still held itself when recording stops, so the worker is simply stopped. */
function stopListening(): void {
  liveWorker?.terminate();
  liveWorker = null;
  liveSink = null;
  releaseMicIfUnused();
}

/** A new song titled with the date and time, added to the user's songs. */
function newSongFrom(notes: UserSong['notes'], bpm: number): UserSong {
  const u: UserSong = {
    id: newSongId(),
    title: `Recording ${new Date().toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`,
    bpm,
    beatsPerBar: 4,
    notes,
  };
  userSongs.push(u);
  persistSongs();
  return u;
}


// ---- song editor ----
const editor = new EditorPanel({
  synth: () => audio().synth,
  save: () => persistSongs(),
  imported: (u) => { userSongs.push(u); persistSongs(); openEditor(u); },
  deleted: (u) => {
    userSongs = userSongs.filter((x) => x.id !== u.id);
    persistSongs();
    document.body.classList.remove('editing');
    selectSong(SONGS[0].id);
  },
  closed: (u) => {
    document.body.classList.remove('editing');
    selectSong(u.id);
  },
  setKeys: (lo, hi) => { keyboard.setRange(lo, hi); keyboard.setTargets(new Map()); },
  error: showError,
  listen: startListening,
  stopListening,
  recordSource: () => settings.recSource,
});

function openEditor(u: UserSong): void {
  void setMode('idle');
  document.body.classList.add('editing');
  editor.open(u, $('stage'));
}

function editCurrent(): void {
  const s = song;
  let u = userSongs.find((x) => x.id === s.id);
  if (!u) {
    u = copyOf(s);
    userSongs.push(u);
    persistSongs();
  }
  openEditor(u);
}

function newSong(): void {
  const u: UserSong = { id: newSongId(), title: 'New song', bpm: DEFAULT_BPM, beatsPerBar: 4, notes: [] };
  userSongs.push(u);
  persistSongs();
  openEditor(u);
}

function showError(msg: string | null): void {
  $('error').hidden = msg === null;
  $('error').textContent = msg ?? '';
}

// ---- wiring ----
octaveBox.checked = settings.ignoreOctave;

const soundSel = $<HTMLSelectElement>('sound');
for (const [id, s] of Object.entries(SOUNDS)) soundSel.add(new Option(s.name, id));
soundSel.value = settings.sound;
soundSel.addEventListener('change', () => {
  settings.sound = soundSel.value as SoundId;
  saveSettings(settings);
  const s = audio().synth;
  s.setSound(settings.sound);
  // Let the new sound be heard: middle C for half a second.
  s.noteOn(60);
  window.setTimeout(() => s.noteOff(60), 500);
});

songSel.addEventListener('change', () => selectSong(songSel.value));
handBtns.forEach((b) => b.addEventListener('click', () => {
  settings.hands = b.dataset.hands as HandChoice;
  saveSettings(settings);
  loadSong(song);
}));

$('edit').addEventListener('click', editCurrent);
$('newSong').addEventListener('click', newSong);
octaveBox.addEventListener('change', () => {
  settings.ignoreOctave = octaveBox.checked;
  session.options.ignoreOctave = octaveBox.checked;
  saveSettings(settings);
});
const restart = () => { session.restart(); conductor.restart(); makeDriver(); render(); };
$('restart').addEventListener('click', restart);
$('again').addEventListener('click', restart);
listenBtn.addEventListener('click', () => void setMode(mode === 'listen' ? 'idle' : 'listen'));
calBtn.addEventListener('click', () => void setMode(mode === 'calibrate' ? 'idle' : 'calibrate'));
recBtn.addEventListener('click', record);
function showRecSource(): void {
  for (const b of recSrcBtns) b.setAttribute('aria-checked', String(b.dataset.rec === settings.recSource));
}
recSrcBtns.forEach((b) => b.addEventListener('click', () => {
  settings.recSource = b.dataset.rec as RecordSource;
  saveSettings(settings);
  showRecSource();
}));
showRecSource();
timingBtn.addEventListener('click', () => {
  if (timingPanel.el.hidden) {
    timingPanel.show({ timing: settings.timing, marks: settings.timingMarks });
    timingBtn.setAttribute('aria-pressed', 'true');
  } else { timingPanel.hide(); timingBtn.setAttribute('aria-pressed', 'false'); }
});
keysBtn.addEventListener('click', () => {
  if (picker.el.hidden) { picker.show(settings.keys, songRange()); keysBtn.setAttribute('aria-pressed', 'true'); }
  else { picker.hide(); keysBtn.setAttribute('aria-pressed', 'false'); }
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
  void setMode('idle');
  stopMic();
  if (IOS) {
    // iOS interrupts audio while hidden: both contexts are rebuilt on next use
    // (see audioStale). Not on a Mac, where hiding is just another tab/window.
    audioStale = true;
    void micCtx?.close().catch(() => { /* already closed */ });
    micCtx = null;
    mic = null;
  }
  editor.stopRecording(); // timing would be meaningless across the pause
  editor.flushSave();
});

selectSong(findSong(settings.songId) ? settings.songId : SONGS[0].id);

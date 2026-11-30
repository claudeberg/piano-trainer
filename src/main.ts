import './style.css';
import { SONGS, type Song } from './music/songs';
import { buildSteps, type Hand } from './music/score';
import { writeMidi, type MidiNote } from './music/midiFile';
import { PracticeSession } from './practice';
import { Keyboard } from './ui/keyboard';
import { FallingNotes } from './ui/fallingNotes';
import { rangeFor } from './ui/layout';
import { RangePicker } from './ui/rangePicker';
import { midiToName } from './music/notes';
import { Synth } from './audio/synth';
import { MicCapture } from './audio/capture';
import { StreamResampler } from './audio/resample';
import { Listener } from './audio/listener';
import { NoteDictionary } from './audio/nmf';
import { SAMPLE_RATE } from './audio/spectrum';
import { WaitDriver, CalibrationDriver, type DriverMove } from './audio/waitDriver';
import { loadSettings, saveSettings, loadTemplates, saveTemplates, handsOf, type HandChoice } from './settings';
import { disableZoom } from './ui/noZoom';

disableZoom();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const songSel = $<HTMLSelectElement>('song');
const octaveBox = $<HTMLInputElement>('octave');
const listenBtn = $<HTMLButtonElement>('listen');
const calBtn = $<HTMLButtonElement>('calibrate');
const recBtn = $<HTMLButtonElement>('record');
const handBtns = [...document.querySelectorAll<HTMLButtonElement>('[data-hands]')];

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
function audio(): { ctx: AudioContext; synth: Synth } {
  if (!ctx) {
    // iOS 17+: the default session type is "ambient", which the silent switch /
    // Control Center silent mode mutes. "playback" plays regardless. Starting
    // the mic switches iOS to play-and-record by itself.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    ctx = new AudioContext({ latencyHint: 'interactive' });
    synth = new Synth(ctx);
  }
  if (ctx.state !== 'running') void ctx.resume();
  return { ctx, synth: synth! };
}

// ---- microphone state (declared before first render) ----
let mic: MicCapture | null = null;
let listener: Listener | null = null;
let resampler: StreamResampler | null = null;
let recording = false;
let recorded: Float32Array[] = [];
let lastNotes: MidiNote[] = [];

// ---- song / session ----
let song: Song;
let session: PracticeSession;
type Mode = 'idle' | 'listen' | 'calibrate';
let mode: Mode = 'idle';
let driver: WaitDriver | CalibrationDriver | null = null;

const falling = new FallingNotes();
falling.catchUp = settings.catchUp;
$('stage').prepend(falling.el);
const keyboard = new Keyboard(
  (midi) => { audio().synth.noteOn(midi); applyMoves([{ midi, t: 0, result: session.play(midi) }]); },
  (midi) => synth?.noteOff(midi),
);
$('kbd').append(keyboard.el);

const keysBtn = $<HTMLButtonElement>('keys');
const picker = new RangePicker(
  (r) => { settings.keys = r; saveSettings(settings); applyRange(); },
  () => { picker.hide(); keysBtn.setAttribute('aria-pressed', 'false'); },
);
$('kbd').before(picker.el);

function loadSong(s: Song): void {
  song = s;
  const hands = handsOf(settings.hands);
  session = new PracticeSession(buildSteps(s.events, hands), { ignoreOctave: settings.ignoreOctave });
  falling.setSong(s.events.filter((e) => hands.has(e.hand)), s.barStarts, s.beatsPerBar, s.bpm);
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
    if (m.result === 'ignored' || m.result === 'repeat') continue;
    keyboard.flash(m.midi, m.result === 'wrong' ? 'wrong' : 'correct');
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

  $('progress').textContent = `${Math.min(session.position, session.steps.length)} / ${session.steps.length}`;
  $('mistakes').textContent = `Mistakes: ${session.mistakes}`;
  $('mode').textContent = mode === 'listen' ? 'Listening' : mode === 'calibrate' ? 'Calibrating: play the shown notes' : '';
  $('calib').textContent = calibrated ? 'Tuned to your piano' : '';
  $('resetCal').hidden = !calibrated;
  handBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.hands === settings.hands)));
  listenBtn.setAttribute('aria-pressed', String(mode === 'listen'));
  calBtn.setAttribute('aria-pressed', String(mode === 'calibrate'));
  recBtn.setAttribute('aria-pressed', String(recording));
  recBtn.textContent = recording ? '■ Stop' : '● Record';
  $('meter').hidden = !mic?.running;

  $('done').hidden = !session.finished;
  if (session.finished) {
    const m = session.mistakes;
    $('doneText').textContent = m === 0 ? 'Done, no mistakes!' : `Done, ${m} mistake${m === 1 ? '' : 's'}.`;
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
  if (recording) recorded.push(samples);
  if (!driver || !listener) return;
  const d = driver;
  listener.push(samples, () => d.candidates(), (r) => {
    // The iPad hears its own speaker: ignore detections while the screen keyboard sounds.
    if (synth?.isSounding()) return;
    const moves = d.feed(r.onsets);
    if (DEBUG && (r.onsets.length || moves.length)) {
      console.debug(`t=${listener!.time.toFixed(2)} step=${session.position} onsets=${r.onsets.map((o) => `${o.midi}:${o.gain.toFixed(2)}`).join(',')} moves=${moves.map((m) => `${m.result}:${m.midi}`).join(',')}`);
    }
    applyMoves(moves);
  });
}

async function ensureMic(): Promise<boolean> {
  const { ctx: c } = audio();
  if (mic?.running) return true;
  mic ??= new MicCapture(c, onChunk);
  try {
    await mic.start();
    resampler = new StreamResampler(c.sampleRate, SAMPLE_RATE);
    listener = new Listener(dict);
    showError(null);
    return true;
  } catch (e) {
    const name = (e as DOMException).name;
    showError(name === 'NotAllowedError'
      ? 'Microphone permission was denied. Allow it in Settings › Safari › Microphone, then reload.'
      : `Could not start the microphone: ${(e as Error).message}`);
    return false;
  }
}

function releaseMicIfUnused(): void {
  if (mode === 'idle' && !recording) mic?.stop();
}

async function setMode(m: Mode): Promise<void> {
  if (m !== 'idle' && !(await ensureMic())) m = 'idle';
  mode = m;
  if (m === 'calibrate') session.restart();
  makeDriver();
  releaseMicIfUnused();
  render();
}

// ---- recording -> MIDI ----
async function toggleRecord(): Promise<void> {
  if (!recording) {
    if (!(await ensureMic())) return;
    recorded = [];
    recording = true;
    $('recPanel').hidden = false;
    $('recText').textContent = 'Recording…';
    $('recPlay').hidden = $('recSave').hidden = true;
    render();
    return;
  }
  recording = false;
  releaseMicIfUnused();
  render();
  const total = recorded.reduce((n, a) => n + a.length, 0);
  const pcm = new Float32Array(total);
  let off = 0;
  for (const a of recorded) { pcm.set(a, off); off += a.length; }
  recorded = [];
  $('recText').textContent = 'Transcribing… 0 %';
  const worker = new Worker(new URL('./audio/transcribeWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ progress?: number; notes?: MidiNote[] }>) => {
    if (e.data.progress !== undefined) $('recText').textContent = `Transcribing… ${Math.round(e.data.progress * 100)} %`;
    if (e.data.notes) {
      lastNotes = e.data.notes;
      $('recText').textContent = `${lastNotes.length} notes in ${(total / SAMPLE_RATE).toFixed(1)} s`;
      $('recPlay').hidden = $('recSave').hidden = lastNotes.length === 0;
      worker.terminate();
    }
  };
  worker.postMessage({ audio: pcm, templates: calibrated ? dict.rows() : null }, [pcm.buffer]);
}

function playBack(): void {
  const s = audio().synth;
  for (const n of lastNotes) {
    window.setTimeout(() => s.noteOn(n.midi), 100 + n.start * 1000);
    window.setTimeout(() => s.noteOff(n.midi), 100 + (n.start + n.duration) * 1000);
  }
}

function saveMidi(): void {
  const blob = new Blob([writeMidi(lastNotes)], { type: 'audio/midi' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `piano-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.mid`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function showError(msg: string | null): void {
  $('error').hidden = msg === null;
  $('error').textContent = msg ?? '';
}

// ---- wiring ----
for (const s of SONGS) songSel.add(new Option(s.title, s.id));
songSel.value = (SONGS.find((s) => s.id === settings.songId) ?? SONGS[0]).id;
octaveBox.checked = settings.ignoreOctave;
const catchUpBox = $<HTMLInputElement>('catchup');
catchUpBox.checked = settings.catchUp;
catchUpBox.addEventListener('change', () => {
  settings.catchUp = falling.catchUp = catchUpBox.checked;
  saveSettings(settings);
});

songSel.addEventListener('change', () => {
  settings.songId = songSel.value;
  saveSettings(settings);
  loadSong(SONGS.find((s) => s.id === songSel.value)!);
});
handBtns.forEach((b) => b.addEventListener('click', () => {
  settings.hands = b.dataset.hands as HandChoice;
  saveSettings(settings);
  loadSong(song);
}));
octaveBox.addEventListener('change', () => {
  settings.ignoreOctave = octaveBox.checked;
  session.options.ignoreOctave = octaveBox.checked;
  saveSettings(settings);
});
const restart = () => { session.restart(); makeDriver(); render(); };
$('restart').addEventListener('click', restart);
$('again').addEventListener('click', restart);
listenBtn.addEventListener('click', () => void setMode(mode === 'listen' ? 'idle' : 'listen'));
calBtn.addEventListener('click', () => void setMode(mode === 'calibrate' ? 'idle' : 'calibrate'));
recBtn.addEventListener('click', () => void toggleRecord());
keysBtn.addEventListener('click', () => {
  if (picker.el.hidden) { picker.show(settings.keys, songRange()); keysBtn.setAttribute('aria-pressed', 'true'); }
  else { picker.hide(); keysBtn.setAttribute('aria-pressed', 'false'); }
});
$('recPlay').addEventListener('click', playBack);
$('recSave').addEventListener('click', saveMidi);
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
  if (document.hidden) { recording = false; void setMode('idle'); mic?.stop(); }
});

loadSong(SONGS.find((s) => s.id === settings.songId) ?? SONGS[0]);

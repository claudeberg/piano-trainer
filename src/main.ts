import './style.css';
import { SONGS, type Song } from './music/songs';
import { midiToName } from './music/notes';
import { PracticeSession, type PlayResult } from './practice';
import { Keyboard, rangeFor } from './ui/keyboard';
import { Synth } from './audio/synth';
import { MicListener, type MicFrame } from './audio/mic';
import { loadSettings, saveSettings } from './settings';
import { disableZoom } from './ui/noZoom';

disableZoom();

const STRIP_AHEAD = 7; // upcoming notes shown after the current one

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const songSel = $<HTMLSelectElement>('song');
const octaveBox = $<HTMLInputElement>('octave');
const micBtn = $<HTMLButtonElement>('mic');
const strip = $('strip');
const progress = $('progress');
const mistakes = $('mistakes');
const micStatus = $('micstatus');
const heard = $('heard');
const levelBar = $('level');
const gateMark = $('gate');
const errorBox = $('error');
const done = $('done');
const doneText = $('doneText');

declare const __BUILD__: string;
$('build').textContent = `build ${__BUILD__}`;

const settings = loadSettings();

// AudioContext is created lazily on the first gesture: iOS only lets audio
// start from a user interaction.
let ctx: AudioContext | null = null;
let synth: Synth | null = null;
let mic: MicListener | null = null;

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

const keyboard = new Keyboard(
  (midi) => {
    audio().synth.noteOn(midi);
    handlePlayed(midi);
  },
  (midi) => synth?.noteOff(midi),
);
$('kbd').append(keyboard.el);

let session: PracticeSession;

function loadSong(song: Song): void {
  session = new PracticeSession(song.notes, { ignoreOctave: settings.ignoreOctave });
  const [lo, hi] = rangeFor(song.notes);
  keyboard.setRange(lo, hi);
  render();
}

function handlePlayed(midi: number): void {
  const result: PlayResult = session.play(midi);
  if (result === 'ignored') return;
  keyboard.flash(midi, result === 'wrong' ? 'wrong' : 'correct');
  render();
}

function render(): void {
  const target = session.target;
  keyboard.setTarget(target);

  strip.replaceChildren();
  const from = session.position;
  for (let i = from; i < Math.min(session.notes.length, from + 1 + STRIP_AHEAD); i++) {
    const chip = document.createElement('span');
    chip.className = i === from ? 'chip current' : 'chip';
    chip.textContent = midiToName(session.notes[i]);
    strip.append(chip);
  }

  progress.textContent = `${Math.min(session.position, session.notes.length)} / ${session.notes.length}`;
  mistakes.textContent = `Mistakes: ${session.mistakes}`;

  done.hidden = !session.finished;
  if (session.finished) {
    const m = session.mistakes;
    doneText.textContent = m === 0 ? 'Done — no mistakes!' : `Done — ${m} mistake${m === 1 ? '' : 's'}.`;
  }
}

// dBFS range shown on the level meter.
const METER_MIN_DB = -60;
function meterPct(level: number): number {
  const db = 20 * Math.log10(Math.max(level, 1e-6));
  return Math.max(0, Math.min(100, ((db - METER_MIN_DB) / -METER_MIN_DB) * 100));
}

function onMicFrame(f: MicFrame): void {
  levelBar.style.width = `${meterPct(f.level)}%`;
  gateMark.style.left = `${meterPct(f.gate)}%`;
  if (synth?.isSounding()) heard.textContent = 'Paused while the screen keyboard plays';
  else if (f.midi !== null) {
    const c = Math.round(f.cents);
    heard.textContent = `Hearing ${midiToName(f.midi)} ${c >= 0 ? '+' : ''}${c}¢`;
  } else heard.textContent = '—';
  if (f.event !== null) handlePlayed(f.event);
}

function showError(msg: string | null): void {
  errorBox.hidden = msg === null;
  errorBox.textContent = msg ?? '';
}

async function toggleMic(): Promise<void> {
  const { ctx: c } = audio();
  if (!mic) mic = new MicListener(c, onMicFrame, () => synth?.isSounding() ?? false);
  if (mic.running) {
    mic.stop();
  } else {
    try {
      await mic.start();
      showError(null);
    } catch (e) {
      const name = (e as DOMException).name;
      showError(
        name === 'NotAllowedError'
          ? 'Microphone permission was denied. Allow it in Settings › Safari › Microphone, then reload.'
          : `Could not start the microphone: ${(e as Error).message}`,
      );
    }
  }
  micBtn.setAttribute('aria-pressed', String(mic.running));
  micBtn.textContent = mic.running ? '🎤 Listening…' : '🎤 Listen to piano';
  micStatus.hidden = !mic.running;
}

// --- wiring ---
for (const s of SONGS) songSel.add(new Option(s.title, s.id));
const initial = SONGS.find((s) => s.id === settings.songId) ?? SONGS[0];
songSel.value = initial.id;
octaveBox.checked = settings.ignoreOctave;

songSel.addEventListener('change', () => {
  const song = SONGS.find((s) => s.id === songSel.value)!;
  settings.songId = song.id;
  saveSettings(settings);
  loadSong(song);
});
octaveBox.addEventListener('change', () => {
  settings.ignoreOctave = octaveBox.checked;
  session.options.ignoreOctave = octaveBox.checked;
  saveSettings(settings);
});
$('restart').addEventListener('click', () => { session.restart(); render(); });
$('again').addEventListener('click', () => { session.restart(); render(); });
micBtn.addEventListener('click', () => void toggleMic());

// Releasing the mic when the page is hidden avoids iOS keeping the orange
// recording indicator on in the background.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && mic?.running) void toggleMic();
});

loadSong(initial);

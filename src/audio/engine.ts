import { Synth } from './synth';
import type { SoundId } from './synth';
import { MicCapture } from './capture';

/**
 * iPhone / iPad. iPadOS reports itself as a Mac ("MacIntel"), so it is told
 * apart by touch points (desktop Macs report 0).
 */
export const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

type SessionType = 'playback' | 'play-and-record';

/**
 * All audio for the visit: the synth and the microphone, handled the way
 * Safari's audio session is meant to be used.
 *
 * - One AudioContext for sound and microphone, made on the first touch and
 *   kept. It is never closed or replaced while it works: an interrupted
 *   (screen lock, call) or suspended context is resumed on the next touch and
 *   when the page is visible again, and replaced only if resume() fails.
 * - Audio session type (iOS 17+ API), iPhone/iPad only, changed at most once:
 *   "playback" from the start, so the silent switch does not mute the keys
 *   (the default "auto" plays Web Audio on the ambient channel), then
 *   "play-and-record" from the first microphone use for the rest of the visit,
 *   because Safari refuses capture under "playback" ("AudioSession category is
 *   not compatible with audio capture"). Switching back and forth around each
 *   capture is what broke Safari's audio. On a Mac the session is left at the
 *   browser's default: there is no silent switch, and setting it there made
 *   Safari's audio stop for the site until Safari was restarted.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private synth: Synth | null = null;
  private mic: MicCapture | null = null;
  /** Session is play-and-record (the microphone has been used this visit). */
  private capture = false;
  /** resume() failed: the next use builds a fresh context. */
  private broken = false;

  constructor(private sound: SoundId, private readonly onChunk: (samples: Float32Array) => void) {
    // Start audio on the first touch anywhere (Safari starts audio only in a
    // gesture), not on the first note: starting takes a moment on iOS.
    document.addEventListener('pointerdown', () => { this.get(); }, { capture: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.ctx) this.resume(this.ctx); });
  }

  /** The context and synth, made if needed; call from a user gesture the first time. */
  get(): { ctx: AudioContext; synth: Synth } {
    if (this.ctx && (this.broken || this.ctx.state === 'closed')) {
      this.mic?.stop();
      this.mic = null; // bound to the old context
      void this.ctx.close().catch(() => { /* already closed */ });
      this.ctx = null;
      this.synth = null;
    }
    this.broken = false;
    if (!this.ctx) {
      this.setSession(this.capture ? 'play-and-record' : 'playback'); // before the context starts
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.synth = new Synth(this.ctx);
      this.synth.setSound(this.sound);
    }
    if (this.ctx.state !== 'running') this.resume(this.ctx);
    return { ctx: this.ctx, synth: this.synth! };
  }

  /** The synth if audio has started (for releasing notes without starting audio). */
  get current(): Synth | null { return this.synth; }

  setSound(id: SoundId): void {
    this.sound = id;
    this.synth?.setSound(id);
  }

  get micRunning(): boolean { return this.mic?.running ?? false; }

  /** Start capturing (from a user gesture). Resolves the sample rate; throws if refused. */
  async startMic(): Promise<number> {
    if (!this.capture) { this.capture = true; this.setSession('play-and-record'); }
    const { ctx } = this.get();
    if (ctx.state !== 'running') await ctx.resume();
    this.mic ??= new MicCapture(ctx, this.onChunk);
    await this.mic.start();
    return ctx.sampleRate;
  }

  /** Stop capturing. The session stays as it is (see above). */
  stopMic(): void { this.mic?.stop(); }

  private resume(c: AudioContext): void {
    if (c.state === 'running') return;
    c.resume().catch(() => { if (this.ctx === c) this.broken = true; });
  }

  private setSession(type: SessionType): void {
    if (!IOS) return;
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== type) session.type = type;
  }
}

import { Synth } from './synth';
import type { SoundDef } from './synth';
import { MicCapture } from './capture';

/**
 * iPhone / iPad. iPadOS reports itself as a Mac ("MacIntel"), so it is told
 * apart by touch points (desktop Macs report 0).
 */
export const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

type SessionType = 'auto' | 'playback' | 'play-and-record';
/** Safari's refusal when capture starts under an incompatible session type. */
const SESSION_REFUSED = /AudioSession/i;
/** Wait before the one retry: the spec applies a new session type "in parallel", not at once. */
const RETRY_MS = 300;
/** After resume(): a context still not running this long after is rebuilt on the next touch. */
const RESUME_CHECK_MS = 500;
/**
 * Frozen clock: Safari can report a context "running" whose clock no longer moves (after the
 * page was in the background). Checked on each touch: over at least STALL_MIN_MS of wall time
 * since the context last changed state, its clock must have moved at least STALL_RATIO as far.
 */
const STALL_MIN_MS = 1000;
const STALL_RATIO = 0.5;
/**
 * The first key press (a finger going down) comes before sound may start, on
 * the finger's lift: notes pressed up to UNHEARD_MAX_MS before that are played
 * then, for UNHEARD_S each, rather than not at all.
 */
const UNHEARD_MAX_MS = 1500;
const UNHEARD_S = 0.4;

/**
 * All audio for the visit: the synth and the microphone, handled the way
 * Safari's audio session is meant to be used.
 *
 * - Two AudioContexts, each made once and kept: one for sound (made on the
 *   first touch) and one for the microphone (made on its first use). Capture
 *   on the context that plays left Safari's output ~1 s behind the key press
 *   (WebKit bug 221334: the output write-ahead is fixed when the context
 *   starts playing; reported again after the two were merged). Neither is
 *   closed or replaced while it works: an interrupted (screen lock, call) or
 *   suspended context is resumed when the page is visible again and on the
 *   next gesture (a finger lifting, a click, a key: see unlock). On iPhone and
 *   iPad it is replaced if resume() fails or its clock froze; on a Mac only
 *   once closed, because closing one and making another left Safari silent
 *   for the site until Safari was restarted.
 * - Audio session type (iOS 17+ API), iPhone/iPad only, changed at most once:
 *   "playback" from the start, so the silent switch does not mute the keys
 *   (the default "auto" plays Web Audio on the ambient channel), then
 *   "play-and-record" from the first microphone use for the rest of the visit,
 *   because Safari refuses capture under "playback" ("AudioSession category is
 *   not compatible with audio capture"). Switching back and forth around each
 *   capture is what broke Safari's audio. On a Mac the session is left at the
 *   browser's default: there is no silent switch, and setting it there made
 *   Safari's audio stop for the site until Safari was restarted. Earlier
 *   versions did set it there, and Safari can keep that for the site's process
 *   ("playback" refuses capture), so before capture a Mac resets it to "auto",
 *   which lets Safari choose play-and-record itself.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private synth: Synth | null = null;
  private mic: MicCapture | null = null;
  /** The microphone's own context (see above). */
  private micCtx: AudioContext | null = null;
  /** Session is play-and-record (the microphone has been used this visit). */
  private capture = false;
  /** resume() failed, the context stayed stopped, or its clock froze: the next use builds a fresh context. */
  private broken = false;
  /** The sound context's clock (s) and the wall time (ms) when it was last known to be good. */
  private clock = { t: 0, at: 0 };
  /**
   * Told when sound turns off (no context yet, suspended, interrupted, or a
   * frozen clock) and back on: off means a tap is needed before keys sound.
   */
  onSoundOff: (off: boolean) => void = () => {};

  constructor(
    private sound: SoundDef,
    /** Microphone samples, and when the last of them was captured (performance.now() ms). */
    private readonly onChunk: (samples: Float32Array, atMs: number) => void,
    /** The microphone stopped by itself (iOS ended it): the next listen starts it again. */
    private readonly onMicEnded: () => void = () => {},
  ) {
    // Start audio on the first touch anywhere, not on the first note: starting
    // takes a moment on iOS. A finger going down is not a user gesture to
    // Safari (the HTML activation events are pointerup / touchend / click /
    // keydown, and pointerdown only for a mouse), so started there the context
    // stays suspended; it is made there (so it is ready) and started, or woken
    // after the page was away, when the finger lifts.
    document.addEventListener('pointerdown', () => { this.get(); }, { capture: true });
    for (const type of ['pointerup', 'touchend', 'click', 'keydown']) {
      document.addEventListener(type, () => this.unlock(), { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.primed = null; return; } // back: the next gesture plays the silence again
      if (this.ctx) this.markClock(this.ctx); // time away is not a frozen clock: the browser may not have run it
      setTimeout(() => this.checkSound(), STALL_MIN_MS + RESUME_CHECK_MS); // woken by itself, or does it need a tap?
      // Waking here is allowed on some browsers; on iOS it is refused, and the next gesture (unlock) does it.
      if (this.ctx) this.resume(this.ctx);
      if (this.micCtx) void this.micCtx.resume().catch(() => { /* rebuilt on next capture */ });
    });
  }

  /** The context and synth, made if needed; call from a user gesture the first time. */
  get(): { ctx: AudioContext; synth: Synth } {
    // Rebuilding is for iPhone/iPad, whose contexts break after the background. On a Mac,
    // closing a context and making another left Safari silent for the site until it was
    // restarted, so there a context is only ever resumed (and replaced only once closed).
    if (IOS && this.ctx && this.frozen(this.ctx)) this.broken = true;
    if (this.ctx && (this.broken || this.ctx.state === 'closed')) {
      void this.ctx.close().catch(() => { /* already closed */ });
      this.ctx = null;
      this.synth = null;
    }
    this.broken = false;
    if (!this.ctx) {
      this.setSession(this.capture ? 'play-and-record' : 'playback'); // before the context starts
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      this.ctx = ctx;
      // Any state change (suspended by the browser, resumed) restarts the frozen-clock check.
      ctx.addEventListener('statechange', () => { if (this.ctx === ctx) { this.markClock(ctx); this.checkSound(); } });
      this.markClock(ctx);
      this.synth = new Synth(this.ctx);
      this.synth.setSound(this.sound);
    }
    if (this.ctx.state !== 'running') this.resume(this.ctx);
    return { ctx: this.ctx, synth: this.synth! };
  }

  /**
   * In a user gesture: start (or wake) the sound context and play a moment of
   * silence on it, which is what makes iOS switch the output on (a context can
   * report "running" and still be silent until it has played in a gesture).
   */
  private unlock(): void {
    const wasRunning = this.ctx?.state === 'running' && this.primed === this.ctx;
    const { ctx, synth } = this.get();
    if (wasRunning && this.primed === ctx) return;
    const late = () => {
      const now = performance.now();
      for (const n of synth.takeUnheard()) {
        if (now - n.at > UNHEARD_MAX_MS) continue;
        synth.noteOn(n.midi, n.velocity);
        setTimeout(() => synth.noteOff(n.midi), UNHEARD_S * 1000);
      }
    };
    if (ctx.state === 'running') late();
    else void ctx.resume().then(late, () => { /* refused: the next gesture tries again */ });
    setTimeout(() => this.checkSound(), RESUME_CHECK_MS); // did this tap turn it on?
    this.primed = ctx;
    const b = ctx.createBuffer(1, 1, ctx.sampleRate); // one silent sample
    const src = ctx.createBufferSource();
    src.buffer = b;
    src.connect(ctx.destination);
    src.start(0);
  }
  /** The context silence was last played on in a gesture (see unlock). */
  private primed: AudioContext | null = null;

  /** The synth if audio has started (for releasing notes without starting audio). */
  get current(): Synth | null { return this.synth; }

  setSound(def: SoundDef): void {
    this.sound = def;
    this.synth?.setSound(def);
  }

  get micRunning(): boolean { return this.mic?.running ?? false; }

  /** Start capturing (from a user gesture). Resolves the sample rate; throws if refused. */
  async startMic(fresh = false): Promise<number> {
    this.capture = true;
    this.prepareCapture();
    this.get(); // sound first: it must exist for key presses
    if (this.micCtx && this.micCtx.state === 'closed') { this.micCtx = null; this.mic = null; }
    this.micCtx ??= new AudioContext();
    const ctx = this.micCtx;
    if (ctx.state !== 'running') {
      try { await ctx.resume(); } catch (e) { // could not resume: one try with a fresh one
        if (fresh) throw e;
        void ctx.close().catch(() => { /* already closed */ });
        this.micCtx = null; this.mic = null;
        return this.startMic(true);
      }
    }
    this.mic ??= new MicCapture(ctx, this.onChunk, this.onMicEnded);
    try {
      await this.mic.start();
    } catch (e) {
      if (!SESSION_REFUSED.test((e as Error).message)) throw e;
      this.prepareCapture();
      await new Promise((ok) => setTimeout(ok, RETRY_MS));
      await this.mic.start();
    }
    return ctx.sampleRate;
  }

  /** A session type that allows capture: play-and-record on iOS, the browser's default elsewhere. */
  private prepareCapture(): void {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (!session) return;
    const want = IOS ? 'play-and-record' : 'auto';
    if (session.type !== want) session.type = want;
  }

  /** Stop capturing. The session stays as it is (see above). */
  stopMic(): void { this.mic?.stop(); }

  private resume(c: AudioContext): void {
    if (c.state === 'running') return;
    const failed = () => { if (IOS && this.ctx === c) this.broken = true; }; // see get(): no rebuilding on a Mac
    c.resume()
      // iOS can resolve resume() and leave the context suspended or "interrupted".
      .then(() => setTimeout(() => { if (c.state !== 'running') failed(); }, RESUME_CHECK_MS))
      .catch(failed);
  }

  /** Report whether sound is off now (see onSoundOff). */
  checkSound(): void {
    const c = this.ctx;
    const wallS = (performance.now() - this.clock.at) / 1000;
    const stalled = !!c && wallS * 1000 >= STALL_MIN_MS && c.currentTime - this.clock.t < wallS * STALL_RATIO;
    this.onSoundOff(!c || c.state !== 'running' || stalled);
  }

  private markClock(c: AudioContext): void { this.clock = { t: c.currentTime, at: performance.now() }; }

  /** Running, but its clock has not moved with the wall clock (see STALL_*); a good clock is re-marked. */
  private frozen(c: AudioContext): boolean {
    if (c.state !== 'running') return false;
    const wallS = (performance.now() - this.clock.at) / 1000;
    if (wallS * 1000 < STALL_MIN_MS) return false;
    if (c.currentTime - this.clock.t < wallS * STALL_RATIO) return true;
    this.markClock(c);
    return false;
  }

  private setSession(type: Exclude<SessionType, 'auto'>): void {
    if (!IOS) return;
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== type) session.type = type;
  }
}

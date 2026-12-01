/**
 * Maps a live audio stream's time (seconds of audio sent so far) to the page
 * clock (performance.now(), ms).
 *
 * Anchored when audio is sent, not when results come back: a listener reports
 * a note some time after it hears it (model run, worker messages), and that
 * delay differs per chunk. Timing a note from "now, when the result arrived"
 * adds that delay to the note's time, so notes come out unevenly spaced.
 * Each chunk comes with when it was captured (the audio clock, see capture.ts), so
 * chunks that reach the page late or in bursts keep their times.
 */
export class StreamClock {
  /** Seconds of audio sent so far. */
  private sentS = 0;
  /** performance.now() (ms) when the audio up to sentS was sent. */
  private atMs = 0;

  /** A new stream: nothing sent yet. */
  reset(nowMs = performance.now()): void {
    this.sentS = 0;
    this.atMs = nowMs;
  }

  /** seconds more of audio, the last of it captured at nowMs (performance.now() ms; default: now). */
  advance(seconds: number, nowMs = performance.now()): void {
    this.sentS += seconds;
    this.atMs = nowMs;
  }

  /** Seconds of audio sent so far: "now" on the stream clock. */
  get sent(): number { return this.sentS; }

  /** Page time (ms) of stream time t (s). */
  msAt(t: number): number { return this.atMs - (this.sentS - t) * 1000; }
}

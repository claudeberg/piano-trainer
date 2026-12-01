import type { NoteEvent } from '../../../vendor/piano-listener/src/realtime';
import { MODEL_BASE } from './model';
import { StreamClock } from '../streamClock';

/** main -> worker */
export type NeuralIn =
  | { type: 'load'; base: string }
  | { type: 'start'; sampleRate: number }
  | { type: 'audio'; samples: Float32Array }
  | { type: 'stop' };

/** worker -> main */
export type NeuralOut =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  /**
   * Note starts and ends; event times are latency-compensated stream times (s).
   * processed: seconds the model has analysed (NeuralListener.clock.sent - processed = backlog).
   */
  | { type: 'events'; events: NoteEvent[]; processed: number }
  | { type: 'error'; message: string };

export type { NoteEvent };

/**
 * The neural listener: piano-listener's realtime transcriber (online_amt) in a
 * worker. The worker and its loaded model live for the visit; streams are
 * started and stopped around listening and recording.
 *
 * A key press is reported about 160-200 ms after it happens (the model looks
 * 3 frames ahead and describes the frame 5 hops back), with its time
 * corrected for that, so judging uses the true strike time.
 */
export class NeuralListener {
  private worker: Worker | null = null;
  private loading: Promise<void> | null = null;
  private progress: ((loaded: number, total: number) => void) | null = null;
  private running = false;
  private loaded = false;
  private sampleRate = 48000;
  /** The current stream's clock: event times (s) to page time (ms). */
  readonly clock = new StreamClock();

  constructor(
    private readonly onEvents: (events: NoteEvent[], processed: number) => void,
    private readonly onError: (message: string) => void,
  ) {}

  /** The model is loaded: start() can begin a stream at once. */
  get ready(): boolean { return this.loaded; }

  /** Download (or read from cache) and load the model; resolves when ready, rejects on failure. */
  load(onProgress: (loaded: number, total: number) => void): Promise<void> {
    this.progress = onProgress;
    if (this.loading) return this.loading;
    const w = this.worker ??= new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.loading = new Promise<void>((resolve, reject) => {
      w.onmessage = (e: MessageEvent<NeuralOut>) => {
        const m = e.data;
        if (m.type === 'progress') this.progress?.(m.loaded, m.total);
        else if (m.type === 'ready') { this.loaded = true; resolve(); }
        else if (m.type === 'events') { if (this.running) this.onEvents(m.events, m.processed); }
        else if (!this.loaded) { this.loading = null; reject(new Error(m.message)); }
        else this.onError(m.message);
      };
      w.onerror = (e) => {
        if (this.loaded) { this.onError(e.message); return; }
        this.loading = null;
        reject(new Error(e.message || 'the listener could not start'));
      };
    });
    w.postMessage({ type: 'load', base: MODEL_BASE } satisfies NeuralIn);
    return this.loading;
  }

  /** New stream (fresh model state) for audio at sampleRate. */
  start(sampleRate: number): void {
    if (!this.worker || !this.loaded) return;
    this.running = true;
    this.sampleRate = sampleRate;
    this.clock.reset();
    this.post({ type: 'start', sampleRate });
  }

  get active(): boolean { return this.running; }

  /** atMs: when the last sample was captured (performance.now() ms). */
  push(samples: Float32Array, atMs = performance.now()): void {
    if (!this.running) return;
    this.clock.advance(samples.length / this.sampleRate, atMs);
    const copy = samples.slice(); // the caller may still use its buffer
    this.worker!.postMessage({ type: 'audio', samples: copy } satisfies NeuralIn, [copy.buffer]);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.post({ type: 'stop' });
  }

  private post(m: NeuralIn): void { this.worker?.postMessage(m); }
}

import { YinDetector, rms } from './pitch';
import { NoteTracker, type FrameInfo } from './noteTracker';

// Analysis window: 2048 samples = 42.7 ms at 48 kHz (iPad default rate),
// enough for >= 2 periods of the 60 Hz detector floor.
const WINDOW = 2048;
// Onset sub-window: newest 512 samples = 10.7 ms at 48 kHz.
const ONSET_WINDOW = 512;

export interface MicFrame extends FrameInfo {
  level: number;
}

export class MicListener {
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private raf = 0;
  private readonly buf = new Float32Array(WINDOW);
  private readonly tracker = new NoteTracker();
  private detector: YinDetector;

  constructor(
    private readonly ctx: AudioContext,
    /** Called every animation frame with the analysis result. */
    private readonly onFrame: (f: MicFrame) => void,
    /** Return true to discard frames (e.g. while our own synth is playing). */
    private readonly muted: () => boolean,
  ) {
    this.detector = new YinDetector({ sampleRate: ctx.sampleRate });
  }

  get running(): boolean { return this.stream !== null; }

  /** Must be called from a user gesture on iOS. Throws if permission is denied. */
  async start(): Promise<void> {
    if (this.stream) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone needs HTTPS and a browser with getUserMedia.');
    }
    // Voice processing (echo cancel, noise suppression, AGC) distorts sustained
    // tones and pumps the level, which breaks onset detection: turn it off.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = WINDOW;
    this.source.connect(this.analyser); // not connected to destination: no monitoring/feedback
    this.tracker.reset();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.tick();
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.source?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.source = null;
    this.analyser = null;
  }

  private tick(): void {
    if (!this.analyser) return;
    this.analyser.getFloatTimeDomainData(this.buf);
    const level = rms(this.buf);
    if (this.muted()) {
      this.tracker.reset();
      this.onFrame({ level, midi: null, cents: 0, gate: 0, event: null });
      return;
    }
    const pitch = this.detector.detect(this.buf);
    const info = this.tracker.process({
      t: performance.now(),
      level,
      onsetLevel: rms(this.buf.subarray(WINDOW - ONSET_WINDOW)),
      freq: pitch?.freq ?? null,
    });
    this.onFrame({ ...info, level });
  }
}

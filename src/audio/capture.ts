/**
 * Microphone capture as raw PCM via an AudioWorklet (the AnalyserNode only
 * gives snapshots, which would drop samples between animation frames).
 * The worklet batches BATCH samples (21 ms at 48 kHz) per message, with the
 * audio-clock frame its last sample was captured at: chunks can reach the
 * page late and in bursts when the page is busy (drawing, animating), so
 * their time comes from the audio clock, not from when they arrive.
 */
const BATCH = 1024;

const WORKLET = `
class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(${BATCH}); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === ${BATCH}) { this.port.postMessage({ s: this.buf, f: currentFrame + i + 1 }, [this.buf.buffer]); this.buf = new Float32Array(${BATCH}); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('capture', Capture);
`;

export class MicCapture {
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private static loaded = new WeakSet<AudioContext>();

  constructor(
    private readonly ctx: AudioContext,
    /** samples, and when the last of them was captured (performance.now() ms). */
    private readonly onChunk: (samples: Float32Array, atMs: number) => void,
    /** iOS stopped the microphone (another app took it, an interruption): capture has stopped. */
    private readonly onEnded: () => void = () => {},
  ) {}

  /** Capturing: a live microphone track (iOS can end it without stop() being called). */
  get running(): boolean { return this.stream?.getAudioTracks().some((t) => t.readyState === 'live') ?? false; }

  /** Must be called from a user gesture on iOS. Throws if permission is denied. */
  async start(): Promise<void> {
    if (this.running) return;
    if (this.stream) this.stop(); // an ended track: start afresh
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone needs HTTPS and a browser with getUserMedia.');
    if (!MicCapture.loaded.has(this.ctx)) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await this.ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      MicCapture.loaded.add(this.ctx);
    }
    // Voice processing (echo cancel, noise suppression, AGC) distorts piano
    // tones and pumps the level: turn it off.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    const stream = this.stream;
    for (const t of stream.getAudioTracks()) t.addEventListener('ended', () => {
      if (this.stream !== stream) return; // stopped by us
      this.stop();
      this.onEnded();
    });
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'capture', { numberOfInputs: 1, numberOfOutputs: 1 });
    this.node.port.onmessage = (e: MessageEvent<{ s: Float32Array; f: number }>) => this.onChunk(e.data.s, this.pageTime(e.data.f / this.ctx.sampleRate));
    // The worklet must be connected to run; route it to a silent gain so the
    // microphone is never played back.
    this.sink = this.ctx.createGain();
    this.sink.gain.value = 0;
    this.source.connect(this.node).connect(this.sink).connect(this.ctx.destination);
  }

  /**
   * Page time (performance.now() ms) of an audio-clock time (s), through the context's output
   * timestamp. Its output latency shifts every chunk equally, so spacing is exact. Falls back to
   * now when the browser gives no timestamp.
   */
  private pageTime(ctxS: number): number {
    const ts = this.ctx.getOutputTimestamp?.();
    if (!ts?.performanceTime || ts.contextTime === undefined) return performance.now();
    return ts.performanceTime + (ctxS - ts.contextTime) * 1000;
  }

  stop(): void {
    this.source?.disconnect();
    this.node?.disconnect();
    this.sink?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = this.source = this.node = this.sink = null;
  }
}

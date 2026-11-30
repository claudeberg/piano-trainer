// Runs piano-listener's realtime model (realtime.ts) off the main thread.
// Messages: see NeuralIn / NeuralOut in neuralListener.ts.
import { RealtimeTranscriber, AMT_HOP, AMT_SAMPLE_RATE, type RealtimeStream } from '../../../vendor/piano-listener/src/realtime';
import { fetchModel, GATE_THRESHOLD } from './model';
import type { NeuralIn, NeuralOut } from './neuralListener';

const post = (m: NeuralOut) => (self as unknown as Worker).postMessage(m);
let transcriber: Promise<RealtimeTranscriber> | null = null;
let stream: RealtimeStream | null = null;
/** Samples received by the current stream, and its sample rate. */
let received = 0;
let rate = 48000;

self.onmessage = async (e: MessageEvent<NeuralIn>) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      transcriber ??= fetchModel(m.base, (loaded, total) => post({ type: 'progress', loaded, total }))
        // One step is a few small matrix products: WASM threads add sync overhead
        // without helping (piano-listener's measurement), and need cross-origin isolation.
        .then((a) => RealtimeTranscriber.create(a, { numThreads: 1, gateThreshold: GATE_THRESHOLD }));
      transcriber.catch(() => { transcriber = null; }); // allow a retry
      await transcriber;
      post({ type: 'ready' });
    } else if (m.type === 'start') {
      const tr = await (transcriber ?? Promise.reject(new Error('model not loaded')));
      stream = tr.stream(m.sampleRate);
      rate = m.sampleRate;
      received = 0;
    } else if (m.type === 'audio') {
      const s = stream;
      if (!s) return;
      received += m.samples.length;
      const events = await s.push(m.samples);
      if (stream !== s || !events.length) return;
      post({ type: 'events', events, received: received / rate, processed: (s.hops * AMT_HOP) / AMT_SAMPLE_RATE });
    } else if (m.type === 'stop') {
      stream = null;
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

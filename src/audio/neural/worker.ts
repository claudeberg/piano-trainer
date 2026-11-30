// Runs piano-listener's realtime model (realtime.ts) off the main thread.
// Messages: see NeuralIn / NeuralOut in neuralListener.ts.
import { RealtimeTranscriber, AMT_HOP, AMT_SAMPLE_RATE, type RealtimeStream } from './realtime';
import { fetchModel, GATE_THRESHOLD } from './model';
import type { NeuralIn, NeuralOut } from './neuralListener';
import { QuietRelease } from './quietRelease';

const post = (m: NeuralOut) => (self as unknown as Worker).postMessage(m);
let transcriber: Promise<RealtimeTranscriber> | null = null;
let stream: RealtimeStream | null = null;
/** Samples received by the current stream, and its sample rate. */
let received = 0;
let rate = 48000;
/** Release fallback for the current stream, and the notes it has reported held. */
let quiet: QuietRelease | null = null;
const held = new Set<number>();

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
      quiet = new QuietRelease(rate);
      held.clear();
    } else if (m.type === 'audio') {
      const s = stream;
      if (!s) return;
      received += m.samples.length;
      const model = await s.push(m.samples);
      if (stream !== s) return;
      const events = [];
      for (const ev of model) {
        if (ev.type === 'on') held.add(ev.pitch);
        else if (!held.delete(ev.pitch)) continue; // already released by the room going quiet
        events.push(ev);
      }
      // The room has gone quiet while notes are still held: release them from when it went quiet.
      const at = quiet!.push(m.samples, held.size > 0);
      if (at !== null) {
        for (const pitch of held) events.push({ type: 'off' as const, pitch, time: at });
        held.clear();
      }
      if (!events.length) return;
      post({ type: 'events', events, received: received / rate, processed: (s.hops * AMT_HOP) / AMT_SAMPLE_RATE });
    } else if (m.type === 'stop') {
      stream = null;
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};

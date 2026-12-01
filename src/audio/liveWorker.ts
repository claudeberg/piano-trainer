// Runs the live transcriber off the main thread while recording.
// In:  { templates: number[][] | null }  (first message: start, optionally with calibrated templates)
//      { audio: Float32Array }           (22050 Hz chunks)
// Out: { events: LiveEvent[]; time: number }  (time = seconds of audio received so far)
import { LiveTranscriber, type LiveEvent } from '../../vendor/piano-listener/src/nmf/liveTranscriber';
import { NoteDictionary } from '../../vendor/piano-listener/src/nmf/nmf';

let live: LiveTranscriber | null = null;

self.onmessage = (e: MessageEvent<{ templates?: number[][] | null; audio?: Float32Array }>) => {
  const d = e.data;
  if ('templates' in d) { live = new LiveTranscriber(d.templates ? new NoteDictionary(d.templates) : new NoteDictionary()); return; }
  if (!live) return;
  const events: LiveEvent[] = live.push(d.audio!);
  if (events.length) (self as unknown as Worker).postMessage({ events, time: live.time });
};

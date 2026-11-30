/// <reference lib="webworker" />
import { transcribe } from './transcriber';
import { NoteDictionary } from './nmf';

// Runs the offline transcription off the main thread (measured ~0.6 x real
// time in Node, so a 1 min recording takes tens of seconds).
self.onmessage = (e: MessageEvent<{ audio: Float32Array; templates: number[][] | null }>) => {
  const dict = e.data.templates ? new NoteDictionary(e.data.templates) : new NoteDictionary();
  const notes = transcribe(e.data.audio, { dict, onProgress: (p) => self.postMessage({ progress: p }) });
  self.postMessage({ notes });
};

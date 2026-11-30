import type { RealtimeAssets } from '../../../vendor/piano-listener/src/realtime';

/**
 * Where the realtime model is downloaded from: piano-listener's GitHub Pages
 * site, which serves the files it keeps in Git LFS (Pages cannot serve LFS
 * files from this repo's gh-pages branch, and 54 MB should not be duplicated).
 * GitHub Pages sends Access-Control-Allow-Origin: *, so this also works from
 * another origin.
 */
export const MODEL_BASE = 'https://claudeberg.github.io/piano-listener/models/';
/** amt-step.onnx 53,689,770 B + amt-mel-basis.f32 938,900 B (piano-listener c131762). */
export const MODEL_FILES = ['amt-step.onnx', 'amt-mel-basis.f32'] as const;
export const MODEL_BYTES = 53_689_770 + 938_900;
/**
 * Cache Storage bucket holding the downloaded files, so the 54 MB is fetched
 * once per device rather than whenever the browser's HTTP cache evicts it
 * (GitHub Pages sends max-age=600). Named after the piano-listener commit the
 * model files last changed in (unchanged through df58e73, the submodule's
 * commit): rename it when they change, so devices download the new model.
 */
const CACHE = 'piano-listener-amt-c131762';

/**
 * Silence gate (RealtimeOptions.gateThreshold): the model is not run once the
 * peak-to-peak level of the last 320 ms stays below this for 3.2 s.
 * online_amt's 0.05 (peak about -32 dBFS) suits its line-level input; an iPad
 * microphone across a room is quieter. Measured (tests/neural.real.test.ts):
 * at 0.05 a piano peaking at -35 dBFS was lost after 4 of 42 steps; at 0.01,
 * 0.005 and 0.003 it was followed to the end, and the quiet-room tests (noise
 * up to -55 dBFS with clicks) heard nothing at any of them.
 * Room noise through the microphone is above 0.005, so this gate rarely
 * closes: notes the model keeps holding are ended by piano-listener's release
 * rule (on by default), not by the gate.
 */
export const GATE_THRESHOLD = 0.005;

export type Progress = (loaded: number, total: number) => void;

/** The model files, from Cache Storage if present, else downloaded (and then cached). */
export async function fetchModel(base: string, onProgress: Progress): Promise<RealtimeAssets> {
  const cache = await openCache();
  const loaded = MODEL_FILES.map(() => 0);
  const report = () => onProgress(loaded.reduce((a, b) => a + b, 0), MODEL_BYTES);
  const [step, mel] = await Promise.all(MODEL_FILES.map(async (name, i) => {
    const url = base + name;
    const hit = await cache?.match(url);
    if (hit) {
      const b = new Uint8Array(await hit.arrayBuffer());
      loaded[i] = b.byteLength;
      report();
      return b;
    }
    const r = await fetch(url);
    if (!r.ok || !r.body) throw new Error(`Could not download ${name}: HTTP ${r.status}`);
    const chunks: Uint8Array[] = [];
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded[i] += value.byteLength;
      report();
    }
    const b = new Uint8Array(loaded[i]);
    let o = 0;
    for (const c of chunks) { b.set(c, o); o += c.byteLength; }
    // A failed put (storage full, private browsing) only means downloading again next time.
    await cache?.put(url, new Response(b)).catch(() => undefined);
    return b;
  }));
  // little-endian float32 (every browser target is little-endian)
  return { step, melBasis: new Float32Array(mel.buffer, mel.byteOffset, mel.byteLength / 4) };
}

async function openCache(): Promise<Cache | null> {
  try {
    if (typeof caches === 'undefined') return null; // not a secure context
    for (const k of await caches.keys()) if (k.startsWith('piano-listener-amt-') && k !== CACHE) await caches.delete(k);
    return await caches.open(CACHE);
  } catch {
    return null;
  }
}

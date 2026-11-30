// Recorded piano: Salamander Grand Piano V3 (Yamaha C5) by Alexander Holm,
// CC BY 3.0, as the 30 MP3s Tone.js hosts (one velocity layer, sampled every
// minor third from A0). Files: public/samples/salamander/, licence in its
// README.txt. A note plays its nearest sample, re-pitched by at most one
// semitone (samples are 3 semitones apart).

const NAMES = ['A0', ...[1, 2, 3, 4, 5, 6, 7].flatMap((o) => [`C${o}`, `Ds${o}`, `Fs${o}`, `A${o}`]), 'C8'];
const PC: Record<string, number> = { C: 0, Ds: 3, Fs: 6, A: 9 };

function midiOf(name: string): number {
  const m = /^(C|Ds|Fs|A)(\d)$/.exec(name)!;
  return (Number(m[2]) + 1) * 12 + PC[m[1]];
}

/** Sample notes, ascending MIDI. */
export const SAMPLE_MIDIS = NAMES.map(midiOf).sort((a, b) => a - b);

/** The sample to play for a MIDI note: the nearest one (lower on a tie). */
export function nearestSample(midi: number): number {
  let best = SAMPLE_MIDIS[0];
  for (const s of SAMPLE_MIDIS) if (Math.abs(s - midi) < Math.abs(best - midi)) best = s;
  return best;
}

let loading: Promise<Map<number, AudioBuffer>> | null = null;
let loaded: Map<number, AudioBuffer> | null = null;

/** Decoded samples, or null until they have loaded (about 2 MB). */
export function pianoSamples(): Map<number, AudioBuffer> | null { return loaded; }

/**
 * Fetch and decode every sample once. AudioBuffers are not tied to the
 * context that decoded them, so they survive the context being rebuilt
 * after the screen has been locked.
 */
export function loadPianoSamples(ctx: BaseAudioContext): Promise<Map<number, AudioBuffer>> {
  loading ??= (async () => {
    const entries = await Promise.all(NAMES.map(async (name) => {
      const url = new URL(`samples/salamander/${name}.mp3`, document.baseURI);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url.pathname}: HTTP ${res.status}`);
      const buf = await ctx.decodeAudioData(await res.arrayBuffer());
      return [midiOf(name), buf] as const;
    }));
    loaded = new Map(entries);
    return loaded;
  })();
  loading.catch(() => { loading = null; }); // a failed load can be retried
  return loading;
}

// Test-only signal generator: a crude piano-like tone.
// Harmonics n=1..8, amplitude 1/n, stretched by inharmonicity B (typical
// mid-range piano string B ~ 1e-4..1e-3), each decaying faster with n.
import { midiToFreq } from '../src/music/notes';

// A strike is damped when the next strike starts (finger lifted, no sustain
// pedal): damper modelled as an exponential release with time constant dampTau.
export interface Strike { midi: number; at: number; gain?: number }

export function renderPiano(
  strikes: Strike[],
  durationS: number,
  sampleRate = 48000,
  opts: { inharmonicity?: number; noise?: number; seed?: number; pedal?: boolean; dampTau?: number } = {},
): Float32Array {
  const B = opts.inharmonicity ?? 4e-4;
  const noise = opts.noise ?? 0.001;
  const out = new Float32Array(Math.ceil(durationS * sampleRate));
  let seed = opts.seed ?? 1;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;
  const dampTau = opts.dampTau ?? 0.06;
  strikes.forEach((s, idx) => {
    const next = strikes[idx + 1];
    const release = !opts.pedal && next ? next.at : Infinity;
    const f0 = midiToFreq(s.midi);
    const g = (s.gain ?? 0.3);
    const start = Math.floor(s.at * sampleRate);
    for (let n = 1; n <= 8; n++) {
      const fn = n * f0 * Math.sqrt(1 + B * n * n);
      if (fn > sampleRate / 2) break;
      const tau = 1.2 / n; // seconds
      const a = g / n;
      const w = 2 * Math.PI * fn / sampleRate;
      for (let i = start; i < out.length; i++) {
        const t = (i - start) / sampleRate;
        const tr = (i / sampleRate) - release;
        const damp = tr > 0 ? Math.exp(-tr / dampTau) : 1;
        const env = Math.min(1, t / 0.004) * Math.exp(-t / tau) * damp;
        if (env < 1e-5 && t > 0.01) break;
        out[i] += a * env * Math.sin(w * (i - start));
      }
    }
  });
  for (let i = 0; i < out.length; i++) out[i] += noise * rand();
  return out;
}

/**
 * Overtone ghosts of the neural listener: besides a struck note it sometimes
 * reports a note an octave, octave + fifth or two octaves above it (strong
 * 2nd/3rd/4th partials). Measured (tests/neural.real.test.ts): every false
 * wrong note in wait mode on the Salamander renders was such a ghost, an
 * octave above a played C4, D4, E4 or G4, in the same hop (32 ms) or the
 * next; through the small-speaker simulation also C4 two hops (60 ms) after
 * C3, hence GHOST_S.
 *
 * Only practice judging uses this. Recordings keep these notes: on the real
 * performance (Liszt) 119 of 128 such notes were real keys and 9 were ghosts,
 * and the model's onset probability does not separate them (dropping those
 * below 0.5 removed 2 ghosts and 13 real notes; below 0.9, 8 and 48).
 * Dropping them all took that recording's onset F1 from 0.90 to 0.76.
 */
const OVERTONES = new Set([12, 19, 24]);
const GHOST_S = 0.1;

/** The note in `heard` (earlier onsets) that onset `o` may be an overtone ghost of, if any. */
export function ghostOf<T extends { midi: number; t: number }>(heard: readonly T[], o: { midi: number; t: number }): T | undefined {
  return heard.find((x) => o.t >= x.t && o.t - x.t <= GHOST_S && OVERTONES.has(o.midi - x.midi));
}

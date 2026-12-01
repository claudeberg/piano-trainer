import { keyLayout } from './layout';
import { midiToName } from '../music/notes';

/**
 * A piano in miniature: one element per key, placed in % of its container,
 * with the octave name under each C. Used wherever the app shows the piano
 * small (the Keys range chooser, the strip over the keys), so they look alike.
 */
export function miniPiano(low: number, high: number): HTMLElement[] {
  return keyLayout(low, high).map((k) => {
    const d = document.createElement('div');
    d.className = k.black ? 'mini-key black' : 'mini-key';
    d.dataset.midi = String(k.midi);
    d.style.left = `${k.x * 100}%`;
    d.style.width = `${k.w * 100}%`;
    if (k.midi % 12 === 0) d.dataset.label = midiToName(k.midi);
    return d;
  });
}

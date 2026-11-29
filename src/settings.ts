// Per-device settings in localStorage. Storage can be unavailable (private
// mode, embedded contexts), so every access is guarded and falls back to defaults.

export interface Settings {
  songId: string;
  ignoreOctave: boolean;
}

const KEY = 'piano-trainer.settings.v1';
const DEFAULTS: Settings = { songId: 'c-scale', ignoreOctave: false };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS };
    const p = JSON.parse(raw) as Partial<Settings>;
    return {
      songId: typeof p.songId === 'string' ? p.songId : DEFAULTS.songId,
      ignoreOctave: typeof p.ignoreOctave === 'boolean' ? p.ignoreOctave : DEFAULTS.ignoreOctave,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* not persisted; harmless */
  }
}

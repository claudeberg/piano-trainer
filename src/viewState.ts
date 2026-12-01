// Where the player is in the app, kept across reloads (iOS sometimes needs one to get audio back,
// and Safari reloads tabs it evicted): which view, where in the song, what was open.
// The song practised is in Settings already. Saved on every change of view and when the page
// is hidden or unloaded; restored once at start.

const KEY = 'piano-trainer.view.v1';

export type OpenSheet = 'song' | 'settings' | 'builder' | 'edSong' | null;

export interface ViewState {
  /** The editor is open on its draft (the draft's song id); null: practising. */
  editing: string | null;
  /** Editor: the green line (beats). */
  cursor: number;
  /** Practice: where in the song (beats at the keys). */
  beat: number;
  /** The sheet that was open. */
  sheet: OpenSheet;
}

const EMPTY: ViewState = { editing: null, cursor: 0, beat: 0, sheet: null };
const SHEETS: readonly OpenSheet[] = ['song', 'settings', 'builder', 'edSong', null];

export function loadView(): ViewState {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ViewState>;
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
    return {
      editing: typeof p.editing === 'string' ? p.editing : null,
      cursor: num(p.cursor),
      beat: num(p.beat),
      sheet: SHEETS.includes(p.sheet ?? null) ? (p.sheet ?? null) : null,
    };
  } catch {
    return { ...EMPTY };
  }
}

export function saveView(v: ViewState): void {
  try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* not kept: storage full or private browsing */ }
}

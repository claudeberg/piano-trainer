import type { UserSong } from './userSongs';

/**
 * The editor's document. Edits go to `song` (staged on the device on every change, so they
 * survive a reload); the user's song list is written only on Save / Save as.
 */
export interface Draft {
  /** The song being edited (the editor changes it in place). */
  song: UserSong;
  /** The saved song it saves to; null: not saved yet (new, a recording, an import, a built-in song). */
  base: string | null;
  /** As last saved or opened; null: never had content worth keeping (new or a recording) or imported. */
  saved: UserSong | null;
  /** The song practised before the editor opened (practice returns to it if nothing is saved). */
  from: string;
}

const KEY = 'piano-trainer.draft.v1';

/** What makes two versions of a song the same for saving (not the id). */
export function songState(u: UserSong): string {
  return JSON.stringify([u.title, u.bpm, u.beatsPerBar, u.notes]);
}

/** Changes that are not saved: differs from the saved version, or (never saved) has notes. */
export function isDirty(d: Draft): boolean {
  return d.saved ? songState(d.song) !== songState(d.saved) : d.song.notes.length > 0;
}

export function loadDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Draft | null;
    const ok = (u: unknown): u is UserSong => !!u && typeof (u as UserSong).id === 'string' && Array.isArray((u as UserSong).notes);
    if (!d || !ok(d.song) || (d.saved !== null && !ok(d.saved)) || typeof d.from !== 'string' || (d.base !== null && typeof d.base !== 'string')) return null;
    return d;
  } catch {
    return null;
  }
}

/** Stage the draft (null: no document). False if it could not be kept (storage full, private browsing). */
export function saveDraft(d: Draft | null): boolean {
  try {
    if (d) localStorage.setItem(KEY, JSON.stringify(d));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

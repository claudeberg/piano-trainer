import { describe, it, expect, beforeEach } from 'vitest';
import { isDirty, loadDraft, saveDraft, type Draft } from '../src/music/draft';
import type { UserSong } from '../src/music/userSongs';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
});
const song = (notes: UserSong['notes'] = []): UserSong => ({ id: 'u1', title: 'A', bpm: 100, beatsPerBar: 4, notes });
const note = { id: 1, midi: 60, start: 0, dur: 1, vel: 80, hand: 'R' as const };

describe('draft', () => {
  it('an opened song is not dirty until changed', () => {
    const d: Draft = { song: song([note]), base: 'u1', saved: song([note]), from: 'twinkle' };
    expect(isDirty(d)).toBe(false);
    d.song.bpm = 90;
    expect(isDirty(d)).toBe(true);
    d.song.bpm = 100;
    expect(isDirty(d)).toBe(false); // changed back: nothing to save
  });
  it('a renamed song is dirty', () => {
    const d: Draft = { song: song(), base: 'u1', saved: song(), from: 'free' };
    d.song.title = 'B';
    expect(isDirty(d)).toBe(true);
  });
  it('never saved: dirty once it has notes', () => {
    const d: Draft = { song: song(), base: null, saved: null, from: 'free' };
    expect(isDirty(d)).toBe(false);
    d.song.notes.push(note);
    expect(isDirty(d)).toBe(true);
  });
  it('stages and restores; null clears', () => {
    const d: Draft = { song: song([note]), base: null, saved: null, from: 'free' };
    expect(saveDraft(d)).toBe(true);
    expect(loadDraft()).toEqual(d);
    saveDraft(null);
    expect(loadDraft()).toBeNull();
  });
  it('a draft it cannot use is ignored', () => {
    store.set('piano-trainer.draft.v1', JSON.stringify({ song: { id: 1 }, base: null, saved: null, from: 'free' }));
    expect(loadDraft()).toBeNull();
    store.set('piano-trainer.draft.v1', '{');
    expect(loadDraft()).toBeNull();
  });
});

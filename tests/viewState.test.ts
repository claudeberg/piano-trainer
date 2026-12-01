import { describe, it, expect, beforeEach } from 'vitest';
import { loadView, saveView } from '../src/viewState';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
  };
});

describe('view state', () => {
  it('round-trips', () => {
    const v = { editing: 'u1', cursor: 8, beat: 12.5, sheet: 'edSong' as const };
    saveView(v);
    expect(loadView()).toEqual(v);
  });
  it('nothing saved: practice, at the start, nothing open', () => {
    expect(loadView()).toEqual({ editing: null, cursor: 0, beat: 0, sheet: null });
  });
  it('drops values it cannot use', () => {
    store.set('piano-trainer.view.v1', JSON.stringify({ editing: 3, cursor: -1, beat: 'x', sheet: 'nope' }));
    expect(loadView()).toEqual({ editing: null, cursor: 0, beat: 0, sheet: null });
  });
  it('broken JSON: the empty state', () => {
    store.set('piano-trainer.view.v1', '{');
    expect(loadView().editing).toBeNull();
  });
});

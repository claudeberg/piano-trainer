import { MOTION_MS, EASE } from './motion';

/** A song as the library lists it. */
export interface LibraryEntry {
  id: string;
  title: string;
  /** songs: the short first songs; pieces: complete pieces from scores; mine: the user's own. */
  group: 'songs' | 'pieces' | 'mine';
  /** Pieces: composer, work, style (Classical, Ragtime, March) and difficulty (G. Henle's level, 1-9; none where not graded). */
  by?: string;
  work?: string;
  style?: string;
  level?: number;
  /** A children's song, or a piece written for children. */
  children?: boolean;
  /** Playing time at the song's tempo. */
  seconds: number;
}

/** A page of the library: the start page, a category, or search results. */
type Page =
  | { kind: 'home' }
  | { kind: 'children' }
  | { kind: 'songs' }
  | { kind: 'levels' }
  /** level 0: the pieces Henle has not graded. */
  | { kind: 'level'; level: number }
  | { kind: 'styles' }
  | { kind: 'style'; style: string }
  | { kind: 'composers' }
  | { kind: 'composer'; by: string }
  | { kind: 'mine' };

/** Henle's grading: 1-3 easy, 4-6 medium, 7-9 difficult. */
const LEVEL_WORD = (l: number) => (l <= 3 ? 'easy' : l <= 6 ? 'medium' : 'difficult');

export function duration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Levels Henle gave, lowest first. */
const gradedLevels = (list: readonly LibraryEntry[]) =>
  [...new Set(list.flatMap((e) => (e.level ? [e.level] : [])))].sort((a, b) => a - b);
/** Styles in the order the app lists them (classical first), then any other. */
const STYLE_ORDER = ['Exercises', 'Studies', 'Classical', 'Ragtime', 'March'];
const styles = (list: readonly LibraryEntry[]) =>
  [...new Set(list.map((e) => e.style!))].sort((a, b) => (STYLE_ORDER.indexOf(a) + 1 || 99) - (STYLE_ORDER.indexOf(b) + 1 || 99));
/** Easiest first; not graded last. */
const byLevel = (list: readonly LibraryEntry[]) => [...list].sort((a, b) => (a.level ?? 99) - (b.level ?? 99));
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** Last name of a composer ("Robert Schumann" -> "Schumann"), for sorting. */
const surname = (by: string) => by.split(' ').at(-1) ?? by;

/**
 * The song library: a start page with Free play (in practice), search and the
 * categories (Children's songs, Songs, Pieces by style, level and composer, My songs); each opens
 * a page of its songs, with a back button to where it was opened from. A page
 * opened slides in over the one it came from (back: the other way), and the
 * library's height follows. The current song is marked, and so is the way to it.
 */
export class SongLibraryView {
  readonly el: HTMLElement;
  /** The page shown: its head (back button, title), and its rows. */
  private pageEl!: HTMLElement;
  private head!: HTMLElement;
  private body!: HTMLElement;
  /** Search, on the start page only (moved into it whenever it is drawn). */
  private readonly search: HTMLInputElement;
  private stack: Page[] = [{ kind: 'home' }];
  private current = '';

  constructor(
    private readonly entries: () => LibraryEntry[],
    private readonly choose: (id: string) => void,
    private readonly freePlay: { id: string; title: string } | null,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'library';
    this.search = document.createElement('input');
    this.search.type = 'search';
    this.search.placeholder = 'Search songs and composers';
    this.search.setAttribute('aria-label', 'Search the library');
    this.search.className = 'lib-search';
    this.search.addEventListener('input', () => this.draw());
    this.newPage();
    this.el.append(this.pageEl);
  }

  private newPage(): void {
    this.pageEl = document.createElement('div');
    this.pageEl.className = 'lib-page';
    this.head = document.createElement('div');
    this.head.className = 'lib-head';
    this.body = document.createElement('div');
    this.body.className = 'lib-body';
    this.pageEl.append(this.head, this.body);
  }

  /** Open on the page of the current song (the way back leads up to the start page). */
  reveal(current: string): void {
    this.current = current;
    this.search.value = '';
    const e = this.entries().find((x) => x.id === current);
    this.stack = [{ kind: 'home' }];
    if (e?.children) this.stack.push({ kind: 'children' });
    else if (e?.group === 'songs') this.stack.push({ kind: 'songs' });
    else if (e?.group === 'mine') this.stack.push({ kind: 'mine' });
    else if (e?.group === 'pieces') this.stack.push({ kind: 'styles' }, { kind: 'style', style: e.style! });
    this.draw();
  }

  /** The current song changed, or the songs did: redraw the page shown. */
  setCurrent(current: string): void {
    this.current = current;
    this.draw();
  }

  private get page(): Page { return this.stack[this.stack.length - 1]; }

  private go(p: Page): void {
    this.stack.push(p);
    this.search.value = '';
    this.draw(1);
  }

  private back(): void {
    if (this.stack.length > 1) this.stack.pop();
    this.draw(-1);
  }

  private title(p: Page): string {
    switch (p.kind) {
      case 'home': return 'Library';
      case 'children': return "Children's songs and pieces";
      case 'songs': return 'Songs';
      case 'levels': return 'Pieces by level';
      case 'level': return p.level ? `Level ${p.level} · ${LEVEL_WORD(p.level)}` : 'Not graded';
      case 'styles': return 'Pieces by style';
      case 'style': return p.style;
      case 'composers': return 'Pieces by composer';
      case 'composer': return p.by;
      case 'mine': return 'My songs';
    }
  }

  /** A page's name on the back button. */
  private shortTitle(p: Page): string {
    switch (p.kind) {
      case 'children': return 'Children';
      case 'levels': return 'Levels';
      case 'level': return p.level ? `Level ${p.level}` : 'Not graded';
      case 'styles': return 'Styles';
      case 'composers': return 'Composers';
      case 'composer': return surname(p.by);
      default: return this.title(p);
    }
  }

  /** dir: 1 a page was opened (it slides in from the right), -1 back (from the left), 0 redraw in place. */
  private draw(dir = 0): void {
    const old = dir ? this.pageEl : null;
    if (old) this.newPage();
    const all = this.entries();
    const p = this.page;
    const q = this.search.value.trim().toLowerCase();
    // Head: back to the page before, and where this is.
    this.head.replaceChildren();
    if (this.stack.length > 1) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lib-back';
      b.textContent = `‹ ${this.shortTitle(this.stack[this.stack.length - 2])}`;
      b.addEventListener('click', () => this.back());
      this.head.append(b);
    }
    this.head.append(Object.assign(document.createElement('h3'), { textContent: this.title(p) }));
    if (p.kind === 'home') { if (this.search.parentElement !== this.pageEl) this.head.after(this.search); }
    else if (this.search.parentElement === this.pageEl) this.search.remove();

    const rows: HTMLElement[] = [];
    const pieces = all.filter((e) => e.group === 'pieces');
    if (p.kind === 'home' && q) {
      const hits = all.filter((e) => `${e.title} ${e.by ?? ''} ${e.work ?? ''}`.toLowerCase().includes(q));
      if (!hits.length) rows.push(this.note('No songs found'));
      for (const e of hits) rows.push(this.songRow(e, this.detail(e, true)));
    } else if (p.kind === 'home') {
      if (this.freePlay) rows.push(this.songRow({ id: this.freePlay.id, title: this.freePlay.title, group: 'songs', seconds: 0 }, 'Play anything; what you play rises up the screen'));
      const songs = all.filter((e) => e.group === 'songs');
      const mine = all.filter((e) => e.group === 'mine');
      const levels = gradedLevels(pieces);
      const composers = new Set(pieces.map((e) => e.by));
      const kids = all.filter((e) => e.children);
      const kidSongs = kids.filter((e) => e.group === 'songs').length;
      rows.push(this.navRow("Children's songs", `${count(kidSongs, 'song')} and ${count(kids.length - kidSongs, 'piece')} for children`, { kind: 'children' }, kids));
      rows.push(this.navRow('Songs', `${songs.length} short songs to start with`, { kind: 'songs' }, songs));
      rows.push(this.navRow('Pieces by style', styles(pieces).join(', '), { kind: 'styles' }, pieces));
      rows.push(this.navRow('Pieces by level', `${pieces.length} complete pieces, levels ${levels[0]}–${levels.at(-1)}`, { kind: 'levels' }, pieces));
      rows.push(this.navRow('Pieces by composer', `${composers.size} composers`, { kind: 'composers' }, pieces));
      rows.push(this.navRow('My songs', mine.length ? `${mine.length} song${mine.length === 1 ? '' : 's'}` : 'None yet: make one in the editor', { kind: 'mine' }, mine));
    } else if (p.kind === 'children') {
      const kids = all.filter((e) => e.children);
      rows.push(this.heading('Songs'));
      for (const e of kids.filter((x) => x.group === 'songs')) rows.push(this.songRow(e, this.detail(e, false)));
      rows.push(this.heading('Pieces written for children'));
      for (const e of byLevel(kids.filter((x) => x.group === 'pieces'))) rows.push(this.songRow(e, this.detail(e, true)));
    } else if (p.kind === 'songs' || p.kind === 'mine') {
      const list = all.filter((e) => e.group === p.kind);
      if (!list.length) rows.push(this.note('None yet: open the editor to make or import one'));
      for (const e of list) rows.push(this.songRow(e, this.detail(e, false)));
    } else if (p.kind === 'levels') {
      for (const level of gradedLevels(pieces)) {
        const list = pieces.filter((e) => e.level === level);
        rows.push(this.navRow(`Level ${level} · ${LEVEL_WORD(level)}`, count(list.length, 'piece'), { kind: 'level', level }, list));
      }
      const ungraded = pieces.filter((e) => e.level === undefined);
      if (ungraded.length) rows.push(this.navRow('Not graded', count(ungraded.length, 'piece'), { kind: 'level', level: 0 }, ungraded));
      rows.push(this.note('Levels of difficulty from G. Henle Verlag (1–9). Not graded: pieces Henle has not graded.'));
    } else if (p.kind === 'level') {
      for (const e of pieces.filter((x) => (x.level ?? 0) === p.level)) rows.push(this.songRow(e, this.detail(e, p.level === 0)));
    } else if (p.kind === 'styles') {
      for (const style of styles(pieces)) {
        const list = pieces.filter((e) => e.style === style);
        rows.push(this.navRow(style, count(list.length, 'piece'), { kind: 'style', style }, list));
      }
    } else if (p.kind === 'style') {
      for (const e of byLevel(pieces.filter((x) => x.style === p.style))) rows.push(this.songRow(e, this.detail(e, true)));
    } else if (p.kind === 'composers') {
      const names = [...new Set(pieces.map((e) => e.by!))].sort((a, b) => surname(a).localeCompare(surname(b)));
      for (const by of names) {
        const list = pieces.filter((e) => e.by === by);
        rows.push(this.navRow(by, `${list.length} piece${list.length === 1 ? '' : 's'}`, { kind: 'composer', by }, list));
      }
    } else if (p.kind === 'composer') {
      for (const e of byLevel(pieces.filter((x) => x.by === p.by))) {
        rows.push(this.songRow(e, [e.level ? `Level ${e.level}` : null, e.work, duration(e.seconds)].filter(Boolean).join(' · ')));
      }
    }
    this.body.replaceChildren(...rows);
    if (old) this.swap(old, dir);
  }

  /** What a song row says under its title. */
  private detail(e: LibraryEntry, withGroup: boolean): string {
    const parts = e.group === 'pieces' ? [e.by, e.work, withGroup && e.level ? `Level ${e.level}` : null] : [withGroup ? (e.group === 'mine' ? 'My song' : 'Song') : null];
    return [...parts, duration(e.seconds)].filter(Boolean).join(' · ');
  }

  private songRow(e: LibraryEntry, detail: string): HTMLElement {
    const r = this.row(e.title, detail);
    r.dataset.song = e.id;
    const on = e.id === this.current;
    r.classList.toggle('current', on);
    r.setAttribute('aria-pressed', String(on));
    r.addEventListener('click', () => this.choose(e.id));
    return r;
  }

  /** A row that opens a page; marked when the current song is in it. */
  private navRow(name: string, detail: string, to: Page, songs: readonly LibraryEntry[]): HTMLElement {
    const r = this.row(name, detail);
    r.classList.add('nav');
    if (songs.some((e) => e.id === this.current)) r.classList.add('has-current');
    const chev = document.createElement('span');
    chev.className = 'lib-chev';
    chev.textContent = '›';
    r.append(chev);
    r.addEventListener('click', () => this.go(to));
    return r;
  }

  private row(name: string, detail: string): HTMLButtonElement {
    const r = document.createElement('button');
    r.type = 'button';
    r.className = 'lib-row';
    const n = document.createElement('span');
    n.className = 'lib-name';
    n.append(Object.assign(document.createElement('span'), { textContent: name }));
    if (detail) n.append(Object.assign(document.createElement('small'), { textContent: detail }));
    r.append(n);
    return r;
  }

  private heading(text: string): HTMLElement {
    return Object.assign(document.createElement('h4'), { className: 'lib-sub', textContent: text });
  }

  private note(text: string): HTMLElement {
    return Object.assign(document.createElement('p'), { className: 'lib-note', textContent: text });
  }

  /**
   * Page change as in iOS navigation, and the library grows or shrinks to the
   * new page's height.
   */
  private swap(old: HTMLElement, dir: number): void {
    const h0 = this.el.getBoundingClientRect().height;
    old.classList.add('leaving'); // laid over the new page, out of the flow
    this.el.append(this.pageEl);
    const h1 = this.el.getBoundingClientRect().height;
    this.el.scrollIntoView?.({ block: 'nearest' });
    if (typeof this.el.animate !== 'function') { old.remove(); return; }
    const o = { duration: MOTION_MS, easing: EASE };
    this.el.animate([{ height: `${h0}px` }, { height: `${h1}px` }], o);
    // Opening: the new page slides over the old, which moves a little left and fades.
    // Back: the old page slides off to the right, uncovering the one before.
    const over = dir > 0 ? this.pageEl : old;
    over.style.zIndex = '1';
    const under = dir > 0 ? old : this.pageEl;
    under.style.zIndex = '0';
    const offscreen = { transform: 'translateX(100%)' }, rest = { transform: 'none', opacity: 1 }, behind = { transform: 'translateX(-30%)', opacity: 0 };
    this.pageEl.animate(dir > 0 ? [offscreen, rest] : [behind, rest], o);
    old.animate(dir > 0 ? [rest, behind] : [rest, offscreen], { ...o, fill: 'forwards' }).onfinish = () => old.remove();
  }
}

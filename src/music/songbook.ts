import data from './songbook.json';
import { tuneSong, type RawTune } from './library';
import type { Song } from './songs';

/**
 * Melodies, right hand only: children's songs (Essen Folksong Collection) and
 * folk tunes (American fife music, Ryan's Mammoth Collection), from the
 * music21 corpus, built by scripts/library/build_songs.py (see songs.json
 * there for sources and licences). The sources give no tempo: the tempo is
 * a chosen, usual playing tempo.
 */
export interface SongbookSong extends Song {
  /** children: children's songs; folk: folk and fiddle tunes. */
  category: 'children' | 'folk';
}

interface RawSong extends RawTune { category: 'children' | 'folk' }

export const SONGBOOK: SongbookSong[] = (data.songs as unknown as RawSong[]).map((s) => ({ ...tuneSong(s), category: s.category }));

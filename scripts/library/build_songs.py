#!/usr/bin/env python3
"""Build src/music/songbook.json: melodies (right hand only) from the music21
corpus, listed in songs.json.

Each tune is read from its ABC file (a tune by its X: number where the file
holds several), repeats written out, ties joined, and kept as the first voice
(the tune; some fife tunes have a second voice below). Times are in beats of
the time signature's denominator, as in library.json; the pickup is the first
bar's shortfall. The sources give no tempo: songs.json gives one (chosen).

Each tune is moved to the key a beginner reads most easily (transpose()):
the fewest black keys, then the lowest note nearest middle C. Most land in
C major on white keys only; the source key and the shift are kept in
`source.transpose` (semitones).

Requirements: Python 3 with `pip install music21==10.5.2` (the corpus ships with it).
Run: python3 scripts/library/build_songs.py   (from the repo root)
"""
import json, sys
from fractions import Fraction
from pathlib import Path

import music21
from music21 import corpus, converter, meter, note, chord

ROOT = Path(__file__).resolve().parents[2]
SPEC = json.loads((ROOT / 'scripts/library/songs.json').read_text())
OUT = ROOT / 'src/music/songbook.json'
TPB = 480  # ticks per counted beat in the output (every duration in these tunes is a whole number of them)


BLACK = {1, 3, 6, 8, 10}  # pitch classes of the black keys
MIDDLE_C = 60


def transpose(midis: list) -> int:
    """Semitones (-12..+12) that leave the fewest black keys, then put the lowest note nearest middle C."""
    return min(range(-12, 13), key=lambda t: (sum((m + t) % 12 in BLACK for m in midis), abs(min(midis) + t - MIDDLE_C), abs(t)))


def tune(s: dict) -> dict:
    path = corpus.getWork(s['file'])
    score = converter.parse(path, number=s['number']) if 'number' in s else converter.parse(path)
    if hasattr(score, 'scores'):  # an opus: the one tune asked for
        score = score.scores[0]
    part = score.parts[0] if score.parts else score
    part = part.expandRepeats().stripTies()
    ts = part.recurse().getElementsByClass(meter.TimeSignature).first()
    if ts is None:
        sys.exit(f"{s['id']}: no time signature")
    num, den = ts.numerator, ts.denominator
    per_beat = Fraction(4, den)  # quarter lengths per counted beat
    measures = list(part.getElementsByClass('Measure'))
    pickup = Fraction(measures[0].paddingLeft).limit_denominator(64) / per_beat if measures and measures[0].paddingLeft else Fraction(0)
    notes = []
    for n in part.flatten().notes:
        start = Fraction(n.offset).limit_denominator(64) / per_beat
        dur = Fraction(n.quarterLength).limit_denominator(64) / per_beat
        if dur <= 0:
            continue  # grace notes
        pitches = [n.pitch] if isinstance(n, note.Note) else list(n.pitches) if isinstance(n, chord.Chord) else []
        for p in pitches[:1]:  # one note at a time: the melody
            t, d = start * TPB, dur * TPB
            if t.denominator != 1 or d.denominator != 1:
                sys.exit(f"{s['id']}: a time not a whole number of ticks ({t}, {d})")
            notes.append((p.midi, int(t), int(d)))
    if not notes:
        sys.exit(f"{s['id']}: no notes")
    shift = transpose([m for m, _, _ in notes])
    notes = sorted(((m + shift, t, d) for m, t, d in notes), key=lambda x: (x[1], x[0]))
    flat, prev = [], 0
    for m, t, d in notes:
        flat += [m, t - prev, d, 1]  # hand 1 = right
        prev = t
    md = score.metadata
    return {
        'id': s['id'], 'title': s['title'], 'category': s['category'],
        'beatsPerBar': num, 'bpm': s['bpm'], 'pickup': float(pickup),
        'source': {'file': s['file'], **({'number': s['number']} if 'number' in s else {}),
                   'sourceTitle': (md.title if md and md.title else ''), 'transpose': shift, **({'note': s['note']} if 'note' in s else {})},
        'ticksPerBeat': TPB,
        'notes': flat,
    }


def main():
    if music21.__version__ != SPEC['music21']:
        sys.exit(f"music21 {SPEC['music21']} expected (its corpus is the source), found {music21.__version__}")
    songs = [tune(s) for s in SPEC['songs']]
    OUT.write_text(json.dumps({'about': SPEC['about'], 'songs': songs}, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f'{OUT.relative_to(ROOT)}: {len(songs)} songs, {sum(len(s["notes"]) // 4 for s in songs)} notes')


if __name__ == '__main__':
    main()

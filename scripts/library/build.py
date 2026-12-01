#!/usr/bin/env python3
"""Build src/music/library.json from Mutopia Project scores (pieces.json).

Each score is taken from the MutopiaProject repository at the pinned commit,
with the listed `fixes` applied (errors in the score, each explained), updated to the current LilyPond syntax with convert-ly, and compiled to MIDI
by LilyPond. The MIDI's first note track (upper staff) becomes the right
hand, the second (lower staff) the left hand. Times are in beats of the time
signature's denominator (3/8 counts eighths, 2/2 halves), the tempo is the
score's, and the pickup comes from the score's first \\partial.

Requirements: git, Python 3 with `pip install lilypond mido`.
Run: python3 scripts/library/build.py   (from the repo root)
"""
import json, re, subprocess, sys, tempfile
from fractions import Fraction
from pathlib import Path

import lilypond
import mido

ROOT = Path(__file__).resolve().parents[2]
SPEC = json.loads((ROOT / 'scripts/library/pieces.json').read_text())
OUT = ROOT / 'src/music/library.json'
REPO = 'https://github.com/MutopiaProject/MutopiaProject'


def sh(*args, cwd=None):
    subprocess.run(args, cwd=cwd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def fetch(work: Path) -> Path:
    """Sparse, blobless checkout of just the listed scores at the pinned commit."""
    repo = work / 'mutopia'
    sh('git', 'clone', '-q', '--filter=blob:none', '--no-checkout', REPO, str(repo))
    sh('git', 'sparse-checkout', 'set', '--no-cone', *[str(Path(p['ly']).parent) + '/*' for p in SPEC['pieces']], cwd=repo)
    sh('git', 'checkout', '-q', SPEC['mutopiaCommit'], cwd=repo)
    return repo


def header(ly: str, key: str) -> str:
    m = re.search(rf'^\s*{key}\s*=\s*"([^"]*)"', ly, re.M)
    return m.group(1) if m else ''


def partial(ly: str) -> Fraction:
    """Length of the first \\partial, in whole notes (0 when there is none)."""
    m = re.search(r'\\partial\s+(\d+)(\.*)', ly)
    if not m:
        return Fraction(0)
    d = Fraction(1, int(m.group(1)))
    return d * (2 - Fraction(1, 2 ** len(m.group(2))))


def convert(piece: dict, repo: Path, work: Path) -> dict:
    src = repo / piece['ly']
    ly_path = work / src.name
    text = src.read_text(errors='replace')
    for fix in piece.get('fixes', []):
        if text.count(fix['from']) != 1:
            sys.exit(f"{piece['id']}: fix {fix['from']!r} must match exactly once")
        text = text.replace(fix['from'], fix['to'])
    ly_path.write_text(text)
    bin_dir = Path(lilypond.executable()).parent
    sh(str(bin_dir / 'convert-ly'), '-e', str(ly_path))
    sh(str(lilypond.executable()), '-dno-print-pages', '-o', str(work / ly_path.stem), str(ly_path), cwd=work)
    ly = ly_path.read_text(errors='replace')
    mid = mido.MidiFile(work / piece['midi'])

    tracks = [t for t in mid.tracks if any(m.type == 'note_on' and m.velocity > 0 for m in t)]
    if len(tracks) != 2:
        sys.exit(f"{piece['id']}: expected 2 note tracks (staves), found {len(tracks)}")
    tempo = num = den = None
    for t in mid.tracks:
        for m in t:
            if m.type == 'set_tempo' and tempo is None:
                tempo = m.tempo
            if m.type == 'time_signature' and num is None:
                num, den = m.numerator, m.denominator
    unit = Fraction(mid.ticks_per_beat * 4, den)  # ticks per counted beat

    notes = []
    for hand, track in zip('RL', tracks):
        t, held = 0, {}
        for m in track:
            t += m.time
            if m.type == 'note_on' and m.velocity > 0:
                held.setdefault(m.note, []).append(t)
            elif m.type in ('note_off', 'note_on') and m.note in held and held[m.note]:
                start = held[m.note].pop(0)
                notes.append([m.note, float(Fraction(start) / unit), float(Fraction(t - start) / unit), hand])
    notes.sort(key=lambda n: (n[1], n[3], n[0]))

    return {
        'id': piece['id'], 'title': piece['title'], 'by': piece['by'], 'work': piece['work'],
        'level': piece['level'], 'levelUrl': piece['levelUrl'],
        'beatsPerBar': num,
        'bpm': round(mido.tempo2bpm(tempo) * den / 4),  # MIDI tempo is in quarter notes
        'pickup': float(partial(ly) * den),
        'source': {
            'mutopia': f"{REPO}/blob/{SPEC['mutopiaCommit']}/{piece['ly']}",
            'typesetter': header(ly, 'maintainer'),
            'edition': header(ly, 'source'),
            'license': header(ly, 'license') or header(ly, 'copyright'),
        },
        'notes': notes,
    }


def main():
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        repo = fetch(work)
        lib = [convert(p, repo, work) for p in SPEC['pieces']]
    OUT.write_text(json.dumps({'levelsSource': SPEC['levelsSource'], 'pieces': lib}, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f'{OUT.relative_to(ROOT)}: {len(lib)} pieces, {sum(len(p["notes"]) for p in lib)} notes')


if __name__ == '__main__':
    main()

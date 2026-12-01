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
import json, re, shutil, subprocess, sys, tempfile
from fractions import Fraction
from pathlib import Path

import lilypond
import mido

ROOT = Path(__file__).resolve().parents[2]
SPEC = json.loads((ROOT / 'scripts/library/pieces.json').read_text())
OUT = ROOT / 'src/music/library.json'
REPO = 'https://github.com/MutopiaProject/MutopiaProject'


def sh(*args, cwd=None):
    r = subprocess.run(args, cwd=cwd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
    if r.returncode:
        sys.exit(f"{' '.join(map(str, args[:2]))} failed:\n" + '\n'.join(r.stderr.splitlines()[-15:]))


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


# Scores already compiled (one score can hold several pieces, each its own MIDI file): score -> folder.
BUILT: dict[str, Path] = {}


def convert(piece: dict, repo: Path, work: Path) -> dict:
    src = repo / piece['ly']
    key = json.dumps([piece['ly'], piece.get('fixes', [])])
    if key in BUILT:
        work = BUILT[key]
        ly_path = work / src.name
    else:
        work = compile_score(piece, src, work / piece['id'])
        BUILT[key] = work
        ly_path = work / src.name
    # The score's text: the main file, then the files beside it it may include (header, notes, tempo).
    others = sorted(f for f in set(work.glob('*.ly')) | set(work.glob('*.ily')) if f != ly_path)
    ly = '\n'.join(f.read_text(errors='replace') for f in [ly_path, *others])
    return read_midi(piece, ly, mido.MidiFile(work / piece['midi']))


def compile_score(piece: dict, src: Path, work: Path) -> Path:
    """The score's folder (for the files it includes) copied to `work`, fixed, updated and compiled."""
    work.mkdir()
    for f in [*src.parent.glob('*.ly'), *src.parent.glob('*.ily')]:
        shutil.copy(f, work / f.name)
    ly_path = work / src.name
    text = src.read_text(errors='replace')
    for fix in piece.get('fixes', []):
        n = text.count(fix['from'])
        if n == 0 or (n != 1 and not fix.get('all')):
            sys.exit(f"{piece['id']}: fix {fix['from']!r} must match exactly once (or set \"all\")")
        text = text.replace(fix['from'], fix['to'])
    ly_path.write_text(text)
    bin_dir = Path(lilypond.executable()).parent
    # Included files are updated too, from the main file's LilyPond version when they name none.
    version = re.search(r'\\version\s+"([\d.]+)"', text)
    for f in sorted(work.glob('*.ly')) + sorted(work.glob('*.ily')):
        named = '\\version' in f.read_text(errors='replace')
        if f != ly_path and not named and not version:
            continue
        sh(str(bin_dir / 'convert-ly'), '-e', *([] if named else [f'--from={version.group(1)}']), str(f))
    sh(str(lilypond.executable()), '-dno-print-pages', '-o', str(work / ly_path.stem), str(ly_path), cwd=work)
    return work


def read_midi(piece: dict, ly: str, mid: mido.MidiFile) -> dict:

    tracks = [t for t in mid.tracks if any(m.type == 'note_on' and m.velocity > 0 for m in t)]
    if len(tracks) != 2:
        sys.exit(f"{piece['id']}: expected 2 note tracks (staves), found {len(tracks)}")
    # Tempo: the last one set by the first note. LilyPond writes its default (quarter = 60) at
    # the start and the score's own \tempo after it at the same time, so the first one is not it.
    first_note = min(sum(m.time for m in t[:i + 1]) for t in tracks for i, m in enumerate(t) if m.type == 'note_on' and m.velocity > 0)
    tempos, num, den, explicit = [], None, None, False
    for t in mid.tracks:
        at = 0
        for m in t:
            at += m.time
            if m.type == 'set_tempo' and at <= first_note:
                tempos.append((at, len(tempos), m.tempo))
            if m.type == 'time_signature' and num is None:
                num, den = m.numerator, m.denominator
    # The tempo played must be one the score sets (in quarter notes); a setting LilyPond ignored
    # (commented out, or in a context that does not exist) would leave its default, quarter = 60.
    code = re.sub(r'%[^\n]*', '', ly)  # comments removed
    declared = {float(n) * (1.5 if dot else 1) * 4 / int(unit) for unit, dot, n in re.findall(r'\\tempo[^\n=]*?(\d+)(\.?)\s*=\s*(\d+)', code)}
    declared |= {float(n) * 4 / int(unit) for n, unit in re.findall(r"ly:make-moment\s+(\d+)\s*[/ ]\s*(\d+)", code)}
    tempo = max(tempos)[2]  # latest time; at one time, the later message
    played = round(mido.tempo2bpm(tempo), 3)
    if not any(abs(played - d) < 0.01 for d in declared):
        sys.exit(f"{piece['id']}: plays quarter = {played}, but the score sets {sorted(declared) or 'no tempo'}")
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
                notes.append([m.note, start, t - start, hand])  # MIDI ticks: exact (tuplets too)
    notes.sort(key=lambda n: (n[1], n[3], n[0]))

    return {
        'id': piece['id'], 'title': piece['title'], 'by': piece['by'], 'work': piece['work'],
        'style': piece['style'],
        'children': piece.get('children', False),  # written for children (listed under Children's songs and pieces)
        # Henle's level where Henle has graded the piece; null where it has not (no other source is used).
        'level': piece.get('level'), 'levelUrl': piece.get('levelUrl'),
        'beatsPerBar': num,
        'bpm': round(mido.tempo2bpm(tempo) * den / 4),  # MIDI tempo is in quarter notes
        'pickup': float(partial(ly) * den),
        'source': {
            'mutopia': f"{REPO}/blob/{SPEC['mutopiaCommit']}/{piece['ly']}",
            'typesetter': header(ly, 'maintainer'),
            'edition': header(ly, 'source'),
            'license': header(ly, 'license') or header(ly, 'copyright'),
        },
        # Compact: MIDI ticks per counted beat, then per note [midi, ticks since the previous note's
        # start, length in ticks, hand 0 = L / 1 = R], flattened (src/music/library.ts reads it).
        'ticksPerBeat': float(unit),
        'notes': [x for i, (m, st, du, h) in enumerate(notes) for x in (m, st - (notes[i - 1][1] if i else 0), du, 0 if h == 'L' else 1)],
    }


def main():
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        repo = fetch(work)
        lib = [convert(p, repo, work) for p in SPEC['pieces']]
    OUT.write_text(json.dumps({'levelsSource': SPEC['levelsSource'], 'pieces': lib}, ensure_ascii=False, separators=(',', ':')) + '\n')
    print(f'{OUT.relative_to(ROOT)}: {len(lib)} pieces, {sum(len(p["notes"]) // 4 for p in lib)} notes')


if __name__ == '__main__':
    main()

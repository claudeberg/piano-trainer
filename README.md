# Piano Trainer

**Open the app: https://claudeberg.github.io/piano-trainer/**

Wait-mode piano practice for iPad (works in any modern browser). Notes fall
towards the keyboard, one bar per note above its key (right hand blue, left
hand orange). The song waits until the notes resting on the keyboard are
played, on the screen keyboard or on a real piano heard through the
microphone. Record what you play, on screen or on a real piano, into songs you can edit, practise and export as MIDI.

## Use

The top bar holds what is used all the time: the **song** button (song,
hands, ✎ edit, ＋ new song), **▶ Play** (in a song), **🎤 Listen**, **● Record** and **⚙ Settings**
(sound, instrument builder, bend wheel and pedal, keys shown, timing, any
octave, listener, calibration, record source). Both open as sheets over the
notes; the keyboard stays where it is and playable. Progress and mistakes sit
on the notes, top left: tap them for **↺ Restart**.

The keyboard's height follows its key width (3.5 white keys, 120–200 px), and
keys are never narrower than a finger (36 px): when the keys chosen do not fit,
a strip above the keyboard shows them all with the part shown outlined. Drag or
tap it to move along; in a song it follows the notes to play. Keys pressed or
sounding (held, heard from the piano, played back) are lit on the strip too, at
half strength, also when they are outside the part shown.

Nothing jumps: the keys slide and zoom to a new range (the notes above them
and the editor's roll with them), panels and sheets slide and fade in and out,
bars that appear or disappear grow and shrink, and Restart scrolls the notes
back to the start, the editor's roll scrolls smoothly to the green line and
the playhead, and a library page slides in over the one it came from (back:
slides off again). This holds always, also with the system's Reduce Motion
setting (`src/ui/motion.ts`, `src/ui/keyMotion.ts`, and the motion section of
`src/style.css`).

Sound starts with the first tap anywhere (when the finger lifts: iPhone and
iPad allow sound only from a finished tap, a click or a key, not from a finger
going down), and after coming back to the page it is woken by the next tap
(`src/audio/engine.ts`). Before the first tap the browser allows no sound: when
the very first tap is on a key, its note sounds when the finger lifts (for
0.4 s) instead of not at all.
On touch screens, while sound is off (before the first tap, or when it did not
come back by itself after the page was away), a card over the notes says so
with an **OK** to tap; it disappears as soon as sound is on (any finished tap
turns it on; a drag does not). With a mouse it never shows: a click on a key
starts sound by itself.

- **Free play** (first in the song list, and the default): no song, just
  play. Each note rises up from its key while held and floats away, its
  length the time it was held: blue from the screen keys, green from the
  piano when **🎤 Listen** is on. The keys show C3–B4 unless **Keys** sets
  a range.
- **Song** opens the library. Its start page has Free play, a search (titles,
  composers, works), **Learn to play** and the categories: **Children's
  songs** (the songs, easiest first, then the pieces written for children),
  **Folk tunes**, **Short songs**, **Pieces by style** (Studies, Classical,
  Ragtime, March), **Pieces by level** (one page per level, and *Not
  graded*), **Pieces by composer** (one page per composer), **Exercises for
  pianists** and **My songs**.
  Each opens a page of its songs, with **‹** back to the page before; pages
  slide as in iOS navigation. Rows show the composer, work, level, hands and
  playing time. The library opens on the page of the song being practised,
  and a dot marks the way to it. The editor's Song sheet has the same library
  (without Free play and Learn to play).
  - **Learn to play**: a course for people who have never played an
    instrument (children from about 7). Nine lessons, each adding one thing:
    middle C; three keys C D E; five fingers C to G; the left hand; hands
    taking turns; both hands together; songs with more keys; longer tunes;
    first pieces. Each lesson says where to put the hand, then has short
    exercises written for it (in C, 4/4, slow; Hot Cross Buns is the
    traditional tune) and the songs that need nothing a later lesson
    teaches. Songs are placed by their notes (`placeMelody` in
    `src/music/course.ts`): right hand only C D E, only C to G, more keys,
    or more than 120 notes (longer tunes); songs with black keys are left
    out. Songs with a left-hand part come again with both hands (under Both
    hands together when the right hand stays on C to G). Within a lesson the
    easiest go first: the smallest span from lowest to highest note, then
    the fewest notes. First pieces are Henle's level 1. Picking a song in a
    lesson sets its hands (Left / Right / Both). A ✓ marks a song played to
    the end with those hands, at any speed, with at most one step in ten
    wrong or missed (at least one allowed). The order of lessons follows
    the usual order of beginner piano methods; it is ours, not taken from
    one method.
  - **Children's songs** and **Folk tunes**: 22 melodies, right hand only,
    from the music21 corpus: 15 children's songs (14 German from the Essen
    Folksong Collection, among them Alle meine Entchen, Hänschen, willst
    du tanzen and Ringel, Ringel, Rosenkranz; Pop Goes the Weasel from Ryan's
    Mammoth Collection) and 7 American fife and fiddle tunes (Yankee Doodle,
    The Girl I Left Behind Me, Grandfather's Clock, The British
    Grenadiers, The Road to Boston, Turkey in the Straw, Soldier's Joy).
    Each is moved to the key with the fewest black keys, its lowest note
    nearest middle C: all but Yankee Doodle are on white keys only. The
    sources give no tempo: tempos are chosen. The four nursery songs of
    Short songs with left hands (Mary, Twinkle, Frère Jacques, Jingle Bells)
    are listed under Children's songs too.
  - **Short songs**: seven short songs (C major scale, Mary Had a Little Lamb,
    Twinkle Twinkle, Frère Jacques, Ode to Joy, the Jingle Bells chorus,
    the opening of Für Elise) with simple left hands, at normal playing
    tempo (they have no published tempo: typical values, chosen).
  - **Pieces**: 88 complete piano pieces, both hands as written:
    - *Exercises* (finger practice for pianists who already play, listed
      under Exercises for pianists, not among the pieces by style, level or
      composer): Hanon's The Virtuoso Pianist nos. 1–10 and Czerny's 50
      Melodic Exercises Op. 840 nos. 1–10 (not graded).
    - *Studies*: Burgmüller's 25 Études Op. 100 nos. 1–18 (Henle 1–2).
    - *Classical*, by G. Henle Verlag's level of difficulty (1–9; 1–3 is
      "easy"): Petzold's Minuets in G major and G minor (1); Schumann's Album
      for the Young nos. 1–14, 16 and 18 (2–5); Bach's Prelude in C (2);
      Clementi's Sonatina Op. 36 no. 1 (1st movement) and Für Elise (3);
      Schumann's Scenes from Childhood nos. 1–6 (4–5); Grieg's Wedding Day at
      Troldhaugen and Chopin's Minute Waltz (6); Mussorgsky's Gnomus, Ballet
      of the Unhatched Chicks and The Hut on Hen's Legs, and Chopin's
      Fantaisie-Impromptu (7); not graded: Grieg's In the Hall of the
      Mountain King (his own piano version), Mussorgsky's Promenade and
      Tchaikovsky's Morning Prayer and Old French Song (Album for the Young).
    - *Ragtime*, Scott Joplin: The Entertainer and Maple Leaf Rag (level 4),
      Sugar Cane, A Breeze from Alabama, Peacherine Rag, Search-Light Rag,
      Pineapple Rag and Sun Flower Slow Drag (with Scott Hayden).
    - *March*, John Philip Sousa: The Stars and Stripes Forever, The Liberty
      Bell, The Washington Post and El Capitan; Tchaikovsky's March of the
      Wooden Soldiers.
    Levels are Henle's only: pieces Henle has not graded are *Not graded*.
    Tempo is the score's metronome mark as typeset (the typesetter's where
    the composer gave none: Bach, Petzold, Clementi, Beethoven, Joplin and
    Sousa left words, not numbers); the build checks the tempo played is one
    the score sets. Repeats are played where the score writes them out.
    Pieces written for children (Schumann's Album for the Young and Scenes
    from Childhood, Tchaikovsky's Album for the Young) are also listed under
    Children's songs. Rock'n'roll and swing are not here: those songs are
    still under copyright. Western (cowboy) and other children's songs are
    free, but no score of them for piano with both hands could be found to
    take the notes from; Children's songs and Folk tunes have melodies. Träumerei is left out: its score's tempo changes
    beat by beat, which one tempo per song cannot follow.
  - **Left / Right / Both** choose the hands; **Speed** (Settings) slows a
    song down for practice.
- **▶ Play** (in a song) plays the hands shown from the notes at the keys
  (from the start once the song is done), at its tempo times Speed. The notes
  fall and the keys light as each note sounds; **■ Stop**, a key press or
  dragging the notes stops it, and practice goes on from there. When the keys
  shown are a part of the keyboard (narrow screens), they follow the right
  hand during playback (also Play back of a play) while it has notes due,
  sounding or coming within a bar, instead of jumping to each left-hand note. Nothing is
  judged while it plays (the microphone would hear the speaker).
- **🎤 Listen** listens to a real piano (allow the microphone). Next to it,
  choose the listener: **Built-in** (default) or **Neural** (a 54 MB model,
  downloaded once and kept on the device; see below).
- **Timing** sets how strict the song is, and **Keys** which part of the
  piano is shown:
  - *Early press* (a right note before its timing window): **Nothing**
    (ignored; a key held until its note arrives counts then), **Catch up**
    (the default: counts; notes speed up to meet it) or **Miss** (the note is
    missed).
  - *Late note* (a note reaches the keys unplayed): **Wait forever**, **Wait
    1 beat** (then missed) or **Miss** (notes never stop; missed once the
    window has passed).
  - *Key timing*: the window, ±0.1 / ±0.2 / ±0.4 s around the note reaching
    the keys (±0.2 s is Synthesia's default).
  - *Timing marks*: right notes outside the window flash **early** (yellow) or
    **late** (purple); totals are shown at the end.
  - *Speed*: 50–200 % of the song's tempo.
  - *Keys*: the part of the piano shown: fitted to the song (**Fit song**, the
    default) or a range dragged by hand, which turns Fit song off. Picking a
    song in the library turns Fit song back on; the hand-set range is kept
    for when it is turned off again.
  Notes heard through the microphone are judged at their detected onset, so
  the detection delay does not make them late (the microphone's own input
  latency is not measured).
- **Calibrate** plays through the song once while trusting every strike, to
  learn how *your* piano and microphone sound. Do this once per piano; it is
  stored on the device. **Reset calibration** returns to the defaults.
  Listening also keeps adapting while you play.
- **● Record** opens a new song in the editor and records live from the
  source chosen with **Screen | Piano**: the on-screen keys, or a real piano
  through the microphone (then screen keys only sound). Notes appear as they
  are played and grow while held; timing starts at your first note (120 BPM;
  notes starting within 50 ms are one chord).
- **✎** opens the song editor (built-in songs are copied first);
  **＋** starts an empty song. Your songs are kept on the device and
  practised like the built-in ones.

- **Pitch bend**: hold a key and slide up or down to bend it up to ±2 semitones
  (half a key height, after 10 px, from where you touched). The key shows a bar
  and the bend (▲1.4). Sliding sideways glides across keys at any time, also
  while bent; a key reached by sliding can be bent too.

- **🎛** (next to the sound) opens the **instrument builder** above the keys,
  so you can play while you tweak: harmonics (drag the drawbars: on a touch screen a bar moves by how far the finger moves, from where it was; with a mouse it jumps to the pointer), attack,
  decay, sustain level, **sustain fade** (how long a held note takes to die
  away, or Never), release, loudness, wah and vibrato. Changing a built-in
  sound makes your own copy (*My instruments*), kept on the device; Copy and
  Delete manage them. The recorded piano only has fade, release and loudness.
  Strings, Otamatone and Stylophone now fade within 8–12 s instead of holding
  forever; the Organ still holds (give your copy a fade if you like).
- **Bend wheel and pedal** (Settings, on by default) shows a thin panel left of the notes and keys:
  - a **bend wheel**: drag up or down from where you touch, ±2 semitones at
    half its height, added to any bend on the keys; it springs back to the
    middle when you let go;
  - the **pedal**, with its mode below it. *Sustain*: hold it and released
    keys ring on until you let go. *Mute*: released keys ring on by default,
    and holding the pedal cuts them (and keys released while it is held stop
    at once). In free play the ringing part of a note is a faint tail.
  The pedal plays the screen keys; recordings keep the keys' lengths.

### Song editor

A piano roll above the keyboard: each key's notes are directly above it, time
runs upwards, colour is the hand, opacity the velocity.

Layout, as in practice: the top bar holds **‹ Practice**, the song's title
(tap it for the song sheet: title, tempo, beats per bar, snap, record source,
MIDI import/export, delete song), **▶ Playback**, **🎤 Listen** and
**● Record**. Below it, ↶ ↷ and the input row (Length, Add notes, Rest, Paste,
Multi, All); when you select notes, the selection bar takes the input row's
place (count and ✕, Cut, Copy, Duplicate, Delete, transpose, hand, velocity,
Quantize). A note selected by entering it keeps the input row.

- **▶ Playback** plays the song to you; **‹ Practice** goes to playing it
  yourself. **● Record** (or R) records what you play at the green line, live,
  from the screen keys or the piano (**Screen | Piano**); **■ Stop** ends the
  take (one undo step).
- **Step input** (when not recording): play keys to add notes at the green line, which then moves on
  by **Length**; keys held together make a chord. **Rest** skips a length.
  Delete right after entering steps the line back. **Add notes** (on by
  default, remembered) switches this off: keys then only sound.
- **🎤 Listen** (editor): hears the piano without recording a take. Heard
  notes light their keys and, with **Add notes** on, are added at the green
  line like screen keys (notes struck together make a chord). Record turns it
  off; the take records its own source.
- **Touch**: tap a note to select it (**Multi**, or Shift/⌘ with a keyboard,
  adds/removes instead); in a selection of several, tapping one selects only
  it; with a mouse, clicking the only selected note deselects it; drag it
  to move in time and pitch; drag its top edge to change length; tap empty
  space to place the green line; double-tap to add a note; drag to scroll;
  hold then drag to select a rectangle; pinch up/down to zoom time. With a mouse
  the same: dragging empty space scrolls, and holding first or Shift-dragging
  selects a rectangle (a new selection); ⌘/Ctrl-drag or **Multi** adds a
  rectangle to the selection; the wheel scrolls too. A rectangle selects the
  notes it touches as drawn. The pointer shows what a drag does (grab a note,
  resize at its top); right-click opens no menu. A note selected or moved is
  heard; several selected (rectangle, All, ⌘A, a click on one of them) or
  moved are heard in time, for up to 2 s.
- **Edit**: undo/redo, cut/copy/paste (at the green line), duplicate,
  delete, transpose ±1/±12, quantize to **Snap** (selection or whole song),
  left/right hand, velocity. **Snap** applies to moving and resizing.
- **Song**: title, BPM, beats per bar, MIDI import/export (export writes the
  song's tempo, so beats line up in other apps; import reads beats from the
  file's ticks and its first tempo; time signatures are not read: 4/4).
  The parts to play are chosen without asking: drums never; a piano piece
  whole; from a band file the tune (the single line in the sung range with
  the most notes) for the right hand and the bass line for the left.
- **Link to a MIDI file**: `…/piano-trainer/?midi=<address of a .mid>` opens it
  as Import MIDI does (the link is used once). The file's site has to let other
  pages load it (CORS), as GitHub's raw file addresses do; if it does not, the
  app says so.
- **Keys shown**: drag sideways (or swipe sideways on a trackpad, shift+wheel)
  to scroll through the keys; pinch sideways for more or fewer keys.
- Hardware keyboard: ⌘Z / ⇧⌘Z, ⌘A/C/X/V/D, Delete, arrows as on screen (←→ pitch,
  ⇧ for octaves; ↑↓ later/earlier by Snap), R records, Space plays, Esc deselects.
- **Any octave** accepts the right note name in any octave.
- `?debug` in the URL logs every detection to the browser console.
- On iPad, *Share → Add to Home Screen* runs it full-screen.

## Sounds

**Sound** in the top bar: Piano (recorded), Synth piano, Electric piano,
Organ, Strings, Harpsichord, Handpan, Otamatone, Stylophone. The recorded piano is the
Salamander Grand Piano
V3 (Yamaha C5) by Alexander Holm, licensed
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), as the 30 MP3s
(one velocity layer, every minor third) hosted by
[Tone.js](https://github.com/Tonejs/audio/tree/master/salamander); they are in
`public/samples/salamander/` with the original README. Each note plays its
nearest recording, re-pitched by at most a semitone. Until they have loaded
(about 2 MB) the synth piano plays.

## How listening works

There are two listeners, chosen next to **🎤 Listen**; the choice is used for
practising and for recording the piano.

### Neural listener

The realtime part of [piano-listener](https://github.com/claudeberg/piano-listener)
(a git submodule in `vendor/piano-listener`, pinned to a commit; update with
`git submodule update --remote vendor/piano-listener` and commit): the streaming piano
transcriber of Kwon, Jeong & Nam (ISMIR 2020), weights from
[jdasam/online_amt](https://github.com/jdasam/online_amt) (MIT), on
onnxruntime-web (WASM, one thread) in a Web Worker. 16 kHz, 229-band log-mel
frames every 32 ms, a CNN + LSTM with 5 states per key. It decides every key
itself, without the song, and reports a strike about 165 ms after it happens
(the time is corrected for that, so timing is judged at the strike).

- The model (`amt-step.onnx`, 53.7 MB) is downloaded from piano-listener's
  GitHub Pages site on first use and kept in the browser's Cache Storage;
  onnxruntime's WASM (14.8 MB) comes with this site, loaded only then.
- Silence gate: the model is not run after 3.2 s below 0.005 peak-to-peak
  (online_amt uses 0.05, which lost a piano peaking at −35 dBFS).
- Note ends: piano-listener's release rule ends a note when its harmonics drop
  like a damper's, or the input falls 30 dB below the strike or near the room's
  noise; the end is dated to when the level dropped. (Room noise is above the
  0.005 gate, so the gate alone would leave notes held.)
- Judging: a heard note an octave, octave + fifth or two octaves above a note
  heard up to 100 ms before it is taken as that note's overtone ghost: it can
  complete a chord containing it, but never counts as a mistake nor plays the
  next step. Otherwise every heard note counts (no neighbourhood or octave
  rules, which the built-in listener needs for NMF).
- Recording keeps such notes: on the real Liszt recording 119 of 128 were
  real keys, and the model's onset probability does not tell the 9 ghosts
  apart; dropping them all lowered its onset F1 from 0.90 to 0.76.
- Calibration does not apply (no templates): **Calibrate** is hidden.
- Recorded notes get velocity 80 (the model reports no loudness).

### Built-in listener

The NMF note finder of [piano-listener](https://github.com/claudeberg/piano-listener)
(`vendor/piano-listener/src/nmf`, a git submodule; how it works and how well
it transcribes are documented there). This app gives it the keys worth
listening for and judges what it reports (`src/audio/waitDriver.ts`):

- **Score-informed**: only notes the song makes plausible (recent, current,
  next steps and their ±2-semitone neighbours) are candidates. A note counts
  only if it is the strongest within ±2 semitones at that onset.
- Notes found without a flux onset (the detector's gain-peak fallback) can
  credit the expected note but never count as a mistake.
- **Adaptation**: confirmed notes adapt the note finder's templates to your
  piano (**Calibrate**, and while listening); kept on the device.
- **Recording the piano** uses its `LiveTranscriber` in a Web Worker.

### Measured (tests)

Test audio is rendered from real single-note recordings of one piano (the
same one the default templates come from), so these numbers are optimistic
for other pianos. Listen to examples via `npm run fixtures` + the tests.

Neural listener (`tests/neural.real.test.ts`, same material):

| | result |
|---|---|
| Wait mode, 7 songs, both hands, ±25 ms timing | 6 complete with 0 false mistakes; Ode to Joy stalls at step 8 (C3 struck with C4 not heard once; the simulation does not replay) |
| Für Elise right hand at 140 BPM | complete, 0 false mistakes |
| Response after a strike (median) | 164 ms |
| Recording the piano, onset F1 (songs) | 0.91–0.98 (precision 0.84–0.96) |
| Recording the piano, Lang Lang Liszt excerpt (other piano, pedal) | **0.90** |
| Silent room (room noise at −75 / −65 / −55 dBFS) | no notes |
| App's piano from another device's small speaker across a room: right hand at −20 / −35 dBFS peak, both hands at −25 | all complete, 0 false mistakes |
| Live CPU cost | 6.1 ms per 32 ms hop on one 2.1 GHz server core (~19 %) |

Built-in listener in wait mode (transcription figures: piano-listener's README):

| | result |
|---|---|
| Wait mode, 7 songs, both hands, ±25 ms timing | all complete, 0 false mistakes |
| Same at 10× room noise; 48 kHz mic chain | complete, 0 false mistakes |
| Mistakes rejected: wrong note, missing / semitone-off chord note, held note not re-struck | all |
| Response after a strike (median) | 163 ms |
| Silent room (room noise at −75 / −65 / −55 dBFS) | no notes |
| App's piano (right hand) from another device's small speaker across a room (−20 / −35 dBFS peak) | completes; 1 / 3 false mistakes |
| Same, both hands | **fails**: bass notes not heard through a small speaker (stuck at step 8 of 42) |
| Single keys G#4–C7 of the app's piano from a small speaker across a room | every strike heard (B5 and up were lost until a click rule tuned on synthetic clicks was removed) |
| Wait mode, app's own synth (offline render), all 7 songs both hands | every step, 0–1 false mistakes; same through a 250 Hz high-pass (small speaker) |
| Wait mode on a different (synthetic) timbre, uncalibrated | several songs stall: calibrate |

### Known limits

- An upper octave struck together with its lower note cannot be told from
  the lower note alone: the app accepts it.
- Recording dense pedalled playing with the built-in listener is poor (piano-listener's README); the neural listener does much better.
- Safari on iPad has no Web MIDI, so digital pianos are heard through the
  microphone too.

## Develop

```sh
# piano-listener is a submodule; its model files (Git LFS) are not needed here
GIT_LFS_SKIP_SMUDGE=1 git clone --recurse-submodules --shallow-submodules https://github.com/claudeberg/piano-trainer
# or in an existing clone:
GIT_LFS_SKIP_SMUDGE=1 git submodule update --init --depth 1
npm install
npm run fixtures   # real-piano test audio (needs ffmpeg for the tests)
npm test           # unit + real-recording tests
npm run dev
npm run build
# Rebuild src/music/library.json from the Mutopia scores (needs Python 3:
# pip install lilypond mido)
python3 scripts/library/build.py
# Rebuild src/music/songbook.json, the melodies (pip install music21==10.5.2)
python3 scripts/library/build_songs.py
```

The melodies (`scripts/library/songs.json`: corpus file, tune number,
category and chosen tempo) are read from the ABC files in music21's corpus,
at the pinned music21 version: repeats written out, ties joined, the first
voice kept, and moved to the key with the fewest black keys (the shift is in
`source.transpose`). Sources: the Essen Folksong Collection's children's
songs (ABC by Seymour Schlien; distributed for non-commercial use: this app
is free), Ryan's Mammoth Collection (1883, public domain), and Colonial and
Civil War American Fife Music (ABC tidied by Jack Campin). Turkey in the
Straw is printed in Ryan's under an older title.

The pieces come from the [Mutopia Project](https://www.mutopiaproject.org)
(`scripts/library/pieces.json`: score paths at a pinned commit, style, Henle
level and its source page where Henle graded the piece, and documented fixes:
a typo in a score, a tempo LilyPond ignored, and old syntax current LilyPond
rejects). A score in several files is built with the files beside it
(included ones are updated from the main file's version). The build stops if a score sets no tempo or if the tempo played is
not one the score sets. Each piece's typesetter, source edition and licence
are in `library.json`: public domain, CC BY 3.0 (some of the Scenes from
Childhood), or CC BY-SA 2.5–4.0 (among others the Album for the Young, typeset
by Philippe Hézaine, Hanon, Mussorgsky and The Washington Post), whose note
data stays under the same licence. Notes are stored as whole MIDI ticks
(`ticksPerBeat`; per note the MIDI number, ticks since the previous note,
length and hand, flattened), which keeps tuplets exact and the file small.

Pushing to `main` runs the tests, builds, and force-pushes `dist/` to the
`gh-pages` branch, which GitHub Pages serves
(*Settings → Pages → Source: Deploy from a branch, `gh-pages`*).

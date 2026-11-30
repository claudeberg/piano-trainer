# Piano Trainer

Wait-mode piano practice for iPad (works in any modern browser). The app shows
the next note, highlights its key, and waits until you play it — either on the
on-screen keyboard or on a real piano, heard through the microphone.

## Use

- Pick a song. The blue key and the big chip are the note to play next.
- **Touch:** tap the on-screen keys.
- **Real piano:** tap **🎤 Listen to piano** and allow the microphone. The meter
  shows the input level; the white tick is the current noise gate. Notes must be
  louder than the gate to count.
- **Any octave:** accept the right note name in any octave. Useful if the
  detector reports your piano an octave off.
- On iPad, *Share → Add to Home Screen* runs it full-screen.

## How listening works

- Pitch: YIN estimator on a 2048-sample window (42.7 ms at 48 kHz), range
  60–2100 Hz (B1–C7). Notes must be within ±40 cents of equal temperament
  (A4 = 440 Hz).
- New notes: detected by a level rise of ×1.3 within 20–60 ms in the newest
  10.7 ms of audio (hammer attack), so repeated notes (C C G G) register.
  Slow amplitude beating does not.
- A pitch must be stable for 40 ms before it counts. Total latency is roughly
  60–100 ms.
- The microphone is ignored while the on-screen keyboard is sounding, so the
  iPad does not hear its own speaker.

## Limitations

- **One note at a time.** Chords and two-hand playing are not detected; songs
  are single-line melodies.
- **Sustain pedal:** with the pedal down, overlapping notes merge into a chord
  and detection becomes unreliable. Play without pedal.
- Badly out-of-tune pianos (> 40 cents off A440) will not register.
- MIDI keyboards are not supported: Safari on iPad has no Web MIDI.

## Develop

```sh
npm install
npm run dev      # local server
npm test         # unit + synthetic-audio pipeline tests
npm run build    # outputs dist/
```

Pushing to `main` runs the tests, builds, and force-pushes `dist/` to the
`gh-pages` branch, which GitHub Pages serves
(*Settings → Pages → Source: Deploy from a branch, `gh-pages`*).

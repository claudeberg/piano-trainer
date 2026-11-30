# Piano Trainer

Wait-mode piano practice for iPad (works in any modern browser). Notes fall
towards the keyboard, one bar per note above its key (right hand blue, left
hand orange). The song waits until the notes resting on the keyboard are
played, on the screen keyboard or on a real piano heard through the
microphone. Recordings of your playing can be turned into MIDI files.

## Use

- **Song** and **Left / Right / Both** choose what to practise.
- **🎤 Listen** listens to a real piano (allow the microphone).
- **Calibrate** plays through the song once while trusting every strike, to
  learn how *your* piano and microphone sound. Do this once per piano; it is
  stored on the device. **Reset calibration** returns to the defaults.
  Listening also keeps adapting while you play.
- **● Record / ■ Stop** records, then transcribes to notes in the background:
  **▶ Play** plays them back, **⬇ MIDI file** saves a standard `.mid`.
- **Any octave** accepts the right note name in any octave.
- `?debug` in the URL logs every detection to the browser console.
- On iPad, *Share → Add to Home Screen* runs it full-screen.

## How listening works

All signal processing is implemented in this repository (no third-party
audio or ML code), following published methods:

- **Front end** (`src/audio/spectrum.ts`): 22050 Hz, 93 ms Hann FFT every
  23 ms, mapped to a log-frequency axis (3 bins per semitone, A0–8 kHz).
- **When** a key is struck: half-wave-rectified spectral flux on a 46 ms
  window, robust median + 5 MAD threshold (Dixon 2006; Böck et al. 2012).
- **Which** keys: NMF (β = 0.5 divergence, multiplicative updates) of the
  *spectral increase* over 70 ms on one template per key plus a noise
  template. Ringing notes add nothing to the increase; struck and re-struck
  notes do (attack/decay model, Cheng, Mauch, Benetos & Dixon 2016).
- **Score-informed**: only notes the song makes plausible (recent, current,
  next steps and their ±2-semitone neighbours) are modelled (Benetos,
  Klapuri & Dixon 2012; Cheng, Hu & Saul 2008). A note counts only if it is
  the strongest within ±2 semitones at that onset.
- **Adaptation**: templates start from real Yamaha C5 recordings (Salamander
  Grand Piano) and move towards your piano from confirmed notes
  (score-informed dictionary learning, Ewert, Wang, Müller & Sandler 2016).
- **Record → MIDI**: the same detector on all 88 keys, plus overtone-ghost
  removal; note ends from frame-wise NMF. MIDI writer/reader per SMF 1.0.

### Measured (tests)

Test audio is rendered from real single-note recordings of one piano (the
same one the default templates come from), so these numbers are optimistic
for other pianos. Listen to examples via `npm run fixtures` + the tests.

| | result |
|---|---|
| Wait mode, 7 songs, both hands, ±25 ms timing | all complete, 0 false mistakes |
| Same at 10× room noise; 48 kHz mic chain | complete, 0 false mistakes |
| Mistakes rejected: wrong note, missing / semitone-off chord note, held note not re-struck | all |
| Response after a strike (median) | 163 ms |
| Record → MIDI, onset F1 (songs) | 0.86–0.92 |
| Record → MIDI, Lang Lang Liszt excerpt (other piano, pedal) | 0.27 |
| Wait mode on a different (synthetic) timbre, uncalibrated | several songs stall: calibrate |
| Live CPU cost | 2.4 ms per 23 ms frame here (~10 %) |

### Known limits

- An upper octave struck together with its lower note cannot be told from
  the lower note alone: the app accepts it.
- Dense pedalled playing transcribes poorly (see Liszt above).
- Safari on iPad has no Web MIDI, so digital pianos are heard through the
  microphone too.

## Develop

```sh
npm install
npm run fixtures   # real-piano test audio (needs ffmpeg for the tests)
npm test           # unit + real-recording tests
npm run dev
npm run build
npx tsx scripts/build-templates.ts   # rebuild default templates
```

Pushing to `main` runs the tests, builds, and force-pushes `dist/` to the
`gh-pages` branch, which GitHub Pages serves
(*Settings → Pages → Source: Deploy from a branch, `gh-pages`*).

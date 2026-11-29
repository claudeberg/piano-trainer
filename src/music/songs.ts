import { nameToMidi } from './notes';

export interface Song {
  id: string;
  title: string;
  /** Single melodic line, one MIDI note per step. */
  notes: number[];
}

// Melodies are public domain. Right hand only, one note at a time:
// microphone detection is monophonic, so chords are deliberately excluded.
const RAW: { id: string; title: string; notes: string }[] = [
  {
    id: 'c-scale',
    title: 'C major scale',
    notes: 'C4 D4 E4 F4 G4 A4 B4 C5 B4 A4 G4 F4 E4 D4 C4',
  },
  {
    id: 'mary',
    title: 'Mary Had a Little Lamb',
    notes: 'E4 D4 C4 D4 E4 E4 E4 D4 D4 D4 E4 G4 G4 ' +
      'E4 D4 C4 D4 E4 E4 E4 E4 D4 D4 E4 D4 C4',
  },
  {
    id: 'twinkle',
    title: 'Twinkle Twinkle Little Star',
    notes: 'C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4 ' +
      'G4 G4 F4 F4 E4 E4 D4 G4 G4 F4 F4 E4 E4 D4 ' +
      'C4 C4 G4 G4 A4 A4 G4 F4 F4 E4 E4 D4 D4 C4',
  },
  {
    id: 'frere-jacques',
    title: 'Frère Jacques',
    notes: 'C4 D4 E4 C4 C4 D4 E4 C4 E4 F4 G4 E4 F4 G4 ' +
      'G4 A4 G4 F4 E4 C4 G4 A4 G4 F4 E4 C4 C4 G3 C4 C4 G3 C4',
  },
  {
    id: 'ode-to-joy',
    title: 'Ode to Joy',
    notes: 'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4 ' +
      'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4 ' +
      'D4 D4 E4 C4 D4 E4 F4 E4 C4 D4 E4 F4 E4 D4 C4 D4 G3 ' +
      'E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 D4 C4 C4',
  },
  {
    id: 'jingle-bells',
    title: 'Jingle Bells (chorus)',
    notes: 'E4 E4 E4 E4 E4 E4 E4 G4 C4 D4 E4 ' +
      'F4 F4 F4 F4 F4 E4 E4 E4 E4 E4 D4 D4 E4 D4 G4 ' +
      'E4 E4 E4 E4 E4 E4 E4 G4 C4 D4 E4 ' +
      'F4 F4 F4 F4 F4 E4 E4 E4 E4 G4 G4 F4 D4 C4',
  },
  {
    id: 'fur-elise',
    title: 'Für Elise (opening, right hand)',
    notes: 'E5 D#5 E5 D#5 E5 B4 D5 C5 A4 C4 E4 A4 B4 E4 G#4 B4 C5 ' +
      'E4 E5 D#5 E5 D#5 E5 B4 D5 C5 A4 C4 E4 A4 B4 E4 C5 B4 A4',
  },
];

export const SONGS: Song[] = RAW.map((s) => ({
  id: s.id,
  title: s.title,
  notes: s.notes.split(/\s+/).filter(Boolean).map(nameToMidi),
}));

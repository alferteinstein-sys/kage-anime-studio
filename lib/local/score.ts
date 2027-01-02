import type { PaletteKey } from "../types";
import { makeRng } from "./random";

const SAMPLE_RATE = 44100;
const TAU = Math.PI * 2;

interface MoodConfig {
  /** Beats per minute of the epic score. */
  bpm: number;
  /** How bright the lead and shimmer sound, 0..1. */
  bright: number;
  ambient: "wind" | "rain" | "snow" | "embers" | null;
  ambientLevel: number;
  /** Four chords, each 2 bars long, written as MIDI notes. */
  chords: number[][];
}

/**
 * One epic score per mood. Every mood now plays a heroic arrangement: driving
 * war drums, low brass, string pad, pulsing bass and a anthemic lead melody.
 * The mood only changes the key, the chords and the tempo.
 */
const MOODS: Record<PaletteKey, MoodConfig> = {
  moonBlue: {
    bpm: 116,
    bright: 0.6,
    ambient: "wind",
    ambientLevel: 0.5,
    chords: [
      [57, 60, 64, 67],
      [53, 57, 60, 64],
      [48, 52, 55, 60],
      [55, 59, 62, 66],
    ],
  },
  rainTeal: {
    bpm: 126,
    bright: 0.7,
    ambient: "rain",
    ambientLevel: 0.7,
    chords: [
      [50, 53, 57, 60],
      [46, 50, 53, 57],
      [41, 45, 48, 53],
      [48, 52, 55, 60],
    ],
  },
  ember: {
    bpm: 148,
    bright: 0.85,
    ambient: "embers",
    ambientLevel: 0.45,
    chords: [
      [40, 47, 52, 55],
      [48, 52, 55, 60],
      [50, 54, 57, 62],
      [47, 50, 54, 59],
    ],
  },
  sakura: {
    bpm: 116,
    bright: 0.75,
    ambient: "wind",
    ambientLevel: 0.35,
    chords: [
      [53, 57, 60, 64],
      [48, 52, 55, 60],
      [57, 60, 64, 67],
      [55, 59, 62, 66],
    ],
  },
  frost: {
    bpm: 106,
    bright: 0.65,
    ambient: "snow",
    ambientLevel: 0.35,
    chords: [
      [45, 52, 57, 60],
      [52, 55, 59, 64],
      [41, 48, 53, 57],
      [48, 52, 55, 60],
    ],
  },
  skyAzure: {
    bpm: 134,
    bright: 0.8,
    ambient: "wind",
    ambientLevel: 0.5,
    chords: [
      [50, 54, 57, 62],
      [47, 50, 54, 59],
      [43, 47, 50, 55],
      [45, 49, 52, 57],
    ],
  },
  goldDawn: {
    bpm: 120,
    bright: 0.8,
    ambient: "wind",
    ambientLevel: 0.3,
    chords: [
      [48, 52, 55, 60],
      [55, 59, 62, 67],
      [45, 48, 52, 57],
      [53, 57, 60, 65],
    ],
  },
  stormViolet: {
    bpm: 144,
    bright: 0.9,
    ambient: "rain",
    ambientLevel: 0.7,
    chords: [
      [52, 55, 59, 62],
      [48, 52, 55, 60],
      [43, 47, 50, 55],
      [50, 54, 57, 62],
    ],
  },
};

const midiToHz = (note: number) => 440 * Math.pow(2, (note - 69) / 12);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

type Voice = "strings" | "brass" | "lead" | "bass" | "pluck" | "choir" | "spiccato" | "bell";

/** Harmonic weights of each instrument voice, from the base tone upwards. */
const HARMONICS: Record<Voice, number[]> = {
  strings: [1, 0.52, 0.34, 0.22],
  brass: [1, 0.72, 0.5, 0.34, 0.2, 0.12],
  lead: [1, 0.6, 0.36, 0.2, 0.1],
  bass: [1, 0.48, 0.22, 0.1],
  pluck: [1, 0.34, 0.16, 0.08],
  choir: [1, 0.42, 0.62, 0.28, 0.24, 0.12, 0.08],
  spiccato: [1, 0.52, 0.3, 0.14],
  bell: [1, 0.1, 0.55, 0.08, 0.32, 0.06, 0.18],
};

/** Adds one note played by a synth voice, from startSample to endSample. */
function addVoice(
  mix: Float32Array,
  startSample: number,
  endSample: number,
  frequency: number,
  gain: number,
  voice: Voice,
  bright = 0.7,
): void {
  const from = Math.max(0, startSample);
  const to = Math.min(mix.length, endSample);
  const total = endSample - startSample;
  if (to <= from || total <= 0) return;
  const harmonics = HARMONICS[voice];
  const span = total / SAMPLE_RATE;
  const brightCut = 0.55 + 0.45 * bright;

  for (let i = from; i < to; i += 1) {
    const t = (i - startSample) / SAMPLE_RATE;
    const left = (total - (i - startSample)) / SAMPLE_RATE;
    let envelope: number;
    let vibrato = 1;
    if (voice === "strings") {
      const attack = Math.min(0.28, span * 0.2);
      const release = Math.min(0.5, span * 0.3);
      envelope = Math.min(1, t / Math.max(0.01, attack)) * Math.min(1, left / Math.max(0.01, release));
      // Slow swell and shimmer keep the pad moving instead of humming.
      envelope *= 0.72 + 0.28 * Math.sin(TAU * 0.37 * t);
      vibrato = 1 + 0.0025 * Math.sin(TAU * 5.2 * t);
    } else if (voice === "brass") {
      const attack = Math.min(0.09, span * 0.25);
      envelope = Math.min(1, t / Math.max(0.01, attack)) * Math.exp(-t * 1.1) * Math.min(1, left / 0.12);
      vibrato = 1 + 0.003 * Math.sin(TAU * 5.4 * t);
    } else if (voice === "lead") {
      envelope = (1 - Math.exp(-t * 90)) * Math.exp(-t * 2.2) * Math.min(1, left / 0.08);
      // The lead leans into long notes with a growing vibrato.
      vibrato = 1 + 0.006 * Math.min(1, t * 3) * Math.sin(TAU * 5.8 * t);
    } else if (voice === "choir") {
      const attack = Math.min(0.85, span * 0.4);
      const release = Math.min(0.7, span * 0.3);
      envelope = Math.min(1, t / Math.max(0.01, attack)) * Math.min(1, left / Math.max(0.01, release));
      // A slow breathing swell makes the choir feel huge and dramatic.
      envelope *= 0.8 + 0.2 * Math.sin(TAU * 0.6 * t + 1.3);
      vibrato = 1 + 0.005 * Math.min(1, t * 2) * Math.sin(TAU * 5.1 * t);
    } else if (voice === "bass") {
      envelope = (1 - Math.exp(-t * 160)) * Math.exp(-t * 3.4) * Math.min(1, left / 0.03);
    } else if (voice === "spiccato") {
      // Short bouncing strings: fast bite, quick release, like bows hitting the string together.
      envelope = (1 - Math.exp(-t * 130)) * Math.exp(-t * 9.5) * Math.min(1, left / 0.02);
    } else if (voice === "bell") {
      // Clear chime with a bright ring.
      envelope = (1 - Math.exp(-t * 300)) * Math.exp(-t * 3.2) * Math.min(1, left / 0.05);
    } else {
      envelope = (1 - Math.exp(-t * 110)) * Math.exp(-t * 4.2) * Math.min(1, left / 0.05);
    }
    if (envelope <= 0.0001) continue;
    const base = TAU * frequency * vibrato * t;
    let wave = 0;
    for (let h = 0; h < harmonics.length; h += 1) {
      const weight = harmonics[h] * Math.pow(brightCut, h);
      wave += weight * Math.sin(base * (h + 1) + h * 0.3);
    }
    // Big ensembles are never perfectly in tune: a slightly detuned second player adds
    // a wide chorus shimmer to strings, brass, lead and choir.
    if (voice === "strings" || voice === "choir" || voice === "brass" || voice === "lead") {
      const detune = voice === "strings" || voice === "choir" ? 1.007 : 1.0045;
      const base2 = base * detune;
      let wave2 = 0;
      for (let h = 0; h < harmonics.length; h += 1) {
        const weight = harmonics[h] * Math.pow(brightCut, h);
        wave2 += weight * Math.sin(base2 * (h + 1) + h * 0.3 + 0.8);
      }
      wave = wave * 0.64 + wave2 * 0.46;
    }
    mix[i] += gain * envelope * wave;
  }
}

/** Deep war drum: falling pitch with a short skin thump. */
function addDrum(mix: Float32Array, at: number, gain: number, pitch: number, decay: number, rng: () => number): void {
  const length = Math.floor(0.7 * SAMPLE_RATE);
  let noise = 0;
  for (let j = 0; j < length; j += 1) {
    const i = at + j;
    if (i < 0) continue;
    if (i >= mix.length) break;
    const t = j / SAMPLE_RATE;
    const phase = TAU * (pitch * t + (pitch * 1.8 / decay) * (1 - Math.exp(-decay * t)));
    const body = Math.sin(phase) * Math.exp(-t * decay);
    const white = rng() * 2 - 1;
    noise += 0.25 * (white - noise);
    const skin = noise * Math.exp(-t * 60) * 0.9;
    mix[i] += gain * (body + skin);
  }
}

/** Bright crash or cymbal wash made from filtered noise. */
function addCrash(mix: Float32Array, at: number, gain: number, decay: number, rng: () => number): void {
  const length = Math.floor(Math.min(2.4, 8 / decay) * SAMPLE_RATE);
  let previous = 0;
  for (let j = 0; j < length; j += 1) {
    const i = at + j;
    if (i < 0) continue;
    if (i >= mix.length) break;
    const t = j / SAMPLE_RATE;
    const white = rng() * 2 - 1;
    // First difference lifts the highs, so it reads as a splash of metal.
    const high = white - previous;
    previous = white;
    mix[i] += gain * high * Math.exp(-t * decay) * Math.min(1, t * 400);
  }
}

/** Short snare-like crack. */
function addSnare(mix: Float32Array, at: number, gain: number, rng: () => number): void {
  const length = Math.floor(0.22 * SAMPLE_RATE);
  let previous = 0;
  for (let j = 0; j < length; j += 1) {
    const i = at + j;
    if (i < 0) continue;
    if (i >= mix.length) break;
    const t = j / SAMPLE_RATE;
    const white = rng() * 2 - 1;
    const high = white - previous * 0.6;
    previous = white;
    const tone = Math.sin(TAU * (190 - 60 * t) * t) * 0.4;
    mix[i] += gain * (high * Math.exp(-t * 24) + tone * Math.exp(-t * 34));
  }
}

/** Rising noise swell that builds tension into the next phrase. */
function addRiser(mix: Float32Array, at: number, lengthSamples: number, gain: number, rng: () => number): void {
  let low = 0;
  let prev = 0;
  for (let j = 0; j < lengthSamples; j += 1) {
    const i = at + j;
    if (i < 0) continue;
    if (i >= mix.length) break;
    const k = j / lengthSamples;
    const white = rng() * 2 - 1;
    const bright = white - prev * (1 - 0.85 * k);
    prev = white;
    low += (0.04 + 0.3 * k) * (bright - low);
    mix[i] += gain * (k * k) * low;
  }
}

export function buildScore(durationSeconds: number, mood: PaletteKey): Buffer {
  const cfg = MOODS[mood] ?? MOODS.moonBlue;
  const seconds = Math.max(1, durationSeconds);
  const totalSamples = Math.ceil(seconds * SAMPLE_RATE);
  const mix = new Float32Array(totalSamples);
  const rng = makeRng(4401 + mood.length * 97);
  const beat = 60 / cfg.bpm;
  const eighth = beat / 2;
  const sixteenth = beat / 4;
  const bar = beat * 4;
  const chordLength = bar * 2;
  const chords = cfg.chords;
  const chordAt = (t: number) => chords[Math.floor(t / chordLength) % chords.length];
  const at = (t: number) => Math.floor(t * SAMPLE_RATE);

  /* ---- low brass swells and string pad on every chord ---- */
  const chordCount = Math.ceil((seconds + chordLength) / chordLength);
  for (let c = 0; c < chordCount; c += 1) {
    const chord = chords[c % chords.length];
    const start = c * chordLength;
    const end = Math.min(seconds, start + chordLength + 0.4);
    // Strings spread over the chord, with the top chord note doubled an octave up.
    for (const note of chord) {
      addVoice(mix, at(start - 0.12), at(start + chordLength + 0.35), midiToHz(note), 0.05, "strings", cfg.bright);
    }
    addVoice(mix, at(start - 0.12), at(start + chordLength + 0.35), midiToHz(chord[0] + 24), 0.032, "strings", cfg.bright);
    addVoice(mix, at(start - 0.12), at(start + chordLength + 0.35), midiToHz(chord[1] + 12), 0.036, "strings", cfg.bright);
    // A big low brass "braam" opens each chord.
    const braamEnd = Math.min(seconds, start + 2.6);
    for (const offset of [0, 7, 12]) {
      addVoice(mix, at(start), at(braamEnd), midiToHz(chord[0] + offset - 12), 0.21, "brass", cfg.bright);
    }
    // A huge choir holds the top of the chord, like an epic battle hymn.
    addVoice(mix, at(start - 0.2), at(start + chordLength + 0.5), midiToHz(chord[2] + 12), 0.07, "choir", cfg.bright);
    addVoice(mix, at(start - 0.2), at(start + chordLength + 0.5), midiToHz(chord[3] + 12), 0.06, "choir", cfg.bright);
    // Lower strings double the root an octave down for weight.
    addVoice(mix, at(start - 0.12), at(start + chordLength + 0.35), midiToHz(chord[0] - 12), 0.065, "strings", cfg.bright);
    // An open fifth higher in the strings widens the chord and makes it soar.
    addVoice(mix, at(start - 0.12), at(start + chordLength + 0.35), midiToHz(chord[2] + 19), 0.03, "strings", cfg.bright);
    // Choir sings all four notes of the chord for a full battle hymn.
    for (const cn of chord) {
      addVoice(mix, at(start - 0.22), at(start + chordLength + 0.55), midiToHz(cn + 12), 0.042, "choir", cfg.bright);
    }
    // Deep timpani boom and a ringing bell mark every chord change.
    addDrum(mix, at(start), 0.7, 35, 5.2, rng);
    addCrash(mix, at(start), 0.16, 1.8, rng);
    addVoice(mix, at(start), at(start + 1.8), midiToHz(chord[0] + 24), 0.06, "bell", cfg.bright);
    addVoice(mix, at(start), at(start + 1.6), midiToHz(chord[2] + 24), 0.04, "bell", cfg.bright);
    // Timpani roll rolls into the next chord to lift the whole phrase.
    if (start + chordLength < seconds + 0.5) {
      for (let r = 0; r < 10; r += 1) {
        const k = r / 9;
        const lift = chordLength - 0.9 + k * 0.9;
        addDrum(mix, at(start + lift), 0.12 + 0.26 * k, 48 + 12 * k, 9, rng);
      }
    }
  }

  /* ---- fast bouncing string ostinato in sixteenths under everything ---- */
  const sixCount = Math.floor(seconds / sixteenth);
  const ostPattern = [0, 1, 2, 3, 2, 1, 2, 3];
  for (let k = 0; k < sixCount; k += 1) {
    const t = k * sixteenth;
    const chord = chordAt(t);
    const note = chord[ostPattern[k % ostPattern.length]] + 12;
    const acc = k % 4 === 0;
    addVoice(mix, at(t), at(t + sixteenth * (acc ? 1.9 : 1.1)), midiToHz(note), acc ? 0.058 : 0.038, "spiccato", cfg.bright);
    if (k % 8 === 0) {
      addVoice(mix, at(t), at(t + sixteenth * 2), midiToHz(chord[0]), 0.05, "spiccato", cfg.bright);
    }
  }

  /* ---- driving bass in eighths, root and octave ---- */
  const eighthCount = Math.floor(seconds / eighth);
  for (let k = 0; k < eighthCount; k += 1) {
    const t = k * eighth;
    const chord = chordAt(t);
    const note = k % 4 === 3 ? chord[0] : chord[0] - 12;
    const gain = k % 2 === 0 ? 0.2 : 0.13;
    addVoice(mix, at(t), at(t + eighth * 1.05), midiToHz(note), gain, "bass", cfg.bright);
  }

  /* ---- war drums: big hits, no quiet lullaby pulse ---- */
  const bars = Math.ceil(seconds / bar);
  for (let b = 0; b < bars; b += 1) {
    const t0 = b * bar;
    // Fills get busier toward the end of each 4 bar phrase.
    const phraseBar = b % 4;
    const chord = chordAt(t0);
    const big = 0.62;
    addDrum(mix, at(t0), big, 44, 7.5, rng);
    addDrum(mix, at(t0 + beat * 2), big * 0.85, 46, 8, rng);
    // Short, dark brass stabs drive every bar forward.
    for (const off of [beat * 1.5, beat * 2.5, beat * 3.5]) {
      addVoice(mix, at(t0 + off), at(t0 + off + beat * 0.34), midiToHz(chord[0] - 12), 0.13, "brass", cfg.bright);
      addVoice(mix, at(t0 + off), at(t0 + off + beat * 0.34), midiToHz(chord[1] - 12), 0.08, "brass", cfg.bright);
    }
    if (phraseBar === 3) {
      // Rolling fill into the next phrase.
      for (let s = 0; s < 8; s += 1) {
        const stepT = t0 + beat * 2 + s * sixteenth;
        addDrum(mix, at(stepT), 0.32 + s * 0.045, 52 + s * 3, 11, rng);
      }
      // Rising noise swell under the roll, then a crash on the downbeat.
      addRiser(mix, at(t0 + beat * 2), at(beat * 2), 0.5, rng);
      const nextT = t0 + bar;
      if (nextT < seconds) addCrash(mix, at(nextT), 0.28, 2.2, rng);
    } else {
      addDrum(mix, at(t0 + beat * 1.5), 0.3, 50, 11, rng);
      addDrum(mix, at(t0 + beat * 3), 0.34, 48, 10.5, rng);
    }
    // Snare cracks on two and four, with a soft ghost on the offbeat.
    addSnare(mix, at(t0 + beat), 0.15, rng);
    addSnare(mix, at(t0 + beat * 3), 0.17, rng);
    // Hi-hat eighths keep the tempo ticking.
    for (let h = 0; h < 8; h += 1) {
      addCrash(mix, at(t0 + h * eighth), h % 2 === 0 ? 0.055 : 0.038, 90, rng);
    }
    // Crash on the first bar of each phrase and on every chord change.
    if (phraseBar === 0) addCrash(mix, at(t0), 0.19, 2.6, rng);
  }

  /* ---- anthemic lead melody built from the chord tones ---- */
  // Degrees into the chord tones (0..3), 4 means the root an octave up.
  const motif = [4, 2, 3, 2, 4, 3, 2, 1, 4, 2, 3, 4, 3, 2, 1, 0];
  const stepCount = Math.floor(seconds / eighth);
  for (let k = 0; k < stepCount; k += 1) {
    const t = k * eighth;
    // The lead plays the motif across the two bars of each chord.
    const chordStart = Math.floor(t / chordLength) * chordLength;
    const posInChord = Math.round((t - chordStart) / eighth) % 16;
    const chord = chordAt(t);
    const degree = motif[posInChord];
    const note = degree >= 4 ? chord[0] + 12 : chord[degree];
    const accent = posInChord % 4 === 0;
    const len = accent ? eighth * 1.9 : eighth * 1.1;
    addVoice(mix, at(t), at(t + len), midiToHz(note + 12), accent ? 0.17 : 0.11, "lead", cfg.bright);
    // Brass answers an octave below on the strong notes.
    if (accent) {
      addVoice(mix, at(t), at(t + len * 1.2), midiToHz(note), 0.14, "brass", cfg.bright);
      addVoice(mix, at(t), at(t + len * 1.2), midiToHz(note + 24), 0.06, "lead", cfg.bright);
      addDrum(mix, at(t), 0.42, 40, 6.5, rng);
      addCrash(mix, at(t), 0.085, 5, rng);
      // Heroic harmony a fourth below and a low brass bass note under every strong beat.
      const harm = chord[(degree + 2) % 4];
      addVoice(mix, at(t), at(t + len * 1.15), midiToHz(harm + 12), 0.075, "lead", cfg.bright);
      addVoice(mix, at(t), at(t + len * 1.3), midiToHz(chord[0] + 12), 0.07, "brass", cfg.bright);
    } else if (posInChord % 8 === 6) {
      // Long soaring octave note at the top of each two bar phrase.
      addVoice(mix, at(t), at(t + eighth * 2.2), midiToHz(chord[3] + 24), 0.085, "lead", cfg.bright);
      addVoice(mix, at(t), at(t + eighth * 2.2), midiToHz(chord[1] + 24), 0.05, "strings", cfg.bright);
    }
    // Sixteenth shimmer arpeggio rises over the chord.
    if (k % 2 === 1) {
      const arpNote = chord[Math.floor(k / 2) % 4] + 24;
      addVoice(mix, at(t + sixteenth), at(t + sixteenth + 0.22), midiToHz(arpNote), 0.045, "pluck", cfg.bright);
    }
  }

  /* ---- big final hit on the last blow ---- */
  const endHit = Math.max(0, seconds - Math.min(1.35, seconds * 0.22));
  addDrum(mix, at(endHit), 1.0, 36, 4.8, rng);
  addCrash(mix, at(endHit), 0.32, 1.4, rng);
  addRiser(mix, at(Math.max(0, endHit - 0.9)), at(0.9), 0.38, rng);
  const lastChord = chordAt(endHit);
  for (const offset of [0, 7, 12]) {
    addVoice(mix, at(endHit), at(seconds + 0.1), midiToHz(lastChord[0] + offset - 12), 0.24, "brass", cfg.bright);
  }
  addVoice(mix, at(endHit), at(seconds + 0.1), midiToHz(lastChord[2] + 12), 0.11, "choir", cfg.bright);
  addVoice(mix, at(endHit), at(seconds + 0.1), midiToHz(lastChord[3] + 12), 0.1, "choir", cfg.bright);

  /* ---- light weather in the background ---- */
  if (cfg.ambient) {
    if (cfg.ambient === "rain") {
      let previous = 0;
      let high = 0;
      for (let i = 0; i < totalSamples; i += 1) {
        const white = rng() * 2 - 1;
        high = 0.88 * (high + white - previous);
        previous = white;
        mix[i] += high * 0.03 * cfg.ambientLevel * (0.78 + 0.22 * Math.sin(i * 0.00011));
      }
    } else if (cfg.ambient === "wind") {
      let low = 0;
      for (let i = 0; i < totalSamples; i += 1) {
        const white = rng() * 2 - 1;
        low += 0.014 * (white - low);
        mix[i] += low * 0.3 * cfg.ambientLevel * (0.68 + 0.32 * Math.sin(i * 0.00007 + 1));
      }
    } else if (cfg.ambient === "snow") {
      let low = 0;
      for (let i = 0; i < totalSamples; i += 1) {
        const white = rng() * 2 - 1;
        low += 0.03 * (white - low);
        mix[i] += low * 0.16 * cfg.ambientLevel;
      }
    } else {
      let low = 0;
      for (let i = 0; i < totalSamples; i += 1) {
        const white = rng() * 2 - 1;
        low += 0.06 * (white - low);
        mix[i] += low * 0.16 * cfg.ambientLevel + (rng() > 0.9986 ? white * 0.22 * cfg.ambientLevel : 0);
      }
    }
  }

  const fadeIn = Math.min(0.5, seconds * 0.08);
  const fadeOut = Math.min(2.2, seconds * 0.2);
  const wav = Buffer.alloc(44 + totalSamples * 2);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + totalSamples * 2, 4);
  wav.write("WAVE", 8, "ascii");
  wav.write("fmt ", 12, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(totalSamples * 2, 40);

  // Soft limiter with a little drive so the score hits hard and still stays clean.
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE;
    let gain = 1;
    if (t < fadeIn) gain *= t / fadeIn;
    const remaining = seconds - t;
    if (remaining < fadeOut) gain *= Math.max(0, remaining / fadeOut);
    const sample = Math.tanh(mix[i] * 1.85) * 0.94 * gain;
    wav.writeInt16LE(clamp(Math.round(sample * 32767), -32768, 32767), 44 + i * 2);
  }
  return wav;
}

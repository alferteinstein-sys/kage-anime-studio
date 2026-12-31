import type { PaletteKey } from "../types";
import { makeRng } from "./random";

const SAMPLE_RATE = 44100;

interface MoodConfig {
  bpm: number;
  energy: number;
  pad: number;
  pluck: number;
  ambient: "wind" | "rain" | "snow" | "embers" | null;
  ambientLevel: number;
  chords: number[][];
  melody: Array<number | null>;
}

const MOODS: Record<PaletteKey, MoodConfig> = {
  moonBlue: {
    bpm: 64,
    energy: 0.34,
    pad: 0.95,
    pluck: 0.95,
    ambient: "wind",
    ambientLevel: 0.62,
    chords: [
      [57, 60, 64, 67],
      [53, 57, 60, 64],
      [48, 52, 55, 60],
      [55, 59, 62, 66],
    ],
    melody: [69, null, 72, 76, 74, 72, 69, 67, 69, null, 72, 74, 76, 72, 69, 64],
  },
  rainTeal: {
    bpm: 76,
    energy: 0.54,
    pad: 0.85,
    pluck: 1,
    ambient: "rain",
    ambientLevel: 0.95,
    chords: [
      [50, 53, 57, 60],
      [46, 50, 53, 57],
      [41, 45, 48, 53],
      [48, 52, 55, 60],
    ],
    melody: [65, 69, 72, 74, 72, 69, 67, 65, 64, 67, 69, 72, 74, 72, 69, 65],
  },
  ember: {
    bpm: 92,
    energy: 0.86,
    pad: 0.8,
    pluck: 1.05,
    ambient: "embers",
    ambientLevel: 0.55,
    chords: [
      [40, 47, 52, 55],
      [48, 52, 55, 60],
      [50, 54, 57, 62],
      [47, 50, 54, 59],
    ],
    melody: [64, 67, 71, 74, 72, 71, 69, 67, 64, 67, 69, 71, 74, 76, 74, 71],
  },
  sakura: {
    bpm: 68,
    energy: 0.32,
    pad: 1,
    pluck: 0.9,
    ambient: "wind",
    ambientLevel: 0.35,
    chords: [
      [53, 57, 60, 64],
      [48, 52, 55, 60],
      [57, 60, 64, 67],
      [55, 59, 62, 66],
    ],
    melody: [72, null, 76, 79, 76, 74, 72, 69, 72, null, 74, 76, 79, 76, 74, 72],
  },
  frost: {
    bpm: 58,
    energy: 0.28,
    pad: 1.05,
    pluck: 0.85,
    ambient: "snow",
    ambientLevel: 0.42,
    chords: [
      [45, 52, 57, 60],
      [52, 55, 59, 64],
      [41, 48, 53, 57],
      [48, 52, 55, 60],
    ],
    melody: [76, null, 79, 81, 76, 72, 74, null, 76, 79, 81, 84, 79, 76, 74, 72],
  },
  skyAzure: {
    bpm: 78,
    energy: 0.5,
    pad: 0.9,
    pluck: 0.95,
    ambient: "wind",
    ambientLevel: 0.62,
    chords: [
      [50, 54, 57, 62],
      [47, 50, 54, 59],
      [43, 47, 50, 55],
      [45, 49, 52, 57],
    ],
    melody: [69, 74, 76, 78, 76, 74, 71, 69, 71, 74, 76, 81, 78, 76, 74, 69],
  },
  goldDawn: {
    bpm: 72,
    energy: 0.48,
    pad: 0.95,
    pluck: 0.95,
    ambient: "wind",
    ambientLevel: 0.38,
    chords: [
      [48, 52, 55, 60],
      [55, 59, 62, 67],
      [45, 48, 52, 57],
      [53, 57, 60, 65],
    ],
    melody: [72, 76, 79, 76, 74, 72, 67, 69, 72, 74, 76, 79, 76, 72, 74, 72],
  },
  stormViolet: {
    bpm: 86,
    energy: 0.72,
    pad: 0.9,
    pluck: 1,
    ambient: "rain",
    ambientLevel: 1,
    chords: [
      [52, 55, 59, 62],
      [48, 52, 55, 60],
      [43, 47, 50, 55],
      [50, 54, 57, 62],
    ],
    melody: [71, null, 74, 76, 74, 71, 67, 64, 67, 71, 74, 76, 79, 76, 74, 71],
  },
};

const midiToHz = (note: number) => 440 * Math.pow(2, (note - 69) / 12);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function addTone(
  mix: Float32Array,
  startSample: number,
  endSample: number,
  frequency: number,
  gain: number,
  mode: "pad" | "pluck" | "bass",
) {
  const from = Math.max(0, startSample);
  const to = Math.min(mix.length, endSample);
  const total = endSample - startSample;
  if (to <= from || total <= 0) return;
  const twoPiF = Math.PI * 2 * frequency;

  for (let i = from; i < to; i += 1) {
    const t = (i - startSample) / SAMPLE_RATE;
    let envelope: number;
    let wave: number;

    if (mode === "pad") {
      const attack = Math.max(0.3, Math.min(1.1, total / SAMPLE_RATE / 4));
      const release = Math.max(0.5, Math.min(1.5, total / SAMPLE_RATE / 3));
      envelope = Math.min(1, t / attack) * Math.min(1, (total - (i - startSample)) / SAMPLE_RATE / release);
      wave = Math.sin(twoPiF * t) + 0.22 * Math.sin(twoPiF * 2 * t + 0.4);
    } else if (mode === "bass") {
      envelope = (1 - Math.exp(-t * 90)) * Math.exp(-t * 2.4);
      wave = Math.sin(twoPiF * t) + 0.3 * Math.sin(twoPiF * 2 * t);
    } else {
      envelope = (1 - Math.exp(-t * 70)) * Math.exp(-t * 2.6);
      wave =
        Math.sin(twoPiF * t) +
        0.32 * Math.sin(twoPiF * 2 * t) * Math.exp(-t * 3) +
        0.12 * Math.sin(twoPiF * 3 * t) * Math.exp(-t * 5);
    }
    mix[i] += gain * envelope * wave;
  }
}

export function buildScore(durationSeconds: number, mood: PaletteKey): Buffer {
  const cfg = MOODS[mood] ?? MOODS.moonBlue;
  const seconds = Math.max(1, durationSeconds);
  const totalSamples = Math.ceil(seconds * SAMPLE_RATE);
  const mix = new Float32Array(totalSamples);
  const rng = makeRng(4401 + mood.length * 97);
  const beat = 60 / cfg.bpm;
  const step = beat / 2;
  const chordLength = beat * 8;
  const chords = cfg.chords;

  const chordCount = Math.ceil((seconds + chordLength) / chordLength);
  for (let c = 0; c < chordCount; c += 1) {
    const chord = chords[c % chords.length];
    const startSec = Math.max(0, c * chordLength - 0.7);
    const endSec = Math.min(seconds, c * chordLength + chordLength + 1.3);
    for (const note of chord) {
      addTone(
        mix,
        Math.floor(startSec * SAMPLE_RATE),
        Math.floor(endSec * SAMPLE_RATE),
        midiToHz(note),
        0.052 * cfg.pad,
        "pad",
      );
    }
    addTone(
      mix,
      Math.floor(startSec * SAMPLE_RATE),
      Math.floor(endSec * SAMPLE_RATE),
      midiToHz(chord[0] + 24),
      0.012 * cfg.pad,
      "pad",
    );
  }

  const beatCount = Math.floor(seconds / beat);
  for (let b = 0; b < beatCount; b += 1) {
    if (b % 2 !== 0 && cfg.energy < 0.6) continue;
    const chord = chords[Math.floor((b * beat) / chordLength) % chords.length];
    const start = Math.floor(b * beat * SAMPLE_RATE + 0.02 * SAMPLE_RATE);
    const length = Math.floor(beat * 0.95 * SAMPLE_RATE);
    addTone(
      mix,
      start,
      start + length,
      midiToHz(chord[0] - 12),
      0.085 * (0.55 + cfg.energy),
      "bass",
    );
  }

  const stepCount = Math.floor(seconds / step);
  for (let k = 0; k < stepCount; k += 1) {
    const note = cfg.melody[k % cfg.melody.length];
    if (note === null) continue;
    if (cfg.energy < 0.4 && k % 8 === 5) continue;
    const startSec = k * step * 0.5 + 0.015;
    const start = Math.floor(startSec * SAMPLE_RATE);
    const length = Math.floor(Math.min(2.3, beat * 2.1) * SAMPLE_RATE);
    const accent = k % 4 === 0;
    addTone(mix, start, start + length, midiToHz(note), (accent ? 0.16 : 0.11) * cfg.pluck, "pluck");
    if (accent) {
      addTone(mix, start, start + Math.floor(length * 0.8), midiToHz(note - 12), 0.065 * cfg.pluck, "pluck");
    }
  }

  for (let b = 0; b < beatCount; b += 1) {
    const beatStart = Math.floor(b * beat * SAMPLE_RATE);
    if (cfg.energy > 0.22 && (b % 2 === 0 || cfg.energy > 0.78)) {
      const hitLength = Math.floor(0.34 * SAMPLE_RATE);
      const gain = 0.16 + cfg.energy * 0.2;
      for (let j = 0; j < hitLength; j += 1) {
        const i = beatStart + j;
        if (i >= totalSamples) break;
        const t = j / SAMPLE_RATE;
        const phase = Math.PI * 2 * (45 * t + (55 / 18) * (1 - Math.exp(-18 * t)));
        mix[i] += gain * Math.sin(phase) * Math.exp(-t * 9.5);
      }
    }
    if (cfg.energy > 0.5) {
      for (let half = 0; half < 2; half += 1) {
        const hatStart = Math.floor((b * beat + half * step + step * 0.5) * SAMPLE_RATE);
        const hatLength = Math.floor(0.045 * SAMPLE_RATE);
        for (let j = 0; j < hatLength; j += 1) {
          const i = hatStart + j;
          if (i >= totalSamples) break;
          const t = j / SAMPLE_RATE;
          mix[i] += (rng() * 2 - 1) * Math.exp(-t * 95) * 0.032 * cfg.energy;
        }
      }
    }
  }

  if (cfg.ambient) {
    if (cfg.ambient === "rain") {
      let previous = 0;
      let high = 0;
      for (let i = 0; i < totalSamples; i += 1) {
        const white = rng() * 2 - 1;
        high = 0.88 * (high + white - previous);
        previous = white;
        mix[i] += high * 0.04 * cfg.ambientLevel * (0.78 + 0.22 * Math.sin(i * 0.00011));
      }
    } else if (cfg.ambient === "wind") {
      let low = 0;
      for (let i = 0; i < totalSamples; i += 1) {
        const white = rng() * 2 - 1;
        low += 0.014 * (white - low);
        mix[i] += low * 0.48 * cfg.ambientLevel * (0.68 + 0.32 * Math.sin(i * 0.00007 + 1));
      }
    } else if (cfg.ambient === "snow") {
      let low = 0;
      for (let i = 0; i < totalSamples; i += 1) {
        const white = rng() * 2 - 1;
        low += 0.03 * (white - low);
        mix[i] += low * 0.22 * cfg.ambientLevel;
      }
    } else {
      let low = 0;
      for (let i = 0; i < totalSamples; i += 1) {
        const white = rng() * 2 - 1;
        low += 0.06 * (white - low);
        mix[i] += low * 0.24 * cfg.ambientLevel + (rng() > 0.9986 ? white * 0.3 * cfg.ambientLevel : 0);
      }
    }
  }

  const fadeIn = Math.min(1.4, seconds * 0.2);
  const fadeOut = Math.min(3.2, seconds * 0.24);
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

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE;
    let gain = 1;
    if (t < fadeIn) gain *= t / fadeIn;
    const remaining = seconds - t;
    if (remaining < fadeOut) gain *= Math.max(0, remaining / fadeOut);
    const sample = Math.tanh(mix[i] * 1.12) * 0.9 * gain;
    wav.writeInt16LE(clamp(Math.round(sample * 32767), -32768, 32767), 44 + i * 2);
  }
  return wav;
}

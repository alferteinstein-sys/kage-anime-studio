import type { CharacterSpec, DialogueLine, PaletteKey } from "../types";
import { makeRng } from "./random";
import { buildScore } from "./score";
import { decodeWav, resampleLinear, synthesizeSpeech } from "./speech";

const SAMPLE_RATE = 44100;

export interface AudioScene {
  start: number;
  duration: number;
  lines?: DialogueLine[];
  actors?: Array<{ char: number; action: string }>;
  weather?: string;
}

export interface FilmAudioInput {
  totalSeconds: number;
  mood: PaletteKey;
  cast: Array<Pick<CharacterSpec, "role"> & { voice?: CharacterSpec["voice"] }>;
  scenes: AudioScene[];
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function addAt(mix: Float32Array, start: number, samples: Float32Array, gain: number): void {
  const from = Math.round(start * SAMPLE_RATE);
  for (let i = 0; i < samples.length; i += 1) {
    const at = from + i;
    if (at < 0 || at >= mix.length) continue;
    mix[at] += samples[i] * gain;
  }
}

function noiseBurst(duration: number, gain: number, decay: number, rng: () => number, smooth = 0): Float32Array {
  const length = Math.max(1, Math.round(duration * SAMPLE_RATE));
  const out = new Float32Array(length);
  let low = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    const white = rng() * 2 - 1;
    low += (0.04 + smooth * 0.3) * (white - low);
    const env = Math.exp(-t * decay) * Math.min(1, t * 240) * Math.min(1, (duration - t) * 60);
    out[i] = (smooth > 0 ? low : white) * env * gain;
  }
  return out;
}

function sweep(duration: number, gain: number, f0: number, f1: number, decay: number, shape: "sine" | "bell" = "sine"): Float32Array {
  const length = Math.max(1, Math.round(duration * SAMPLE_RATE));
  const out = new Float32Array(length);
  let phase = 0;
  for (let i = 0; i < length; i += 1) {
    const t = i / SAMPLE_RATE;
    const k = clamp(t / duration, 0, 1);
    const freq = f0 * Math.pow(f1 / f0, k);
    phase += (Math.PI * 2 * freq) / SAMPLE_RATE;
    const env = Math.exp(-t * decay) * Math.min(1, t * 180) * Math.min(1, (duration - t) * 40);
    out[i] = (Math.sin(phase) + (shape === "bell" ? 0.3 * Math.sin(phase * 2.01) : 0)) * env * gain;
  }
  return out;
}

function addSceneEffects(sfx: Float32Array, scenes: AudioScene[], rng: () => number): void {
  scenes.forEach((scene, sceneIndex) => {
    const base = scene.start;
    const dur = Math.max(0.5, scene.duration);
    if (sceneIndex > 0) addAt(sfx, base - 0.22, noiseBurst(0.5, 0.22, 5, rng, 0.8), 1);
    for (const actor of scene.actors ?? []) {
      const action = actor.action;
      if (action === "walk") {
        for (let t = 0.25; t < dur - 0.2; t += 0.43) {
          addAt(sfx, base + t, sweep(0.09, 0.18, 120, 55, 34), 1);
        }
      } else if (action === "run" || action === "dash") {
        const step = action === "dash" ? 0.22 : 0.3;
        for (let t = 0.2; t < dur - 0.2; t += step) {
          addAt(sfx, base + t, sweep(0.07, action === "dash" ? 0.18 : 0.14, 150, 60, 40), 1);
        }
        if (action === "dash") addAt(sfx, base + Math.min(0.8, dur * 0.2), noiseBurst(0.45, 0.16, 6, rng, 0.9), 1);
      } else if (action === "jump") {
        addAt(sfx, base + Math.min(1.4, dur * 0.34), noiseBurst(0.4, 0.15, 7, rng, 0.9), 1);
        addAt(sfx, base + Math.min(1.6, dur * 0.42), sweep(0.3, 0.08, 220, 520, 6), 1);
      } else if (action === "strike") {
        const hit = Math.min(dur * 0.42, 1.7);
        addAt(sfx, base + hit - 0.12, noiseBurst(0.32, 0.34, 13, rng, 0.35), 1);
        addAt(sfx, base + hit, sweep(0.28, 0.36, 95, 42, 12), 1);
        addAt(sfx, base + hit, sweep(0.5, 0.1, 1200, 700, 9, "bell"), 1);
      } else if (action === "block") {
        const hit = Math.min(dur * 0.36, 1.2);
        addAt(sfx, base + hit, sweep(0.45, 0.16, 880, 660, 10, "bell"), 1);
        addAt(sfx, base + hit, noiseBurst(0.12, 0.14, 26, rng, 0.2), 1);
      } else if (action === "power") {
        addAt(sfx, base + Math.min(0.8, dur * 0.25), sweep(0.9, 0.12, 180, 760, 2.2), 1);
        addAt(sfx, base + Math.min(1.5, dur * 0.45), sweep(0.9, 0.11, 1320, 990, 4, "bell"), 1);
      } else if (action === "fall") {
        addAt(sfx, base + Math.min(1.2, dur * 0.34), sweep(0.3, 0.3, 110, 45, 14), 1);
        addAt(sfx, base + Math.min(1.25, dur * 0.36), noiseBurst(0.2, 0.14, 22, rng, 0.6), 1);
      } else if (action === "cheer") {
        addAt(sfx, base + Math.min(0.9, dur * 0.3), sweep(0.6, 0.08, 880, 1320, 5, "bell"), 1);
      }
    }
    if (scene.weather === "rain") {
      addAt(sfx, base, noiseBurst(Math.min(dur, 12), 0.12, 0.02, rng, 0.75), 1);
    } else if (scene.weather === "wind") {
      addAt(sfx, base, noiseBurst(Math.min(dur, 12), 0.15, 0.02, rng, 0.95), 1);
    }
  });
}

function encodeWav(samples: Float32Array): Buffer {
  const wav = Buffer.alloc(44 + samples.length * 2);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + samples.length * 2, 4);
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
  wav.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i += 1) {
    wav.writeInt16LE(clamp(Math.round(samples[i] * 32767), -32768, 32767), 44 + i * 2);
  }
  return wav;
}

export async function buildFilmAudio(input: FilmAudioInput): Promise<Buffer> {
  const seconds = Math.max(1, input.totalSeconds);
  const totalSamples = Math.ceil(seconds * SAMPLE_RATE);
  const music = decodeWav(buildScore(seconds, input.mood));
  const musicSamples = resampleLinear(music.samples, music.sampleRate, SAMPLE_RATE);
  const voice = new Float32Array(totalSamples);
  const sfx = new Float32Array(totalSamples);
  const rng = makeRng(8801 + input.scenes.length * 131);
  let spokenLines = 0;

  for (const scene of input.scenes) {
    for (const line of scene.lines ?? []) {
      const speaker = input.cast[line.char] ?? input.cast[0];
      if (!speaker) continue;
      const text = line.text.trim();
      if (!text) continue;
      const target = Math.max(0.5, line.end - line.start);
      const speakerVoice = speaker.voice ?? { variant: "en-us+m3", pitch: 44, speed: 158 };
      let speed = speakerVoice.speed;
      let samples: Float32Array = new Float32Array(0);
      let synthesized = false;
      for (let attempt = 0; attempt < 2 && !synthesized; attempt += 1) {
        try {
          const first = decodeWav(await synthesizeSpeech(text, { ...speakerVoice, speed }));
          const firstDur = first.samples.length / (first.sampleRate || SAMPLE_RATE);
          const fittedSpeed = clamp(Math.round(speed * (firstDur / target)), 100, 280);
          if (Math.abs(fittedSpeed - speed) > 5) {
            speed = fittedSpeed;
            const second = decodeWav(await synthesizeSpeech(text, { ...speakerVoice, speed }));
            const secondDur = second.samples.length / (second.sampleRate || SAMPLE_RATE);
            const firstErr = Math.abs(firstDur - target);
            const secondErr = Math.abs(secondDur - target);
            const chosen = secondErr <= firstErr ? second : first;
            samples = resampleLinear(chosen.samples, chosen.sampleRate || SAMPLE_RATE, SAMPLE_RATE);
          } else {
            samples = resampleLinear(first.samples, first.sampleRate || SAMPLE_RATE, SAMPLE_RATE);
          }
          synthesized = samples.length > 0;
        } catch (error) {
          console.error("[kage] speech synthesis failed for line", line.char, error);
          if (attempt === 1) continue;
        }
      }
      if (!synthesized || !samples || samples.length === 0) continue;
      const maxSamples = Math.max(1, Math.floor(target * SAMPLE_RATE));
      if (samples.length > maxSamples) {
        samples = samples.slice(0, maxSamples);
        const fade = Math.min(Math.floor(0.015 * SAMPLE_RATE), Math.floor(samples.length / 4));
        for (let i = 0; i < fade; i += 1) {
          samples[samples.length - 1 - i] *= i / Math.max(1, fade);
        }
      }
      const fade = Math.min(Math.floor(0.012 * SAMPLE_RATE), Math.floor(samples.length / 4));
      const shaped = new Float32Array(samples);
      for (let i = 0; i < fade; i += 1) {
        shaped[i] *= i / Math.max(1, fade);
        shaped[samples.length - 1 - i] *= i / Math.max(1, fade);
      }
      const level = speaker.role === "rival" ? 1.15 : speaker.role === "mentor" ? 1.2 : 1.15;
      addAt(voice, scene.start + line.start, shaped, level);
      spokenLines += 1;
    }
  }

  addSceneEffects(sfx, input.scenes, rng);

  const out = new Float32Array(totalSamples);
  let duck = 0;
  for (let i = 0; i < totalSamples; i += 1) {
    const v = Math.abs(voice[i]);
    const target = v > 0.015 ? 1 : 0;
    duck += (target - duck) * (target > duck ? 0.008 : 0.00035);
    const musicHere = (i < musicSamples.length ? musicSamples[i] : 0) * (0.5 - 0.3 * duck);
    const sfxGain = 0.5 + 0.5 * (1 - duck);
    out[i] = musicHere + voice[i] * 1.75 + sfx[i] * 1.6 * sfxGain;
  }
  const fadeIn = Math.min(0.35, seconds * 0.1);
  const fadeOut = Math.min(1.3, seconds * 0.2);
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE;
    let gain = 1;
    if (t < fadeIn) gain *= t / fadeIn;
    const remaining = seconds - t;
    if (remaining < fadeOut) gain *= Math.max(0, remaining / fadeOut);
    out[i] = Math.tanh(out[i] * 1.02) * 0.95 * gain;
  }
  let peak = 0;
  for (let i = 0; i < totalSamples; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0.92 && peak > 0) {
    const scale = 0.92 / peak;
    for (let i = 0; i < totalSamples; i += 1) out[i] *= scale;
  }
  if (spokenLines === 0) console.warn("[kage] film audio has music and effects but no spoken lines");
  return encodeWav(out);
}

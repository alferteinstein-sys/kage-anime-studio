import type { CharacterSpec, CharacterVoice, DialogueLine, PaletteKey } from "../types";
import { makeRng } from "./random";
import { buildScore } from "./score";
import { decodeWav, resampleLinear, synthesizeKokoroBatch, synthesizeSpeech, type KokoroLine } from "./speech";

const SAMPLE_RATE = 44100;

export interface AudioScene {
  /** Start of the scene on the final timeline, in seconds. */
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

/** Short noise burst with a simple exponential envelope (footsteps, slashes, whooshes). */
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

/** Sine/thump hit whose pitch falls or rises over time. */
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

/** Adds sound effects that match what the characters do on screen. */
function addSceneEffects(sfx: Float32Array, scenes: AudioScene[], rng: () => number): void {
  scenes.forEach((scene, sceneIndex) => {
    const base = scene.start;
    const dur = Math.max(0.5, scene.duration);
    // A soft whoosh marks each cut.
    if (sceneIndex > 0) addAt(sfx, base - 0.22, noiseBurst(0.5, 0.22, 5, rng, 0.8), 1);
    for (const actor of scene.actors ?? []) {
      const action = actor.action;
      if (action === "walk" || action === "door") {
        for (let t = 0.25; t < dur - 0.2; t += 0.43) {
          addAt(sfx, base + t, sweep(0.09, 0.18, 120, 55, 34), 1);
        }
        if (action === "door") {
          // Soft door creak and click when the character reaches the door.
          addAt(sfx, base + Math.max(0.2, dur - 0.7), sweep(0.35, 0.1, 260, 190, 8, "bell"), 1);
          addAt(sfx, base + Math.max(0.3, dur - 0.35), sweep(0.12, 0.16, 150, 80, 20), 1);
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
    // Scene ambience: light rain or wind follows the weather on screen.
    if (scene.weather === "rain") {
      addAt(sfx, base, noiseBurst(Math.min(dur, 12), 0.12, 0.02, rng, 0.75), 1);
    } else if (scene.weather === "wind") {
      addAt(sfx, base, noiseBurst(Math.min(dur, 12), 0.15, 0.02, rng, 0.95), 1);
    }
  });
}

/** Writes mono 16-bit PCM at 44.1 kHz. */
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

interface PendingLine {
  start: number;
  target: number;
  text: string;
  speakerVoice: CharacterVoice;
  level: number;
}

/** Every spoken line of a film, collected so the voices can be made in one go. */
function collectPendingLines(input: FilmAudioInput): PendingLine[] {
  const pending: PendingLine[] = [];
  for (const scene of input.scenes) {
    for (const line of scene.lines ?? []) {
      const speaker = input.cast[line.char] ?? input.cast[0];
      if (!speaker) continue;
      const text = line.text.trim();
      if (!text) continue;
      const speakerVoice = speaker.voice ?? { variant: "en-us+m3", pitch: 44, speed: 158 };
      const level = speaker.role === "rival" ? 1.15 : speaker.role === "mentor" ? 1.2 : 1.15;
      pending.push({
        start: scene.start + line.start,
        target: Math.max(0.5, line.end - line.start),
        text,
        speakerVoice,
        level,
      });
    }
  }
  return pending;
}

/** The Kokoro lines of a film, in the same order the soundtrack will ask for them. */
function kokoroLinesFor(input: FilmAudioInput): KokoroLine[] {
  return collectPendingLines(input).map((line, index) => ({
    id: `a${index}`,
    text: line.text,
    voice: line.speakerVoice.variant,
    speed: Math.min(1.35, Math.max(0.8, line.speakerVoice.speed / 160)),
  }));
}

/**
 * Speaks the film's lines ahead of time, while the first shot is still drawing.
 * The voice work is the slow part of a film on a small server, and one shot plus
 * the voice worker fits in memory together. The join then reuses these lines.
 */
export async function warmFilmVoices(input: FilmAudioInput): Promise<void> {
  try {
    const lines = kokoroLinesFor(input);
    if (lines.length === 0) return;
    const started = Date.now();
    await synthesizeKokoroBatch(lines);
    console.log(`[kage] voices warmed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  } catch (error) {
    // Warming is only a speed-up: the join speaks anything that is still missing.
    console.error("[kage] voice warm failed", error);
  }
}

type LineEmotion = "shout" | "excited" | "question" | "soft" | "calm";

/** Reads the feeling of a spoken line from its words and punctuation. */
export function lineEmotion(text: string): LineEmotion {
  const t = text.trim();
  if (/!!/.test(t) || /\b[A-Z]{2,}\b/.test(t)) return "shout";
  if (/!/.test(t)) return "excited";
  if (/\?/.test(t)) return "question";
  if (/\b(softly|quietly|whisper\w*|sadly|low)\b/i.test(t)) return "soft";
  return "calm";
}

/** How each feeling changes the performance: pitch, bend across the line, gain and grit. */
const EMOTION_STYLE: Record<LineEmotion, { pitch: number; bend: number; wobble: number; gain: number; grit: number }> = {
  shout: { pitch: 1.12, bend: -0.06, wobble: 0.014, gain: 1.4, grit: 1.9 },
  excited: { pitch: 1.06, bend: -0.02, wobble: 0.007, gain: 1.22, grit: 0.7 },
  question: { pitch: 1.03, bend: 0.08, wobble: 0.004, gain: 1.05, grit: 0 },
  soft: { pitch: 0.94, bend: -0.02, wobble: 0.006, gain: 0.86, grit: 0 },
  calm: { pitch: 1.0, bend: 0, wobble: 0, gain: 1.08, grit: 0 },
};

/**
 * Performs a speech line: raises or lowers the voice with the feeling, bends
 * questions up and angry lines down, and adds a little grit to shouts. The
 * voice is resampled at a changing rate, so the pitch moves across the line.
 */
function performLine(samples: Float32Array, sampleRate: number, speed: number, emotion: LineEmotion): Float32Array {
  const style = EMOTION_STYLE[emotion];
  const ratioBase = (sampleRate / SAMPLE_RATE) * speed;
  const outLength = Math.max(1, Math.ceil(samples.length / Math.max(0.2, ratioBase * style.pitch)));
  const out = new Float32Array(outLength);
  let src = 0;
  for (let i = 0; i < outLength; i += 1) {
    const k = i / outLength;
    const pitchNow = Math.max(0.5, style.pitch + style.bend * k + style.wobble * Math.sin(i * 0.0045));
    const at = Math.min(samples.length - 1, Math.max(0, src));
    const i0 = Math.floor(at);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const frac = at - i0;
    let value = samples[i0] * (1 - frac) + samples[i1] * frac;
    if (style.grit > 0) value = Math.tanh(value * style.grit) / Math.tanh(style.grit) * 0.92;
    out[i] = value;
    src += ratioBase * pitchNow;
    if (src > samples.length) src = samples.length;
  }
  return out;
}

/**
 * Builds the full film soundtrack on this machine: original music, per-character
 * spoken dialogue (fitted to each line's timed window), ducked music under
 * speech, and action sound effects. Returns a 44.1 kHz mono WAV.
 */
export async function buildFilmAudio(input: FilmAudioInput): Promise<Buffer> {
  const seconds = Math.max(1, input.totalSeconds);
  const totalSamples = Math.ceil(seconds * SAMPLE_RATE);
  const music = decodeWav(buildScore(seconds, input.mood));
  const musicSamples = resampleLinear(music.samples, music.sampleRate, SAMPLE_RATE);
  const voice = new Float32Array(totalSamples);
  const sfx = new Float32Array(totalSamples);
  const rng = makeRng(8801 + input.scenes.length * 131);
  let spokenLines = 0;

  // Collect every spoken line of the film first, so the neural voices can be
  // made in one child process instead of a new process for each line.
  const pending = collectPendingLines(input);

  // First pass: every Kokoro line at the character's own speed, in one process.
  // Lines already spoken while the shot was drawing come from memory instead.
  const firstPass: KokoroLine[] = kokoroLinesFor(input);
  // One pass only. The neural voice model is the slow part on a small server, so
  // every line is spoken once, and a line that is a little too long for its
  // window is gently sped up (pitch and all, like a cartoon voice) afterwards.
  const firstVoices = await synthesizeKokoroBatch(firstPass);

  for (let index = 0; index < pending.length; index += 1) {
    const line = pending[index];
    let samples: Float32Array | null = null;
    const firstWav = firstVoices.get(`a${index}`);
    if (firstWav) {
      const firstDecoded = decodeWav(firstWav);
      const firstDur = firstDecoded.samples.length / (firstDecoded.sampleRate || SAMPLE_RATE);
      const chosen = firstDecoded;
      // Fit the line to its window by speeding it up, never slower than it was
      // spoken. Up to 1.4x the pitch shift still sounds like the same character.
      const ratio = clamp(firstDur / line.target, 1, 1.4);
      const emotion = lineEmotion(line.text);
      const performed = performLine(chosen.samples, chosen.sampleRate || SAMPLE_RATE, ratio, emotion);
      samples = performed.length > 0 ? performed : null;
    } else {
      // Not a Kokoro voice, or it could not speak: use Piper or eSpeak.
      try {
        const decoded = decodeWav(await synthesizeSpeech(line.text, { ...line.speakerVoice }));
        const emotion = lineEmotion(line.text);
        const performed = performLine(decoded.samples, decoded.sampleRate || SAMPLE_RATE, 1, emotion);
        samples = performed.length > 0 ? performed : null;
      } catch (error) {
        console.error("[kage] speech synthesis failed for a line", error);
      }
    }
    if (!samples || samples.length === 0) continue;
    // Never let one spoken line run past its timed window; that is what causes overlapping dialogue.
    const maxSamples = Math.max(1, Math.floor(line.target * SAMPLE_RATE));
    if (samples.length > maxSamples) {
      samples = samples.slice(0, maxSamples);
      const fadeOutTail = Math.min(Math.floor(0.015 * SAMPLE_RATE), Math.floor(samples.length / 4));
      for (let i = 0; i < fadeOutTail; i += 1) {
        samples[samples.length - 1 - i] *= i / Math.max(1, fadeOutTail);
      }
    }
    const fade = Math.min(Math.floor(0.012 * SAMPLE_RATE), Math.floor(samples.length / 4));
    const shaped = new Float32Array(samples);
    for (let i = 0; i < fade; i += 1) {
      shaped[i] *= i / Math.max(1, fade);
      shaped[samples.length - 1 - i] *= i / Math.max(1, fade);
    }
    addAt(voice, line.start, shaped, line.level * EMOTION_STYLE[lineEmotion(line.text)].gain);
    spokenLines += 1;
  }

  addSceneEffects(sfx, input.scenes, rng);

  // Music is ducked under speech, then voices, effects and music are mixed together.
  const out = new Float32Array(totalSamples);
  let duck = 0;
  for (let i = 0; i < totalSamples; i += 1) {
    const v = Math.abs(voice[i]);
    const target = v > 0.015 ? 1 : 0;
    duck += (target - duck) * (target > duck ? 0.008 : 0.00035);
    const musicHere = (i < musicSamples.length ? musicSamples[i] : 0) * (0.34 - 0.25 * duck);
    // Effects follow the action but drop back while someone speaks, so voices stay clear.
    const sfxGain = 0.5 + 0.5 * (1 - duck);
    // Voices sit clearly above the music; effects support the action without covering speech.
    out[i] = musicHere + voice[i] * 1.85 + sfx[i] * 1.55 * sfxGain;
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
  // Keep the final mix below clipping. The soft limiter still runs, but this stops avoidable distortion.
  let peak = 0;
  for (let i = 0; i < totalSamples; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0.92 && peak > 0) {
    const scale = 0.92 / peak;
    for (let i = 0; i < totalSamples; i += 1) out[i] *= scale;
  }
  if (spokenLines === 0) console.warn("[kage] film audio has music and effects but no spoken lines");
  return encodeWav(out);
}

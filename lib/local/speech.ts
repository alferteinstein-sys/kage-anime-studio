import ESpeakNg from "espeak-ng";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CharacterVoice } from "../types";

export interface DecodedSpeech {
  samples: Float32Array;
  sampleRate: number;
}

let counter = 0;

/** True when the voice id is a Kokoro voice (e.g. af_heart, am_adam). */
export function isKokoroVoice(variant: string): boolean {
  return /^[ab][fm]_[a-z]+$/.test(variant);
}

/**
 * The Kokoro model and its ONNX runtime need about 200 MB, and that memory is
 * not handed back when the model is unloaded. So each line is spoken by a
 * short-lived child process (scripts/kokoro-say.mjs) that writes a WAV file
 * and exits: the memory goes back to the system with the process.
 */
function kokoroScriptPath(): string {
  return path.join(process.cwd(), "scripts", "kokoro-say.mjs");
}

export interface KokoroLine {
  id: string;
  text: string;
  voice: string;
  speed: number;
}

// Spoken lines kept in memory for the running server: a film warms its lines while
// the first shot is still drawing, and the join then finds them ready.
const voiceCache = new Map<string, Buffer>();
const VOICE_CACHE_LIMIT = 60;
function voiceKey(line: KokoroLine): string {
  return `${line.voice}|${line.speed}|${line.text}`;
}

/**
 * Speaks every line of a film in one child process: the model loads once, one
 * WAV file is written per line, then the process exits and gives its memory
 * back to the system. Lines that failed are simply missing from the result, so
 * the caller can fall back to another engine for them.
 */
export async function synthesizeKokoroBatch(lines: KokoroLine[]): Promise<Map<string, Buffer>> {
  const done = new Map<string, Buffer>();
  const wanted: KokoroLine[] = [];
  for (const line of lines) {
    if (!line.text || !line.id || !isKokoroVoice(line.voice)) continue;
    // A line that was already spoken (warmed while the shot was drawing) is reused.
    const cached = voiceCache.get(voiceKey(line));
    if (cached) done.set(line.id, cached);
    else wanted.push(line);
  }
  if (wanted.length === 0) return done;
  const script = kokoroScriptPath();
  if (!existsSync(script)) return done;
  const dir = mkdtempSync(path.join(tmpdir(), "kage-kokoro-"));
  const jobPath = path.join(dir, "job.json");
  writeFileSync(jobPath, JSON.stringify({ dir, lines: wanted }), "utf8");
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [script, jobPath], { stdio: ["ignore", "pipe", "pipe"] });
      let stderr = "";
      // A whole film of lines may need several minutes on a slow free server.
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("The Kokoro voices took too long."));
      }, 480_000);
      timer.unref?.();
      child.stderr?.on("data", (chunk) => {
        stderr += chunk.toString();
      });
      // Voice timings from the worker go to the server log so a slow film can be traced.
      child.stdout?.on("data", (chunk) => {
        for (const line of chunk.toString().split("\n")) {
          if (line.trim()) console.log(line.trim());
        }
      });
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(stderr.slice(-300) || `Kokoro exited ${code}`));
      });
    });
    for (const line of wanted) {
      try {
        const wav = readFileSync(path.join(dir, `${line.id}.wav`));
        if (wav.length > 44) {
          done.set(line.id, wav);
          if (voiceCache.size >= VOICE_CACHE_LIMIT) {
            const oldest = voiceCache.keys().next().value;
            if (oldest !== undefined) voiceCache.delete(oldest);
          }
          voiceCache.set(voiceKey(line), wav);
        }
      } catch {
        // This line did not speak; the caller uses another engine.
      }
    }
  } catch {
    // Every line falls back to another engine.
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Temp folder is gone already.
    }
  }
  return done;
}

/** Speaks one line through the child process, for a single line outside a film. */
async function synthesizeKokoroInChild(text: string, variant: string, speed: number): Promise<Buffer | null> {
  const done = await synthesizeKokoroBatch([{ id: "line", text, voice: variant, speed }]);
  return done.get("line") ?? null;
}

/**
 * Kept for the job runner: the voice work runs in its own process now, so the
 * server holds no voice model to release here.
 */
export async function releaseSpeechEngine(): Promise<void> {
  return;
}

/** Keeps a sentence speakable and safe. */
function cleanForSpeech(text: string): string {
  const cleaned = text
    .replace(/[\r\n\t]+/g, " ")
    .replace(/["`\\]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  return cleaned.startsWith("-") ? ` ${cleaned}` : cleaned;
}

/** Synthesizes with eSpeak-NG (WASM), the original engine. */
async function synthesizeEspeak(text: string, voice: CharacterVoice): Promise<Buffer> {
  const spoken = cleanForSpeech(text);
  if (!spoken) return Buffer.alloc(0);
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    counter += 1;
    const name = `kage-voice-${process.pid}-${counter}.wav`;
    try {
      const instance = await ESpeakNg({
        arguments: [
          "-w",
          name,
          "-v",
          voice.variant.startsWith("en-") ? voice.variant : "en-us",
          "-p",
          String(Math.round(voice.pitch)),
          "-s",
          String(Math.round(voice.speed)),
          spoken,
        ],
      });
      const file = instance.FS.readFile(name);
      const buffer = Buffer.from(file);
      if (buffer.length > 44) return buffer;
      lastError = new Error("eSpeak returned an empty sound file.");
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Voice synthesis failed.");
}

/** Optional Piper (neural, offline) support. Enabled by PIPER_MODEL env var. */
function piperModelPath(): string | null {
  const fromEnv = process.env.PIPER_MODEL?.trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  // Common local default used during development.
  const fallback = path.join(process.cwd(), ".data", "voices", "en_US-lessac-medium.onnx");
  return existsSync(fallback) ? fallback : null;
}

async function synthesizePiper(text: string, voice: CharacterVoice): Promise<Buffer> {
  const spoken = cleanForSpeech(text);
  if (!spoken) return Buffer.alloc(0);
  const model = piperModelPath();
  if (!model) throw new Error("Piper model not found.");
  const python = process.env.PIPER_PYTHON?.trim() || "python3";
  const dir = mkdtempSync(path.join(tmpdir(), "kage-piper-"));
  const outPath = path.join(dir, "out.wav");
  const inputPath = path.join(dir, "in.txt");
  writeFileSync(inputPath, spoken, "utf8");
  const lengthScale = Math.min(1.6, Math.max(0.7, 160 / Math.max(100, voice.speed)));
  const args = ["-m", "piper_tts", "-m", model, "-f", outPath, "--length_scale", lengthScale.toFixed(2), "--input_file", inputPath];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(python, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (c) => { stderr += c.toString(); });
    child.on("error", (e) => reject(e));
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-300) || `Piper exited ${code}`));
    });
  });
  const buf = readFileSync(outPath);
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
  if (buf.length <= 44) throw new Error("Piper returned an empty sound file.");
  return buf;
}

/**
 * Synthesizes real spoken words on this machine. Piper (neural) is used when
 * a model is available; Kokoro is the next option; eSpeak-NG is the fallback.
 */
export async function synthesizeSpeech(text: string, voice: CharacterVoice): Promise<Buffer> {
  const spoken = cleanForSpeech(text);
  if (!spoken) return Buffer.alloc(0);

  // Kokoro carries a distinct neural voice per character, so prefer it for Kokoro voice ids.
  if (isKokoroVoice(voice.variant)) {
    const speed = Math.min(1.35, Math.max(0.8, voice.speed / 160));
    const wav = await synthesizeKokoroInChild(spoken, voice.variant, speed);
    if (wav) return wav;
  }

  // Optional Piper (single model) is only a fallback for non-Kokoro voices.
  if (!isKokoroVoice(voice.variant) && piperModelPath()) {
    try {
      return await synthesizePiper(text, voice);
    } catch {
      // Fall through to eSpeak.
    }
  }

  return synthesizeEspeak(text, voice);
}

/** Reads a PCM WAV file into floating point samples. */
export function decodeWav(wav: Buffer): DecodedSpeech {
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF") {
    return { samples: new Float32Array(0), sampleRate: 22050 };
  }
  let sampleRate = 22050;
  let channels = 1;
  let bits = 16;
  let offset = 12;
  let dataStart = -1;
  let dataLength = 0;
  while (offset + 8 <= wav.length) {
    const id = wav.toString("ascii", offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === "fmt ") {
      channels = Math.max(1, wav.readUInt16LE(offset + 10));
      sampleRate = wav.readUInt32LE(offset + 12) || 22050;
      bits = wav.readUInt16LE(offset + 22) || 16;
    } else if (id === "data") {
      dataStart = offset + 8;
      dataLength = Math.min(size, wav.length - dataStart);
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (dataStart < 0 || dataLength <= 0) return { samples: new Float32Array(0), sampleRate };
  const bytesPerSample = Math.max(1, Math.round(bits / 8));
  const frameBytes = bytesPerSample * channels;
  const frames = Math.floor(dataLength / frameBytes);
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    const p = dataStart + i * frameBytes;
    if (bits === 16) samples[i] = wav.readInt16LE(p) / 32768;
    else if (bits === 8) samples[i] = (wav[p] - 128) / 128;
    else samples[i] = 0;
  }
  return { samples, sampleRate };
}

/** Speaks one line at a chosen speed and returns mono 44.1 kHz samples. */
export async function speakLine(text: string, voice: CharacterVoice, targetSampleRate = 44100): Promise<DecodedSpeech> {
  const wav = await synthesizeSpeech(text, voice);
  const decoded = decodeWav(wav);
  if (decoded.samples.length === 0 || decoded.sampleRate === targetSampleRate) return decoded;
  return { samples: resampleLinear(decoded.samples, decoded.sampleRate, targetSampleRate), sampleRate: targetSampleRate };
}

export function resampleLinear(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || samples.length === 0) return samples;
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const k = pos - i0;
    out[i] = samples[i0] * (1 - k) + samples[i1] * k;
  }
  return out;
}

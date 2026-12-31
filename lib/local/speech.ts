import ESpeakNg from "espeak-ng";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { KokoroTTS } from "kokoro-js";
import type { CharacterVoice } from "../types";

export interface DecodedSpeech {
  samples: Float32Array;
  sampleRate: number;
}

let counter = 0;

export function isKokoroVoice(variant: string): boolean {
  return /^[ab][fm]_[a-z]+$/.test(variant);
}

let kokoroInstance: KokoroTTS | null = null;
let kokoroLoadError: Error | null = null;
let kokoroLoading: Promise<KokoroTTS | null> | null = null;

async function loadKokoro(): Promise<KokoroTTS | null> {
  if (kokoroInstance) return kokoroInstance;
  if (kokoroLoadError) return null;
  if (kokoroLoading) return kokoroLoading;
  kokoroLoading = (async () => {
    try {
      const { KokoroTTS } = await import("kokoro-js");
      const instance = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
        dtype: "q8",
        device: "cpu",
      });
      kokoroInstance = instance;
      return instance;
    } catch (error) {
      kokoroLoadError = error instanceof Error ? error : new Error("Kokoro failed to load.");
      return null;
    } finally {
      kokoroLoading = null;
    }
  })();
  return kokoroLoading;
}

function cleanForSpeech(text: string): string {
  const cleaned = text
    .replace(/[\r\n\t]+/g, " ")
    .replace(/["`\\]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  return cleaned.startsWith("-") ? ` ${cleaned}` : cleaned;
}

function encodeWav(samples: Float32Array, sampleRate: number): Buffer {
  const bytesPerSample = 2;
  const dataLength = samples.length * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataLength);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * bytesPerSample, 28);
  buffer.writeUInt16LE(bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataLength, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buffer;
}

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

function piperModelPath(): string | null {
  const fromEnv = process.env.PIPER_MODEL?.trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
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

export async function synthesizeSpeech(text: string, voice: CharacterVoice): Promise<Buffer> {
  const spoken = cleanForSpeech(text);
  if (!spoken) return Buffer.alloc(0);

  if (isKokoroVoice(voice.variant)) {
    const kokoro = await loadKokoro();
    if (kokoro) {
      try {
        const speed = Math.min(1.35, Math.max(0.8, voice.speed / 160));
        const audio = await kokoro.generate(spoken, { voice: voice.variant as any, speed });
        if (audio.audio && audio.audio.length > 0) {
          return encodeWav(audio.audio, audio.sampling_rate || 24000);
        }
      } catch {
        // Fall through to Piper/eSpeak.
      }
    }
  }

  if (!isKokoroVoice(voice.variant) && piperModelPath()) {
    try {
      return await synthesizePiper(text, voice);
    } catch {
      // Fall through to eSpeak.
    }
  }

  return synthesizeEspeak(text, voice);
}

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

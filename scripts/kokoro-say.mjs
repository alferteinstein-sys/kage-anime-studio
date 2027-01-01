// Speaks one line with the Kokoro neural voices and writes a WAV file.
// It runs as its own short-lived process so the ~200 MB of model and ONNX
// runtime memory goes back to the system the moment it exits.
//
// Usage: node scripts/kokoro-say.mjs '{"text":"hi","voice":"af_heart","speed":1,"out":"/tmp/x.wav"}'
import { writeFileSync } from "node:fs";

const arg = process.argv[2];
if (!arg) {
  console.error("missing json argument");
  process.exit(2);
}
let job;
try {
  job = JSON.parse(arg);
} catch (error) {
  console.error("bad json:", error.message);
  process.exit(2);
}
const { text, voice, speed, out } = job;
if (!text || !voice || !out) {
  console.error("text, voice and out are required");
  process.exit(2);
}

function encodeWav(samples, sampleRate) {
  const dataLength = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataLength);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + dataLength, 4);
  buffer.write("WAVE", 8, "ascii");
  buffer.write("fmt ", 12, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(dataLength, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buffer;
}

const { KokoroTTS } = await import("kokoro-js");
const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
  dtype: "q8",
  device: "cpu",
});
const audio = await tts.generate(text, { voice, speed });
const samples = audio.audio;
if (!samples || samples.length === 0) {
  console.error("empty audio");
  process.exit(3);
}
writeFileSync(out, encodeWav(samples, audio.sampling_rate || 24000));
process.exit(0);

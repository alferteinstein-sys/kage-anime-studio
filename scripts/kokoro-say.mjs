// Speaks the lines of one film with the Kokoro neural voices and writes a WAV
// file per line. It runs as its own short-lived process so the ~200 MB of model
// and ONNX runtime memory goes back to the system the moment it exits, and the
// model is loaded once for the whole film.
//
// Usage: node scripts/kokoro-say.mjs /path/to/job.json
//   job.json: {"dir":"/tmp/x","lines":[{"id":"a0","text":"hi","voice":"af_heart","speed":1}]}
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const jobPath = process.argv[2];
if (!jobPath) {
  console.error("missing job file");
  process.exit(2);
}
let job;
try {
  job = JSON.parse(readFileSync(jobPath, "utf8"));
} catch (error) {
  console.error("bad job file:", error.message);
  process.exit(2);
}
const dir = job.dir;
const lines = Array.isArray(job.lines) ? job.lines : [];
if (!dir || lines.length === 0) {
  console.error("dir and lines are required");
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

// q8 is the model size that fits this small server: the q4 build needs more
// memory to load and the instance was restarted in the middle of a film.
const loadStart = Date.now();
const { KokoroTTS } = await import("kokoro-js");
const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
  dtype: "q8",
  device: "cpu",
});
console.log(`[kokoro] model loaded in ${((Date.now() - loadStart) / 1000).toFixed(1)} s, ${lines.length} line(s)`);

let written = 0;
for (const line of lines) {
  if (!line || !line.id || !line.text || !line.voice) continue;
  try {
    const lineStart = Date.now();
    const audio = await tts.generate(line.text, { voice: line.voice, speed: line.speed || 1 });
    console.log(`[kokoro] ${line.id} in ${((Date.now() - lineStart) / 1000).toFixed(1)} s`);
    const samples = audio.audio;
    if (!samples || samples.length === 0) {
      console.error("empty audio for", line.id);
      continue;
    }
    writeFileSync(path.join(dir, `${line.id}.wav`), encodeWav(samples, audio.sampling_rate || 24000));
    written += 1;
  } catch (error) {
    console.error("line failed", line.id, error && error.message ? error.message : error);
  }
}
process.exit(written > 0 ? 0 : 3);

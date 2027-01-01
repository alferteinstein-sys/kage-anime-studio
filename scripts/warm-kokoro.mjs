import { KokoroTTS } from "kokoro-js";

// Warm both model sizes into the transformers cache at build time, so the voice
// worker never has to download anything while a film is rendering: a download
// at request time is what pushed the small free server over its memory limit.
for (const dtype of ["q8", "q4"]) {
  const started = Date.now();
  const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", {
    dtype,
    device: "cpu",
  });
  const audio = await tts.generate("hello", { voice: "af_heart", speed: 1 });
  console.log(`kokoro ${dtype} ok`, audio.audio?.length, `${((Date.now() - started) / 1000).toFixed(1)} s`);
}

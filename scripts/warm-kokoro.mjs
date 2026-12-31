import { KokoroTTS } from "kokoro-js";
const t = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" });
const audio = await t.generate("hello", { voice: "af_heart", speed: 1 });
console.log("kokoro ok", audio.audio?.length);

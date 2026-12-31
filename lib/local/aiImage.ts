import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { CharacterSpec } from "../types";

const CACHE_DIR = path.join(process.cwd(), ".data", "ai-cache");

function cachePath(prompt: string, width: number, height: number, seed: number): string {
  const hash = createHash("sha1").update(`${prompt}|${width}|${height}|${seed}`).digest("hex");
  return path.join(CACHE_DIR, `${hash}.jpg`);
}

export async function fetchPollinationsImage(
  prompt: string,
  width: number,
  height: number,
  seed: number,
  timeoutMs = 45000,
): Promise<Buffer | null> {
  const file = cachePath(prompt, width, height, seed);
  if (existsSync(file)) {
    try {
      const buf = readFileSync(file);
      if (buf.length > 1000) return buf;
    } catch {
      // Fall through to a fresh fetch.
    }
  }
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${width}&height=${height}&nologo=true&seed=${seed}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: "image/*" } });
    if (!response.ok) return null;
    const type = response.headers.get("content-type") || "";
    if (type && !type.startsWith("image/")) return null;
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    if (buffer.length < 1000 || buffer.length > 12 * 1024 * 1024) return null;
    mkdirSync(CACHE_DIR, { recursive: true });
    try {
      writeFileSync(file, buffer);
    } catch {
      // Cache write is best effort.
    }
    return buffer;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const STYLE_SENTENCE = "2D anime style, clean line art, cel shading, high quality, single character, full body, standing, front view";

function charPrompt(spec: CharacterSpec): string {
  const desc = [
    spec.name,
    spec.role === "mentor" ? "adult mentor" : spec.role === "rival" ? "teen rival" : "young hero",
    `${spec.hairStyle} ${spec.hair} hair`,
    `wearing ${spec.top} top and ${spec.bottom} bottoms`,
    spec.accessory !== "none" ? spec.accessory : "",
    `${spec.personality} personality`,
    `${spec.eye} eyes`,
    `${spec.skin} skin`,
  ]
    .filter(Boolean)
    .join(", ");
  return `${STYLE_SENTENCE}, ${desc}, plain flat green background #00ff00, no shadows, no other objects`;
}

function cutoutPath(seed: number): string {
  return path.join(CACHE_DIR, `char-${seed}.png`);
}

async function removeGreenBackground(input: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.from(data);
  for (let i = 0; i < out.length; i += 4) {
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    // Green screen key: green channel clearly dominates.
    if (g > 140 && g > r + 40 && g > b + 40) {
      out[i + 3] = 0;
    } else if (g > 120 && g > r + 25 && g > b + 25) {
      // Soft edge.
      const factor = Math.min(1, (g - 120) / 60);
      out[i + 3] = Math.round(out[i + 3] * (1 - factor));
    }
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toBuffer();
}

const charImageCache = new Map<number, string>();

export async function getCharacterCutouts(_cast: CharacterSpec[]): Promise<Record<number, string>> {
  // All character drawing is done by the local 2D rig, so no cloud image
  // service is used. Returning an empty map keeps the render fully local.
  return {};
}

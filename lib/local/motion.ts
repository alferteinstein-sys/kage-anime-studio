import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { cpus, tmpdir, totalmem } from "node:os";
import path from "node:path";
import type { Writable } from "node:stream";
import sharp from "sharp";
import ffmpegStatic from "ffmpeg-static";
import { AppError } from "../errors";
import { PALETTES } from "../style";
import type { AnimStyle, CameraKey, CharacterSpec, FilmScene, WeatherKey } from "../types";
import type { RefColors } from "./colors";
import { makeRng } from "./random";
import { mergeCast, rigFrameSvg } from "./rig";
import { getCharacterCutouts } from "./aiImage";
import { shotSegments, type ShotSegment } from "./camera";
import { fightImpactTimes, singleActionImpacts } from "./fight";

// The render runs on small machines. Limit sharp's thread count and turn off its
// operation cache so per-frame SVG work does not pile up native memory.
sharp.cache(false);
sharp.concurrency(1);

export interface RenderClipInput {
  keyframe: Buffer;
  /** Optional depth-separated layers for real parallax. When present they are composited with different camera rates. */
  layers?: { background: Buffer; midground: Buffer; foreground: Buffer };
  scene: FilmScene;
  cast: CharacterSpec[];
  /** AI-generated character cutouts keyed by cast index. */
  characterImages?: Record<number, string>;
  refColors: RefColors | null;
  style: AnimStyle;
  width: number;
  height: number;
  fps: number;
  isFirst: boolean;
  isLast: boolean;
  /** Extra seconds added to the end of this clip so the join step can cross-fade it. */
  tailPad?: number;
  outputDir: string;
  signal?: AbortSignal;
  onProgress?: (progress: number, stage: string) => void;
}

export interface RenderedClip {
  id: string;
  filePath: string;
  bytes: number;
}

const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || ffmpegStatic || "ffmpeg";

/**
 * How many shots this process renders at the same time. One at a time keeps
 * peak memory low enough for a 512 MB machine; a small server must never run
 * two shots together. KAGE_RENDER_CONCURRENCY can raise it on a big server.
 */
export function renderConcurrency(): number {
  const override = Number(process.env.KAGE_RENDER_CONCURRENCY);
  if (Number.isFinite(override) && override >= 1) return Math.min(4, Math.floor(override));
  return 1;
}

let activeRenders = 0;
const renderQueue: Array<() => void> = [];

function acquireRenderSlot(signal?: AbortSignal): Promise<() => void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AppError(499, "Render cancelled."));
      return;
    }
    let onAbort: (() => void) | undefined;
    const start = () => {
      if (onAbort) signal?.removeEventListener("abort", onAbort);
      activeRenders += 1;
      let released = false;
      resolve(() => {
        if (released) return;
        released = true;
        activeRenders = Math.max(0, activeRenders - 1);
        const next = renderQueue.shift();
        if (next) next();
      });
    };
    onAbort = () => {
      const index = renderQueue.indexOf(start);
      if (index >= 0) renderQueue.splice(index, 1);
      reject(new AppError(499, "Render cancelled."));
    };
    if (activeRenders < renderConcurrency()) {
      start();
    } else {
      renderQueue.push(start);
      signal?.addEventListener("abort", onAbort, { once: true });
    }
  });
}

interface FfmpegResult {
  code: number | null;
  stderr: string;
}

interface FfmpegHandle {
  stdin: Writable | null;
  done: Promise<FfmpegResult>;
}

function startFfmpeg(
  args: string[],
  signal: AbortSignal | undefined,
  onSeconds: ((seconds: number) => void) | undefined,
  withStdin: boolean,
): FfmpegHandle {
  const child = spawn(FFMPEG_BIN, args, {
    stdio: [withStdin ? "pipe" : "ignore", onSeconds ? "pipe" : "ignore", "pipe"],
  });
  let stderr = "";
  let stdout = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-5000);
  });
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
    const lines = stdout.split("\n");
    stdout = lines.pop() ?? "";
    for (const line of lines) {
      const match = /^out_time_us=(\d+)/.exec(line.trim());
      if (match && onSeconds) onSeconds(Number(match[1]) / 1_000_000);
    }
  });
  // ffmpeg closes stdin when it stops early; the write callback reports it.
  child.stdin?.on("error", () => {});
  const onAbort = () => child.kill("SIGKILL");
  signal?.addEventListener("abort", onAbort, { once: true });
  const done = new Promise<FfmpegResult>((resolve, reject) => {
    child.on("error", (error) => {
      signal?.removeEventListener("abort", onAbort);
      reject(error);
    });
    child.on("close", (code) => {
      signal?.removeEventListener("abort", onAbort);
      if (signal?.aborted) reject(new AppError(499, "Render cancelled."));
      else resolve({ code, stderr });
    });
  });
  return { stdin: withStdin ? child.stdin : null, done };
}

/** Writes one frame to ffmpeg and waits until ffmpeg has taken it (backpressure). */
function writeFrame(stream: Writable, frame: Buffer): Promise<boolean> {
  return new Promise((resolve) => {
    if (stream.destroyed || !stream.writable) {
      resolve(false);
      return;
    }
    stream.write(frame, (error) => resolve(!error));
  });
}

function cameraMotion(camera: CameraKey, frames: number, rate = 1) {
  const r = rate;
  const progress = `(on/${Math.max(1, frames - 1)})`;
  // Smooth ease-in-out so camera moves start and stop gently instead of snapping.
  const ease = `(${progress}*${progress}*(3-2*${progress}))`;
  // A small sway keeps held shots alive and makes the move feel hand-held.
  const centerX = `'(iw-iw/zoom)/2+(iw-iw/zoom)*${0.045 * r}*sin(on/23)'`;
  const centerY = `'(ih-ih/zoom)/2+(ih-ih/zoom)*${0.035 * r}*sin(on/19+1.2)'`;
  switch (camera) {
    case "pullOut":
      return { z: `'1+${0.15 * r}*(1-${ease})'`, x: centerX, y: centerY };
    case "panLeft":
      return {
        z: `'${1 + 0.15 * r}'`,
        x: `'(iw-iw/zoom)*${r}*(1-${ease})+(iw-iw/zoom)*${0.03 * r}*sin(on/21)*sin(PI*${progress})'`,
        y: centerY,
      };
    case "panRight":
      return {
        z: `'${1 + 0.15 * r}'`,
        x: `'(iw-iw/zoom)*${r}*${ease}+(iw-iw/zoom)*${0.03 * r}*sin(on/21)*sin(PI*${progress})'`,
        y: centerY,
      };
    case "tiltUp":
      return {
        z: `'${1 + 0.15 * r}'`,
        x: centerX,
        y: `'(ih-ih/zoom)*${r}*(1-${ease})+(ih-ih/zoom)*${0.025 * r}*sin(on/18)*sin(PI*${progress})'`,
      };
    case "tiltDown":
      return {
        z: `'${1 + 0.15 * r}'`,
        x: centerX,
        y: `'(ih-ih/zoom)*${r}*${ease}+(ih-ih/zoom)*${0.025 * r}*sin(on/18)*sin(PI*${progress})'`,
      };
    case "whip":
      return {
        z: `'${1 + 0.24 * r}-${0.10 * r}*${ease}'`,
        x: `'(iw-iw/zoom)*${r}*(0.1+0.8*${ease})'`,
        y: `'(ih-ih/zoom)*${r}*(0.5+0.05*sin(on/6))'`,
      };
    case "drift":
      return {
        z: `'${1 + 0.06 * r}+${0.04 * r}*${ease}'`,
        x: `'(iw-iw/zoom)/2+(iw-iw/zoom)*${0.32 * r}*sin(on/11)'`,
        y: `'(ih-ih/zoom)/2+(ih-ih/zoom)*${0.3 * r}*cos(on/14)'`,
      };
    case "pushIn":
    default:
      return { z: `'1+${0.14 * r}*${ease}'`, x: centerX, y: centerY };
  }
}

/**
 * Builds zoompan z/x/y expressions that cut between camera angles inside one
 * shot. Each segment slowly pushes in on its own focus point; at the cut frame
 * the value jumps, which reads as a hard cut inside the same shot.
 */
function segmentCamera(
  segments: ShotSegment[],
  frames: number,
  fps: number,
  rate = 1,
): { z: string; x: string; y: string } {
  const cut = (scale: (v: number) => number, value: (seg: ShotSegment, ease: string) => string): string => {
    if (segments.length === 1) {
      const seg = segments[0];
      const p = `(on/${Math.max(1, frames - 1)})`;
      const ease = `(${p}*${p}*(3-2*${p}))`;
      return value(seg, ease);
    }
    let out = "";
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      const seg = segments[i];
      const f0 = Math.max(0, Math.round(seg.start * fps));
      const f1 = Math.min(frames, Math.max(f0 + 1, Math.round(seg.end * fps)));
      const p = `min(1,max(0,(on-${f0})/${Math.max(1, f1 - f0 - 1)}))`;
      const ease = `(${p}*${p}*(3-2*${p}))`;
      const expr = value(seg, ease);
      out = i === segments.length - 1 ? expr : `if(lt(on,${f1}),${expr},${out})`;
    }
    void scale;
    return out;
  };
  const num = (v: number) => Number(v.toFixed(4));
  const z = cut(
    (v) => 1 + (v - 1) * rate,
    (seg, ease) => `(${num(1 + (seg.z0 - 1) * rate)}+${num((seg.z1 - seg.z0) * rate)}*${ease})`,
  );
  const x = cut(
    () => 1,
    (seg, ease) => {
      const fx0 = Math.min(0.92, Math.max(0.08, seg.fx + seg.pan));
      const fx1 = Math.min(0.92, Math.max(0.08, seg.fx - seg.pan));
      return `(iw-iw/zoom)*(${num(fx0)}+${num(fx1 - fx0)}*${ease})`;
    },
  );
  const y = cut(
    () => 1,
    (seg) => `(ih-ih/zoom)*${num(seg.fy)}`,
  );
  return { z: `'${z}'`, x: `'${x}'`, y: `'${y}'` };
}

/** Frame numbers where a punch or kick lands, used for the short flash and screen shake. */
function hitFramesFor(scene: FilmScene, cast: CharacterSpec[], fps: number, frames: number): number[] {
  const seconds: number[] = [];
  scene.actors.forEach((actor, index) => {
    const spec = cast[actor.char] ?? cast[0];
    const phase = (scene.seed % 97) * 0.03 + index * 2.1;
    if (actor.action === "fight") {
      const attacker = (spec?.role ?? "hero") !== "rival";
      if (!attacker) return;
      for (const hit of fightImpactTimes(scene.duration, scene.seed ?? 0, scene.finale !== false)) {
        if (hit.reaction !== "block" && hit.reaction !== "dodge") seconds.push(hit.t);
      }
    } else if (actor.action === "punch" || actor.action === "kick") {
      for (const t of singleActionImpacts(actor.action, scene.duration, phase)) seconds.push(t);
    }
  });
  const out: number[] = [];
  for (const t of seconds.sort((a, b) => a - b)) {
    const f = Math.round(t * fps);
    if (f < 2 || f > frames - 3) continue;
    if (out.length === 0 || out[out.length - 1] !== f) out.push(f);
    if (out.length >= 10) break;
  }
  return out;
}

const PARTICLE_SPEC: Record<Exclude<WeatherKey, "clear">, { base: number; speed: number; upward: boolean }> = {
  rain: { base: 74, speed: 820, upward: false },
  snow: { base: 92, speed: 68, upward: false },
  petals: { base: 44, speed: 92, upward: false },
  embers: { base: 56, speed: 54, upward: true },
  wind: { base: 28, speed: 120, upward: false },
};

/** Builds one tileable particle sheet (three stacked copies) for the animated overlay. */
export function particleSheetSvg(
  weather: Exclude<WeatherKey, "clear">,
  width: number,
  height: number,
  amount: number,
  seed: number,
): string {
  const rng = makeRng(seed * 7919 + 313);
  const scale = height / 720;
  const density = Math.max(0.25, amount) * ((width * height) / (1280 * 720));
  const spec = PARTICLE_SPEC[weather];
  const count = Math.max(6, Math.round(spec.base * density));
  const parts: string[] = [];
  const copies = (y: number) => [y - height, y, y + height];

  for (let i = 0; i < count; i += 1) {
    const x = rng() * width;
    const y = rng() * height;

    if (weather === "rain") {
      const length = (30 + rng() * 58) * scale;
      const slant = length * 0.22;
      const opacity = 0.2 + rng() * 0.36;
      const strokeWidth = (0.9 + rng() * 1.3) * scale;
      for (const cy of copies(y)) {
        parts.push(
          `<line x1="${x.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(x - slant).toFixed(1)}" y2="${(cy + length).toFixed(1)}" stroke="#d7ebff" stroke-opacity="${opacity.toFixed(2)}" stroke-width="${strokeWidth.toFixed(2)}" stroke-linecap="round"/>`,
        );
      }
    } else if (weather === "snow") {
      const radius = (1.3 + rng() * 3.4) * scale * (rng() > 0.85 ? 1.6 : 1);
      const opacity = 0.4 + rng() * 0.5;
      for (const cy of copies(y)) {
        parts.push(
          `<circle cx="${x.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius.toFixed(2)}" fill="#f6fbff" fill-opacity="${opacity.toFixed(2)}"/>`,
        );
      }
    } else if (weather === "petals") {
      const rx = (4 + rng() * 5) * scale;
      const ry = (1.8 + rng() * 2) * scale;
      const fill = rng() > 0.45 ? "#ffb1cf" : "#ffe9f1";
      const opacity = 0.45 + rng() * 0.35;
      const angle = (rng() * 360).toFixed(1);
      for (const cy of copies(y)) {
        parts.push(
          `<ellipse cx="${x.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" fill="${fill}" fill-opacity="${opacity.toFixed(2)}" transform="rotate(${angle} ${x.toFixed(1)} ${cy.toFixed(1)})"/>`,
        );
      }
    } else if (weather === "embers") {
      const radius = (1 + rng() * 2.2) * scale;
      const opacity = 0.45 + rng() * 0.45;
      for (const cy of copies(y)) {
        parts.push(
          `<circle cx="${x.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius.toFixed(2)}" fill="#ffd27a" fill-opacity="${opacity.toFixed(2)}"/>`,
        );
      }
    } else {
      // Wind: drifting leaves and long curved air streaks.
      if (i < count * 0.55) {
        const rx = (3.5 + rng() * 4.5) * scale;
        const ry = (1.3 + rng() * 1.5) * scale;
        const angle = (-30 + rng() * 70).toFixed(1);
        const opacity = 0.3 + rng() * 0.35;
        for (const cy of copies(y)) {
          parts.push(
            `<ellipse cx="${x.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(2)}" ry="${ry.toFixed(2)}" fill="#f7eed6" fill-opacity="${opacity.toFixed(2)}" transform="rotate(${angle} ${x.toFixed(1)} ${cy.toFixed(1)})"/>`,
          );
        }
      } else {
        const w = width * (0.1 + rng() * 0.14);
        const opacity = 0.1 + rng() * 0.12;
        for (const cy of copies(y)) {
          parts.push(
            `<path d="M ${x.toFixed(1)} ${cy.toFixed(1)} q ${(w * 0.4).toFixed(1)} ${(-height * 0.025).toFixed(1)} ${w.toFixed(1)} ${(-height * 0.008).toFixed(1)}" fill="none" stroke="#ffffff" stroke-opacity="${opacity.toFixed(2)}" stroke-width="${(1.4 * scale).toFixed(2)}" stroke-linecap="round"/>`,
          );
        }
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height * 3}" viewBox="0 0 ${width} ${height * 3}">${parts.join("")}</svg>`;
}

interface ParticleSheet {
  data: Buffer;
  speed: number;
}

/** Picks the visible window of the tileable weather sheet for one frame. */
function particleSlice(sheet: ParticleSheet, frame: number, fps: number, width: number, height: number): Buffer {
  const offset = Math.round(((frame / fps) * sheet.speed) % height);
  const rowBytes = width * 4;
  const start = (height - offset) * rowBytes;
  return sheet.data.subarray(start, start + height * rowBytes);
}

/** Draws weather pixels over a straight-alpha RGBA frame in place. */
function blendOver(dst: Buffer, src: Buffer, pixels: number): void {
  for (let p = 0, i = 0; p < pixels; p += 1, i += 4) {
    const sa = src[i + 3];
    if (sa === 0) continue;
    if (sa === 255) {
      dst[i] = src[i];
      dst[i + 1] = src[i + 1];
      dst[i + 2] = src[i + 2];
      dst[i + 3] = 255;
      continue;
    }
    const k = sa / 255;
    const inv = 1 - k;
    dst[i] = Math.round(src[i] * k + dst[i] * inv);
    dst[i + 1] = Math.round(src[i + 1] * k + dst[i + 1] * inv);
    dst[i + 2] = Math.round(src[i + 2] * k + dst[i + 2] * inv);
    dst[i + 3] = sa + Math.round(dst[i + 3] * inv);
  }
}

/**
 * Renders one local video shot: painted background with camera motion, the
 * animated 2D character rig on top, animated weather, film grade, grain, fades
 * and H.264 encoding. Character frames are drawn straight into ffmpeg's input
 * pipe as raw pixels, so drawing and encoding run at the same time and no
 * per-frame image files touch the disk. No network and no third-party API are
 * used.
 */
export async function renderLocalClip(input: RenderClipInput): Promise<RenderedClip> {
  const { scene, width, height, fps, outputDir, signal } = input;
  const report = input.onProgress ?? (() => {});
  const duration = scene.duration + Math.max(0, input.tailPad ?? 0);
  const frames = Math.max(2, Math.round(duration * fps));
  const workDir = await mkdtemp(path.join(tmpdir(), "kage-clip-"));
  const id = `clip_${randomUUID()}`;
  const outputPath = path.join(outputDir, `${id}.mp4`);
  let releaseSlot: (() => void) | null = null;

  try {
    releaseSlot = await acquireRenderSlot(signal);
    report(1, "Preparing");
    await mkdir(outputDir, { recursive: true });
    const keyframePath = path.join(workDir, "keyframe.png");
    await sharp(input.keyframe).png().toFile(keyframePath);
    const useLayers = !!input.layers;
    let bgPath = keyframePath;
    let midPath = keyframePath;
    let fgPath = keyframePath;
    if (useLayers && input.layers) {
      bgPath = path.join(workDir, "bg.png");
      midPath = path.join(workDir, "mid.png");
      fgPath = path.join(workDir, "fg.png");
      await sharp(input.layers.background).png().toFile(bgPath);
      await sharp(input.layers.midground).png().toFile(midPath);
      await sharp(input.layers.foreground).png().toFile(fgPath);
    }

    const actorFrames = scene.actors.length > 0 && input.cast.length > 0;
    const inputArgs = [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-progress",
      "pipe:1",
      "-nostats",
    ];
    // Each still image is read once; zoompan fills the shot length and sets the frame rate.
    // This avoids a looping decoder queue and keeps ffmpeg memory flat.
    if (useLayers) {
      for (const p of [bgPath, midPath, fgPath]) {
        inputArgs.push("-i", p);
      }
    } else {
      inputArgs.push("-i", keyframePath);
    }

    const weatherSpec =
      scene.weather !== "clear" && scene.weatherAmount > 0
        ? PARTICLE_SPEC[scene.weather as Exclude<WeatherKey, "clear">]
        : null;

    // Characters and weather are drawn at 75% size and upscaled by ffmpeg. The
    // vector art stays clean, and the per-frame buffers shrink by almost half,
    // which keeps memory low on a 512 MB server. The output size is unchanged.
    const ovW = Math.max(2, Math.round((width * 0.75) / 2) * 2);
    const ovH = Math.max(2, Math.round((height * 0.75) / 2) * 2);

    // Weather is drawn into the same raw overlay layer as the cast, so ffmpeg only
    // composites one transparent stream instead of decoding a full-screen PNG per frame.
    let particleSheet: ParticleSheet | null = null;
    if (weatherSpec) {
      const sheet = particleSheetSvg(
        scene.weather as Exclude<WeatherKey, "clear">,
        ovW,
        ovH,
        scene.weatherAmount,
        scene.seed,
      );
      const raw = await sharp(Buffer.from(sheet))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      particleSheet = { data: raw.data, speed: Math.round(weatherSpec.speed * (ovH / 720)) };
    }

    const overlayFrames = actorFrames || particleSheet !== null;
    // Animated character (and weather) layer: raw RGBA frames from the 2D rig, streamed in.
    if (overlayFrames) {
      inputArgs.push(
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
        "-s",
        `${ovW}x${ovH}`,
        "-framerate",
        String(fps),
        "-i",
        "pipe:0",
      );
    }

    // 1.1x the output size is enough for the largest camera zoom (1.42); the 75%
    // overlay is already upscaled, so this keeps the zoompan buffers small.
    const bigW = Math.round((width * 1.1) / 2) * 2;
    const bigH = Math.round((height * 1.1) / 2) * 2;
    // Actor shots cut between 2 or 3 camera angles (wide, medium, close) inside the same shot.
    const segments = shotSegments(scene, duration);
    const cam = segments ? segmentCamera(segments, frames, fps, 1) : cameraMotion(scene.cameraKey, frames, 1);
    // Parallax rates: background tracks the scene camera more slowly, foreground faster.
    const bgCam = segments ? segmentCamera(segments, frames, fps, 0.45) : cameraMotion(scene.cameraKey, frames, 0.4);
    const fgCam = segments ? segmentCamera(segments, frames, fps, 1.25) : cameraMotion(scene.cameraKey, frames, 1.35);

    let graph: string;
    let current: string;
    if (useLayers) {
      graph =
        `[0:v]scale=${bigW}:${bigH}:force_original_aspect_ratio=increase,crop=${bigW}:${bigH},` +
        `zoompan=z=${bgCam.z}:x=${bgCam.x}:y=${bgCam.y}:d=${frames}:s=${width}x${height}:fps=${fps}[bgl]` +
        `;[1:v]scale=${bigW}:${bigH}:force_original_aspect_ratio=increase,crop=${bigW}:${bigH},` +
        `zoompan=z=${cam.z}:x=${cam.x}:y=${cam.y}:d=${frames}:s=${width}x${height}:fps=${fps}[midl]` +
        `;[2:v]scale=${bigW}:${bigH}:force_original_aspect_ratio=increase,crop=${bigW}:${bigH},` +
        `zoompan=z=${fgCam.z}:x=${fgCam.x}:y=${fgCam.y}:d=${frames}:s=${width}x${height}:fps=${fps}[fgl]` +
        `;[bgl][midl]overlay=x=0:y=0:format=auto:shortest=1[bgmid]` +
        `;[bgmid][fgl]overlay=x=0:y=0:format=auto:shortest=1[bg]`;
      current = "[bg]";
    } else {
      graph =
        `[0:v]scale=${bigW}:${bigH}:force_original_aspect_ratio=increase,crop=${bigW}:${bigH},` +
        `zoompan=z=${cam.z}:x=${cam.x}:y=${cam.y}:d=${frames}:s=${width}x${height}:fps=${fps}[bg]`;
      current = "[bg]";
    }

    const overlayInputIndex = useLayers ? 3 : 1;
    if (overlayFrames) {
      graph += `;[${overlayInputIndex}:v]scale=${width}:${height}:flags=lanczos[ovl];${current}[ovl]overlay=x=0:y=0:format=auto:shortest=1[cam]`;
      current = "[cam]";
    }

    // Grade after compositing so the cast, rain and backdrop share one look. The scene palette sets the color grade.
    // Bright cartoon styles skip the dark vignette and grade toward a sunny, saturated look.
    const brightStyle = input.style === "fight" || input.style === "kids";
    const scenePalette = PALETTES[scene.palette] ?? PALETTES.moonBlue;
    // ffmpeg eq uses 0 as neutral brightness, so shift the palette value (near 1.0) into a small offset.
    const brightnessOffset = brightStyle ? 0.06 : Math.max(-0.1, Math.min(0.1, scenePalette.brightness - 1));
    const contrast = brightStyle ? 1.03 : scenePalette.contrast;
    const saturation = brightStyle ? 1.2 : scenePalette.saturation;
    const vignette = brightStyle ? "vignette=angle=PI/9" : "vignette=angle=PI/4.8";
    const grain = brightStyle ? "noise=alls=2:allf=t+u" : "noise=alls=3:allf=t+u";
    graph +=
      `;${current}eq=contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}:brightness=${brightnessOffset.toFixed(3)},${vignette},` +
      `unsharp=5:5:0.4:3:3:0,${grain}[graded]`;
    current = "[graded]";

    // Cartoon fight punch: a two-frame white flash and a tiny screen shake on every landed hit.
    // Both are plain ffmpeg filters, so they cost almost no memory.
    const hitFrames = actorFrames ? hitFramesFor(scene, input.cast, fps, frames) : [];
    if (hitFrames.length > 0) {
      const flashEnable = hitFrames.map((f) => `between(n,${Math.max(0, f - 1)},${f + 2})`).join("+");
      const shakeExpr = hitFrames.map((f) => `between(n,${f},${f + 4})`).join("+");
      const shake = 10;
      graph +=
        `;${current}drawbox=x=0:y=0:w=iw:h=ih:color=white@0.38:t=fill:enable='${flashEnable}',` +
        `crop=w=iw-${shake * 2}:h=ih-${shake * 2}:x='${shake}+if(gt(${shakeExpr},0),6*sin(n*2.9),0)':y='${shake}+if(gt(${shakeExpr},0),5*cos(n*3.4),0)',` +
        `scale=${width}:${height}[hitfx]`;
      current = "[hitfx]";
    }

    const fades: string[] = [];
    if (input.isFirst) fades.push("fade=t=in:st=0:d=0.7");
    if (input.isLast) {
      fades.push(`fade=t=out:st=${Math.max(0, duration - 0.9).toFixed(2)}:d=0.9`);
    }
    if (fades.length > 0) {
      graph += `;${current}${fades.join(",")}[vout]`;
      current = "[vout]";
    }

    const cinematic = width >= 1920 || height >= 1920;
    // Keep encoder threads low on small servers; x264 thread buffers cost memory.
    const cores = cpus()?.length ?? 2;
    const threads = Math.min(cores, 1);
    // Actor shots report progress on two fronts: drawing frames and encoding.
    const encodeBase = overlayFrames ? 46 : 3;
    const encodeSpan = overlayFrames ? 51 : 94;

    const args = [
      ...inputArgs,
      "-filter_complex_threads",
      "1",
      "-filter_complex",
      graph,
      "-map",
      current,
      "-an",
      "-c:v",
      "libx264",
      // ultrafast uses far less memory than veryfast, which matters on a 512 MB server.
      // A short lookahead keeps the rest of the encoder buffers small too.
      "-preset",
      "ultrafast",
      "-x264-params",
      "rc-lookahead=0:sync-lookahead=0",
      "-crf",
      cinematic ? "17" : "18",
      "-profile:v",
      "high",
      "-pix_fmt",
      "yuv420p",
      "-r",
      String(fps),
      "-movflags",
      "+faststart",
      "-t",
      String(duration),
      "-threads",
      String(threads),
      outputPath,
    ];

    const proc = startFfmpeg(
      args,
      signal,
      (seconds) => {
        if (!Number.isFinite(seconds)) return;
        const pct = encodeBase + Math.round(Math.min(1, Math.max(0, seconds / duration)) * encodeSpan);
        report(Math.min(98, pct), "Encoding video");
      },
      overlayFrames,
    );

    let renderError: unknown = null;
    if (overlayFrames && proc.stdin) {
      const stdin = proc.stdin;
      const frameBytes = ovW * ovH * 4;
      const stage = actorFrames ? "Animating characters" : "Animating weather";
      try {
        const merged = actorFrames ? mergeCast(input.cast, input.refColors) : [];
        const characterImages = await getCharacterCutouts(input.cast);
        const palette = PALETTES[scene.palette] ?? PALETTES.moonBlue;
        // Cartoon characters are drawn "on twos": a new character picture every
        // other frame, held for two frames, like hand-drawn animation. Drawing the
        // vector cast is the slowest part of a shot, so this saves about half of
        // it and still looks smooth at 24 frames a second.
        const holdEvery = 2;
        let heldRaw: Buffer | null = null;
        for (let i = 0; i < frames; i += 1) {
          if (signal?.aborted) throw new AppError(499, "Render cancelled.");
          const t = i / fps;
          let raw: Buffer;
          if (actorFrames) {
            if (!heldRaw || i % holdEvery === 0) {
              const svg = rigFrameSvg({
                width: ovW,
                height: ovH,
                time: t,
                duration,
                scene,
                cast: merged,
                characterImages,
                style: input.style,
                palette,
                seed: scene.seed,
              });
              heldRaw = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
              if (heldRaw.length !== frameBytes) {
                throw new AppError(500, "The local motion engine could not draw this shot. Try again.");
              }
            }
            // Weather still moves every frame, so each sent frame is its own copy.
            raw = particleSheet ? Buffer.from(heldRaw) : heldRaw;
            if (particleSheet) {
              blendOver(raw, particleSlice(particleSheet, i, fps, ovW, ovH), ovW * ovH);
            }
          } else {
            // Weather only: the transparent plate plus the particle window is the whole layer.
            raw = Buffer.from(particleSlice(particleSheet as ParticleSheet, i, fps, ovW, ovH));
          }
          // If ffmpeg has already stopped reading, its exit code explains why.
          const accepted = await writeFrame(stdin, raw);
          if (!accepted) break;
          if (i % 2 === 0 || i === frames - 1) {
            report(3 + Math.round((i / Math.max(1, frames - 1)) * 41), stage);
          }
        }
      } catch (error) {
        renderError = error;
      } finally {
        try {
          stdin.end();
        } catch {
          // ffmpeg already closed its input.
        }
      }
    }

    const result = await proc.done;
    if (renderError) throw renderError;
    const info = await stat(outputPath).catch(() => null);
    if (result.code !== 0 || !info || info.size === 0) {
      console.error("[kage] local clip render failed", result.stderr.slice(-900));
      await rm(outputPath, { force: true });
      throw new AppError(500, "The local motion engine could not render this shot. Try again.");
    }

    report(99, "Finalizing");
    return { id, filePath: outputPath, bytes: info.size };
  } catch (error) {
    await rm(outputPath, { force: true });
    if (error instanceof AppError) throw error;
    console.error("[kage] local clip error", error);
    throw new AppError(500, "The local motion engine could not render this shot. Try again.");
  } finally {
    releaseSlot?.();
    await rm(workDir, { recursive: true, force: true });
  }
}

/** Small helper kept for routes that want to write a tiny JSON sidecar next to a clip. */
export async function writeClipMeta(outputDir: string, id: string, meta: Record<string, unknown>): Promise<void> {
  await writeFile(path.join(outputDir, `${id}.json`), JSON.stringify(meta, null, 2), "utf8");
}

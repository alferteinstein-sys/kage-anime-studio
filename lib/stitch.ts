import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ffmpegStatic from "ffmpeg-static";
import { AppError } from "./errors";
import { buildFilmAudio, type AudioScene } from "./local/audio";
import { FPS } from "./models";
import { isPaletteKey } from "./style";
import type { CharacterSpec, CharacterVoice, DialogueLine, PaletteKey, TransitionKey } from "./types";

export interface StitchSceneMeta {
  id?: number;
  title: string;
  duration: number;
  shotType?: string;
  /** Timed dialogue for this shot (drives voices). */
  lines?: DialogueLine[];
  /** Animated actions in this shot (drive sound effects). */
  actors?: Array<{ char: number; action: string }>;
  weather?: string;
}

export interface StitchMeta {
  width?: number;
  height?: number;
  aspect?: string;
  quality?: string;
  style?: string;
  genre?: string;
  cast?: Array<{ name: string; role: CharacterSpec["role"]; voice?: CharacterVoice }>;
}

export interface StitchResult {
  id: string;
  url: string;
  mode: "copy" | "reencode" | "xfade";
  bytes: number;
  mood: PaletteKey;
  width: number;
  height: number;
  totalSeconds: number;
  title: string;
  scenes: StitchSceneMeta[];
}

const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || ffmpegStatic || "ffmpeg";
const CLIP_ID = /^clip_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only a short fade is used between shots, and only for a time-of-day change. Every other join is a hard cut. */
const XFADE: Record<TransitionKey, string> = {
  cut: "fade",
  fade: "fade",
};

function isTransition(value: unknown): value is TransitionKey {
  return value === "cut" || value === "fade";
}

interface FfmpegResult {
  code: number | null;
  stderr: string;
}

function runFfmpeg(args: string[]): Promise<FfmpegResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG_BIN, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-6000);
    });
    child.on("error", (error) => reject(error));
    child.on("close", (code) => resolve({ code, stderr }));
  });
}

/** Reads size and length from ffmpeg's input report (ffprobe is not bundled). */
async function probeVideo(filePath: string): Promise<{ width: number; height: number; duration: number } | null> {
  const result = await runFfmpeg(["-hide_banner", "-i", filePath]).catch(() => null);
  if (!result) return null;
  const text = result.stderr;
  const size = /,\s(\d{2,5})x(\d{2,5})[\s,]/.exec(text);
  const dur = /Duration:\s(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
  if (!size) return null;
  return {
    width: Number(size[1]),
    height: Number(size[2]),
    duration: dur ? Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]) : 0,
  };
}

function concatLine(filePath: string): string {
  return `file '${filePath.replace(/'/g, "'\\''")}'`;
}

/**
 * Joins locally rendered shots, adds automatic scene transitions, synthesizes
 * an original score and muxes both into one MP4. All work happens on this machine.
 */
export async function stitchClips(input: {
  videoIds: string[];
  title: string;
  totalSeconds: number;
  mood?: string;
  transitions?: unknown;
  durations?: unknown;
  transitionSeconds?: unknown;
  scenes?: StitchSceneMeta[];
  meta?: StitchMeta;
}): Promise<StitchResult> {
  const mood: PaletteKey = isPaletteKey(input.mood) ? input.mood : "moonBlue";
  const workDir = await mkdtemp(path.join(tmpdir(), "kage-stitch-"));
  const clipsDir = path.join(process.cwd(), ".data", "clips");
  const rendersDir = path.join(process.cwd(), ".data", "renders");
  const renderId = randomUUID();
  const outputPath = path.join(rendersDir, `${renderId}.mp4`);
  const joinedPath = path.join(workDir, "joined.mp4");
  const scorePath = path.join(workDir, "score.wav");

  try {
    const localClips: string[] = [];
    for (const id of input.videoIds) {
      if (!CLIP_ID.test(id)) throw new AppError(400, "One of the clips has an invalid id.");
      const filePath = path.join(clipsDir, `${id}.mp4`);
      const info = await stat(filePath).catch(() => null);
      if (!info || !info.isFile() || info.size === 0) {
        throw new AppError(
          409,
          "A rendered shot is missing from local storage. Retry the failed shot, then join the film again.",
        );
      }
      localClips.push(filePath);
    }

    await mkdir(rendersDir, { recursive: true });
    const count = localClips.length;
    // Probe every clip so the join uses the real on-disk durations and sizes.
    const probes = await Promise.all(localClips.map((file) => probeVideo(file)));
    const probe = probes[0];
    const width = probe?.width || (input.meta?.width ?? 1280);
    const height = probe?.height || (input.meta?.height ?? 720);
    const probedDurations = probes.map((p) => (p && p.duration > 0 ? p.duration : 0));

    // Quality control before export: every shot must exist, decode, and carry its duration.
    if (probes.some((p) => !p || p.duration <= 0)) {
      throw new AppError(400, "A rendered shot could not be read. Retry the failed shot, then join again.");
    }
    if (probedDurations.some((d, i) => {
      const planned = Array.isArray(input.durations) ? (input.durations as number[])[i] : d;
      return Math.abs(d - (planned ?? d)) > 1.5;
    })) {
      console.warn("[kage] shot duration differs from plan by more than 1.5s");
    }
    // Detect duplicate dialogue across shots.
    const allLines = (input.scenes ?? []).flatMap((s) => s.lines ?? []);
    const seen = new Set<string>();
    let duplicates = 0;
    for (const line of allLines) {
      const key = (line.text ?? "").trim().toLowerCase();
      if (!key) continue;
      if (seen.has(key)) duplicates += 1;
      seen.add(key);
    }
    if (duplicates > 0) {
      console.warn(`[kage] ${duplicates} duplicate dialogue line(s) detected across shots`);
    }


    const plannedDurations =
      Array.isArray(input.durations) &&
      input.durations.length === count &&
      input.durations.every((d) => typeof d === "number" && Number.isFinite(d) && d > 0)
        ? (input.durations as number[])
        : null;
    // Old plans may still carry slide, wipe, zoom or circle: all of them become a plain cut.
    const transitions: TransitionKey[] =
      Array.isArray(input.transitions) && input.transitions.length === count - 1
        ? input.transitions.map((t) => (t === "fade" ? "fade" : "cut"))
        : Array.from({ length: Math.max(0, count - 1) }, () => "cut" as TransitionKey);
    // A fade is only used when it is planned; otherwise shots are joined with a hard cut (no overlap).
    const fadeSeconds =
      typeof input.transitionSeconds === "number" && Number.isFinite(input.transitionSeconds)
        ? Math.min(1.2, Math.max(0.2, input.transitionSeconds))
        : 0.5;
    const overlap = transitions.some((t) => t === "fade") ? fadeSeconds : 0;

    // Build the whole soundtrack: music, per-character voices fitted to each line
    // window, and action sound effects placed at the real scene start times.
    const sceneDurations = input.scenes && input.scenes.length === count ? input.scenes.map((s) => s.duration) : plannedDurations;
    const sceneStarts: number[] = [];
    let cursor = 0;
    for (let i = 0; i < count; i += 1) {
      sceneStarts.push(Math.max(0, cursor - i * overlap));
      cursor += sceneDurations?.[i] ?? 0;
    }
    const audioScenes: AudioScene[] = Array.from({ length: count }, (_, i) => ({
      start: sceneStarts[i] ?? 0,
      duration: sceneDurations?.[i] ?? input.totalSeconds / Math.max(1, count),
      lines: input.scenes?.[i]?.lines,
      actors: input.scenes?.[i]?.actors,
      weather: input.scenes?.[i]?.weather,
    }));
    const soundtrack = await buildFilmAudio({
      totalSeconds: input.totalSeconds,
      mood,
      cast: input.meta?.cast ?? [],
      scenes: audioScenes,
    });
    await writeFile(scorePath, soundtrack);
    const scoreInfo = await stat(scorePath).catch(() => null);
    if (!scoreInfo || scoreInfo.size === 0) {
      throw new AppError(500, "The soundtrack could not be generated. Try joining again.");
    }

    let mode: "copy" | "reencode" | "xfade" = "reencode";
    let ok = false;

    // Durations used to place the cross-fades: the real clip lengths on disk, so
    // the fade offsets match what ffmpeg actually decodes (not the requested scene lengths).
    const joinDurations =
      probedDurations.length === count && probedDurations.every((d) => d > 0)
        ? probedDurations
        : plannedDurations;

    // Preferred path only when the plan asks for fades. With plain cuts the clips are
    // joined end to end with no overlap, so the film never slides or dissolves between shots.
    if (count > 1 && joinDurations && overlap > 0) {
      let accPath = localClips[0];
      let cumulative = joinDurations[0];
      let xfadeOk = true;
      for (let i = 1; i < count; i += 1) {
        const stepOut = path.join(workDir, `xf${i}.mp4`);
        const offset = Math.max(0, cumulative - overlap);
        const transition = XFADE[transitions[i - 1] ?? "fade"];
        // setpts first resets the timestamps; fps after it restores the constant rate xfade needs.
        const result = await runFfmpeg([
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-filter_threads",
          "1",
          "-filter_complex_threads",
          "1",
          "-threads",
          "1",
          "-i",
          accPath,
          "-threads",
          "1",
          "-i",
          localClips[i],
          "-filter_complex",
          `[0:v]setpts=PTS-STARTPTS,fps=${FPS},format=yuv420p[v0];` +
            `[1:v]setpts=PTS-STARTPTS,fps=${FPS},format=yuv420p[v1];` +
            `[v0][v1]xfade=transition=${transition}:duration=${overlap}:offset=${offset.toFixed(3)}[x]`,
          "-map",
          "[x]",
          "-an",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-x264-params",
          "rc-lookahead=0:sync-lookahead=0",
          "-crf",
          "17",
          "-profile:v",
          "high",
          "-pix_fmt",
          "yuv420p",
          "-threads",
          "1",
          "-r",
          String(FPS),
          stepOut,
        ]);
        const stepInfo = result.code === 0 ? await stat(stepOut).catch(() => null) : null;
        if (result.code !== 0 || !stepInfo || stepInfo.size === 0) {
          xfadeOk = false;
          console.warn("[kage] transition join failed, falling back to straight join", result.stderr.slice(-500));
          await rm(stepOut, { force: true });
          break;
        }
        accPath = stepOut;
        // Track the running output length (each transition overlaps by `overlap` seconds).
        cumulative = cumulative + joinDurations[i] - overlap;
      }
      if (xfadeOk) {
        const result = await runFfmpeg([
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-i",
          accPath,
          "-i",
          scorePath,
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-ar",
          "44100",
          "-ac",
          "2",
          "-t",
          input.totalSeconds.toFixed(3),
          "-movflags",
          "+faststart",
          outputPath,
        ]);
        const info = result.code === 0 ? await stat(outputPath).catch(() => null) : null;
        if (result.code === 0 && info && info.size > 0) {
          ok = true;
          mode = "xfade";
        } else {
          console.warn("[kage] final mux after transitions failed, falling back to straight join", result.stderr.slice(-500));
          await rm(outputPath, { force: true });
        }
      }
    }

    // Fallback: straight stream-copy join, then add the score.
    if (!ok) {
      const listPath = path.join(workDir, "clips.txt");
      await writeFile(listPath, `${localClips.map(concatLine).join("\n")}\n`, "utf8");
      const concatBase = [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        listPath,
      ];
      mode = "copy";
      let result = await runFfmpeg([...concatBase, "-an", "-c:v", "copy", joinedPath]);
      let joinedSize = result.code === 0 ? (await stat(joinedPath).catch(() => null))?.size ?? 0 : 0;

      if (result.code !== 0 || joinedSize === 0) {
        console.warn("[kage] local stream-copy join failed, re-encoding", result.stderr.slice(-500));
        await rm(joinedPath, { force: true });
        mode = "reencode";
        result = await runFfmpeg([
          ...concatBase,
          "-an",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-x264-params",
          "rc-lookahead=0:sync-lookahead=0",
          "-crf",
          "20",
          "-pix_fmt",
          "yuv420p",
          "-threads",
          "2",
          joinedPath,
        ]);
        joinedSize = result.code === 0 ? (await stat(joinedPath).catch(() => null))?.size ?? 0 : 0;
      }
      if (result.code !== 0 || joinedSize === 0) {
        throw new AppError(500, "Could not join the rendered shots. Try joining again.");
      }

      result = await runFfmpeg([
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-filter_complex_threads",
        "1",
        "-i",
        joinedPath,
        "-i",
        scorePath,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-ar",
        "44100",
        "-ac",
        "2",
        "-shortest",
        "-movflags",
        "+faststart",
        outputPath,
      ]);

      const info = result.code === 0 ? await stat(outputPath).catch(() => null) : null;
      if (result.code !== 0 || !info || info.size === 0) {
        console.error("[kage] local final mux failed", result.stderr.slice(-800));
        await rm(outputPath, { force: true });
        throw new AppError(500, "Could not add the soundtrack to the final film. Try joining again.");
      }
    }

    const info = await stat(outputPath).catch(() => null);
    if (!info || info.size === 0) {
      throw new AppError(500, "Could not write the final film. Try joining again.");
    }
    const finalProbe = await probeVideo(outputPath);
    const finalSeconds = finalProbe?.duration && finalProbe.duration > 0 ? Number(finalProbe.duration.toFixed(2)) : input.totalSeconds;
    const finalWidth = finalProbe?.width || width;
    const finalHeight = finalProbe?.height || height;

    const sceneList: StitchSceneMeta[] =
      input.scenes && input.scenes.length === count
        ? input.scenes.map((s, i) => ({
            id: i + 1,
            title: typeof s.title === "string" && s.title.trim() ? s.title.slice(0, 100) : `Shot ${i + 1}`,
            duration:
              plannedDurations?.[i] ??
              (typeof s.duration === "number" && Number.isFinite(s.duration) ? s.duration : 0),
            shotType: typeof s.shotType === "string" ? s.shotType.slice(0, 100) : undefined,
          }))
        : (plannedDurations ?? []).map((duration, i) => ({ id: i + 1, title: `Shot ${i + 1}`, duration }));

    const metadata = {
      id: renderId,
      title: input.title,
      videoIds: input.videoIds,
      totalSeconds: finalSeconds,
      requestedSeconds: input.totalSeconds,
      bytes: info.size,
      width: finalWidth,
      height: finalHeight,
      fps: FPS,
      aspect: input.meta?.aspect,
      quality: input.meta?.quality,
      style: input.meta?.style,
      genre: input.meta?.genre,
      cast: input.meta?.cast,
      scenes: sceneList,
      mode,
      mood,
      engine: "KAGE Local Engine",
      createdAt: new Date().toISOString(),
    };
    await writeFile(`${outputPath}.json`, JSON.stringify(metadata, null, 2), "utf8");

    return {
      id: renderId,
      url: `/api/renders/${renderId}`,
      mode,
      bytes: info.size,
      mood,
      width: finalWidth,
      height: finalHeight,
      totalSeconds: finalSeconds,
      title: input.title,
      scenes: sceneList,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

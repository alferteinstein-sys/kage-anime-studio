import { spawn } from "node:child_process";
import { mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import ffmpegStatic from "ffmpeg-static";
import { NextRequest } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { streamLocalFile } from "@/lib/local/stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const RENDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FFMPEG_BIN = process.env.FFMPEG_PATH?.trim() || ffmpegStatic || "ffmpeg";
const EXPORT_RES = [720, 1080];

function targetHeight(res: number, sourceWidth: number, sourceHeight: number): number {
  const portrait = sourceHeight > sourceWidth;
  if (res === 720) return portrait ? 1280 : 720;
  if (res === 1080) return portrait ? 1920 : 1080;
  return 0;
}

function safeBase(title: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase()
    .slice(0, 60);
  return base || "kage-film";
}

interface RenderMeta {
  title?: string;
  width?: number;
  height?: number;
}

async function readRenderMeta(rendersDir: string, id: string): Promise<RenderMeta> {
  try {
    const raw = await readFile(path.join(rendersDir, `${id}.mp4.json`), "utf8");
    const parsed = JSON.parse(raw) as RenderMeta;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function probeVideo(filePath: string): Promise<{ width: number; height: number } | null> {
  const result = await runFfmpeg(["-hide_banner", "-i", filePath]).catch(() => null);
  const size = result ? /,\s(\d{2,5})x(\d{2,5})[\s,]/.exec(result.stderr) : null;
  return size ? { width: Number(size[1]), height: Number(size[2]) } : null;
}

const pendingExports = new Map<string, Promise<void>>();

function runFfmpeg(args: string[]): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG_BIN, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    child.on("error", (error) => reject(error));
    child.on("close", (code) => resolve({ code, stderr }));
  });
}

async function ensureExport(sourcePath: string, targetPath: string, height: number): Promise<void> {
  const existing = await stat(targetPath).catch(() => null);
  if (existing && existing.isFile() && existing.size > 0) return;
  const inFlight = pendingExports.get(targetPath);
  if (inFlight) return inFlight;

  const job = (async () => {
    const partial = `${targetPath}.part.mp4`;
    const result = await runFfmpeg([
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      sourcePath,
      "-vf",
      `scale=-2:${height}:flags=lanczos,unsharp=5:5:0.5:3:3:0`,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "copy",
      "-movflags",
      "+faststart",
      partial,
    ]);
    const info = result.code === 0 ? await stat(partial).catch(() => null) : null;
    if (result.code !== 0 || !info || info.size === 0) {
      await rm(partial, { force: true });
      console.error("[kage] export transcode failed", result.stderr.slice(-600));
      throw new AppError(500, "Could not export this film at that size. Try again.");
    }
    await rename(partial, targetPath);
  })();

  pendingExports.set(targetPath, job);
  try {
    await job;
  } finally {
    pendingExports.delete(targetPath);
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!RENDER_ID.test(id)) {
      throw new AppError(400, "Invalid render id.");
    }

    const rendersDir = path.join(process.cwd(), ".data", "renders");
    const sourcePath = path.join(rendersDir, `${id}.mp4`);
    const meta = await readRenderMeta(rendersDir, id);
    const title = meta.title || "KAGE film";
    const base = safeBase(title);

    const resParam = Number(request.nextUrl.searchParams.get("res"));
    const download = request.nextUrl.searchParams.get("download") === "1";
    const sourceInfo = await stat(sourcePath).catch(() => null);
    if (!sourceInfo || !sourceInfo.isFile()) {
      throw new AppError(404, "This video file is not on disk. Render the film again.");
    }
    const sourceProbe = meta.width && meta.height ? { width: meta.width, height: meta.height } : await probeVideo(sourcePath);
    const wantedHeight =
      EXPORT_RES.includes(resParam) && sourceProbe ? targetHeight(resParam, sourceProbe.width, sourceProbe.height) : 0;

    let filePath = sourcePath;
    let filename = `${base}.mp4`;
    if (
      wantedHeight > 0 &&
      sourceProbe &&
      Math.abs(sourceProbe.height - wantedHeight) >= 8 &&
      !(resParam === 1080 && Math.min(sourceProbe.width, sourceProbe.height) > 1080)
    ) {
      await mkdir(rendersDir, { recursive: true });
      filePath = path.join(rendersDir, `${id}-r${resParam}.mp4`);
      await ensureExport(sourcePath, filePath, wantedHeight);
      filename = `${base}-${resParam}p.mp4`;
    }

    return await streamLocalFile(request, filePath, "video/mp4", download ? filename : undefined);
  } catch (error) {
    return errorResponse(error);
  }
}

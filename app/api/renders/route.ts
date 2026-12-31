import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RENDER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RenderMeta {
  id?: string;
  title?: string;
  totalSeconds?: number;
  bytes?: number;
  width?: number;
  height?: number;
  aspect?: string;
  quality?: string;
  style?: string;
  genre?: string;
  mood?: string;
  mode?: string;
  cast?: Array<{ name: string; role: string }>;
  scenes?: Array<{ id?: number; title: string; duration: number; shotType?: string }>;
  createdAt?: string;
}

export async function GET() {
  try {
    const rendersDir = path.join(process.cwd(), ".data", "renders");
    const entries = await readdir(rendersDir).catch(() => [] as string[]);
    const ids = new Set<string>();
    for (const name of entries) {
      if (!name.endsWith(".mp4.json")) continue;
      const id = name.slice(0, -".mp4.json".length);
      if (RENDER_ID.test(id)) ids.add(id);
    }

    const items = [];
    for (const id of ids) {
      try {
        const raw = await readFile(path.join(rendersDir, `${id}.mp4.json`), "utf8");
        const meta = JSON.parse(raw) as RenderMeta;
        const info = await stat(path.join(rendersDir, `${id}.mp4`)).catch(() => null);
        if (!info || !info.isFile() || info.size === 0) continue;
        items.push({
          id,
          title: meta.title || "KAGE film",
          url: `/api/renders/${id}`,
          downloadUrl: `/api/renders/${id}?download=1`,
          totalSeconds: meta.totalSeconds ?? 0,
          bytes: info.size,
          width: meta.width ?? 0,
          height: meta.height ?? 0,
          aspect: meta.aspect ?? (meta.height && meta.width && meta.height > meta.width ? "9:16" : "16:9"),
          quality: meta.quality ?? (meta.height && meta.height >= 1080 ? "cinematic" : "standard"),
          style: meta.style,
          genre: meta.genre,
          mood: meta.mood,
          mode: meta.mode,
          cast: Array.isArray(meta.cast) ? meta.cast : [],
          scenes: Array.isArray(meta.scenes) ? meta.scenes : [],
          createdAt: meta.createdAt || info.mtime.toISOString(),
        });
      } catch {
        // Skip a broken sidecar; other films still list.
      }
    }
    items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return NextResponse.json({ renders: items.slice(0, 40) });
  } catch (error) {
    return errorResponse(error);
  }
}

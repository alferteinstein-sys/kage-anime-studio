import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { ROLES } from "@/lib/local/validate";
import { stitchClips, type StitchMeta, type StitchSceneMeta } from "@/lib/stitch";
import type { CharacterSpec, CharacterVoice, DialogueLine } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const CLIP_ID = /^clip_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function shortText(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : undefined;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

    const videoIds = body?.videoIds;
    if (
      !Array.isArray(videoIds) ||
      videoIds.length === 0 ||
      videoIds.length > 10 ||
      !videoIds.every((id) => typeof id === "string" && CLIP_ID.test(id))
    ) {
      throw new AppError(400, "Send between 1 and 10 locally rendered clip ids.");
    }

    const totalSeconds = body?.totalSeconds;
    if (
      typeof totalSeconds !== "number" ||
      !Number.isFinite(totalSeconds) ||
      totalSeconds <= 0 ||
      totalSeconds > 120
    ) {
      throw new AppError(400, "The final film must be no longer than 120 seconds.");
    }

    const title = shortText(body?.title, 100) || "KAGE film";
    const mood = typeof body?.mood === "string" ? body.mood : undefined;

    const rawScenes = body?.scenes;
    const scenes: StitchSceneMeta[] | undefined =
      Array.isArray(rawScenes) && rawScenes.length === videoIds.length
        ? rawScenes.map((item, index) => {
            const s = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
            const duration = typeof s.duration === "number" && Number.isFinite(s.duration) && s.duration > 0 ? s.duration : 0;
            const lines: DialogueLine[] = Array.isArray(s.lines)
              ? s.lines
                  .slice(0, 8)
                  .map((item) => (item && typeof item === "object" ? (item as Record<string, unknown>) : {}))
                  .filter((l) => typeof l.text === "string" && l.text.trim())
                  .map((l) => ({
                    char: typeof l.char === "number" ? Math.max(0, Math.min(4, Math.floor(l.char))) : 0,
                    text: String(l.text).slice(0, 240),
                    start: typeof l.start === "number" && Number.isFinite(l.start) ? Math.max(0, l.start) : 0.6,
                    end: typeof l.end === "number" && Number.isFinite(l.end) ? Math.max(1, l.end) : 2.4,
                  }))
              : [];
            const actors = Array.isArray(s.actors)
              ? s.actors
                  .slice(0, 5)
                  .map((item) => (item && typeof item === "object" ? (item as Record<string, unknown>) : {}))
                  .filter((a) => typeof a.action === "string")
                  .map((a) => ({ char: typeof a.char === "number" ? a.char : 0, action: String(a.action) }))
              : [];
            return {
              id: index + 1,
              title: shortText(s.title, 100) || `Shot ${index + 1}`,
              duration,
              shotType: shortText(s.shotType, 100),
              lines,
              actors,
              weather: shortText(s.weather, 16),
            };
          })
        : undefined;

    const rawMeta = (body?.meta && typeof body.meta === "object" ? body.meta : {}) as Record<string, unknown>;
    const rawCast = Array.isArray(rawMeta.cast) ? rawMeta.cast.slice(0, 5) : [];
    const meta: StitchMeta = {
      width: typeof rawMeta.width === "number" ? rawMeta.width : undefined,
      height: typeof rawMeta.height === "number" ? rawMeta.height : undefined,
      aspect: shortText(rawMeta.aspect, 8),
      quality: shortText(rawMeta.quality, 16),
      style: shortText(rawMeta.style, 16),
      genre: shortText(rawMeta.genre, 40),
      cast: rawCast
        .map((c) => {
          const item = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
          const roleText = shortText(item.role, 12);
          const role: CharacterSpec["role"] =
            roleText && (ROLES as string[]).includes(roleText) ? (roleText as CharacterSpec["role"]) : "ally";
          const rawVoice = (item.voice && typeof item.voice === "object" ? item.voice : null) as Record<string, unknown> | null;
          const voice: CharacterVoice | undefined = rawVoice
            ? {
                variant: typeof rawVoice.variant === "string" ? rawVoice.variant : "en-us+m3",
                pitch: typeof rawVoice.pitch === "number" ? rawVoice.pitch : 44,
                speed: typeof rawVoice.speed === "number" ? rawVoice.speed : 158,
              }
            : undefined;
          return { name: shortText(item.name, 24) || "Character", role, voice };
        })
        .filter(Boolean),
    };

    const result = await stitchClips({
      videoIds: videoIds as string[],
      title,
      totalSeconds,
      mood,
      transitions: body?.transitions,
      durations: body?.durations,
      transitionSeconds: body?.transitionSeconds,
      scenes,
      meta,
    });

    return NextResponse.json({
      ...result,
      title,
      downloadUrl: `${result.url}?download=1`,
    });
  } catch (error) {
    return errorResponse(error);
  }
}

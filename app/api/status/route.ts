import os from "node:os";
import { NextResponse } from "next/server";
import { renderConcurrency } from "@/lib/local/motion";
import { BRAIN_NAME, ENGINE_NAME, FPS, MOTION_NAME, PAINTER_NAME, RIG_NAME } from "@/lib/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const cores = os.cpus()?.length ?? 2;
  const totalMemMb = Math.round(os.totalmem() / (1024 * 1024));
  const fast1080p = cores >= 4 && totalMemMb >= 7000;
  return NextResponse.json({
    ready: true,
    engine: ENGINE_NAME,
    brain: BRAIN_NAME,
    painter: PAINTER_NAME,
    motion: MOTION_NAME,
    rig: RIG_NAME,
    fps: FPS,
    cores,
    totalMemMb,
    fast1080p,
    recommendedQuality: fast1080p ? "cinematic" : "standard",
    renderConcurrency: renderConcurrency(),
  });
}

import os from "node:os";
import { NextResponse } from "next/server";
import { memoryAvailableMb, memoryLimitMb, memoryUsedMb } from "@/lib/local/memory";
import { renderConcurrency } from "@/lib/local/motion";
import { BRAIN_NAME, ENGINE_NAME, FPS, MOTION_NAME, PAINTER_NAME, RIG_NAME } from "@/lib/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const cores = os.cpus()?.length ?? 2;
  const totalMemMb = Math.round(os.totalmem() / (1024 * 1024));
  // The container limit is what the render can actually use; the host total is shown for reference only.
  const limitMb = memoryLimitMb();
  const usedMb = memoryUsedMb();
  const availableMb = memoryAvailableMb();
  // 1080p renders work on any machine, but they are fast only with enough cores and memory.
  const fast1080p = cores >= 4 && limitMb >= 7000;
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
    memoryLimitMb: limitMb,
    memoryUsedMb: usedMb,
    memoryAvailableMb: availableMb,
    fast1080p,
    recommendedQuality: fast1080p ? "cinematic" : "standard",
    renderConcurrency: renderConcurrency(),
  });
}

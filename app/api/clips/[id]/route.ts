import path from "node:path";
import { stat } from "node:fs/promises";
import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CLIP_ID = /^clip_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!CLIP_ID.test(id)) {
      throw new AppError(400, "Invalid clip id.");
    }
    const filePath = path.join(process.cwd(), ".data", "clips", `${id}.mp4`);
    const info = await stat(filePath).catch(() => null);
    if (!info || !info.isFile() || info.size === 0) {
      return NextResponse.json({
        id,
        status: "failed",
        progress: null,
        error: { message: "This rendered shot is not on local disk. Retry the shot." },
      });
    }
    return NextResponse.json({ id, status: "completed", progress: 100, error: null });
  } catch (error) {
    return errorResponse(error);
  }
}

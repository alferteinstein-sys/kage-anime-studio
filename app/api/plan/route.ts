import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { createFilmPlan } from "@/lib/plan";
import { isValidDuration } from "@/lib/schedule";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as
      | { prompt?: unknown; duration?: unknown }
      | null;

    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    const duration = body?.duration;
    const variationRaw = (body as { variation?: unknown } | null)?.variation;
    const variation = typeof variationRaw === "number" && Number.isFinite(variationRaw) ? Math.floor(variationRaw) : 0;
    const styleRaw = (body as { style?: unknown } | null)?.style;
    const style = typeof styleRaw === "string" && styleRaw.trim() ? styleRaw.trim() : undefined;

    if (prompt.length < 8) {
      throw new AppError(400, "Describe your story in at least 8 characters.");
    }
    if (prompt.length > 1200) {
      throw new AppError(400, "Keep the story idea under 1,200 characters.");
    }
    if (!isValidDuration(duration)) {
      throw new AppError(400, "Choose a length from 8 to 120 seconds in steps of 4.");
    }

    const result = await createFilmPlan({ prompt, duration, variation, style });
    return NextResponse.json(result);
  } catch (error) {
    return errorResponse(error);
  }
}

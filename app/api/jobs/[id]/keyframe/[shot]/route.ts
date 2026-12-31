import { NextRequest } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { jobKeyframePath } from "@/lib/local/jobs";
import { streamLocalFile } from "@/lib/local/stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; shot: string }> },
) {
  try {
    const { id, shot } = await context.params;
    const shotId = Number(shot);
    if (!JOB_ID.test(id) || !Number.isInteger(shotId) || shotId < 1 || shotId > 10) {
      throw new AppError(400, "Invalid keyframe request.");
    }
    return await streamLocalFile(request, jobKeyframePath(id, shotId), "image/jpeg");
  } catch (error) {
    return errorResponse(error);
  }
}

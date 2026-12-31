import path from "node:path";
import { NextRequest } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { streamLocalFile } from "@/lib/local/stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CLIP_ID = /^clip_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    if (!CLIP_ID.test(id)) {
      throw new AppError(400, "Invalid clip id.");
    }
    const filePath = path.join(process.cwd(), ".data", "clips", `${id}.mp4`);
    return await streamLocalFile(request, filePath, "video/mp4");
  } catch (error) {
    return errorResponse(error);
  }
}

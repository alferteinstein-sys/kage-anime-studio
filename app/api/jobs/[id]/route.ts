import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/errors";
import { getJob } from "@/lib/local/jobs";
import { memoryTrace } from "@/lib/local/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    return NextResponse.json({ job: getJob(id), memory: memoryTrace() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}

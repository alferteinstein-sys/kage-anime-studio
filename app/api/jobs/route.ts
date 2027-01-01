import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { warmFilmVoices } from "@/lib/local/audio";
import { createJob, ensureJobs, listJobs } from "@/lib/local/jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_REFERENCE_BYTES = 10 * 1024 * 1024;
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    ensureJobs();
    return NextResponse.json({ jobs: listJobs() }, { headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const form = await request.formData().catch(() => {
      throw new AppError(400, "The film data could not be read. Try again.");
    });
    const reference = form.get("reference");
    if (!(reference instanceof File)) {
      throw new AppError(400, "Add a reference image before rendering.");
    }
    if (!reference.type.startsWith("image/")) {
      throw new AppError(400, "The reference must be a PNG, JPG or WebP image.");
    }
    if (reference.size === 0) {
      throw new AppError(400, "The reference image is empty.");
    }
    if (reference.size > MAX_REFERENCE_BYTES) {
      throw new AppError(400, "The reference image is too large. Use an image under 10 MB.");
    }

    const planRaw = form.get("plan");
    let plan: unknown = null;
    if (typeof planRaw === "string") {
      try {
        plan = JSON.parse(planRaw);
      } catch {
        throw new AppError(400, "The film plan is not valid. Plan the film again.");
      }
    }

    const job = await createJob({
      plan,
      aspect: form.get("aspect"),
      quality: form.get("quality"),
      reference: Buffer.from(await reference.arrayBuffer()),
    });
    // While the first shot is still drawing, speak the film's lines in the background.
    // The voice work is the slow part of a film on a small server, and one shot plus the
    // voice worker fits in memory together. The join at the end then reuses them.
    const film = job.plan;
    void warmFilmVoices({
      totalSeconds: film.scenes.reduce((sum, scene) => sum + scene.duration, 0),
      mood: film.mood,
      cast: film.cast,
      scenes: film.scenes.map((scene) => ({
        start: 0,
        duration: scene.duration,
        lines: scene.lines ?? [],
      })),
    });
    return NextResponse.json({ job }, { status: 201, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse } from "@/lib/errors";
import { createJob, ensureJobs, listJobs } from "@/lib/local/jobs";
import { createFilmPlan } from "@/lib/plan";
import { isValidDuration } from "@/lib/schedule";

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

    // The browser sends the sample reference as a flag, so it can queue the film
    // with one fast request. The server reads the same sample image from disk.
    let referenceBuffer: Buffer;
    const reference = form.get("reference");
    if (reference instanceof File) {
      if (!reference.type.startsWith("image/")) {
        throw new AppError(400, "The reference must be a PNG, JPG or WebP image.");
      }
      if (reference.size === 0) {
        throw new AppError(400, "The reference image is empty.");
      }
      if (reference.size > MAX_REFERENCE_BYTES) {
        throw new AppError(400, "The reference image is too large. Use an image under 10 MB.");
      }
      referenceBuffer = Buffer.from(await reference.arrayBuffer());
    } else if (form.get("sampleReference") === "1") {
      try {
        referenceBuffer = await readFile(path.join(process.cwd(), "public", "reference.jpg"));
      } catch {
        throw new AppError(400, "Add a reference image before rendering.");
      }
    } else {
      throw new AppError(400, "Add a reference image before rendering.");
    }

    // The storyboard can be planned right here, so the film is queued in the same
    // request even if the phone puts the page to sleep a moment later.
    const planRaw = form.get("plan");
    let plan: unknown = null;
    if (typeof planRaw === "string" && planRaw.trim()) {
      try {
        plan = JSON.parse(planRaw);
      } catch {
        throw new AppError(400, "The film plan is not valid. Plan the film again.");
      }
    } else {
      const promptRaw = form.get("prompt");
      const prompt = typeof promptRaw === "string" ? promptRaw.trim() : "";
      const duration = Number(form.get("duration"));
      const variationRaw = Number(form.get("variation"));
      const variation = Number.isFinite(variationRaw) ? Math.floor(variationRaw) : 0;
      const styleRaw = form.get("style");
      const style = typeof styleRaw === "string" && styleRaw.trim() && styleRaw.trim() !== "auto" ? styleRaw.trim() : undefined;
      if (prompt.length < 8) {
        throw new AppError(400, "Describe your story in at least 8 characters.");
      }
      if (prompt.length > 1200) {
        throw new AppError(400, "Keep the story idea under 1,200 characters.");
      }
      if (!isValidDuration(duration)) {
        throw new AppError(400, "Choose a length from 8 to 120 seconds in steps of 4.");
      }
      const planned = await createFilmPlan({ prompt, duration, variation, style });
      plan = planned.plan;
    }

    // Silent mode: drop every spoken line so no voices are made and mouths stay shut.
    if (form.get("talk") !== "1" && plan && typeof plan === "object") {
      const planObj = plan as { scenes?: unknown };
      if (Array.isArray(planObj.scenes)) {
        planObj.scenes = planObj.scenes.map((scene) =>
          scene && typeof scene === "object" ? { ...(scene as object), dialogue: "", lines: [] } : scene,
        );
      }
    }

    const job = await createJob({
      plan,
      aspect: form.get("aspect"),
      quality: form.get("quality"),
      reference: referenceBuffer,
    });
    return NextResponse.json({ job }, { status: 201, headers: NO_STORE });
  } catch (error) {
    return errorResponse(error);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { AppError, errorResponse, formText } from "@/lib/errors";
import { paintKeyframe } from "@/lib/local/painter";
import { parseScene } from "@/lib/local/validate";
import { videoTarget } from "@/lib/models";
import type { Aspect, Quality } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_REFERENCE_BYTES = 10 * 1024 * 1024;

export async function POST(request: NextRequest) {
  try {
    const form = await request.formData();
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

    const aspectField = formText(form, "aspect", 8);
    const qualityField = formText(form, "quality", 16);
    if (aspectField !== "16:9" && aspectField !== "9:16") {
      throw new AppError(400, "Aspect ratio must be 16:9 or 9:16.");
    }
    if (qualityField !== "standard" && qualityField !== "cinematic") {
      throw new AppError(400, "Quality must be standard or cinematic.");
    }

    const scene = parseScene(form.get("scene"));
    const target = videoTarget(aspectField as Aspect, qualityField as Quality);
    const referenceBuffer = Buffer.from(await reference.arrayBuffer());
    const painted = await paintKeyframe(
      referenceBuffer,
      scene,
      { width: target.width, height: target.height },
      {
        story: formText(form, "story", 400),
        mood: formText(form, "mood", 40),
        title: formText(form, "title", 100),
      },
    );
    const frame = painted.image;

    return new NextResponse(new Uint8Array(frame), {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(frame.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

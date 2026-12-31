import path from "node:path";
import { NextRequest } from "next/server";
import { AppError, errorResponse, formText } from "@/lib/errors";
import { extractReferenceColors, type RefColors } from "@/lib/local/colors";
import { renderLocalClip } from "@/lib/local/motion";
import { ANIM_STYLES, parseCast, parseScene } from "@/lib/local/validate";
import { FPS, MOTION_NAME, RIG_NAME, TRANSITION_SECONDS, videoTarget } from "@/lib/models";
import type { AnimStyle, Aspect, Quality } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_KEYFRAME_BYTES = 20 * 1024 * 1024;
const MAX_REFERENCE_BYTES = 10 * 1024 * 1024;

function ndjson(obj: unknown): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(obj)}\n`);
}

export async function POST(request: NextRequest) {
  try {
    const form = await request.formData();
    const image = form.get("image");
    if (!(image instanceof File)) {
      throw new AppError(400, "This shot has no keyframe to animate.");
    }
    if (!image.type.startsWith("image/")) {
      throw new AppError(400, "The keyframe must be an image.");
    }
    if (image.size === 0 || image.size > MAX_KEYFRAME_BYTES) {
      throw new AppError(400, "The keyframe is empty or too large.");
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
    const cast = parseCast(form.get("cast"));
    const styleField = formText(form, "style", 16) as AnimStyle;
    const style: AnimStyle = ANIM_STYLES.includes(styleField) ? styleField : "anime";
    const target = videoTarget(aspectField as Aspect, qualityField as Quality);
    const isFirst = formText(form, "isFirst", 1) === "1";
    const isLast = formText(form, "isLast", 1) === "1";
    const padField = Number(formText(form, "pad", 8));
    const tailPad = isFirst
      ? 0
      : Number.isFinite(padField) && padField > 0
        ? Math.min(1.2, padField)
        : TRANSITION_SECONDS;

    const keyframe = Buffer.from(await image.arrayBuffer());

    let refColors: RefColors | null = null;
    const reference = form.get("reference");
    if (reference instanceof File && reference.size > 0 && reference.size <= MAX_REFERENCE_BYTES) {
      refColors = await extractReferenceColors(Buffer.from(await reference.arrayBuffer()));
    }

    const outputDir = path.join(process.cwd(), ".data", "clips");
    const signal = request.signal;
    const encoder = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        const send = (payload: unknown) => {
          if (closed) return;
          try {
            controller.enqueue(ndjson(payload));
          } catch {
            closed = true;
          }
        };
        let lastProgress = -10;
        let lastAt = 0;
        try {
          const result = await renderLocalClip({
            keyframe,
            scene,
            cast,
            refColors,
            style,
            width: target.width,
            height: target.height,
            fps: FPS,
            isFirst,
            isLast,
            tailPad,
            outputDir,
            signal,
            onProgress: (progress, stage) => {
              const now = Date.now();
              if (progress - lastProgress >= 1 || now - lastAt > 350) {
                lastProgress = progress;
                lastAt = now;
                send({ type: "progress", progress, stage });
              }
            },
          });
          send({
            type: "done",
            id: result.id,
            bytes: result.bytes,
            seconds: scene.duration + tailPad,
            size: target.size,
            model: `${MOTION_NAME} + ${RIG_NAME}`,
          });
        } catch (error) {
          if (!signal.aborted) {
            const message =
              error instanceof AppError
                ? error.message
                : "The local motion engine could not render this shot. Try again.";
            if (!(error instanceof AppError)) console.error("[kage] clip stream error", error);
            send({ type: "error", error: message });
          }
        } finally {
          closed = true;
          try {
            controller.close();
          } catch {
            // The browser already closed the stream.
          }
        }
      },
    });

    return new Response(encoder, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

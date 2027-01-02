import type { Aspect, Quality } from "./types";

export const FPS = 20;
export const TRANSITION_SECONDS = 0.5;

export interface VideoTarget {
  width: number;
  height: number;
  size: string;
}

export function videoTarget(aspect: Aspect, quality: Quality): VideoTarget {
  const cinematic = quality === "cinematic";

  if (aspect === "9:16") {
    return cinematic
      ? { width: 1080, height: 1920, size: "1080x1920" }
      : { width: 720, height: 1280, size: "720x1280" };
  }

  return cinematic
    ? { width: 1920, height: 1080, size: "1920x1080" }
    : { width: 1280, height: 720, size: "1280x720" };
}

export const ENGINE_NAME = "KAGE Local Engine";
export const BRAIN_NAME = "KAGE Director Brain";
export const PAINTER_NAME = "KAGE Frame Painter";
export const MOTION_NAME = "KAGE Motion Engine";
export const RIG_NAME = "KAGE 2D Character Rig";

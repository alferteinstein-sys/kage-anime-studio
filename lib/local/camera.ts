import type { FilmScene, ShotKey } from "../types";

/** Camera views used inside one shot. Each cut changes both the backdrop zoom and the character layout. */
export type ShotView = "wide" | "medium" | "action" | "closeup";

export interface ShotSegment {
  /** Seconds from the start of the clip. */
  start: number;
  end: number;
  view: ShotView;
  /** Backdrop zoom at the start and end of the segment (relative to the 1.25x pre-scaled frame). */
  z0: number;
  z1: number;
  /** Focus point of the zoom, 0..1 of the frame width and height. */
  fx: number;
  fy: number;
  /** Horizontal drift of the focus during the segment, -1..1 of the free pan room. */
  pan: number;
}

const VIEW_ZOOM: Record<ShotView, { z0: number; z1: number; fy: number }> = {
  wide: { z0: 1.0, z1: 1.07, fy: 0.55 },
  medium: { z0: 1.12, z1: 1.2, fy: 0.5 },
  action: { z0: 1.18, z1: 1.28, fy: 0.48 },
  closeup: { z0: 1.32, z1: 1.42, fy: 0.48 },
};

const SLOT_X: Record<string, number> = {
  farLeft: 0.12,
  left: 0.29,
  center: 0.5,
  right: 0.71,
  farRight: 0.88,
};

const MULTI_VIEWS: Record<number, ShotView[][]> = {
  8: [
    ["wide", "medium"],
    ["wide", "closeup"],
    ["medium", "closeup"],
    ["action", "wide"],
    ["medium", "action"],
  ],
  12: [
    ["wide", "medium", "closeup"],
    ["wide", "closeup", "wide"],
    ["medium", "closeup", "action"],
    ["wide", "action", "closeup"],
    ["medium", "wide", "closeup"],
    ["action", "medium", "closeup"],
  ],
};

function singleView(shotKey: ShotKey): ShotView {
  switch (shotKey) {
    case "closeup":
      return "closeup";
    case "medium":
    case "detail":
      return "medium";
    case "action":
    case "finale":
    case "silhouette":
      return "action";
    default:
      return "wide";
  }
}

function focusX(scene: FilmScene): number {
  if (!scene.actors.length) return 0.5;
  const xs = scene.actors.map((a) => SLOT_X[a.slot] ?? 0.5);
  const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
  return Math.min(0.66, Math.max(0.34, 0.5 + (mean - 0.5) * 0.65));
}

/**
 * Splits a shot into one or more camera angles. A 4 s shot keeps one view; an
 * 8 s shot gets two views and a 12 s shot gets three, with hard cuts inside the
 * same shot. The last segment also covers the extra cross-fade tail.
 */
export function shotSegments(scene: FilmScene, clipDuration: number): ShotSegment[] | null {
  if (!scene.actors.length || scene.duration <= 0) return null;
  const fx = focusX(scene);
  const shotLength = scene.duration;
  const views = MULTI_VIEWS[shotLength] ?? null;
  const sequence: ShotView[] = views
    ? views[Math.abs(scene.seed) % views.length]
    : [singleView(scene.shotKey)];

  const cuts: number[] = [];
  if (sequence.length === 2) cuts.push(shotLength * 0.5);
  if (sequence.length === 3) cuts.push(shotLength * 0.36, shotLength * 0.68);

  const ends = [...cuts, clipDuration];
  let start = 0;
  return sequence.map((view, index) => {
    const end = Math.max(start + 0.05, ends[index]);
    const zoom = VIEW_ZOOM[view];
    const seg: ShotSegment = {
      start,
      end,
      view,
      z0: zoom.z0,
      z1: zoom.z1,
      fx: view === "wide" ? 0.5 : fx,
      fy: zoom.fy,
      pan: view === "action" || view === "medium" ? (index % 2 === 0 ? 0.04 : -0.04) : 0,
    };
    start = end;
    return seg;
  });
}

/** Finds the camera segment that is active at one time inside the clip. */
export function segmentAt(segments: ShotSegment[], t: number): ShotSegment {
  for (const seg of segments) {
    if (t < seg.end) return seg;
  }
  return segments[segments.length - 1];
}

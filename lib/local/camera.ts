import type { FilmScene, ShotKey } from "../types";
import { fightImpactTimes } from "./fight";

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
  wide: { z0: 1.0, z1: 1.06, fy: 0.56 },
  medium: { z0: 1.12, z1: 1.2, fy: 0.5 },
  action: { z0: 1.2, z1: 1.3, fy: 0.47 },
  closeup: { z0: 1.34, z1: 1.44, fy: 0.46 },
};

const SLOT_X: Record<string, number> = {
  farLeft: 0.12,
  left: 0.29,
  center: 0.5,
  right: 0.71,
  farRight: 0.88,
};

const MULTI_VIEWS: Record<number, ShotView[][]> = {
  4: [
    ["wide", "action"],
    ["medium", "closeup"],
    ["wide", "closeup"],
  ],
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
    ["wide", "closeup", "action"],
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

/** Moves a planned cut time onto the nearest fight impact, so a cut lands on a blow. */
function snapToImpact(target: number, impacts: number[], reach: number): number {
  let best = target;
  let bestDist = reach;
  for (const t of impacts) {
    const d = Math.abs(t - target);
    if (d < bestDist) {
      best = t;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Splits a shot into one or more camera angles. A short shot keeps one view; longer
 * shots get two or three views with hard cuts inside the same scene. Fight shots
 * open on a wide battle view, cut near landed blows, and end on a close-up of the
 * knockout. The last segment also covers the extra cross-fade tail.
 */
export function shotSegments(scene: FilmScene, clipDuration: number): ShotSegment[] | null {
  if (!scene.actors.length || scene.duration <= 0) return null;
  const fx = focusX(scene);
  const shotLength = scene.duration;
  const fight = scene.actors.some((a) => a.action === "fight");
  const finale = scene.finale !== false;
  const impactList = fight ? fightImpactTimes(shotLength, scene.seed ?? 0, finale) : [];
  const impacts = impactList.map((i) => i.t);
  const views = MULTI_VIEWS[shotLength] ?? null;

  let sequence: ShotView[];
  if (fight && finale && shotLength >= 8) {
    // Final shot: wide battle view, tighter action view, then a close-up that holds the knockout.
    sequence = shotLength >= 12 ? ["wide", "action", "closeup"] : ["wide", "closeup"];
  } else {
    sequence = views
      ? views[Math.abs(scene.seed) % views.length]
      : [singleView(scene.shotKey)];
  }

  let cuts: number[] = [];
  if (sequence.length === 2) cuts.push(shotLength * 0.5);
  if (sequence.length === 3) cuts.push(shotLength * 0.36, shotLength * 0.68);

  if (fight && cuts.length) {
    // Slide each cut to the nearest landed hit inside a short window, so the angle changes on the blow.
    cuts = cuts.map((c) => {
      const snapped = snapToImpact(c, impacts, 0.8);
      return Math.min(shotLength - 0.5, Math.max(0.6, snapped));
    });
    if (finale) {
      // Pull the last cut forward so the close-up covers the final wind-up, the blow and the shockwave.
      const knock = [...impactList].reverse().find((i) => i.reaction === "knockdown");
      if (knock && sequence[sequence.length - 1] === "closeup") {
        const want = Math.max(0.7, knock.t - 1.05);
        if (sequence.length === 2) {
          cuts = [Math.min(shotLength - 0.5, want)];
        } else {
          const lastCut = Math.min(shotLength - 0.5, want);
          const firstCut = Math.min(lastCut - 0.8, Math.max(0.6, cuts[0]));
          cuts = [firstCut, lastCut];
        }
      }
    }
    cuts.sort((a, b) => a - b);
  }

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
      pan: view === "action" || view === "medium" ? (index % 2 === 0 ? 0.05 : -0.05) : 0,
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

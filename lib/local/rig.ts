import type { Palette } from "../style";
import type {
  Accessory,
  ActorSlot,
  AnimAction,
  AnimStyle,
  CharacterSpec,
  DialogueLine,
  ElementKey,
  FilmScene,
  HairStyle,
  SceneActor,
  ShotKey,
} from "../types";
import type { RefColors } from "./colors";
import { segmentAt, shotSegments, type ShotView } from "./camera";
import { emptyPose as basePose, fightPose, singleActionPose, type Pose } from "./fight";

type Pt = [number, number];
type Expr = "neutral" | "determined" | "angry" | "happy" | "surprised" | "dizzy";

const n = (v: number) => Number(v.toFixed(4));
const INK = "#0c0a18";
const TAU = Math.PI * 2;

/** Glow colors of each elemental weapon: body, bright edge and white-hot core. */
const ELEMENT_COLORS: Record<ElementKey, { main: string; bright: string; glow: string }> = {
  fire: { main: "#ff6a1f", bright: "#ffd23f", glow: "#fff3c4" },
  ice: { main: "#3fb8ff", bright: "#c9f3ff", glow: "#ffffff" },
  lightning: { main: "#ffe23f", bright: "#b79bff", glow: "#fffbe0" },
  wind: { main: "#3fd9a8", bright: "#dcfff2", glow: "#ffffff" },
  earth: { main: "#c98a4a", bright: "#8be06a", glow: "#ffe9b8" },
};

interface Metrics {
  headR: number;
  torso: number;
  shoulder: number;
  thigh: number;
  shin: number;
  upper: number;
  fore: number;
  hipW: number;
  limb: number;
  ankle: number;
  foot: number;
  scale: number;
}

/** Body proportions per animation style, in units of total character height. */
const METRICS: Record<AnimStyle, Metrics> = {
  anime: {
    headR: 0.078, torso: 0.265, shoulder: 0.086, thigh: 0.235, shin: 0.23,
    upper: 0.155, fore: 0.15, hipW: 0.046, limb: 0.05, ankle: 0.03, foot: 0.085, scale: 1,
  },
  cartoon: {
    headR: 0.098, torso: 0.235, shoulder: 0.098, thigh: 0.2, shin: 0.195,
    upper: 0.125, fore: 0.12, hipW: 0.054, limb: 0.06, ankle: 0.03, foot: 0.09, scale: 1.02,
  },
  chibi: {
    headR: 0.132, torso: 0.2, shoulder: 0.084, thigh: 0.135, shin: 0.13,
    upper: 0.1, fore: 0.095, hipW: 0.042, limb: 0.052, ankle: 0.028, foot: 0.075, scale: 1.14,
  },
  blocky: {
    headR: 0.086, torso: 0.26, shoulder: 0.105, thigh: 0.225, shin: 0.22,
    upper: 0.155, fore: 0.145, hipW: 0.058, limb: 0.086, ankle: 0.03, foot: 0.085, scale: 1,
  },
  stick: {
    headR: 0.07, torso: 0.29, shoulder: 0.02, thigh: 0.25, shin: 0.245,
    upper: 0.165, fore: 0.16, hipW: 0.02, limb: 0.026, ankle: 0.02, foot: 0.05, scale: 1,
  },
  fight: {
    headR: 0.082, torso: 0.28, shoulder: 0.032, thigh: 0.25, shin: 0.245,
    upper: 0.17, fore: 0.165, hipW: 0.03, limb: 0.036, ankle: 0.02, foot: 0.06, scale: 1.04,
  },
  kids: {
    headR: 0.118, torso: 0.22, shoulder: 0.095, thigh: 0.185, shin: 0.18,
    upper: 0.12, fore: 0.115, hipW: 0.056, limb: 0.062, ankle: 0.03, foot: 0.09, scale: 1.08,
  },
};

interface Layout {
  ground: number;
  size: number;
}

/** Screen slots for 2 to 5 characters, left to right. */
const SLOTS: Record<ActorSlot, number> = {
  farLeft: 0.12,
  left: 0.29,
  center: 0.5,
  right: 0.71,
  farRight: 0.88,
};

const LAYOUTS: Record<ShotKey, Layout> = {
  wide: { ground: 0.87, size: 0.56 },
  finale: { ground: 0.89, size: 0.6 },
  medium: { ground: 0.95, size: 0.76 },
  closeup: { ground: 1.04, size: 1 },
  detail: { ground: 0.92, size: 0.7 },
  action: { ground: 0.89, size: 0.64 },
  silhouette: { ground: 0.89, size: 0.62 },
  sky: { ground: 0.92, size: 0.52 },
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
function smooth(a: number, b: number, x: number): number {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
}

/** Applies colors from the reference image to the lead character. */
export function mergeCast(cast: CharacterSpec[], refColors: RefColors | null): CharacterSpec[] {
  if (!cast.length) return cast;
  return cast.map((c, index) =>
    index === 0 && c.fromReference && refColors
      ? {
          ...c,
          hair: refColors.hair,
          skin: refColors.skin,
          top: refColors.top,
          bottom: refColors.bottom,
          accent: refColors.accent,
          eye: refColors.eye,
        }
      : c,
  );
}

/**
 * Turns an animation clip name and a time in seconds into joint angles. Fight
 * actions come from the pose library in fight.ts; the older clips keep their
 * hand-written cycles.
 */
function computePose(
  action: AnimAction,
  t: number,
  duration: number,
  phase: number,
  talking = false,
  role = "hero",
  facing: 1 | -1 = 1,
): Pose {
  if (action === "fight") {
    return fightPose(role === "rival" ? "defender" : "attacker", t, duration, phase, facing);
  }
  if (
    action === "punch" ||
    action === "kick" ||
    action === "dodge" ||
    action === "hit" ||
    action === "getup" ||
    action === "victory"
  ) {
    return singleActionPose(action, t, duration, phase, facing);
  }
  const p = basePose();
  const sway = Math.sin(t * 1.3 + phase);

  switch (action) {
    case "walk": {
      const c = t * TAU * 1.6 + phase;
      const s = Math.sin(c);
      p.lean = 0.06;
      p.bob = -0.008 * Math.abs(s) * (0.6 + 0.4 * Math.abs(Math.cos(c)));
      p.thighA = 0.46 * s;
      p.kneeA = 0.08 + 0.66 * Math.pow(Math.max(0, Math.cos(c)), 1.25);
      p.thighB = -0.46 * s;
      p.kneeB = 0.08 + 0.66 * Math.pow(Math.max(0, -Math.cos(c)), 1.25);
      p.armA = [0.06 - 0.42 * s, 0.38 + 0.14 * s];
      p.armB = [-0.02 + 0.42 * s, 0.38 - 0.14 * s];
      p.head = 0.02 * Math.sin(c * 2);
      p.drift = 0.05 * Math.sin(t * 0.45 + phase);
      break;
    }
    case "run": {
      const c = t * TAU * 2.5 + phase;
      const s = Math.sin(c);
      p.lean = 0.24 + 0.03 * Math.sin(c * 2);
      p.bob = 0.014 * Math.cos(c * 2);
      p.thighA = 0.9 * s + 0.15;
      p.kneeA = 0.3 + 1.3 * Math.pow(Math.max(0, Math.cos(c - 0.35)), 1.2);
      p.thighB = -0.9 * s + 0.15;
      p.kneeB = 0.3 + 1.3 * Math.pow(Math.max(0, -Math.cos(c - 0.35)), 1.2);
      p.armA = [0.1 - 0.85 * s, 1.45];
      p.armB = [0.1 + 0.85 * s, 1.45];
      p.expr = "determined";
      p.drift = 0.09 * (clamp(t / duration, 0, 1) - 0.5);
      break;
    }
    case "dash": {
      const c = t * TAU * 3.4 + phase;
      const s = Math.sin(c);
      p.lean = 0.38;
      p.bob = 0.012 * Math.cos(c * 2);
      p.thighA = 1.0 * s + 0.2;
      p.kneeA = 0.35 + 1.4 * Math.pow(Math.max(0, Math.cos(c - 0.35)), 1.2);
      p.thighB = -1.0 * s + 0.2;
      p.kneeB = 0.35 + 1.4 * Math.pow(Math.max(0, -Math.cos(c - 0.35)), 1.2);
      p.armA = [-0.85 + 0.16 * s, 0.28];
      p.armB = [-1.05 - 0.16 * s, 0.24];
      p.expr = "determined";
      p.drift = 0.22 * (clamp(t / duration, 0, 1) - 0.5);
      break;
    }
    case "jump": {
      const u = clamp(t / Math.max(duration * 0.82, 2.4), 0, 1);
      if (u < 0.16) {
        const k = smooth(0, 0.16, u);
        p.lean = 0.22 * k;
        p.bob = 0.055 * k;
        p.thighA = 0.7 * k;
        p.kneeA = 1.1 * k + 0.06;
        p.thighB = 0.5 * k;
        p.kneeB = 0.9 * k + 0.05;
        p.armA = [-0.9 * k, 0.3];
        p.armB = [-1.0 * k, 0.25];
        p.expr = k > 0.6 ? "surprised" : "determined";
      } else if (u < 0.74) {
        const a = (u - 0.16) / 0.58;
        const up = Math.sin(Math.PI * a);
        p.lift = 0.36 * up;
        p.lean = 0.1 + 0.07 * up;
        p.thighA = 0.85 - 0.3 * a;
        p.kneeA = 1.15;
        p.thighB = -0.25 + 0.1 * a;
        p.kneeB = 0.75;
        p.armA = [2.35 + 0.2 * up, 0.25];
        p.armB = [-2.25 - 0.2 * up, 0.3];
        p.expr = "happy";
      } else {
        const c = 1 - (u - 0.74) / 0.26;
        p.bob = 0.06 * c;
        p.lean = 0.24 * c;
        p.thighA = 0.8 * c + 0.06;
        p.kneeA = 1.15 * c + 0.08;
        p.thighB = 0.6 * c;
        p.kneeB = 0.95 * c + 0.05;
        p.armA = [0.55, 0.5];
        p.armB = [0.3, 0.4];
        p.expr = "determined";
        p.dust = c;
      }
      break;
    }
    case "strike": {
      const u = clamp(t / Math.max(duration * 0.9, 2.6), 0, 1);
      const wind = smooth(0.02, 0.2, u);
      const sw = smooth(0.2, 0.48, u);
      const after = smooth(0.74, 1, u);
      p.armA = [lerp(lerp(0.2, -2.35, wind), 1.2, sw), lerp(lerp(0.3, 0.9, wind), 0.06, sw)];
      p.armB = [lerp(-0.1, -0.95, sw), lerp(0.3, 0.85, sw)];
      p.lean = lerp(lerp(0.03, -0.14, wind), 0.36, sw) - 0.12 * after;
      p.thighA = 0.55 * sw;
      p.kneeA = 0.06 + 0.5 * sw;
      p.thighB = -0.45 * sw;
      p.kneeB = 0.05 + 0.4 * sw;
      p.hipShift = 0.05 * sw - 0.03 * after;
      p.head = -0.05 + 0.08 * sw;
      p.expr = "angry";
      p.slash = Math.sin(Math.PI * clamp((u - 0.2) / 0.5, 0, 1));
      break;
    }
    case "block": {
      const u = clamp(t / Math.max(duration * 0.8, 2.8), 0, 1);
      const push = smooth(0, 0.12, u) * (1 - smooth(0.82, 1, u));
      p.lean = -0.08;
      p.bob = 0.05 * push;
      p.thighA = 0.42 * push + 0.05;
      p.kneeA = 0.8 * push + 0.06;
      p.thighB = -0.3 * push - 0.04;
      p.kneeB = 0.6 * push + 0.05;
      p.armA = [1.85, -2.25];
      p.armB = [1.55, -2.1];
      p.expr = "determined";
      p.blockGlow = push;
      p.hipShift = -0.03 * push + 0.007 * Math.sin(t * 24) * push;
      break;
    }
    case "power": {
      const u = clamp(t / Math.max(duration * 0.85, 2.8), 0, 1);
      const charge = smooth(0, 0.3, u);
      const burst = smooth(0.3, 0.5, u);
      const held = charge * (1 - burst);
      p.bob = 0.075 * held + 0.02 * burst;
      p.lean = 0.12 * held;
      p.thighA = 0.5 * held + 0.16 * burst;
      p.kneeA = 0.9 * held + 0.5 * burst + 0.06;
      p.thighB = -0.5 * held - 0.16 * burst;
      p.kneeB = 0.8 * held + 0.5 * burst + 0.05;
      p.armA = [lerp(1.2, 2.55, burst), lerp(1.9, 0.16, burst)];
      p.armB = [lerp(-1.2, -2.55, burst), lerp(-1.9, -0.16, burst)];
      p.lift = 0.03 * burst * (0.5 + 0.5 * Math.sin(t * 6));
      p.aura = burst;
      p.expr = "determined";
      break;
    }
    case "cheer": {
      const c = t * TAU * 1.6 + phase;
      const s = Math.sin(c);
      p.lift = 0.055 * Math.abs(s);
      p.armA = [2.55 + 0.22 * Math.sin(c * 2), 0.2 * Math.sin(c * 2 + 1)];
      p.armB = [-2.55 - 0.22 * Math.sin(c * 2), -0.2 * Math.sin(c * 2 + 1)];
      p.thighA = 0.1 + 0.1 * s;
      p.kneeA = 0.1 + 0.22 * Math.max(0, -s);
      p.thighB = -0.1 - 0.1 * s;
      p.kneeB = 0.1 + 0.22 * Math.max(0, s);
      p.lean = 0.02 * s;
      p.head = 0.05 * Math.sin(c);
      p.expr = "happy";
      break;
    }
    case "wave": {
      p.armA = [2.5, 0.35 + 0.5 * Math.sin(t * 7 + phase)];
      p.armB = [-0.06, 0.24];
      p.head = 0.07 * Math.sin(t * 2 + phase);
      p.lean = 0.02 * sway;
      p.expr = "happy";
      break;
    }
    case "fall": {
      const u = clamp(t / Math.max(duration * 0.7, 2), 0, 1);
      const k = smooth(0, 0.45, u);
      p.rootTilt = -1.12 * k;
      p.lift = 0.13 * Math.sin(Math.PI * clamp(u / 0.6, 0, 1));
      p.armA = [lerp(0.2, -2.2, k), 0.3];
      p.armB = [lerp(0.0, 2.1, k), 0.4];
      p.thighA = lerp(0.06, 0.65, k);
      p.kneeA = lerp(0.08, 0.5, k);
      p.thighB = lerp(-0.05, 0.25, k);
      p.kneeB = lerp(0.05, 0.9, k);
      p.expr = "dizzy";
      break;
    }
    case "talk": {
      const a = Math.sin(t * 3.4 + phase);
      const b = Math.sin(t * 2.6 + phase + 0.8);
      p.lean = 0.04 + 0.025 * a;
      p.bob = 0.006 * Math.sin(t * 2.1 + phase);
      p.head = 0.08 * a + 0.03 * Math.sin(t * 1.3 + phase);
      p.armA = [0.62 + 0.3 * a + 0.18 * b, 1.05 + 0.34 * Math.sin(t * 3.8 + phase + 0.5)];
      p.armB = [-0.18 + 0.22 * b, 0.62 + 0.26 * Math.abs(a)];
      p.thighA = 0.08 + 0.035 * a;
      p.thighB = -0.07 - 0.03 * a;
      p.expr = "happy";
      break;
    }
    case "point": {
      const a = Math.sin(t * 2.2 + phase);
      p.lean = 0.1 + 0.03 * a;
      p.head = 0.02 + 0.04 * a;
      p.armA = [1.52 + 0.08 * a, 0.12 + 0.06 * Math.sin(t * 3.1 + phase)];
      p.armB = [-0.3 + 0.1 * a, 0.55];
      p.thighA = 0.18 + 0.05 * a;
      p.kneeA = 0.16;
      p.thighB = -0.2;
      p.kneeB = 0.2;
      p.expr = "determined";
      break;
    }
    case "door": {
      // Reaching for the door handle and stepping through.
      const a = Math.sin(t * 3.4 + phase);
      p.lean = 0.12 + 0.03 * a;
      p.armA = [1.36 + 0.12 * a, 0.22 + 0.22 * Math.sin(t * 2.6 + phase)];
      p.armB = [0.34 + 0.05 * a, 0.52];
      p.thighA = 0.16 + 0.04 * a;
      p.kneeA = 0.14;
      p.thighB = -0.14 - 0.04 * a;
      p.kneeB = 0.16;
      p.expr = "happy";
      break;
    }
    case "interact": {
      const a = Math.sin(t * 3 + phase);
      const b = Math.sin(t * 2.1 + phase + 0.6);
      p.lean = 0.14 + 0.04 * b;
      p.bob = 0.008 * Math.abs(a);
      p.head = 0.05 * b;
      p.armA = [1.18 + 0.2 * a, 0.5 + 0.35 * b];
      p.armB = [0.82 - 0.18 * a, 0.75 + 0.25 * Math.sin(t * 3.4 + phase)];
      p.thighA = 0.24 + 0.08 * a;
      p.kneeA = 0.3 + 0.12 * Math.max(0, b);
      p.thighB = -0.28 - 0.06 * a;
      p.kneeB = 0.22;
      p.expr = "happy";
      break;
    }
    case "idle":
    default: {
      const w = Math.sin(t * 1.8 + phase);
      p.lean = 0.03 + 0.012 * w;
      p.bob = 0.006 * Math.sin(t * 1.6 + phase);
      p.head = 0.03 * Math.sin(t * 0.9 + phase + 1);
      p.armA = [0.14 + 0.05 * Math.sin(t * 1.7 + phase), 0.3 + 0.06 * Math.sin(t * 1.7 + phase + 0.4)];
      p.armB = [-0.06 - 0.04 * Math.sin(t * 1.7 + phase), 0.24];
      p.thighA = 0.06 + 0.025 * Math.sin(t * 0.8 + phase);
      p.thighB = -0.05 - 0.02 * Math.sin(t * 0.8 + phase);
      break;
    }
  }
  // While a character speaks, the free arm gestures with the rhythm of the voice.
  if (talking) {
    const g = Math.sin(t * 7.4 + phase);
    const g2 = Math.sin(t * 5.2 + phase + 0.7);
    const fullBody = action === "strike" || action === "block" || action === "jump" || action === "fall" || action === "power" || action === "dash" || action === "cheer";
    if (!fullBody) {
      p.armA = [0.58 + 0.3 * g + 0.12 * g2, 1.02 + 0.34 * Math.sin(t * 7.8 + phase + 0.5)];
      p.armB = [-0.18 + 0.2 * g2, 0.58 + 0.24 * Math.abs(g)];
      p.head += 0.055 * g2;
      p.bob += 0.004 * Math.abs(g);
    }
    if (p.expr === "neutral") p.expr = "happy";
  }
  return p;
}

/** Extra expression marks drawn outside the head group (shock drop and burst lines). */
function expressionMark(expr: Expr, r: number, t: number, ink: string, accent: string): string {
  if (expr !== "surprised") return "";
  const dy = Math.sin(t * 6) * 0.05 * r;
  return (
    `<path d="M ${n(1.02 * r)} ${n(-1.1 * r + dy)} q ${n(0.2 * r)} ${n(0.34 * r)} 0 ${n(0.44 * r)} q ${n(-0.2 * r)} ${n(-0.1 * r)} 0 ${n(-0.44 * r)} Z" fill="${accent}" stroke="${ink}" stroke-width="${n(0.03 * r)}"/>` +
    `<line x1="${n(-1.02 * r)} ${n(-1.22 * r + dy)}" x2="${n(-1.16 * r)} ${n(-1.42 * r + dy)}" stroke="${accent}" stroke-width="${n(0.07 * r)}" stroke-linecap="round"/>` +
    `<line x1="${n(-0.8 * r)} ${n(-1.42 * r + dy)}" x2="${n(-0.76 * r)} ${n(-1.66 * r + dy)}" stroke="${accent}" stroke-width="${n(0.07 * r)}" stroke-linecap="round"/>` +
    `<line x1="${n(0.86 * r)} ${n(-1.3 * r + dy)}" x2="${n(1.06 * r)} ${n(-1.5 * r + dy)}" stroke="${accent}" stroke-width="${n(0.07 * r)}" stroke-linecap="round"/>`
  );
}

/* ---------- drawing helpers (all coordinates in character-height units) ---------- */

function line(p: Pt, q: Pt, w: number, color: string, opacity = 1): string {
  return `<line x1="${n(p[0])}" y1="${n(p[1])}" x2="${n(q[0])}" y2="${n(q[1])}" stroke="${color}" stroke-width="${n(w)}" stroke-linecap="round"${opacity < 1 ? ` stroke-opacity="${n(opacity)}"` : ""}/>`;
}

function roundedRect(p: Pt, len: number, w: number, fill: string, stroke: string, sw: number): string {
  // Rect starts at p and extends along +y; caller rotates it into place.
  return `<rect x="${n(-w / 2)}" y="0" width="${n(w)}" height="${n(len)}" rx="${n(Math.min(w * 0.32, len * 0.3))}" fill="${fill}" stroke="${stroke}" stroke-width="${n(sw)}"/>`;
}

function arcPath(pivot: Pt, radius: number, a0: number, a1: number): string {
  const p0: Pt = [pivot[0] + Math.sin(a0) * radius, pivot[1] + Math.cos(a0) * radius];
  const p1: Pt = [pivot[0] + Math.sin(a1) * radius, pivot[1] + Math.cos(a1) * radius];
  const large = Math.abs(a1 - a0) > Math.PI ? 1 : 0;
  const sweep = a1 > a0 ? 1 : 0;
  return `M ${n(p0[0])} ${n(p0[1])} A ${n(radius)} ${n(radius)} 0 ${large} ${sweep} ${n(p1[0])} ${n(p1[1])}`;
}

function faceMarkup(
  expr: Expr,
  r: number,
  spec: CharacterSpec,
  style: AnimStyle,
  mouthOpen = 0,
  speaking = false,
  blink = 0,
): string {
  const ex1 = 0.2 * r;
  const ex2 = 0.6 * r;
  const ey = 0.06 * r;
  const s = style === "chibi" || style === "kids" ? 1.25 : style === "cartoon" || style === "fight" ? 1.1 : 1;
  const rx = 0.125 * r * s;
  const ry = 0.185 * r * s;

  const eye = (x: number, scale: number): string => {
    if (blink > 0.5) {
      const ly = ey + ry * 0.1;
      return `<path d="M ${n(x - rx * scale)} ${n(ly)} Q ${n(x)} ${n(ly + 0.06 * r)} ${n(x + rx * scale)} ${n(ly)}" fill="none" stroke="${INK}" stroke-width="${n(0.055 * r)}" stroke-linecap="round"/>`;
    }
    if (expr === "happy") {
      return `<path d="M ${n(x - rx * scale)} ${n(ey + ry * 0.2)} Q ${n(x)} ${n(ey - ry * 0.9)} ${n(x + rx * scale)} ${n(ey + ry * 0.2)}" fill="none" stroke="${INK}" stroke-width="${n(0.055 * r)}" stroke-linecap="round"/>`;
    }
    if (expr === "dizzy") {
      const k = rx * 0.8 * scale;
      return `<path d="M ${n(x - k)} ${n(ey - k)} L ${n(x + k)} ${n(ey + k)} M ${n(x + k)} ${n(ey - k)} L ${n(x - k)} ${n(ey + k)}" fill="none" stroke="${INK}" stroke-width="${n(0.055 * r)}" stroke-linecap="round"/>`;
    }
    const big = expr === "surprised" ? 1.15 : expr === "angry" ? 0.92 : 1;
    const irx = rx * scale * big;
    const iry = ry * big;
    return (
      `<ellipse cx="${n(x)}" cy="${n(ey)}" rx="${n(irx)}" ry="${n(iry)}" fill="${spec.eye}" stroke="${INK}" stroke-width="${n(0.02 * r)}"/>` +
      `<ellipse cx="${n(x)}" cy="${n(ey + iry * 0.42)}" rx="${n(irx * 0.52)}" ry="${n(iry * 0.34)}" fill="${shade(spec.eye, 1.5)}" fill-opacity=".8"/>` +
      `<ellipse cx="${n(x)}" cy="${n(ey + iry * 0.08)}" rx="${n(irx * 0.48)}" ry="${n(iry * 0.62)}" fill="${INK}"/>` +
      `<circle cx="${n(x + irx * 0.3)}" cy="${n(ey - iry * 0.4)}" r="${n(irx * 0.3)}" fill="#ffffff" fill-opacity=".94"/>` +
      `<circle cx="${n(x - irx * 0.2)}" cy="${n(ey + iry * 0.12)}" r="${n(irx * 0.13)}" fill="#ffffff" fill-opacity=".6"/>` +
      // Crisp upper lash line makes the anime eye shape read clearly.
      `<path d="M ${n(x - irx * 1.12)} ${n(ey - iry * 0.68)} Q ${n(x)} ${n(ey - iry * 1.32)} ${n(x + irx * 1.12)} ${n(ey - iry * 0.64)}" fill="none" stroke="${INK}" stroke-width="${n(0.056 * r)}" stroke-linecap="round"/>`
    );
  };

  let out = eye(ex1, 1) + eye(ex2, 0.82);

  const browY = ey - ry * 1.5;
  const tilt = expr === "angry" ? 0.17 * r : expr === "determined" ? 0.11 * r : expr === "surprised" ? -0.12 * r : 0;
  const bw = 0.05 * r;
  out += `<path d="M ${n(ex1 - 0.17 * r)} ${n(browY - tilt)} L ${n(ex1 + 0.15 * r)} ${n(browY + tilt)}" fill="none" stroke="${INK}" stroke-width="${n(bw)}" stroke-linecap="round"/>`;
  out += `<path d="M ${n(ex2 - 0.13 * r)} ${n(browY + tilt)} L ${n(ex2 + 0.13 * r)} ${n(browY - tilt)}" fill="none" stroke="${INK}" stroke-width="${n(bw)}" stroke-linecap="round"/>`;

  if (spec.accessory === "glasses") {
    const gw = rx * 1.45;
    const gh = ry * 1.35;
    out += `<g fill="#ffffff" fill-opacity=".14" stroke="${INK}" stroke-width="${n(0.042 * r)}"><rect x="${n(ex1 - gw)} " y="${n(ey - gh)}" width="${n(gw * 2)}" height="${n(gh * 2)}" rx="${n(gw * 0.34)}"/><rect x="${n(ex2 - gw * 0.86)}" y="${n(ey - gh)}" width="${n(gw * 1.72)}" height="${n(gh * 2)}" rx="${n(gw * 0.34)}"/><line x1="${n(ex1 + gw)}" y1="${n(ey)}" x2="${n(ex2 - gw * 0.86)}" y2="${n(ey)}"/><line x1="${n(ex1 - gw)}" y1="${n(ey - gh * 0.2)}" x2="${n(-0.9 * r)}" y2="${n(ey - gh * 0.5)}"/></g>`;
  }

  const mx = 0.36 * r;
  const my = 0.52 * r;
  // Small nose bridge for a more finished face.
  out += `<path d="M ${n(mx - 0.03 * r)} ${n(0.24 * r)} Q ${n(mx)} ${n(0.34 * r)} ${n(mx + 0.03 * r)} ${n(0.24 * r)}" fill="none" stroke="${INK}" stroke-width="${n(0.022 * r)}" stroke-linecap="round" opacity=".55"/>`;
  // Soft blush on both cheeks gives every face a warmer, less flat look.
  const blush = expr === "happy" ? 0.4 : 0.24;
  out += `<ellipse cx="${n(0.05 * r)}" cy="${n(0.34 * r)}" rx="${n(0.155 * r)}" ry="${n(0.075 * r)}" fill="#ff7f9f" opacity="${blush}"/><ellipse cx="${n(0.72 * r)}" cy="${n(0.34 * r)}" rx="${n(0.115 * r)}" ry="${n(0.06 * r)}" fill="#ff7f9f" opacity="${n(blush * 0.85)}"/>`;

  if (speaking) {
    // Lip-sync: the mouth opens and closes with the syllable rhythm of the spoken line.
    const open = clamp(mouthOpen, 0, 1);
    const mw = (0.1 + 0.035 * open) * r;
    const mh = (0.028 + 0.185 * open) * r;
    const cy = my + 0.035 * r;
    out += `<ellipse cx="${n(mx)}" cy="${n(cy)}" rx="${n(mw)}" ry="${n(mh)}" fill="#3a1420" stroke="${INK}" stroke-width="${n(0.03 * r)}"/>`;
    if (open > 0.2) {
      out += `<path d="M ${n(mx - mw * 0.72)} ${n(cy - mh * 0.55)} Q ${n(mx)} ${n(cy - mh * 0.85)} ${n(mx + mw * 0.72)} ${n(cy - mh * 0.55)} L ${n(mx + mw * 0.6)} ${n(cy - mh * 0.2)} Q ${n(mx)} ${n(cy - mh * 0.42)} ${n(mx - mw * 0.6)} ${n(cy - mh * 0.2)} Z" fill="#ffffff" fill-opacity=".92"/>`;
      out += `<ellipse cx="${n(mx)} " cy="${n(cy + mh * 0.55)}" rx="${n(mw * 0.48)}" ry="${n(mh * 0.32)}" fill="#e2607a" fill-opacity=".8"/>`;
    }
  } else if (expr === "happy") {
    out += `<path d="M ${n(mx - 0.14 * r)} ${n(my - 0.02 * r)} Q ${n(mx)} ${n(my + 0.18 * r)} ${n(mx + 0.14 * r)} ${n(my - 0.02 * r)}" fill="none" stroke="${INK}" stroke-width="${n(0.05 * r)}" stroke-linecap="round"/>`;
  } else if (expr === "angry") {
    out += `<ellipse cx="${n(mx)}" cy="${n(my + 0.02 * r)}" rx="${n(0.14 * r)}" ry="${n(0.1 * r)}" fill="#3a1420" stroke="${INK}" stroke-width="${n(0.025 * r)}"/><path d="M ${n(mx - 0.12 * r)} ${n(my - 0.03 * r)} L ${n(mx + 0.12 * r)} ${n(my - 0.03 * r)}" stroke="#fff" stroke-width="${n(0.035 * r)}" stroke-linecap="round"/>`;
  } else if (expr === "surprised" || expr === "dizzy") {
    out += `<ellipse cx="${n(mx)}" cy="${n(my + 0.03 * r)}" rx="${n(0.075 * r)}" ry="${n(0.1 * r)}" fill="#3a1420" stroke="${INK}" stroke-width="${n(0.025 * r)}"/>`;
  } else if (expr === "determined") {
    out += `<path d="M ${n(mx - 0.09 * r)} ${n(my + 0.02 * r)} L ${n(mx + 0.09 * r)} ${n(my - 0.01 * r)}" fill="none" stroke="${INK}" stroke-width="${n(0.048 * r)}" stroke-linecap="round"/>`;
  } else {
    out += `<path d="M ${n(mx - 0.09 * r)} ${n(my)} Q ${n(mx)} ${n(my + 0.07 * r)} ${n(mx + 0.09 * r)} ${n(my)}" fill="none" stroke="${INK}" stroke-width="${n(0.045 * r)}" stroke-linecap="round"/>`;
  }
  return out;
}

function hairBackMarkup(hairStyle: HairStyle, r: number, color: string, ink: string, sw: number, sway: number): string {
  const b = sway * 0.12;
  if (hairStyle === "long") {
    return `<path d="M 0.1 ${n(-1.02 * r)} Q ${n(-1.4 * r)} ${n(-0.9 * r)} ${n(-1.34 * r + b * 0.6)} ${n(0.5 * r)} Q ${n(-1.3 * r + b)} ${n(1.6 * r)} ${n(-0.78 * r + b)} ${n(1.78 * r)} Q ${n(-0.48 * r)} ${n(1.2 * r)} ${n(-0.5 * r)} ${n(0.3 * r)} Z" fill="${color}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  }
  if (hairStyle === "ponytail") {
    return `<path d="M ${n(-0.25 * r)} ${n(-0.82 * r)} Q ${n(-1.5 * r)} ${n(-1.5 * r)} ${n(-1.95 * r + b)} ${n(-0.3 * r)} Q ${n(-2.05 * r + b * 1.4)} ${n(0.65 * r)} ${n(-1.42 * r + b * 1.6)} ${n(1.05 * r)} Q ${n(-1.3 * r + b)} ${n(0.25 * r)} ${n(-0.78 * r)} ${n(-0.55 * r)} Z" fill="${color}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  }
  if (hairStyle === "bob") {
    return `<path d="M ${n(-0.1 * r)} ${n(-1.02 * r)} Q ${n(-1.48 * r)} ${n(-0.8 * r)} ${n(-1.28 * r + b * 0.5)} ${n(0.5 * r)} Q ${n(-1.15 * r + b)} ${n(0.96 * r)} ${n(-0.42 * r + b)} ${n(0.9 * r)} L ${n(0.2 * r)} ${n(0.2 * r)} Z" fill="${color}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  }
  if (hairStyle === "spiky") {
    return `<path d="M ${n(-0.3 * r)} ${n(-0.9 * r)} L ${n(-1.35 * r)} ${n(-1.25 * r)} L ${n(-0.95 * r)} ${n(-0.5 * r)} L ${n(-1.55 * r)} ${n(-0.3 * r)} L ${n(-0.95 * r)} ${n(0.1 * r)} L ${n(-0.5 * r)} ${n(-0.2 * r)} Z" fill="${color}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  }
  if (hairStyle === "bun") {
    return `<circle cx="${n(-0.15 * r)} " cy="${n(-1.28 * r)}" r="${n(0.56 * r)}" fill="${color}" stroke="${ink}" stroke-width="${sw}"/><path d="M ${n(-1.0 * r)} ${n(-0.2 * r)} Q ${n(-1.15 * r)} ${n(0.35 * r)} ${n(-0.86 * r)} ${n(0.75 * r)} Q ${n(-0.55 * r)} ${n(0.45 * r)} ${n(-0.55 * r)} ${n(-0.15 * r)} Z" fill="${color}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  }
  if (hairStyle === "curly") {
    return `<circle cx="${n(-0.72 * r)} " cy="${n(-0.72 * r)}" r="${n(0.56 * r)}" fill="${color}" stroke="${ink}" stroke-width="${sw}"/><circle cx="${n(-0.95 * r)} " cy="${n(-0.1 * r)}" r="${n(0.48 * r)}" fill="${color}" stroke="${ink}" stroke-width="${sw}"/><circle cx="${n(-0.82 * r)} " cy="${n(0.42 * r)}" r="${n(0.4 * r)}" fill="${color}" stroke="${ink}" stroke-width="${sw}"/>`;
  }
  return "";
}

function hairFrontMarkup(hairStyle: HairStyle, r: number, color: string, ink: string, sw: number, highlight: string): string {
  if (hairStyle === "curly") {
    const curls: Array<[number, number, number]> = [[-0.78, -0.62, 0.5], [-0.38, -0.95, 0.52], [0.12, -1.06, 0.54], [0.62, -0.94, 0.5], [0.96, -0.6, 0.44], [1.0, -0.18, 0.34], [-0.94, -0.24, 0.36]];
    return (
      curls.map(([cx, cy, cr], i) => `<circle cx="${n(cx * r)} " cy="${n(cy * r)}" r="${n(cr * r)}" fill="${i === 2 ? shade(color, 1.12) : color}" stroke="${ink}" stroke-width="${n(sw * 0.85)}"/>`).join("") +
      `<path d="M ${n(-0.55 * r)} ${n(-1.02 * r)} Q ${n(0.05 * r)} ${n(-1.28 * r)} ${n(0.6 * r)} ${n(-1.0 * r)}" fill="none" stroke="${highlight}" stroke-width="${n(0.055 * r)}" stroke-linecap="round" opacity=".36"/>`
    );
  }
  let d: string;
  if (hairStyle === "spiky") {
    d = `M ${n(-1.05 * r)} 0 L ${n(-1.28 * r)} ${n(-0.62 * r)} L ${n(-0.82 * r)} ${n(-0.6 * r)} L ${n(-0.98 * r)} ${n(-1.3 * r)} L ${n(-0.36 * r)} ${n(-0.98 * r)} L ${n(-0.16 * r)} ${n(-1.55 * r)} L ${n(0.3 * r)} ${n(-1.02 * r)} L ${n(0.86 * r)} ${n(-1.32 * r)} L ${n(0.86 * r)} ${n(-0.6 * r)} L ${n(1.26 * r)} ${n(-0.48 * r)} L ${n(1.0 * r)} ${n(0.06 * r)} L ${n(0.72 * r)} ${n(-0.36 * r)} L ${n(0.5 * r)} ${n(-0.06 * r)} L ${n(0.25 * r)} ${n(-0.46 * r)} L ${n(0.0 * r)} ${n(-0.1 * r)} L ${n(-0.3 * r)} ${n(-0.46 * r)} L ${n(-0.6 * r)} ${n(-0.16 * r)} Z`;
  } else {
    d = `M ${n(-1.02 * r)} ${n(-0.1 * r)} Q ${n(-1.14 * r)} ${n(-0.98 * r)} ${n(-0.1 * r)} ${n(-1.1 * r)} Q ${n(1.06 * r)} ${n(-1.14 * r)} ${n(1.04 * r)} ${n(-0.16 * r)} L ${n(0.74 * r)} ${n(-0.42 * r)} L ${n(0.56 * r)} ${n(-0.14 * r)} L ${n(0.34 * r)} ${n(-0.5 * r)} L ${n(0.08 * r)} ${n(-0.16 * r)} L ${n(-0.2 * r)} ${n(-0.5 * r)} L ${n(-0.46 * r)} ${n(-0.2 * r)} L ${n(-0.7 * r)} ${n(-0.46 * r)} Z`;
  }
  let out = `<path d="${d}" fill="${color}" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`;
  out += `<path d="M ${n(-0.62 * r)} ${n(-0.72 * r)} Q ${n(0.05 * r)} ${n(-0.98 * r)} ${n(0.72 * r)} ${n(-0.64 * r)}" fill="none" stroke="${highlight}" stroke-width="${n(0.055 * r)}" stroke-linecap="round" opacity=".38"/>`;
  if (hairStyle === "long") {
    out += `<path d="M ${n(-0.96 * r)} ${n(-0.2 * r)} Q ${n(-1.05 * r)} ${n(0.7 * r)} ${n(-0.86 * r)} ${n(1.25 * r)} L ${n(-0.66 * r)} ${n(1.2 * r)} Q ${n(-0.78 * r)} ${n(0.6 * r)} ${n(-0.74 * r)} ${n(-0.05 * r)} Z" fill="${color}" stroke="${ink}" stroke-width="${n(sw * 0.8)}" stroke-linejoin="round"/>`;
  }
  return out;
}

function accessoryOnHead(accessory: Accessory, r: number, accent: string, ink: string, t: number): string {
  if (accessory === "headband") {
    const w = Math.sin(t * 3) * 0.14 * r;
    return (
      `<path d="M ${n(-1.0 * r)} ${n(-0.3 * r)} Q 0 ${n(-0.62 * r)} ${n(1.0 * r)} ${n(-0.3 * r)}" fill="none" stroke="${ink}" stroke-width="${n(0.16 * r)}" stroke-linecap="round"/>` +
      `<path d="M ${n(-1.0 * r)} ${n(-0.3 * r)} Q 0 ${n(-0.62 * r)} ${n(1.0 * r)} ${n(-0.3 * r)}" fill="none" stroke="${accent}" stroke-width="${n(0.1 * r)}" stroke-linecap="round"/>` +
      `<path d="M ${n(-0.95 * r)} ${n(-0.28 * r)} Q ${n(-1.5 * r)} ${n(-0.1 * r + w)} ${n(-1.75 * r)} ${n(0.45 * r + w * 2)}" fill="none" stroke="${accent}" stroke-width="${n(0.1 * r)}" stroke-linecap="round"/>`
    );
  }
  if (accessory === "antenna") {
    return (
      `<line x1="${n(0.05 * r)}" y1="${n(-1.0 * r)}" x2="${n(0.12 * r)}" y2="${n(-1.55 * r)}" stroke="${ink}" stroke-width="${n(0.06 * r)}" stroke-linecap="round"/>` +
      `<circle cx="${n(0.12 * r)}" cy="${n(-1.62 * r)}" r="${n(0.12 * r)}" fill="${accent}" stroke="${ink}" stroke-width="${n(0.035 * r)}"/>`
    );
  }
  if (accessory === "hat") {
    return (
      `<ellipse cx="0" cy="${n(-0.86 * r)}" rx="${n(1.62 * r)}" ry="${n(0.26 * r)}" fill="${accent}" stroke="${ink}" stroke-width="${n(0.06 * r)}"/>` +
      `<path d="M ${n(-0.9 * r)} ${n(-0.9 * r)} L ${n(-0.72 * r)} ${n(-1.62 * r)} Q 0 ${n(-1.86 * r)} ${n(0.72 * r)} ${n(-1.62 * r)} L ${n(0.9 * r)} ${n(-0.9 * r)} Z" fill="${shade(accent, 0.86)}" stroke="${ink}" stroke-width="${n(0.06 * r)}" stroke-linejoin="round"/>` +
      `<path d="M ${n(-0.84 * r)} ${n(-1.04 * r)} Q 0 ${n(-1.18 * r)} ${n(0.84 * r)} ${n(-1.04 * r)}" fill="none" stroke="${ink}" stroke-width="${n(0.13 * r)}" opacity=".72"/>`
    );
  }
  if (accessory === "bow") {
    return (
      `<path d="M ${n(0.62 * r)} ${n(-0.86 * r)} L ${n(1.42 * r)} ${n(-1.26 * r)} L ${n(1.36 * r)} ${n(-0.58 * r)} Z" fill="${accent}" stroke="${ink}" stroke-width="${n(0.055 * r)}" stroke-linejoin="round"/>` +
      `<path d="M ${n(0.62 * r)} ${n(-0.86 * r)} L ${n(1.4 * r)} ${n(-0.56 * r)} L ${n(1.3 * r)} ${n(-1.22 * r)} Z" fill="${shade(accent, 1.1)}" stroke="${ink}" stroke-width="${n(0.055 * r)}" stroke-linejoin="round"/>` +
      `<circle cx="${n(0.66 * r)} " cy="${n(-0.86 * r)}" r="${n(0.15 * r)}" fill="${shade(accent, 0.82)}" stroke="${ink}" stroke-width="${n(0.05 * r)}"/>`
    );
  }
  return "";
}

interface ActorFrame {
  scene: FilmScene;
  spec: CharacterSpec;
  characterImages?: Record<number, string>;
  style: AnimStyle;
  palette: Palette;
  t: number;
  duration: number;
  phase: number;
  width: number;
  height: number;
  index: number;
  slotX: number;
  size: number;
  groundY: number;
  /** Walking direction while the actor enters, leaves or walks to the door (0 = stays in place). */
  flowDir: 0 | 1 | -1;
  /** True while the actor stands at the door and reaches for it. */
  atDoor: boolean;
  /** Element of the other fighter in the scene, used for two-colour clash sparks. */
  otherElement?: ElementKey;
}

/** Mouth opening 0..1 for a spoken sentence. Vowel groups set the syllable rhythm. */
function mouthOpenForLine(line: DialogueLine, t: number): number {
  const span = Math.max(0.2, line.end - line.start);
  const progress = clamp((t - line.start) / span, 0, 1);
  const clean = line.text.toLowerCase().replace(/[^a-z ]/g, " ");
  const words = clean.split(/\s+/).filter(Boolean);
  const vowelGroups = clean.match(/[aeiouy]+/g)?.length ?? 0;
  const syllables = Math.max(2, vowelGroups, Math.ceil(words.length * 1.15));
  const cursor = progress * syllables;
  const index = Math.floor(cursor);
  const inside = cursor - index;
  // Vowels open the jaw more than consonants. The envelope closes near each syllable gap.
  const shapes = [0.95, 0.5, 0.82, 0.62, 0.9, 0.45, 0.72];
  const envelope = Math.sin(Math.PI * clamp(inside * 1.12, 0, 1));
  return clamp(0.08 + envelope * shapes[index % shapes.length] * 0.96, 0, 1);
}

function spriteActor(o: ActorFrame, cutout: string): string {
  const actor = o.scene.actors[o.index];
  const activeLine =
    (o.scene.lines ?? []).find((line) => line.char === actor.char && o.t >= line.start && o.t <= line.end) ?? null;
  const speaking = activeLine !== null;
  const mouthOpen = activeLine ? mouthOpenForLine(activeLine, o.t) : 0;
  const facing = actor.facing === "left" ? -1 : 1;
  const bob = Math.sin(o.t * 2.2 + o.phase) * 0.006 * o.size;
  const bodyCx = o.slotX * o.width;
  const imgH = o.size * 1.18;
  const imgW = imgH * 0.55;
  const x = bodyCx - imgW / 2;
  const y = o.groundY - imgH + bob;
  const shadow = `<ellipse cx="${n(bodyCx)}" cy="${n(o.groundY + o.size * 0.012)}" rx="${n(o.size * 0.22)}" ry="${n(o.size * 0.04)}" fill="#000000" opacity=".35"/>`;
  const img = `<g transform="translate(${n(bodyCx)} ${n(0)}) scale(${facing} 1) translate(${n(-bodyCx)} ${n(0)})"><image href="${cutout}" x="${n(x)}" y="${n(y)}" width="${n(imgW)}" height="${n(imgH)}" preserveAspectRatio="xMidYMid meet"/></g>`;
  let mouth = "";
  if (speaking) {
    const open = mouthOpen;
    const faceX = bodyCx;
    const faceY = y + imgH * 0.17;
    const mw = o.size * (0.045 + 0.03 * open);
    const mh = o.size * (0.018 + 0.05 * open);
    mouth = `<ellipse cx="${n(faceX)}" cy="${n(faceY)}" rx="${n(mw)}" ry="${n(mh)}" fill="#3a1420" stroke="#0c0a18" stroke-width="${n(o.size * 0.004)}"/>`;
  }
  // Blink: a thin line over the eye region briefly.
  const blinkPhase = (o.t * 0.35 + o.phase * 0.7) % 1;
  const blink = blinkPhase > 0.94 ? (blinkPhase - 0.94) / 0.06 : 0;
  let blinkOverlay = "";
  if (blink > 0.5) {
    const eyeY = y + imgH * 0.12;
    blinkOverlay = `<rect x="${n(bodyCx - imgW * 0.18)}" y="${n(eyeY)}" width="${n(imgW * 0.36)}" height="${n(o.size * 0.012)}" fill="#0c0a18" opacity=".55" rx="${n(o.size * 0.006)}"/>`;
  }
  return `${shadow}${img}${blinkOverlay}${mouth}`;
}


/** A big cartoon dragon for fight scenes: bat wings, horns, spiked back, claws and fiery breath. */
function drawDragonActor(o: ActorFrame, spec: CharacterSpec, pose: Pose, _palette: Palette, facing: 1 | -1): string {
  const elem = spec.element ? ELEMENT_COLORS[spec.element] : ELEMENT_COLORS.fire;
  const ink = INK;
  const ow = 0.024;
  const bodyCol = spec.top;
  const bellyCol = spec.bottom;
  const accent = spec.accent;
  const t = o.t;
  const flap = Math.sin(t * (pose.lift > 0.08 ? 11 : 4.4) + o.phase);
  const spread = pose.lift > 0.08 ? 1 : 0.72 + 0.06 * flap;
  const sway = Math.sin(t * 2.4 + o.phase);
  const attack = clamp(pose.fast, 0, 1);
  const jaw = 0.06 + 0.3 * attack + 0.03 * Math.sin(t * 5 + o.phase);
  const tired = pose.expr === "dizzy" || pose.rootTilt < -0.4;
  const P = (x: number, y: number): string => `${n(x)} ${n(y)}`;
  const back: string[] = [];
  const front: string[] = [];

  // Bat wing behind the body, with finger bones and a scalloped membrane.
  const wing = (fill: string): string => {
    const rx0 = 0.04;
    const ry0 = -0.46;
    const ex = -0.14;
    const ey = -0.62 - 0.16 * spread;
    const tx = -0.58 * spread - 0.04;
    const ty = -0.78 - 0.2 * spread - 0.07 * flap;
    const f1: Pt = [-0.86 * spread, -0.48 - 0.16 * spread + 0.06 * flap];
    const f2: Pt = [-0.64 * spread, -0.2 + 0.03 * flap];
    const f3: Pt = [-0.34 * spread, -0.24 + 0.02 * flap];
    const m12: Pt = [(f1[0] + f2[0]) / 2, (f1[1] + f2[1]) / 2];
    const m23: Pt = [(f2[0] + f3[0]) / 2, (f2[1] + f3[1]) / 2];
    return (
      `<path d="M ${P(rx0, ry0)} L ${P(ex, ey)} Q ${P(tx, ty)} ${P(f1[0], f1[1])} Q ${P(m12[0], m12[1])} ${P(f2[0], f2[1])} Q ${P(m23[0], m23[1])} ${P(f3[0], f3[1])} Z" fill="${fill}" stroke="${ink}" stroke-width="${ow * 1.8}" stroke-linejoin="round"/>` +
      line([rx0, ry0], [ex, ey], 0.05, ink) + line([rx0, ry0], [ex, ey], 0.028, accent) +
      line([ex, ey], [tx, ty], 0.034, ink) + line([ex, ey], [tx, ty], 0.018, accent) +
      line([ex, ey], f1, 0.024, ink) + line([ex, ey], f2, 0.024, ink) + line([ex, ey], f3, 0.022, ink)
    );
  };
  back.push(wing(shade(bodyCol, 0.72)));

  // Long tail with a spade tip.
  const tailTip: Pt = [-0.86, -0.13 + 0.06 * sway];
  const tail = `M ${P(-0.42, -0.3)} Q ${P(-0.66, -0.16 + 0.05 * sway)} ${P(tailTip[0], tailTip[1])}`;
  back.push(`<path d="${tail}" fill="none" stroke="${ink}" stroke-width=".16" stroke-linecap="round"/>`);
  back.push(`<path d="${tail}" fill="none" stroke="${shade(bodyCol, 0.82)}" stroke-width=".12" stroke-linecap="round"/>`);
  back.push(`<polygon points="${P(tailTip[0] + 0.02, tailTip[1])} ${P(tailTip[0] - 0.1, tailTip[1] - 0.08)} ${P(tailTip[0] - 0.05, tailTip[1] + 0.01)} ${P(tailTip[0] - 0.11, tailTip[1] + 0.08)}" fill="${accent}" stroke="${ink}" stroke-width="${ow * 1.6}" stroke-linejoin="round"/>`);

  // Legs: helper draws a bent scaly leg with three claws.
  const leg = (pts: Array<[number, number]>, col: string, w: number): string => {
    const d = `M ${P(pts[0][0], pts[0][1])} L ${P(pts[1][0], pts[1][1])} L ${P(pts[2][0], pts[2][1])}`;
    const foot = pts[2];
    let out = `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${n(w + ow * 2)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    out += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    for (let i = 0; i < 3; i += 1) {
      const a = -0.25 + i * 0.35;
      out += line(foot, [foot[0] + Math.cos(a) * 0.075, foot[1] + Math.sin(a) * 0.075], 0.034, ink);
      out += line(foot, [foot[0] + Math.cos(a) * 0.075, foot[1] + Math.sin(a) * 0.075], 0.018, bellyCol);
    }
    return out;
  };
  // Far legs first.
  back.push(leg([[-0.15, -0.22], [-0.12, -0.1], [-0.07, 0]], shade(bodyCol, 0.7), 0.1));
  back.push(leg([[0.08, -0.24], [0.11, -0.11], [0.07, 0]], shade(bodyCol, 0.7), 0.1));

  // Round scaled body with a lighter plated belly and glowing back spikes.
  front.push(`<ellipse cx="-0.04" cy="-0.33" rx="0.36" ry="0.23" fill="${bodyCol}" stroke="${ink}" stroke-width="${ow * 2}"/>`);
  front.push(`<ellipse cx="0.01" cy="-0.25" rx="0.28" ry="0.13" fill="${bellyCol}" stroke="${ink}" stroke-width="${ow * 1.4}"/>`);
  for (let i = 0; i < 4; i += 1) {
    const bx = -0.2 + i * 0.13;
    front.push(line([bx, -0.3], [bx + 0.02, -0.14], 0.012, shade(bellyCol, 0.72), 0.8));
  }
  for (let i = 0; i < 5; i += 1) {
    const sx = -0.3 + i * 0.12;
    const sh = 0.09 + (i % 2) * 0.035;
    front.push(`<polygon points="${P(sx - 0.05, -0.5)} ${P(sx, -0.5 - sh)} ${P(sx + 0.05, -0.5)}" fill="${accent}" stroke="${ink}" stroke-width="${ow * 1.5}" stroke-linejoin="round"/>`);
  }
  // Near legs over the body.
  front.push(leg([[-0.28, -0.24], [-0.34, -0.1], [-0.3, 0]], bodyCol, 0.11));
  front.push(leg([[0.16, -0.26], [0.25, -0.12], [0.22, 0]], bodyCol, 0.11));

  // Near wing spread in front of the shoulder.
  front.push(wing(accent));
  // Wing claw at the elbow.
  front.push(`<circle cx="${n(-0.14)}" cy="${n(-0.62 - 0.16 * spread)}" r="0.036" fill="${bellyCol}" stroke="${ink}" stroke-width="${ow * 1.4}"/>`);

  // Long neck from the chest up to the head, with spikes.
  const neck = `M ${P(0.18, -0.42)} Q ${P(0.28, -0.58)} ${P(0.43, -0.68)}`;
  front.push(`<path d="${neck}" fill="none" stroke="${ink}" stroke-width=".19" stroke-linecap="round"/>`);
  front.push(`<path d="${neck}" fill="none" stroke="${bodyCol}" stroke-width=".145" stroke-linecap="round"/>`);
  front.push(`<polygon points="${P(0.22, -0.5)} ${P(0.18, -0.6)} ${P(0.29, -0.56)}" fill="${accent}" stroke="${ink}" stroke-width="${ow * 1.4}" stroke-linejoin="round"/>`);
  front.push(`<polygon points="${P(0.32, -0.62)} ${P(0.3, -0.73)} ${P(0.4, -0.68)}" fill="${accent}" stroke="${ink}" stroke-width="${ow * 1.4}" stroke-linejoin="round"/>`);

  // Head, horns, snout, eye and a hinged lower jaw.
  front.push(`<path d="M ${P(0.38, -0.76)} Q ${P(0.5, -0.88)} ${P(0.63, -0.81)} L ${P(0.78, -0.71)} Q ${P(0.8, -0.67)} ${P(0.73, -0.65)} L ${P(0.54, -0.64)} Q ${P(0.42, -0.63)} ${P(0.37, -0.72)} Z" fill="${bodyCol}" stroke="${ink}" stroke-width="${ow * 2}" stroke-linejoin="round"/>`);
  // Teeth on the upper jaw.
  for (let i = 0; i < 3; i += 1) {
    const tx = 0.6 + i * 0.055;
    front.push(`<polygon points="${P(tx, -0.655)} ${P(tx + 0.025, -0.655)} ${P(tx + 0.012, -0.61)}" fill="#ffffff" stroke="${ink}" stroke-width="${ow}" stroke-linejoin="round"/>`);
  }
  // Lower jaw opens wide when the dragon attacks.
  const jawDeg = jaw * 95;
  front.push(
    `<g transform="rotate(${n(jawDeg)} 0.5 -0.65)">` +
      `<path d="M ${P(0.48, -0.66)} L ${P(0.72, -0.64)} L ${P(0.68, -0.56)} Q ${P(0.56, -0.52)} ${P(0.48, -0.57)} Z" fill="${shade(bodyCol, 0.86)}" stroke="${ink}" stroke-width="${ow * 1.9}" stroke-linejoin="round"/>` +
      `<polygon points="${P(0.6, -0.585)} ${P(0.625, -0.585)} ${P(0.612, -0.545)}" fill="#ffffff" stroke="${ink}" stroke-width="${ow}" stroke-linejoin="round"/>` +
      `</g>`,
  );
  // Horns sweeping back from the skull.
  front.push(`<path d="M ${P(0.47, -0.84)} Q ${P(0.36, -1.02)} ${P(0.22, -1.04)} Q ${P(0.38, -0.94)} ${P(0.42, -0.78)} Z" fill="${bellyCol}" stroke="${ink}" stroke-width="${ow * 1.8}" stroke-linejoin="round"/>`);
  front.push(`<path d="M ${P(0.55, -0.85)} Q ${P(0.52, -1.03)} ${P(0.42, -1.12)} Q ${P(0.54, -0.98)} ${P(0.51, -0.82)} Z" fill="${shade(bellyCol, 0.86)}" stroke="${ink}" stroke-width="${ow * 1.8}" stroke-linejoin="round"/>`);
  // Glowing slit eye.
  if (tired) {
    front.push(`<path d="M ${P(0.5, -0.78)} L ${P(0.58, -0.7)} M ${P(0.58, -0.78)} L ${P(0.5, -0.7)}" stroke="${ink}" stroke-width=".028" stroke-linecap="round"/>`);
  } else {
    front.push(`<ellipse cx="0.54" cy="-0.74" rx="0.042" ry="0.036" fill="${elem.bright}" stroke="${ink}" stroke-width="${ow * 1.4}"/>`);
    front.push(`<line x1="0.54" y1="-0.768" x2="0.54" y2="-0.712" stroke="${ink}" stroke-width=".02" stroke-linecap="round"/>`);
    front.push(`<path d="M ${P(0.46, -0.79)} L ${P(0.61, -0.765)}" stroke="${ink}" stroke-width=".024" stroke-linecap="round"/>`);
  }
  front.push(`<circle cx="0.725" cy="-0.72" r="0.012" fill="${ink}"/>`);

  // Fire breath pours out of the open mouth during attacks.
  if (attack > 0.05) {
    const fl = 0.24 + 0.62 * attack;
    const flick = 0.05 * Math.sin(t * 24 + o.phase);
    const fx0 = 0.72;
    const fy0 = -0.65;
    const outer = `M ${P(fx0, fy0 - 0.07)} Q ${P(fx0 + fl * 0.55, fy0 - 0.15)} ${P(fx0 + fl, fy0 + 0.02 + flick)} Q ${P(fx0 + fl * 0.55, fy0 + 0.18)} ${P(fx0, fy0 + 0.09)} Z`;
    front.push(`<path d="${outer}" fill="${elem.main}" stroke="${ink}" stroke-width="${ow * 1.3}" opacity=".95"/>`);
    const mid = `M ${P(fx0, fy0 - 0.04)} Q ${P(fx0 + fl * 0.45, fy0 - 0.08)} ${P(fx0 + fl * 0.78, fy0 + 0.02 + flick * 0.6)} Q ${P(fx0 + fl * 0.45, fy0 + 0.1)} ${P(fx0, fy0 + 0.05)} Z`;
    front.push(`<path d="${mid}" fill="${elem.bright}"/>`);
    const core = `M ${P(fx0, fy0 - 0.02)} Q ${P(fx0 + fl * 0.3, fy0 - 0.035)} ${P(fx0 + fl * 0.5, fy0 + 0.015)} Q ${P(fx0 + fl * 0.3, fy0 + 0.05)} ${P(fx0, fy0 + 0.025)} Z`;
    front.push(`<path d="${core}" fill="${elem.glow}"/>`);
    for (let i = 0; i < 5; i += 1) {
      const k = (i + 0.5) / 5;
      const px = fx0 + fl * (0.35 + 0.7 * k);
      const py = fy0 + Math.sin(t * 18 + i * 1.7 + o.phase) * 0.08 * k;
      front.push(`<circle cx="${n(px)}" cy="${n(py)}" r="${n(0.022 - k * 0.012)}" fill="${i % 2 === 0 ? elem.bright : elem.main}"/>`);
    }
  }

  // Frame position: same drift, lift and knock-back clamp as the stick fighters.
  let bodyCx = o.slotX * o.width + pose.drift * o.size * 0.6;
  const actor = o.scene.actors[o.index];
  if (o.style === "fight" && actor?.action === "fight") {
    const margin = o.width * 0.03;
    const reach = o.size * 0.7;
    const lo = margin + reach;
    const hi = o.width - margin - reach;
    bodyCx = lo <= hi ? clamp(bodyCx, lo, hi) : o.width / 2;
  }
  const lift = Math.max(0, pose.lift) * o.size * 1.5;
  const rot = -(pose.lean * 45) - pose.rootTilt * (180 / Math.PI);
  const shadowScale = clamp(1 - Math.max(0, pose.lift) * 1.4, 0.45, 1);
  const outer = [
    `<ellipse cx="${n(bodyCx)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.46 * shadowScale)}" ry="${n(o.size * 0.075 * shadowScale)}" fill="#000000" opacity="${n(0.4 * shadowScale)}"/>`,
    `<ellipse cx="${n(bodyCx)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.62 * shadowScale)}" ry="${n(o.size * 0.1 * shadowScale)}" fill="#000000" opacity="${n(0.14 * shadowScale)}"/>`,
  ].join("");
  return `${outer}<g transform="translate(${n(bodyCx)} ${n(o.groundY - lift)}) scale(${facing * o.size} ${o.size})"><g transform="rotate(${n(rot)} 0 -0.32)">${back.join("")}${front.join("")}</g></g>`;
}

function drawActor(o: ActorFrame): string {
  const actor = o.scene.actors[o.index];
  const cutout = o.characterImages?.[actor?.char ?? -1];
  if (cutout) return spriteActor(o, cutout);
  const { spec, style, palette } = o;
  const m = METRICS[style];
  const activeLine =
    (o.scene.lines ?? []).find((line) => line.char === actor.char && o.t >= line.start && o.t <= line.end) ?? null;
  const speaking = activeLine !== null;
  const mouthOpen = activeLine ? mouthOpenForLine(activeLine, o.t) : 0;
  // Walking in or out overrides the facing so the body always faces the way it moves.
  const facing = o.flowDir !== 0 ? o.flowDir : actor.facing === "left" ? -1 : 1;
  // Fight clips use the shot length so the choreography lands inside the scene, not the cross-fade tail.
  const clipDuration = o.scene.duration > 0 ? o.scene.duration : o.duration;
  const actionEff: AnimAction =
    o.flowDir !== 0 ? "walk" : actor.action === "door" ? (o.atDoor ? "door" : "idle") : actor.action;
  const pose = computePose(actionEff, o.t, clipDuration, o.phase, speaking, spec.role, facing === 1 ? 1 : -1);
  // Dragons and other monsters replace the rival stick fighter with a real beast.
  if (spec.monster === "dragon") {
    return drawDragonActor(o, spec, pose, palette, facing === 1 ? 1 : -1);
  }
  const edge = style === "stick" ? 0 : 1;

  // Stick figures use bright lines; the fight look uses ink-outlined colored stick bodies;
  // kids cartoon uses flat bright fills with thick clean outlines.
  const stickLine = "#f3efff";
  const isStick = style === "stick" || style === "fight";
  const isKids = style === "kids";
  const ow = style === "blocky" ? 0.02 : style === "chibi" || style === "kids" || style === "fight" ? 0.02 : 0.016;
  const ink = INK;
  const limbW = m.limb;
  const outlineW = limbW + ow * 1.7;
  const dim = (c: string, k = 0.72) => shade(c, k);

  // Soft top-lit gradients give clothes, hair and skin real form instead of flat fills.
  const gradientDefs: string[] = [];
  const gradientIds = new Map<string, string>();
  const paint = (color: string): string => {
    if (style === "stick" || style === "fight" || style === "kids") return color;
    const hit = gradientIds.get(color);
    if (hit) return hit;
    const gid = `r${o.index}g${gradientIds.size}`;
    gradientIds.set(color, gid);
    gradientDefs.push(
      `<linearGradient id="${gid}" x1="0.15" y1="0" x2="0.85" y2="1"><stop offset="0" stop-color="${shade(color, 1.18)}"/><stop offset="0.48" stop-color="${color}"/><stop offset="1" stop-color="${shade(color, 0.7)}"/></linearGradient>`,
    );
    return `url(#${gid})`;
  };

  const up: Pt = [Math.sin(pose.lean), -Math.cos(pose.lean)];
  const perp: Pt = [Math.cos(pose.lean), Math.sin(pose.lean)];

  // Leg endpoints with the hip at (0, 0).
  const leg = (thigh: number, knee: number) => {
    const k: Pt = [Math.sin(thigh) * m.thigh, Math.cos(thigh) * m.thigh];
    const shinAngle = thigh - knee;
    const a: Pt = [k[0] + Math.sin(shinAngle) * m.shin, k[1] + Math.cos(shinAngle) * m.shin];
    const toeAngle = shinAngle - Math.PI / 2 + 0.35 * (knee > 0.2 ? 0.4 : 1);
    const toe: Pt = [a[0] + Math.cos(toeAngle) * m.foot * 0.9, a[1] + Math.sin(toeAngle) * m.foot * 0.9 + m.foot * 0.35];
    return { k, a, toe };
  };
  const legA = leg(pose.thighA, pose.kneeA);
  const legB = leg(pose.thighB, pose.kneeB);
  const hipX = pose.hipShift;

  const shoulder: Pt = [up[0] * m.torso, up[1] * m.torso];
  const shA: Pt = [shoulder[0] + perp[0] * 0.014, shoulder[1] + perp[1] * 0.014];
  const shB: Pt = [shoulder[0] - perp[0] * 0.014, shoulder[1] - perp[1] * 0.014];

  const arm = (from: Pt, angles: [number, number]) => {
    const e: Pt = [from[0] + Math.sin(angles[0]) * m.upper, from[1] + Math.cos(angles[0]) * m.upper];
    const fa = angles[0] + angles[1];
    const h: Pt = [e[0] + Math.sin(fa) * m.fore, e[1] + Math.cos(fa) * m.fore];
    return { e, h, fa };
  };
  const armA = arm(shA, pose.armA);
  const armB = arm(shB, pose.armB);

  const headC: Pt = [shoulder[0] + up[0] * (m.headR * 0.92 + 0.022 + m.headR * 0.35), shoulder[1] + up[1] * (m.headR * 0.92 + 0.022 + m.headR * 0.35)];
  const r = m.headR;

  /* ---------- layers ---------- */
  const back: string[] = [];
  const front: string[] = [];

  // Power-up aura glows behind the whole figure, never over the face.
  if (pose.aura > 0.01) {
    const pulse = 1 + 0.07 * Math.sin(o.t * 11);
    back.push(`<circle cx="0" cy="${n(-0.42)}" r="${n(0.58 * pulse)}" fill="url(#rigAura)" opacity="${n(0.62 * pose.aura)}"/>`);
  }

  // Far arm and far leg (behind torso).
  const limbDraw = (a: Pt, b: Pt, w: number, fill: string, outline: boolean): string => {
    if (style === "stick") return line(a, b, w, stickLine);
    if (style === "fight") return line(a, b, w + ow * 1.9, ink) + line(a, b, w, fill);
    if (style === "blocky") {
      const ang = -Math.atan2(b[0] - a[0], b[1] - a[1]) * (180 / Math.PI);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return `<g transform="translate(${n(a[0])} ${n(a[1])}) rotate(${n(ang)})">${roundedRect([0, 0], len, w, fill, ink, outline ? ow : 0)}</g>`;
    }
    return (outline ? line(a, b, w + ow * 1.7, ink) : "") + line(a, b, w, fill);
  };

  // Cloth colors: far side uses a slightly darker tone for depth.
  const topFar = dim(spec.top, 0.78);
  const bottomFar = dim(spec.bottom, 0.76);
  const skinFar = dim(spec.skin, 0.86);

  back.push(limbDraw(shB, armB.e, limbW * 0.92, topFar, true));
  back.push(limbDraw(armB.e, armB.h, limbW * 0.8, skinFar, true));
  if (style === "fight") {
    back.push(`<circle cx="${n(armB.h[0])}" cy="${n(armB.h[1])}" r="${n(limbW * 0.9)}" fill="${dim(spec.accent, 0.78)}" stroke="${ink}" stroke-width="${n(ow * 1.3)}"/>`);
  } else if (style !== "stick") {
    back.push(`<circle cx="${n(armB.h[0])}" cy="${n(armB.h[1])}" r="${n(limbW * 0.48)}" fill="${skinFar}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
  }

  // Far leg.
  back.push(limbDraw([0, 0], legB.k, limbW, bottomFar, true));
  back.push(limbDraw(legB.k, legB.a, limbW * 0.86, bottomFar, true));
  if (style === "blocky") {
    back.push(`<g transform="translate(${n(legB.a[0])} ${n(legB.a[1])})"><rect x="${n(-limbW * 0.5)}" y="${n(-0.01)}" width="${n(limbW * 1.5)}" height="${n(m.foot * 0.5)}" rx="${n(limbW * 0.16)}" fill="${dim(spec.accent, 0.72)}" stroke="${ink}" stroke-width="${n(ow)}"/></g>`);
  } else if (style !== "stick") {
    back.push(limbDraw(legB.a, legB.toe, limbW * 0.95, dim(spec.accent, 0.75), true));
  }

  // Cape behind the body.
  if (spec.accessory === "cape") {
    const flap = Math.sin(o.t * 3.2 + o.phase) * 0.035;
    const capeColor = dim(spec.accent, 0.86);
    const path = `M ${n(shB[0] - 0.02)} ${n(shB[1])} Q ${n(-0.2 - flap)} ${n(0.05)} ${n(-0.21 - flap * 2)} ${n(0.24)} Q ${n(-0.1)} ${n(0.2 + flap)} ${n(0.03)} ${n(0.2)} L ${n(shA[0] + 0.01)} ${n(shA[1] + 0.02)} Z`;
    back.push(`<path d="${path}" fill="${paint(capeColor)}" stroke="${ink}" stroke-width="${n(ow)}" stroke-linejoin="round"/>`);
  }

  // Back hair and head back.
  const hairSway = Math.sin(o.t * 2.2 + o.phase) + 0.4 * swayFactor(o.t);
  if (style !== "blocky" && style !== "stick" && style !== "fight") {
    const backHair = hairBackMarkup(spec.hairStyle, r, paint(dim(spec.hair, 0.86)), ink, ow, hairSway);
    if (backHair) back.push(`<g transform="translate(${n(headC[0])} ${n(headC[1])}) rotate(${n((pose.head + pose.lean * 0.4) * 180 / Math.PI)})">${backHair}</g>`);
  }

  // Torso.
  const torso: string[] = [];
  const shW = m.shoulder;
  const hipW = m.hipW;
  const topL: Pt = [shoulder[0] - perp[0] * shW + hipX * 0, shoulder[1] - perp[1] * shW];
  const topR: Pt = [shoulder[0] + perp[0] * shW, shoulder[1] + perp[1] * shW];
  const botL: Pt = [-perp[0] * hipW, -perp[1] * hipW];
  const botR: Pt = [perp[0] * hipW, perp[1] * hipW];

  if (isStick) {
    torso.push(
      style === "fight"
        ? line([0, 0], shoulder, m.limb * 1.05 + ow * 1.9, ink) + line([0, 0], shoulder, m.limb * 1.05, spec.top)
        : line([0, 0], shoulder, m.limb * 1.05, stickLine),
    );
  } else if (style === "blocky") {
    const ang = -pose.lean * (180 / Math.PI);
    const w = shW * 2;
    torso.push(`<g transform="rotate(${n(ang)})">` +
      `<rect x="${n(-w / 2)}" y="${n(-m.torso - 0.02)}" width="${n(w)}" height="${n(m.torso + 0.03)}" rx="${n(0.02)}" fill="${paint(spec.top)}" stroke="${ink}" stroke-width="${n(ow)}"/>` +
      `<rect x="${n(-w * 0.28)}" y="${n(-m.torso * 0.74)}" width="${n(w * 0.3)}" height="${n(m.torso * 0.36)}" rx="${n(0.008)}" fill="${paint(dim(spec.top, 0.72))}" opacity=".7"/>` +
      `</g>`);
    torso.push(`<rect x="${n(-w / 2 + 0.004)}" y="${n(0.005)}" width="${n(w - 0.008)}" height="${n(0.075)}" rx="${n(0.016)}" fill="${paint(spec.bottom)}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
  } else {
    const bodyPath = `M ${n(topL[0])} ${n(topL[1])} Q ${n(shoulder[0])} ${n(shoulder[1] - 0.02)} ${n(topR[0])} ${n(topR[1])} Q ${n(lerp(topR[0], botR[0], 0.55) + perp[0] * 0.012)} ${n(lerp(topR[1], botR[1], 0.55) + perp[1] * 0.012)} ${n(botR[0])} ${n(botR[1])} L ${n(botL[0])} ${n(botL[1])} Q ${n(lerp(topL[0], botL[0], 0.55) - perp[0] * 0.008)} ${n(lerp(topL[1], botL[1], 0.55) - perp[1] * 0.008)} ${n(topL[0])} ${n(topL[1])} Z`;
    torso.push(`<path d="${bodyPath}" fill="${paint(spec.top)}" stroke="${ink}" stroke-width="${n(ow)}" stroke-linejoin="round"/>`);
    // Cel shade along the back edge and a soft highlight on the lit side.
    torso.push(line([lerp(topL[0], botL[0], 0.15), lerp(topL[1], botL[1], 0.15)], [lerp(topL[0], botL[0], 0.9), lerp(topL[1], botL[1], 0.9)], hipW * 0.62, "#000000", 0.16));
    torso.push(line([lerp(topR[0], botR[0], 0.12) - perp[0] * 0.018, lerp(topR[1], botR[1], 0.12) - perp[1] * 0.018], [lerp(topR[0], botR[0], 0.5) - perp[0] * 0.02, lerp(topR[1], botR[1], 0.5) - perp[1] * 0.02], hipW * 0.16, palette.highlight, 0.3));

    if (style === "anime") {
      // Long coat tail that sways behind the legs.
      const s1 = Math.sin(o.t * 2.4 + o.phase) * 0.02;
      const hem = 0.13;
      const coat = `M ${n(botL[0] - 0.008)} ${n(botL[1])} L ${n(botR[0] + 0.008)} ${n(botR[1])} L ${n(botR[0] + 0.03 + s1)} ${n(hem)} L ${n(-0.02 + s1)} ${n(hem + 0.018)} L ${n(botL[0] - 0.035 + s1 * 0.5)} ${n(hem - 0.006)} Z`;
      torso.push(`<path d="${coat}" fill="${paint(dim(spec.top, 0.88))}" stroke="${ink}" stroke-width="${n(ow)}" stroke-linejoin="round"/>`);
      torso.push(line([0.012, 0.02], [0.03 + s1, hem - 0.014], 0.012, spec.accent, 0.8));
    } else {
      // Skirt or shorts in the lower color, with an accent belt line.
      const skirtH = style === "chibi" || isKids ? 0.075 : 0.085;
      const w2 = hipW * (style === "cartoon" || isKids ? 1.42 : 1.3);
      const s1 = Math.sin(o.t * 2.6 + o.phase) * 0.012;
      const skirt = `M ${n(botL[0])} ${n(botL[1])} L ${n(botR[0])} ${n(botR[1])} L ${n(perp[0] * w2 + 0.015 + s1)} ${n(skirtH)} L ${n(-perp[0] * w2 * 0.8 - 0.015 + s1)} ${n(skirtH)} Z`;
      torso.push(`<path d="${skirt}" fill="${paint(spec.bottom)}" stroke="${ink}" stroke-width="${n(ow)}" stroke-linejoin="round"/>`);
      torso.push(line([-perp[0] * hipW, -0.008], [perp[0] * hipW, -0.008], 0.016, spec.accent));
    }
    if (style === "chibi" || style === "cartoon" || isKids) {
      torso.push(`<path d="M ${n(shA[0] + perp[0] * 0.015)} ${n(shA[1] + 0.02)} Q ${n(botR[0] * 0.9 + 0.01)} ${n(-0.06)} ${n(botR[0] * 0.92)} ${n(-0.02)}" fill="none" stroke="${spec.accent}" stroke-width="${n(0.03)}" stroke-linecap="round"/>`);
    }
  }

  // Shining steel armor for fight-scene fighters: plate, belt, pauldrons, bracers, knee guards and a horned helmet.
  const armored = style === "fight";
  const armorElem = spec.element ? ELEMENT_COLORS[spec.element] : null;
  const plateLight = "#f4f9ff";
  const plateMid = "#c6d6ea";
  const plateDark = "#8299b8";
  const armorTrim = armorElem ? armorElem.bright : spec.accent;
  const armorGem = armorElem ? armorElem.glow : "#ffffff";
  const aow = ow * 0.72;
  const ptStr = (q: Pt[]): string => q.map((v) => `${n(v[0])},${n(v[1])}`).join(" ");
  if (armored) {
    // Back shoulder cap and far knee guard sit behind the torso.
    back.push(`<circle cx="${n(shB[0])}" cy="${n(shB[1] - 0.01)}" r="${n(limbW * 1.5)}" fill="${plateDark}" stroke="${ink}" stroke-width="${n(aow * 1.3)}"/>`);
    back.push(`<circle cx="${n(legB.k[0])}" cy="${n(legB.k[1])}" r="${n(limbW * 1.15)}" fill="${plateDark}" stroke="${ink}" stroke-width="${n(aow * 1.2)}"/>`);
    // Chest plate with a lit bevel, raised ridge, glowing gem and a studded belt.
    const cw = limbW * 1.9;
    const cTop: Pt = [shoulder[0] - up[0] * 0.075, shoulder[1] - up[1] * 0.075];
    const cBot: Pt = [up[0] * m.torso * 0.42, up[1] * m.torso * 0.42];
    const eTL: Pt = [cTop[0] - perp[0] * cw * 1.0, cTop[1] - perp[1] * cw * 1.0];
    const eTR: Pt = [cTop[0] + perp[0] * cw * 1.0, cTop[1] + perp[1] * cw * 1.0];
    const eBR: Pt = [cBot[0] + perp[0] * cw * 0.85, cBot[1] + perp[1] * cw * 0.62];
    const eBL: Pt = [cBot[0] - perp[0] * cw * 0.85, cBot[1] - perp[1] * cw * 0.62];
    torso.push(`<polygon points="${ptStr([eTL, eTR, eBR, eBL])}" fill="${plateMid}" stroke="${ink}" stroke-width="${n(aow * 1.5)}" stroke-linejoin="round"/>`);
    torso.push(`<polygon points="${ptStr([eTL, [(eTL[0] + eTR[0]) / 2, (eTL[1] + eTR[1]) / 2], [(eBL[0] + eBR[0]) / 2, (eBL[1] + eBR[1]) / 2], eBL])}" fill="${plateLight}"/>`);
    const midL: Pt = [(eTL[0] + eBL[0]) / 2, (eTL[1] + eBL[1]) / 2];
    const midR: Pt = [(eTR[0] + eBR[0]) / 2, (eTR[1] + eBR[1]) / 2];
    torso.push(line(midL, midR, 0.014, plateDark, 0.85));
    const gx = (eTL[0] + eTR[0] + eBL[0] + eBR[0]) / 4;
    const gy = (eTL[1] + eTR[1] + eBL[1] + eBR[1]) / 4;
    torso.push(`<circle cx="${n(gx)}" cy="${n(gy)}" r="${n(limbW * 0.95)}" fill="${armorTrim}" stroke="${ink}" stroke-width="${n(aow * 1.2)}"/>`);
    torso.push(`<circle cx="${n(gx)}" cy="${n(gy)}" r="${n(limbW * 0.45)}" fill="${armorGem}"/>`);
    torso.push(line(eBL, eBR, limbW * 0.62, armorTrim));
  }

  // Near leg, drawn over the torso hem.
  front.push(limbDraw([0, 0], legA.k, limbW, spec.bottom, true));
  front.push(limbDraw(legA.k, legA.a, limbW * 0.86, spec.bottom, true));
  if (armored) {
    // Steel greave over the shin and a round knee guard with a glowing rivet.
    front.push(line(legA.k, legA.a, limbW * 0.9 + aow * 1.3, ink) + line(legA.k, legA.a, limbW * 0.9, plateMid));
    front.push(`<circle cx="${n(legA.k[0])}" cy="${n(legA.k[1])}" r="${n(limbW * 1.25)}" fill="${plateMid}" stroke="${ink}" stroke-width="${n(aow * 1.3)}"/>`);
    front.push(`<circle cx="${n(legA.k[0] - limbW * 0.28)}" cy="${n(legA.k[1] - limbW * 0.3)}" r="${n(limbW * 0.5)}" fill="${plateLight}"/>`);
    front.push(`<circle cx="${n(legA.k[0])}" cy="${n(legA.k[1])}" r="${n(limbW * 0.42)}" fill="${armorTrim}"/>`);
  }
  if (style === "blocky") {
    front.push(`<g transform="translate(${n(legA.a[0])} ${n(legA.a[1])})"><rect x="${n(-limbW * 0.5)}" y="${n(-0.01)}" width="${n(limbW * 1.5)}" height="${n(m.foot * 0.5)}" rx="${n(limbW * 0.16)}" fill="${spec.accent}" stroke="${ink}" stroke-width="${n(ow)}"/></g>`);
  } else if (style !== "stick") {
    front.push(limbDraw(legA.a, legA.toe, limbW * 0.95, spec.accent, true));
  } else {
    front.push(line(legA.a, legA.toe, m.limb * 0.9, stickLine));
  }

  // Scarf band and trailing ribbon sit under the head, above the torso.
  if (spec.accessory === "scarf") {
    const nk: Pt = [shoulder[0] + up[0] * 0.008, shoulder[1] + up[1] * 0.008];
    const w1 = Math.sin(o.t * 3.4 + o.phase);
    const w2 = Math.sin(o.t * 3.4 + o.phase + 1.3);
    const ribbon = `M ${n(nk[0] - 0.02)} ${n(nk[1] + 0.01)} Q ${n(nk[0] - 0.13)} ${n(nk[1] + 0.07 + 0.025 * w1)} ${n(nk[0] - 0.23)} ${n(nk[1] + 0.14 + 0.05 * w1)} Q ${n(nk[0] - 0.17)} ${n(nk[1] + 0.16 + 0.04 * w2)} ${n(nk[0] - 0.08)} ${n(nk[1] + 0.12 + 0.02 * w2)} Z`;
    front.push(`<path d="${ribbon}" fill="${paint(dim(spec.accent, 0.86))}" stroke="${ink}" stroke-width="${n(ow)}" stroke-linejoin="round"/>`);
    front.push(`<ellipse cx="${n(nk[0])}" cy="${n(nk[1] + 0.012)}" rx="${n(shW * 0.6 + 0.012)}" ry="${n(0.024)}" fill="${paint(spec.accent)}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
  }

  // Head group.
  const headTilt = (pose.head + pose.lean * 0.4) * (180 / Math.PI);
  const headParts: string[] = [];
  if (style === "blocky") {
    const hw = r * 0.92;
    headParts.push(`<rect x="${n(-hw)}" y="${n(-hw * 1.05)}" width="${n(hw * 2)}" height="${n(hw * 2.05)}" rx="${n(r * 0.26)}" fill="${paint(spec.skin)}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
  } else {
    headParts.push(
      `<circle cx="0" cy="0" r="${n(style === "fight" ? r * 1.08 : r)}" fill="${paint(spec.skin)}" stroke="${style === "stick" ? stickLine : ink}" stroke-width="${n(style === "stick" ? m.limb * 0.9 : style === "fight" ? ow * 1.9 : ow)}"/>`,
    );
  }
  const blinkPhase = (o.t * 0.35 + o.phase * 0.7) % 1;
  const blink = blinkPhase > 0.92 ? (blinkPhase - 0.92) / 0.08 : 0;
  headParts.push(faceMarkup(pose.expr, r, spec, style, mouthOpen, speaking, blink));
  if (armored) {
    // Horned steel helmet: brow guard, cheek plates, lit shine, a bright crest and a gem.
    const hr = r * 1.12;
    headParts.push(`<path d="M ${n(-hr)} ${n(-hr * 0.3)} Q ${n(-hr * 1.04)} ${n(-hr * 1.62)} ${n(0)} ${n(-hr * 1.56)} Q ${n(hr * 1.04)} ${n(-hr * 1.62)} ${n(hr)} ${n(-hr * 0.3)} L ${n(hr * 0.88)} ${n(-hr * 0.02)} L ${n(hr * 0.58)} ${n(-hr * 0.2)} L ${n(-hr * 0.58)} ${n(-hr * 0.2)} L ${n(-hr * 0.88)} ${n(-hr * 0.02)} Z" fill="${plateMid}" stroke="${ink}" stroke-width="${n(aow * 1.6)}" stroke-linejoin="round"/>`);
    headParts.push(`<path d="M ${n(-hr * 0.7)} ${n(-hr * 0.36)} Q ${n(0)} ${n(-hr * 0.66)} ${n(hr * 0.7)} ${n(-hr * 0.36)} Q ${n(0)} ${n(-hr * 1.2)} ${n(-hr * 0.7)} ${n(-hr * 0.36)} Z" fill="${plateLight}"/>`);
    // Crest fin on top.
    headParts.push(`<path d="M ${n(-hr * 0.12)} ${n(-hr * 1.5)} Q ${n(hr * 0.3)} ${n(-hr * 2.15)} ${n(hr * 0.98)} ${n(-hr * 1.8)} Q ${n(hr * 0.45)} ${n(-hr * 1.6)} ${n(hr * 0.34)} ${n(-hr * 1.36)} Z" fill="${armorTrim}" stroke="${ink}" stroke-width="${n(aow * 1.4)}" stroke-linejoin="round"/>`);
    // Two curved horns at the sides.
    headParts.push(`<path d="M ${n(-hr * 0.82)} ${n(-hr * 0.9)} Q ${n(-hr * 1.68)} ${n(-hr * 1.42)} ${n(-hr * 1.2)} ${n(-hr * 2.05)} Q ${n(-hr * 1.02)} ${n(-hr * 1.48)} ${n(-hr * 0.55)} ${n(-hr * 1.16)} Z" fill="${plateLight}" stroke="${ink}" stroke-width="${n(aow * 1.4)}" stroke-linejoin="round"/>`);
    headParts.push(`<path d="M ${n(hr * 0.82)} ${n(-hr * 0.9)} Q ${n(hr * 1.68)} ${n(-hr * 1.42)} ${n(hr * 1.2)} ${n(-hr * 2.05)} Q ${n(hr * 1.02)} ${n(-hr * 1.48)} ${n(hr * 0.55)} ${n(-hr * 1.16)} Z" fill="${plateLight}" stroke="${ink}" stroke-width="${n(aow * 1.4)}" stroke-linejoin="round"/>`);
    // Brow gem.
    headParts.push(`<circle cx="0" cy="${n(-hr * 0.62)}" r="${n(hr * 0.22)}" fill="${armorTrim}" stroke="${ink}" stroke-width="${n(aow * 1.2)}"/>`);
    headParts.push(`<circle cx="${n(-hr * 0.05)}" cy="${n(-hr * 0.69)}" r="${n(hr * 0.09)}" fill="${armorGem}"/>`);
  }
  if (style !== "stick" && style !== "fight") {
    // Soft cel shading on the jaw and under the fringe gives the face more depth.
    headParts.push(`<path d="M ${n(-0.62 * r)} ${n(0.58 * r)} Q ${n(0)} ${n(0.9 * r)} ${n(0.6 * r)} ${n(0.54 * r)}" fill="none" stroke="${ink}" stroke-opacity=".12" stroke-width="${n(0.11 * r)}" stroke-linecap="round"/>`);
    headParts.push(`<path d="M ${n(-0.8 * r)} ${n(-0.36 * r)} Q ${n(0)} ${n(-0.6 * r)} ${n(0.8 * r)} ${n(-0.38 * r)}" fill="none" stroke="${ink}" stroke-opacity=".1" stroke-width="${n(0.13 * r)}" stroke-linecap="round"/>`);
    headParts.push(hairFrontMarkup(spec.hairStyle, r, paint(spec.hair), ink, ow, palette.highlight));
    headParts.push(accessoryOnHead(spec.accessory, r, spec.accent, ink, o.t));
  } else {
    headParts.push(accessoryOnHead(spec.accessory, r, spec.accent, ink, o.t));
  }

  // Neck (short) so the head does not float.
  if (style !== "stick" && style !== "fight") {
    front.push(line([shoulder[0], shoulder[1]], [headC[0] - up[0] * r * 0.5, headC[1] - up[1] * r * 0.5], 0.028, spec.skin));
  }
  front.push(`<g transform="translate(${n(headC[0])} ${n(headC[1])}) rotate(${n(headTilt)})">${headParts.join("")}</g>`);
  if (style !== "stick" && style !== "fight") {
    const mark = expressionMark(pose.expr, r, o.t, ink, spec.accent);
    if (mark) front.push(`<g transform="translate(${n(headC[0])} ${n(headC[1])}) rotate(${n(headTilt)})">${mark}</g>`);
  }

  // Weapon or staff follows the near hand. Fight scenes are bare-handed, so no blades there.
  if (style !== "fight" && (spec.accessory === "sword" || spec.accessory === "staff")) {
    const dirAngle = armA.fa;
    const dir: Pt = [Math.sin(dirAngle), Math.cos(dirAngle)];
    const hand = armA.h;
    if (spec.accessory === "sword") {
      const tip: Pt = [hand[0] + dir[0] * 0.3, hand[1] + dir[1] * 0.3];
      const guardA: Pt = [hand[0] + perpArm(dirAngle)[0] * 0.045, hand[1] + perpArm(dirAngle)[1] * 0.045];
      const guardB: Pt = [hand[0] - perpArm(dirAngle)[0] * 0.045, hand[1] - perpArm(dirAngle)[1] * 0.045];
      front.push(line(guardA, guardB, 0.022, dim(spec.accent, 0.7)));
      front.push(line(hand, tip, 0.052 + ow, ink));
      front.push(line(hand, tip, 0.052, "#e9f4ff"));
      front.push(line([lerp(hand[0], tip[0], 0.1), lerp(hand[1], tip[1], 0.1)], [lerp(hand[0], tip[0], 0.85), lerp(hand[1], tip[1], 0.85)], 0.016, palette.highlight, 0.9));
    } else {
      const top: Pt = [hand[0] - dir[0] * 0.3, hand[1] - dir[1] * 0.3];
      const base: Pt = [hand[0] + dir[0] * 0.24, hand[1] + dir[1] * 0.24];
      front.push(line(top, base, 0.03 + ow * 1.6, ink));
      front.push(line(top, base, 0.03, "#d9c7a3"));
      front.push(`<circle cx="${n(top[0])}" cy="${n(top[1])}" r="${n(0.042)}" fill="${spec.accent}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
      front.push(`<circle cx="${n(top[0] - 0.012)}" cy="${n(top[1] - 0.014)}" r="${n(0.014)}" fill="${palette.highlight}" opacity=".85"/>`);
    }
  }

  // Fantasy elemental weapon for the stick-fighter look, held in the near hand.
  const elemPal = spec.element ? ELEMENT_COLORS[spec.element] : null;
  const clashPal = o.otherElement && o.otherElement !== spec.element ? ELEMENT_COLORS[o.otherElement] : elemPal;
  const weaponFx: string[] = [];
  let weaponTip: Pt | null = null;
  if (style === "fight" && spec.weapon && elemPal) {
    const dirAngle = armA.fa;
    const dir: Pt = [Math.sin(dirAngle), Math.cos(dirAngle)];
    const perpW: Pt = [Math.cos(dirAngle), -Math.sin(dirAngle)];
    const hand = armA.h;
    const glow = 0.8 + 0.2 * Math.sin(o.t * 9 + o.phase);
    // Point in the hand frame: b across the weapon, l along it toward the tip.
    const P = (b: number, l: number): Pt => [hand[0] + perpW[0] * b + dir[0] * l, hand[1] + perpW[1] * b + dir[1] * l];
    const poly = (pts: Pt[]): string => pts.map((q) => `${n(q[0])},${n(q[1])}`).join(" ");
    const tipSparkle = (tip: Pt) => {
      const s = 0.03 + 0.012 * Math.sin(o.t * 12 + o.phase);
      weaponFx.push(`<circle cx="${n(tip[0])}" cy="${n(tip[1])}" r="${n(s * 1.7)}" fill="${elemPal.main}" opacity="${n(0.6 * glow)}"/>`);
      weaponFx.push(`<circle cx="${n(tip[0])}" cy="${n(tip[1])}" r="${n(s * 0.75)}" fill="${elemPal.glow}"/>`);
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * TAU + o.t * 2.4;
        const L = s * (i % 2 === 0 ? 2.3 : 1.4);
        weaponFx.push(line([tip[0] + Math.cos(a) * s * 0.5, tip[1] + Math.sin(a) * s * 0.5], [tip[0] + Math.cos(a) * L, tip[1] + Math.sin(a) * L], 0.013, elemPal.glow, 0.9));
      }
    };
    if (spec.weapon === "staff") {
      const top = P(0, -0.3);
      const base = P(0, 0.3);
      weaponTip = top;
      front.push(line(top, base, 0.046 + ow * 1.7, ink));
      front.push(line(top, base, 0.032, "#d9b877"));
      front.push(`<circle cx="${n(top[0])}" cy="${n(top[1])}" r="${n(0.095)}" fill="${elemPal.main}" opacity="${n(0.42 * glow)}"/>`);
      front.push(`<circle cx="${n(top[0])}" cy="${n(top[1])}" r="${n(0.06)}" fill="${elemPal.bright}" stroke="${ink}" stroke-width="${n(ow * 1.5)}"/>`);
      front.push(`<circle cx="${n(top[0] - 0.016)}" cy="${n(top[1] - 0.018)}" r="${n(0.022)}" fill="${elemPal.glow}"/>`);
      tipSparkle(top);
    } else if (spec.weapon === "hammer") {
      const tail = P(0, -0.09);
      const headC = P(0, 0.3);
      weaponTip = P(0, 0.39);
      front.push(line(tail, headC, 0.046 + ow * 1.7, ink));
      front.push(line(tail, headC, 0.032, "#b9854a"));
      const hw = 0.15;
      const hh = 0.12;
      const corners: Pt[] = [
        [headC[0] + perpW[0] * hw, headC[1] + perpW[1] * hw],
        [headC[0] + perpW[0] * hw + dir[0] * hh, headC[1] + perpW[1] * hw + dir[1] * hh],
        [headC[0] - perpW[0] * hw + dir[0] * hh, headC[1] - perpW[1] * hw + dir[1] * hh],
        [headC[0] - perpW[0] * hw, headC[1] - perpW[1] * hw],
      ];
      front.push(`<polygon points="${poly(corners)}" fill="${elemPal.main}" stroke="${ink}" stroke-width="${n(ow * 1.8)}" stroke-linejoin="round"/>`);
      front.push(`<polygon points="${poly(corners.map((q): Pt => [(q[0] + headC[0]) / 2, (q[1] + headC[1]) / 2]))}" fill="${elemPal.bright}" opacity=".8"/>`);
      tipSparkle(weaponTip);
    } else if (spec.weapon === "axe") {
      const shaftTop = P(0, 0.41);
      const shaftBot = P(0, -0.13);
      weaponTip = P(0.31, 0.29);
      // Wooden haft with ink outline, grain, wrapped grip and a glowing butt cap.
      front.push(line(shaftBot, shaftTop, 0.05 + ow * 1.7, ink));
      front.push(line(shaftBot, shaftTop, 0.034, "#8a5a32"));
      front.push(line(P(-0.006, -0.09), P(-0.006, 0.37), 0.009, "#a8703f", 0.6));
      for (let i = 0; i < 3; i += 1) {
        front.push(line(P(-0.026, -0.04 + i * 0.05), P(0.026, -0.04 + i * 0.05), 0.022, "#5c3b26"));
      }
      front.push(`<circle cx="${n(shaftBot[0])}" cy="${n(shaftBot[1])}" r="${n(0.038)}" fill="${elemPal.main}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
      front.push(`<circle cx="${n(shaftBot[0])}" cy="${n(shaftBot[1])}" r="${n(0.016)}" fill="${elemPal.glow}"/>`);
      // Double-headed battle axe: two mirrored blades on the haft, each with an ink outline,
      // element fill, bright curved cutting edge and white-hot core.
      for (const side of [-1, 1]) {
        // Big crescent battle blade with a hooked upper horn and a swept lower beard.
        const axeHead: Pt[] = [P(side * 0.02, 0.36), P(side * 0.1, 0.46), P(side * 0.22, 0.48), P(side * 0.31, 0.38), P(side * 0.335, 0.27), P(side * 0.28, 0.13), P(side * 0.14, 0.07), P(side * 0.02, 0.19), P(side * 0.06, 0.285)];
        front.push(`<polygon points="${poly(axeHead)}" fill="${elemPal.main}" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
        // Dark cheek shadow next to the haft, then the bright honed edge and white-hot cutting core.
        front.push(`<polygon points="${poly([P(side * 0.06, 0.31), P(side * 0.11, 0.19), P(side * 0.12, 0.37)])}" fill="${ink}" opacity=".24"/>`);
        const axeEdge: Pt[] = [P(side * 0.16, 0.455), P(side * 0.225, 0.462), P(side * 0.305, 0.372), P(side * 0.325, 0.265), P(side * 0.27, 0.135), P(side * 0.16, 0.085), P(side * 0.2, 0.24), P(side * 0.195, 0.36)];
        front.push(`<polygon points="${poly(axeEdge)}" fill="${elemPal.bright}"/>`);
        const axeCore: Pt[] = [P(side * 0.245, 0.435), P(side * 0.285, 0.365), P(side * 0.298, 0.275), P(side * 0.255, 0.17), P(side * 0.262, 0.29)];
        front.push(`<polygon points="${poly(axeCore)}" fill="${elemPal.glow}" opacity=".95"/>`);
        // Engraved rune lines across the blade face.
        front.push(line(P(side * 0.1, 0.3), P(side * 0.19, 0.32), 0.012, elemPal.glow, 0.9));
        front.push(line(P(side * 0.11, 0.26), P(side * 0.17, 0.23), 0.011, elemPal.glow, 0.75));
        // Polished silver shine along the outer cutting edge.
        const e1 = P(side * 0.3, 0.38);
        const e2 = P(side * 0.335, 0.28);
        const e3 = P(side * 0.265, 0.145);
        front.push(`<path d="M ${n(e1[0])} ${n(e1[1])} Q ${n(e2[0])} ${n(e2[1])} ${n(e3[0])} ${n(e3[1])}" fill="none" stroke="#ffffff" stroke-width=".014" stroke-linecap="round" opacity=".85"/>`);
      }
      // Twin collars holding the head on the haft, a top spike and a gem in the middle.
      front.push(line(P(-0.055, 0.23), P(0.055, 0.23), 0.042 + ow * 1.4, ink));
      front.push(line(P(-0.055, 0.23), P(0.055, 0.23), 0.028, elemPal.bright));
      front.push(line(P(-0.055, 0.32), P(0.055, 0.32), 0.032 + ow * 1.2, ink));
      front.push(line(P(-0.055, 0.32), P(0.055, 0.32), 0.02, elemPal.main));
      front.push(`<polygon points="${poly([P(-0.045, 0.4), P(0, 0.52), P(0.045, 0.4)])}" fill="${elemPal.bright}" stroke="${ink}" stroke-width="${n(ow * 1.7)}" stroke-linejoin="round"/>`);
      const gem = P(0, 0.275);
      front.push(`<circle cx="${n(gem[0])}" cy="${n(gem[1])}" r="${n(0.036)}" fill="${elemPal.glow}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
      tipSparkle(weaponTip);
    } else if (spec.weapon === "spear") {
      const tail = P(0, -0.26);
      const neck = P(0, 0.2);
      const tip = P(0, 0.5);
      weaponTip = tip;
      // Long wooden shaft with ink outline, wrapped grip and a glowing butt cap.
      front.push(line(tail, neck, 0.05 + ow * 1.7, ink));
      front.push(line(tail, neck, 0.034, "#8a5a32"));
      for (let i = 0; i < 3; i += 1) {
        front.push(line(P(-0.026, -0.07 + i * 0.05), P(0.026, -0.07 + i * 0.05), 0.022, "#5c3b26"));
      }
      front.push(`<circle cx="${n(tail[0])}" cy="${n(tail[1])}" r="${n(0.038)}" fill="${elemPal.main}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
      front.push(`<circle cx="${n(tail[0])}" cy="${n(tail[1])}" r="${n(0.016)}" fill="${elemPal.glow}"/>`);
      // Fluttering ribbon tassel under the head.
      for (const side of [-1, 1]) {
        const sway = 0.025 * Math.sin(o.t * 8 + o.phase + side);
        const r0 = P(side * 0.01, 0.19);
        const r1 = P(side * 0.06, 0.13);
        const r2 = P(side * (0.035 + sway), 0.05);
        front.push(`<path d="M ${n(r0[0])} ${n(r0[1])} Q ${n(r1[0])} ${n(r1[1])} ${n(r2[0])} ${n(r2[1])}" fill="none" stroke="${ink}" stroke-width=".034" stroke-linecap="round"/>`);
        front.push(`<path d="M ${n(r0[0])} ${n(r0[1])} Q ${n(r1[0])} ${n(r1[1])} ${n(r2[0])} ${n(r2[1])}" fill="none" stroke="${elemPal.main}" stroke-width=".02" stroke-linecap="round"/>`);
      }
      // Collar ring below the blade.
      front.push(line(P(-0.045, 0.2), P(0.045, 0.2), 0.042 + ow * 1.4, ink));
      front.push(line(P(-0.045, 0.2), P(0.045, 0.2), 0.026, elemPal.bright));
      // Steel leaf blade with ink outline, element fill, bright bevel and white-hot core.
      const sb = 0.045;
      const spearBlade: Pt[] = [P(-sb * 0.5, 0.2), P(-sb, 0.3), P(-sb * 0.55, 0.41), tip, P(sb * 0.55, 0.41), P(sb, 0.3), P(sb * 0.5, 0.2)];
      front.push(`<polygon points="${poly(spearBlade)}" fill="${elemPal.main}" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
      front.push(`<polygon points="${poly([P(0, 0.22), P(sb * 0.5, 0.3), P(0, 0.44), P(-sb * 0.5, 0.3)])}" fill="${elemPal.bright}"/>`);
      front.push(`<polygon points="${poly([P(0, 0.25), P(sb * 0.22, 0.31), P(0, 0.41), P(-sb * 0.22, 0.31)])}" fill="${elemPal.glow}" opacity=".95"/>`);
      for (let i = 0; i < 3; i += 1) {
        const k = 0.25 + i * 0.045;
        front.push(line(P(-sb * 0.4, k), P(sb * 0.4, k), 0.011, elemPal.main, 0.85));
      }
      tipSparkle(tip);
    } else if (spec.weapon === "scythe") {
      const tail = P(0, -0.22);
      const top = P(0, 0.37);
      weaponTip = P(0.36, 0.21);
      // Dark crooked wooden shaft with ink outline and wrapped grip.
      front.push(line(tail, top, 0.05 + ow * 1.7, ink));
      front.push(line(tail, top, 0.034, "#6b3f2a"));
      for (let i = 0; i < 3; i += 1) {
        front.push(line(P(-0.026, -0.12 + i * 0.05), P(0.026, -0.12 + i * 0.05), 0.022, "#3f2a1c"));
      }
      front.push(`<circle cx="${n(tail[0])}" cy="${n(tail[1])}" r="${n(0.038)}" fill="${elemPal.main}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
      front.push(`<circle cx="${n(tail[0])}" cy="${n(tail[1])}" r="${n(0.016)}" fill="${elemPal.glow}"/>`);
      // Collar at the top of the shaft.
      front.push(line(P(-0.05, 0.34), P(0.05, 0.34), 0.042 + ow * 1.4, ink));
      front.push(line(P(-0.05, 0.34), P(0.05, 0.34), 0.026, elemPal.bright));
      // Long curved reaper blade: ink outline, element fill, bright bevel and glowing edge.
      const scytheBlade: Pt[] = [P(0, 0.4), P(0.1, 0.44), P(0.23, 0.41), P(0.33, 0.32), P(0.39, 0.17), P(0.3, 0.23), P(0.2, 0.31), P(0.08, 0.34), P(0, 0.32)];
      front.push(`<polygon points="${poly(scytheBlade)}" fill="${elemPal.main}" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
      const scytheInset: Pt[] = [P(0.03, 0.37), P(0.11, 0.4), P(0.21, 0.37), P(0.29, 0.3), P(0.33, 0.22), P(0.26, 0.27), P(0.17, 0.33), P(0.07, 0.35)];
      front.push(`<polygon points="${poly(scytheInset)}" fill="${elemPal.bright}"/>`);
      const scytheCore: Pt[] = [P(0.07, 0.365), P(0.13, 0.38), P(0.2, 0.35), P(0.26, 0.3), P(0.28, 0.27), P(0.2, 0.33), P(0.12, 0.355)];
      front.push(`<polygon points="${poly(scytheCore)}" fill="${elemPal.glow}" opacity=".95"/>`);
      // Gem in the collar.
      const sgem = P(0, 0.36);
      front.push(`<circle cx="${n(sgem[0])}" cy="${n(sgem[1])}" r="${n(0.03)}" fill="${elemPal.glow}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
      tipSparkle(weaponTip);
    } else {
      // Sword or blade: a bold cartoon blade, a little shorter than the arm reach.
      const len = spec.weapon === "blade" ? 0.34 : 0.33;
      const tip = P(0, len);
      weaponTip = tip;
      const bw = 0.052;
      // Soft element halo behind the blade.
      front.push(line(P(0, 0.03), P(0, len), 0.15, elemPal.main, 0.2 * glow));
      // Pommel: glowing gem set in an ink-outlined knob.
      const pommel = P(0, -0.078);
      front.push(`<circle cx="${n(pommel[0])}" cy="${n(pommel[1])}" r="${n(0.046)}" fill="${elemPal.main}" stroke="${ink}" stroke-width="${n(ow * 1.6)}"/>`);
      front.push(`<circle cx="${n(pommel[0])}" cy="${n(pommel[1])}" r="${n(0.022)}" fill="${elemPal.glow}"/>`);
      // Leather-wrapped grip with two wrap bands.
      front.push(line(P(0, -0.06), P(0, 0.035), 0.05 + ow * 1.5, ink));
      front.push(line(P(0, -0.06), P(0, 0.035), 0.034, "#5c3b26"));
      front.push(line(P(-0.02, -0.036), P(0.02, -0.022), 0.012, "#8a5a32"));
      front.push(line(P(-0.02, -0.008), P(0.02, 0.006), 0.012, "#8a5a32"));
      front.push(line(P(-0.02, 0.02), P(0.02, 0.034), 0.012, "#8a5a32"));
      // Cross guard with ink outline, element fill, round quillon tips and a centre gem.
      front.push(line(P(-0.095, 0.04), P(0.095, 0.04), 0.05 + ow * 1.5, ink));
      front.push(line(P(-0.095, 0.04), P(0.095, 0.04), 0.034, elemPal.main));
      front.push(line(P(-0.085, 0.04), P(0.085, 0.04), 0.011, elemPal.bright, 0.9));
      for (const side of [-1, 1]) {
        const quillon = P(side * 0.1, 0.045);
        // Flared guard wing, then the round glowing quillon knob on its tip.
        front.push(`<polygon points="${poly([P(side * 0.07, 0.085), P(side * 0.125, 0.045), P(side * 0.07, 0.005)])}" fill="${elemPal.bright}" stroke="${ink}" stroke-width="${n(ow * 1.4)}" stroke-linejoin="round"/>`);
        front.push(`<circle cx="${n(quillon[0])}" cy="${n(quillon[1])}" r="${n(0.03)}" fill="${elemPal.bright}" stroke="${ink}" stroke-width="${n(ow * 1.4)}"/>`);
        front.push(`<circle cx="${n(quillon[0])}" cy="${n(quillon[1])}" r="${n(0.013)}" fill="${elemPal.glow}"/>`);
      }
      const guardGem = P(0, 0.045);
      front.push(`<circle cx="${n(guardGem[0])}" cy="${n(guardGem[1])}" r="${n(0.026)}" fill="${elemPal.glow}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
      // Leaf-shaped blade: ink outline, element fill, bright edges, fuller groove and white-hot core.
      const outline: Pt[] = [P(-bw * 0.62, 0.055), P(-bw, len * 0.22), P(-bw * 0.82, len * 0.7), tip, P(bw * 0.82, len * 0.7), P(bw, len * 0.22), P(bw * 0.62, 0.055)];
      front.push(`<polygon points="${poly(outline)}" fill="${elemPal.main}" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
      // Dark forge shadow along one cheek and a lit bevel on the other give the blade depth.
      front.push(`<polygon points="${poly([P(0, 0.07), P(-bw * 0.9, len * 0.23), P(-bw * 0.74, len * 0.68), P(0, len * 0.985)])}" fill="${ink}" opacity=".26"/>`);
      front.push(`<polygon points="${poly([P(bw * 0.42, 0.09), P(bw * 0.86, len * 0.24), P(bw * 0.66, len * 0.66), P(bw * 0.32, len * 0.84)])}" fill="#ffffff" opacity=".3"/>`);
      // Two small engraved rune marks near the base of the blade.
      for (let i = 0; i < 2; i += 1) {
        const rune = P(bw * 0.34, len * (0.16 + i * 0.14));
        front.push(`<circle cx="${n(rune[0])}" cy="${n(rune[1])}" r="${n(0.014)}" fill="${elemPal.glow}" opacity=".95"/>`);
      }
      front.push(`<polygon points="${poly([P(0, 0.075), P(bw * 0.52, len * 0.26), P(0, len * 0.93), P(-bw * 0.52, len * 0.26)])}" fill="${elemPal.bright}"/>`);
      front.push(`<polygon points="${poly([P(0, 0.11), P(bw * 0.24, len * 0.3), P(0, len * 0.84), P(-bw * 0.12, len * 0.32)])}" fill="${elemPal.glow}" opacity=".95"/>`);
      // Fuller groove down the centre and a bright shine line along the cutting edge.
      front.push(line(P(0, 0.085), P(0, len * 0.74), 0.014, elemPal.main, 0.8));
      front.push(line(P(bw * 0.66, len * 0.18), P(bw * 0.56, len * 0.64), 0.01, "#ffffff", 0.75));
      front.push(line(P(-bw * 0.66, len * 0.18), P(-bw * 0.56, len * 0.64), 0.01, "#ffffff", 0.55));
      if (spec.element === "fire") {
        // Flame tongues licking off both edges of the blade.
        for (let i = 0; i < 4; i += 1) {
          const k = 0.2 + i * 0.18;
          const flick = 0.5 + 0.5 * Math.sin(o.t * 13 + o.phase + i * 1.7);
          const h = 0.034 + 0.02 * flick;
          for (const side of [-1, 1]) {
            const back = P(side * bw * 0.55, len * (k + 0.02));
            const peak = P(side * (bw * 0.72 + h), len * (k + 0.12));
            const next = P(side * bw * 0.72, len * (k + 0.2));
            front.push(`<path d="M ${n(back[0])} ${n(back[1])} Q ${n(peak[0])} ${n(peak[1])} ${n(next[0])} ${n(next[1])} Q ${n(lerp(peak[0], back[0], 0.7))} ${n(lerp(peak[1], back[1], 0.55))} ${n(back[0])} ${n(back[1])} Z" fill="${i % 2 === 0 ? elemPal.main : elemPal.bright}" stroke="${ink}" stroke-width="${n(ow * 1.1)}" stroke-linejoin="round"/>`);
          }
        }
      } else if (spec.element === "ice") {
        // Frost shards: pale blue diamond crystals growing out of both edges.
        for (let i = 0; i < 3; i += 1) {
          const k = 0.24 + i * 0.2;
          const s = 0.036 + 0.012 * (i % 2);
          for (const side of [-1, 1]) {
            const shard: Pt[] = [
              P(side * bw * 0.8, len * (k - 0.04)),
              P(side * (bw * 0.8 + s), len * (k + 0.06)),
              P(side * bw * 0.8, len * (k + 0.16)),
              P(side * bw * 0.62, len * (k + 0.055)),
            ];
            front.push(`<polygon points="${poly(shard)}" fill="${i % 2 === 0 ? elemPal.glow : elemPal.bright}" stroke="${ink}" stroke-width="${n(ow * 1.1)}" stroke-linejoin="round"/>`);
          }
        }
      } else {
        // Small element pips on the edges for the other elements.
        for (let i = 0; i < 3; i += 1) {
          const k = 0.26 + i * 0.2;
          for (const side of [-1, 1]) {
            const at = P(side * (bw * 0.8 + 0.022), len * k);
            front.push(`<circle cx="${n(at[0])}" cy="${n(at[1])}" r="${n(0.022)}" fill="${elemPal.bright}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
          }
        }
      }
      tipSparkle(tip);
    }
    // Element ribbon trail arcs behind the moving blade and follows the arm.
    const swing = Math.max(pose.fast, pose.slash);
    if (swing > 0.04 && weaponTip) {
      const pivot: Pt = [shoulder[0], shoulder[1]];
      const dx = weaponTip[0] - pivot[0];
      const dy = weaponTip[1] - pivot[1];
      const R = Math.max(0.3, Math.hypot(dx, dy));
      const gamma = Math.atan2(dx, dy);
      const sweep = clamp(swing, 0.08, 1) * 1.5;
      const a0 = gamma - sweep;
      const a1 = gamma;
      weaponFx.push(`<path d="${arcPath(pivot, R * 0.88, a0, a1)}" fill="none" stroke="${elemPal.main}" stroke-width=".12" stroke-linecap="round" opacity="${n(0.5 * swing)}"/>`);
      weaponFx.push(`<path d="${arcPath(pivot, R * 0.84, a0 + sweep * 0.12, a1)}" fill="none" stroke="${elemPal.bright}" stroke-width=".07" stroke-linecap="round" opacity="${n(0.92 * swing)}"/>`);
      weaponFx.push(`<path d="${arcPath(pivot, R * 0.8, a0 + sweep * 0.24, a1)}" fill="none" stroke="${elemPal.glow}" stroke-width=".028" stroke-linecap="round" opacity="${n(0.98 * swing)}"/>`);
      // Little element drops thrown off the ribbon.
      for (let i = 0; i < 4; i += 1) {
        const aa = a0 + ((i + 0.5) / 4) * sweep;
        const rr = R * (0.9 + 0.06 * Math.sin(i * 2.3 + o.t * 14));
        const px = pivot[0] + Math.sin(aa) * rr;
        const py = pivot[1] + Math.cos(aa) * rr;
        weaponFx.push(`<circle cx="${n(px)}" cy="${n(py)}" r="${n(0.018 + 0.008 * (i % 2))}" fill="${i % 2 === 0 ? elemPal.bright : elemPal.main}" opacity="${n(0.9 * swing)}"/>`);
      }
    }
  }

  // Near arm and hand.
  front.push(limbDraw(shA, armA.e, limbW, style === "blocky" ? spec.top : spec.top, true));
  front.push(limbDraw(armA.e, armA.h, limbW * 0.86, style === "stick" ? stickLine : spec.skin, true));
  if (armored) {
    // Steel bracer over the forearm with a glowing rivet.
    const br0: Pt = [lerp(armA.e[0], armA.h[0], 0.18), lerp(armA.e[1], armA.h[1], 0.18)];
    front.push(line(br0, armA.h, limbW * 1.1 + aow * 1.3, ink) + line(br0, armA.h, limbW * 1.1, plateMid));
    const brMid: Pt = [lerp(br0[0], armA.h[0], 0.5), lerp(br0[1], armA.h[1], 0.5)];
    front.push(`<circle cx="${n(brMid[0])}" cy="${n(brMid[1])}" r="${n(limbW * 0.45)}" fill="${armorTrim}" stroke="${ink}" stroke-width="${n(aow)}"/>`);
  }
  if (style === "fight") {
    front.push(`<circle cx="${n(armA.h[0])}" cy="${n(armA.h[1])}" r="${n(limbW * 1.0)}" fill="${spec.accent}" stroke="${ink}" stroke-width="${n(ow * 1.3)}"/>`);
    if (armored) front.push(`<circle cx="${n(armA.h[0])}" cy="${n(armA.h[1])}" r="${n(limbW * 0.44)}" fill="${armorGem}"/>`);
  } else if (style !== "stick") {
    front.push(`<circle cx="${n(armA.h[0])}" cy="${n(armA.h[1])}" r="${n(limbW * 0.5)}" fill="${spec.skin}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
    // Cuff accent at the wrist.
    front.push(line([lerp(armA.e[0], armA.h[0], 0.86), lerp(armA.e[1], armA.h[1], 0.86)], [lerp(armA.e[0], armA.h[0], 0.94), lerp(armA.e[1], armA.h[1], 0.94)], limbW * 0.92, spec.accent));
  }

  // Big rounded steel pauldron with a spike and glowing gem covers the near shoulder.
  if (armored) {
    const pc: Pt = [shA[0] - up[0] * 0.015, shA[1] - up[1] * 0.015];
    const pr = limbW * 1.9;
    front.push(`<circle cx="${n(pc[0])}" cy="${n(pc[1])}" r="${n(pr)}" fill="${plateMid}" stroke="${ink}" stroke-width="${n(aow * 1.5)}"/>`);
    front.push(`<circle cx="${n(pc[0] - pr * 0.26)}" cy="${n(pc[1] - pr * 0.28)}" r="${n(pr * 0.54)}" fill="${plateLight}"/>`);
    front.push(`<circle cx="${n(pc[0])}" cy="${n(pc[1])}" r="${n(pr * 0.46)}" fill="${armorTrim}" stroke="${ink}" stroke-width="${n(aow * 1.1)}"/>`);
    front.push(`<circle cx="${n(pc[0] - pr * 0.12)}" cy="${n(pc[1] - pr * 0.14)}" r="${n(pr * 0.18)}" fill="${armorGem}"/>`);
    const spTip: Pt = [pc[0] + up[0] * pr * 2.15 + perp[0] * pr * 0.2, pc[1] + up[1] * pr * 2.15 + perp[1] * pr * 0.2];
    const spL: Pt = [pc[0] - perp[0] * pr * 0.55 + up[0] * pr * 0.6, pc[1] - perp[1] * pr * 0.55 + up[1] * pr * 0.6];
    const spR: Pt = [pc[0] + perp[0] * pr * 0.55 + up[0] * pr * 0.6, pc[1] + perp[1] * pr * 0.55 + up[1] * pr * 0.6];
    front.push(`<polygon points="${ptStr([spL, spTip, spR])}" fill="${armorTrim}" stroke="${ink}" stroke-width="${n(aow * 1.3)}" stroke-linejoin="round"/>`);
  }

  // Aura, slash, shield and dust effects (in body space so they follow the owner).
  const fx: string[] = [];
  fx.push(...weaponFx);
  if (pose.aura > 0.01) {
    const pulse = 1 + 0.07 * Math.sin(o.t * 11);
    fx.push(`<circle cx="0" cy="${n(-0.42)}" r="${n(0.46 * pulse)}" fill="none" stroke="${palette.highlight}" stroke-width=".011" opacity="${n(0.34 * pose.aura)}"/>`);
  }
  if (pose.blockGlow > 0.01) {
    // A block holds the weapon or fist in front; the clash glow sits on it.
    const guard: Pt = style === "fight" && weaponTip ? weaponTip : [armA.h[0] + 0.1, armA.h[1] - 0.02];
    const bx = guard[0];
    const by = guard[1];
    fx.push(`<circle cx="${n(bx)}" cy="${n(by)}" r="${n(0.17)}" fill="url(#rigAura)" opacity="${n(0.7 * pose.blockGlow)}"/>`);
    fx.push(`<circle cx="${n(bx)}" cy="${n(by)}" r="${n(0.15 + 0.01 * Math.sin(o.t * 18))}" fill="none" stroke="${palette.highlight}" stroke-width=".013" opacity="${n(0.6 * pose.blockGlow)}"/>`);
    if (style === "fight" && elemPal) {
      // Clash sparks of both fighters' elements alternate around the guard.
      const otherPal = clashPal && clashPal !== elemPal ? clashPal : elemPal;
      for (let i = 0; i < 10; i += 1) {
        const a = (i / 10) * TAU + o.t * 3;
        const r0 = 0.1;
        const r1 = (i % 2 === 0 ? 0.27 : 0.2) * (0.75 + 0.25 * pose.blockGlow);
        const pal = i % 2 === 0 ? elemPal : otherPal;
        const p0: Pt = [bx + Math.cos(a) * r0, by + Math.sin(a) * r0];
        const p1: Pt = [bx + Math.cos(a) * r1, by + Math.sin(a) * r1];
        fx.push(line(p0, p1, 0.026, ink, pose.blockGlow));
        fx.push(line(p0, p1, 0.017, i % 2 === 0 ? pal.bright : pal.main, pose.blockGlow));
      }
    }
  }
  // Hit spark at the point of contact: weapon tip when a fighter holds a weapon, else hand or foot.
  if (pose.spark > 0.01) {
    const onFoot = pose.sparkLeg > 0.5;
    // The attacker sparks at the blade tip; the defender sparks on the chest where the blow lands.
    const chest: Pt = [shoulder[0] + up[0] * 0.1, shoulder[1] + up[1] * 0.1];
    const defenderHit = style === "fight" && actor.action === "fight" && spec.role === "rival";
    const origin: Pt = defenderHit ? chest : style === "fight" && weaponTip ? weaponTip : onFoot ? legA.toe : armA.h;
    const pulse = 0.78 + 0.42 * pose.spark;
    const mine = style === "fight" && elemPal ? elemPal : null;
    if (mine) {
      const other = clashPal && clashPal !== mine ? clashPal : null;
      const pts = (q: Pt[]): string => q.map((v) => `${n(v[0])},${n(v[1])}`).join(" ");
      const petal = (a: number, ri: number, ro: number, w: number): Pt[] => {
        const cs = Math.cos(a);
        const sn = Math.sin(a);
        const mx = origin[0] + cs * ((ri + ro) / 2);
        const my = origin[1] + sn * ((ri + ro) / 2);
        return [
          [origin[0] + cs * ri, origin[1] + sn * ri],
          [mx - sn * w, my + cs * w],
          [origin[0] + cs * ro, origin[1] + sn * ro],
          [mx + sn * w, my - cs * w],
        ];
      };
      // One clash burst: petal sparks alternate between this fighter's element and the other fighter's.
      const petals = 10;
      for (let i = 0; i < petals; i += 1) {
        const a = (i / petals) * TAU + o.t * 0.9;
        const split = other !== null && i % 2 === 1;
        const pal = split ? (other as NonNullable<typeof other>) : mine;
        const ro = (split ? 0.13 : 0.19) * pulse;
        fx.push(`<polygon points="${pts(petal(a, 0.035 * pulse, ro, 0.032 * pulse))}" fill="${split ? pal.bright : pal.main}" stroke="${ink}" stroke-width=".02" stroke-linejoin="round"/>`);
      }
      fx.push(`<circle cx="${n(origin[0])}" cy="${n(origin[1])}" r="${n(0.07 * pulse)}" fill="${mine.glow}" stroke="${ink}" stroke-width=".022"/>`);
      fx.push(`<circle cx="${n(origin[0])}" cy="${n(origin[1])}" r="${n(0.038 * pulse)}" fill="#ffffff" opacity="${n(pose.spark)}"/>`);
      if (spec.element === "fire") {
        // Short orange flare where the fire hit lands.
        for (let i = 0; i < 5; i += 1) {
          const a = (i / 5) * TAU + 0.4 + o.t * 0.6;
          const inner = 0.07 * pulse;
          const outer = (0.24 + 0.05 * (i % 2)) * pulse;
          const s0: Pt = [origin[0] + Math.cos(a - 0.3) * inner, origin[1] + Math.sin(a - 0.3) * inner];
          const ctrl: Pt = [origin[0] + Math.cos(a) * outer * 1.15, origin[1] + Math.sin(a) * outer * 1.15];
          const tip: Pt = [origin[0] + Math.cos(a) * (outer + 0.05 * pulse), origin[1] + Math.sin(a) * (outer + 0.05 * pulse)];
          const ctrl2: Pt = [origin[0] + Math.cos(a + 0.35) * outer * 0.6, origin[1] + Math.sin(a + 0.35) * outer * 0.6];
          const s1: Pt = [origin[0] + Math.cos(a + 0.3) * inner, origin[1] + Math.sin(a + 0.3) * inner];
          fx.push(`<path d="M ${n(s0[0])} ${n(s0[1])} Q ${n(ctrl[0])} ${n(ctrl[1])} ${n(tip[0])} ${n(tip[1])} Q ${n(ctrl2[0])} ${n(ctrl2[1])} ${n(s1[0])} ${n(s1[1])} Z" fill="${i % 2 === 0 ? "#ff8a2a" : "#ffd23f"}" opacity="${n(0.85 * pose.spark)}"/>`);
        }
      } else if (spec.element === "ice") {
        // Pale blue crystals and frost where the ice hit lands.
        for (let i = 0; i < 7; i += 1) {
          const a = (i / 7) * TAU + 0.2;
          const L = (i % 2 === 0 ? 0.13 : 0.085) * pulse;
          const cs = Math.cos(a);
          const sn = Math.sin(a);
          const w = 0.03 * pulse;
          const mid = 0.07 * pulse + L * 0.5;
          const crystal: Pt[] = [
            [origin[0] + cs * 0.07 * pulse, origin[1] + sn * 0.07 * pulse],
            [origin[0] + cs * mid - sn * w, origin[1] + sn * mid + cs * w],
            [origin[0] + cs * (0.07 * pulse + L), origin[1] + sn * (0.07 * pulse + L)],
            [origin[0] + cs * mid + sn * w, origin[1] + sn * mid - cs * w],
          ];
          fx.push(`<polygon points="${pts(crystal)}" fill="${i % 2 === 0 ? mine.bright : mine.glow}" stroke="${i % 2 === 0 ? mine.main : "#ffffff"}" stroke-width=".014" stroke-linejoin="round" opacity="${n(Math.max(0.5, pose.spark))}"/>`);
        }
      }
    } else {
      // Plain hit spark for non-elemental scenes (pale yellow burst).
      const rays: string[] = [];
      for (let i = 0; i < 10; i += 1) {
        const a = (i / 10) * TAU + o.t * 2.2;
        const inner = 0.03 * pulse;
        const outer = (i % 2 === 0 ? 0.12 : 0.075) * pulse;
        rays.push(
          `<line x1="${n(origin[0] + Math.cos(a) * inner)}" y1="${n(origin[1] + Math.sin(a) * inner)}" x2="${n(origin[0] + Math.cos(a) * outer)}" y2="${n(origin[1] + Math.sin(a) * outer)}" stroke="${ink}" stroke-width=".034" stroke-linecap="round"/>` +
            `<line x1="${n(origin[0] + Math.cos(a) * inner)}" y1="${n(origin[1] + Math.sin(a) * inner)}" x2="${n(origin[0] + Math.cos(a) * outer)}" y2="${n(origin[1] + Math.sin(a) * outer)}" stroke="${i % 2 === 0 ? "#ffd23f" : "#fff8d6"}" stroke-width=".02" stroke-linecap="round"/>`,
        );
      }
      fx.push(
        `<circle cx="${n(origin[0])}" cy="${n(origin[1])}" r="${n(0.075 * pulse)}" fill="#ffe45c" stroke="${ink}" stroke-width=".022"/>` +
          `<circle cx="${n(origin[0])}" cy="${n(origin[1])}" r="${n(0.04 * pulse)}" fill="#ffffff" opacity="${n(pose.spark)}"/>` +
          rays.join(""),
      );
    }
  }
  // Speed lines trailing the fast striking limb.
  const streak = Math.max(0, (pose.fast - 0.35) / 0.65);
  if (streak > 0.02) {
    const onFoot = pose.fastLeg > 0.5;
    const from: Pt = onFoot ? legA.k : armA.e;
    const to: Pt = onFoot ? legA.toe : armA.h;
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // Thin speed streaks trail behind the moving hand or foot (kept slim so they read as motion, not props).
    const px = -uy;
    const py = ux;
    for (let i = -1; i <= 1; i += 1) {
      const gap = i * 0.055;
      const ox = to[0] + px * gap;
      const oy = to[1] + py * gap;
      const tail = (i === 0 ? 0.19 : 0.13) * streak;
      const sx = ox - ux * 0.05;
      const sy = oy - uy * 0.05;
      fx.push(
        `<line x1="${n(sx)}" y1="${n(sy)}" x2="${n(sx - ux * tail)}" y2="${n(sy - uy * tail)}" stroke="${ink}" stroke-width=".013" stroke-linecap="round" opacity="${n(0.5 * streak)}"/>` +
          `<line x1="${n(sx)}" y1="${n(sy)}" x2="${n(sx - ux * tail)}" y2="${n(sy - uy * tail)}" stroke="#ffffff" stroke-width=".006" stroke-linecap="round" opacity="${n(0.85 * streak)}"/>`,
      );
    }
  }
  if (pose.slash > 0.01) {
    const pivot: Pt = [shoulder[0], shoulder[1] - 0.02];
    const R = 0.44;
    const a0 = -2.25;
    const a1 = -2.25 + 3.1 * clamp(pose.slash * 1.15, 0.05, 1);
    fx.push(`<path d="${arcPath(pivot, R, a0, a1)}" fill="none" stroke="${palette.accent}" stroke-width=".07" stroke-linecap="round" opacity="${n(0.55 * pose.slash)}"/>`);
    fx.push(`<path d="${arcPath(pivot, R, a0 + 0.25, a1)}" fill="none" stroke="#ffffff" stroke-width=".022" stroke-linecap="round" opacity="${n(0.9 * pose.slash)}"/>`);
  }
  if (pose.dust > 0.01) {
    for (let i = 0; i < 4; i += 1) {
      const dx = -0.22 - i * 0.02 + i * 0.13;
      fx.push(`<ellipse cx="${n(dx)}" cy="${n(-0.006 - (i % 2) * 0.006)}" rx="${n(0.05 + 0.01 * i)}" ry="${n(0.016)}" fill="${palette.highlight}" opacity="${n(0.32 * pose.dust)}"/>`);
    }
  }

  // Ground contact: rotate the body points by the fall tilt and drop the body so its
  // lowest point (the feet, or the fallen back) always rests on the ground line.
  const tiltRad = -pose.rootTilt;
  const cosT = Math.cos(tiltRad);
  const sinT = Math.sin(tiltRad);
  const contactPts: Pt[] = [
    legA.k, legA.a, legA.toe, legB.k, legB.a, legB.toe,
    armA.e, armA.h, armB.e, armB.h,
    [headC[0], headC[1] - r * 1.12], [headC[0] - r, headC[1]], [headC[0] + r, headC[1]],
    shoulder,
  ];
  let lowestPt = 0;
  for (const p of contactPts) {
    const yy = p[0] * sinT + p[1] * cosT;
    if (yy > lowestPt) lowestPt = yy;
  }
  const hipY = -(lowestPt + m.limb * 0.5) - pose.lift;

  // Root transform: hip position, lift and fall tilt.
  const tiltDeg = -pose.rootTilt * (180 / Math.PI);

  // Ground shadow stays on the floor even when the body is in the air.
  const shadowLift = Math.max(0, pose.lift);
  const shadowScale = clamp(1 - shadowLift * 1.4, 0.45, 1);
  let bodyCx = o.slotX * o.width + pose.drift * o.size * 0.6;
  if (o.style === "fight" && actor.action === "fight") {
    // Keep both fighters fully inside the frame with a small margin, even at full knock-back.
    const margin = o.width * 0.03;
    const reach = o.size * 0.82;
    const lo = margin + reach;
    const hi = o.width - margin - reach;
    bodyCx = lo <= hi ? clamp(bodyCx, lo, hi) : o.width / 2;
  }
  // A fallen body lies to one side, so the floor shadow follows its middle and widens to match.
  const tilted = Math.abs(pose.rootTilt) > 0.15;
  let shadowCx = bodyCx + hipX * o.size;
  if (tilted) {
    const midPts: Pt[] = [[0, 0], headC, legA.a, legB.a, armA.h];
    let meanX = 0;
    for (const q of midPts) meanX += q[0] * cosT - q[1] * sinT;
    meanX /= midPts.length;
    shadowCx = bodyCx + facing * o.size * (hipX + meanX);
  }
  const shadowWide = 1 + Math.abs(pose.rootTilt) * 0.55;
  const outer: string[] = [];
  outer.push(`<ellipse cx="${n(shadowCx)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.21 * shadowScale * shadowWide)}" ry="${n(o.size * 0.036 * shadowScale)}" fill="#000000" opacity="${n(0.42 * shadowScale)}"/>`);
  outer.push(`<ellipse cx="${n(shadowCx)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.34 * shadowScale * shadowWide)}" ry="${n(o.size * 0.06 * shadowScale)}" fill="#000000" opacity="${n(0.16 * shadowScale)}"/>`);

  if (pose.aura > 0.01) {
    outer.push(`<circle cx="${n(bodyCx)}" cy="${n(o.groundY - o.size * (0.44 + poselift(pose)))}" r="${n(o.size * 0.62)}" fill="url(#rigAura)" opacity="${n(0.38 * pose.aura)}"/>`);
  }

  // Dash speed streaks behind the character.
  if (o.scene.actors[o.index].action === "dash") {
    for (let i = 0; i < 6; i += 1) {
      const ly = -0.12 - i * 0.11 + ((o.t * 1.7 + i * 0.37) % 0.08);
      const len = 0.34 + ((i * 0.13) % 0.22);
      const off = (o.t * 1.6 + i * 0.61) % 1;
      const lx = -0.42 - off * 0.2 + (i % 3) * 0.05;
      outer.push(`<line x1="${n(bodyCx + (lx - len) * o.size)}" y1="${n(o.groundY + ly * o.size)}" x2="${n(bodyCx + lx * o.size)}" y2="${n(o.groundY + ly * o.size)}" stroke="${palette.highlight}" stroke-width="${n(o.size * 0.008)}" stroke-linecap="round" opacity="${n(0.32)}"/>`);
    }
  }
  if (o.scene.actors[o.index].action === "fall") {
    // Small stars circling the head after the hit.
    const u = clamp(o.t / Math.max(o.duration * 0.7, 2), 0, 1);
    const k = smooth(0.1, 0.45, u);
    if (k > 0.02) {
      const hx = bodyCx + (headC[0] + hipX) * o.size;
      const hy = o.groundY + (hipY + headC[1]) * o.size;
      for (let i = 0; i < 3; i += 1) {
        const a = o.t * 4 + (i * TAU) / 3;
        const sx = hx + Math.cos(a) * o.size * 0.2;
        const sy = hy - o.size * 0.14 + Math.sin(a) * o.size * 0.05;
        outer.push(`<circle cx="${n(sx)}" cy="${n(sy)}" r="${n(o.size * 0.016)}" fill="${palette.highlight}" opacity="${n(0.85 * k)}"/>`);
      }
    }
  }

  const defs = gradientDefs.length > 0 ? `<defs>${gradientDefs.join("")}</defs>` : "";
  const body = `<g transform="translate(${n(hipX)} ${n(hipY)}) rotate(${n(tiltDeg)})">${defs}${back.join("")}${torso.join("")}${front.join("")}${fx.join("")}</g>`;
  return `${outer.join("")}<g transform="translate(${n(bodyCx)} ${n(o.groundY)}) scale(${facing * o.size} ${o.size})">${body}</g>`;
}

function poselift(pose: Pose): number {
  return Math.max(0, pose.lift) + 0.05 * pose.aura;
}

function swayFactor(t: number): number {
  return Math.sin(t * 1.1);
}

function perpArm(angle: number): Pt {
  return [Math.cos(angle), -Math.sin(angle)];
}

/** Darkens or lightens a hex color by a factor (k < 1 darker, k > 1 lighter). */
function shade(hex: string, k: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1))));
  return `#${[f(r), f(g), f(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Fraction of the frame width where the house door stands (left side, clear of the cast). */
const DOOR_CX = 0.14;

/** Door opening in frame pixels, standing on the ground line. Shared by the house drawing and the door walking. */
function doorRect(width: number, height: number, groundY: number): { cx: number; x: number; y: number; w: number; h: number } {
  const h = Math.max(70, height * 0.34);
  const w = Math.max(34, height * 0.17);
  const cx = Math.max(width * DOOR_CX, w / 2 + width * 0.03);
  return { cx, x: cx - w / 2, y: groundY - h, w, h };
}

interface ActorFlow {
  /** Horizontal position as a fraction of the frame width. May sit just outside the frame while walking in or out. */
  x: number;
  /** Walking direction while entering, leaving or walking to the door. */
  dir: 0 | 1 | -1;
  /** True while the actor stands at the door and reaches for it. */
  atDoor: boolean;
  /** True while the actor is partly inside the doorway (clipped by the door opening). */
  clipDoor: boolean;
  /** True while the actor is near the door, so the door swings open. */
  nearDoor: boolean;
}

/**
 * Works out where one character is over time. Characters walk in from off frame at the
 * start, walk out of frame or through the door at the end, and in door places they walk
 * to the door, reach it and go in (or come back out) instead of popping in or out.
 */
function actorFlow(actor: SceneActor, t: number, duration: number, slotX: number, doorXf: number): ActorFlow {
  const enter = actor.enter ?? "none";
  const leave = actor.leave ?? "none";
  const dur = Math.max(0.8, duration);
  const edgeWalk = clamp(dur * 0.2, 0.8, 1.5);
  const doorWalk = clamp(dur * 0.34, 1.2, 2.8);
  const doorVanish = Math.min(0.55, dur * 0.12);
  const flow: ActorFlow = { x: slotX, dir: 0, atDoor: false, clipDoor: false, nearDoor: false };

  // Enter at the start of the shot.
  if (enter === "left" || enter === "right") {
    const start = enter === "left" ? -0.22 : 1.22;
    if (t < edgeWalk) {
      const k = smooth(0, 1, t / edgeWalk);
      flow.x = lerp(start, slotX, k);
      flow.dir = flow.x >= start ? 1 : -1;
    }
  } else if (enter === "door") {
    const emerge = Math.min(0.45, dur * 0.1);
    flow.nearDoor = true;
    if (t < emerge) {
      flow.x = doorXf;
      flow.clipDoor = true;
      flow.atDoor = true;
    } else if (t < emerge + doorWalk) {
      const k = smooth(0, 1, (t - emerge) / doorWalk);
      flow.x = lerp(doorXf, slotX, k);
      flow.dir = slotX >= doorXf ? 1 : -1;
      flow.nearDoor = k < 0.5;
      flow.clipDoor = k < 0.32;
    }
  }

  // Leave at the end of the shot.
  if (leave === "left" || leave === "right") {
    const end = leave === "left" ? -0.22 : 1.22;
    const t0 = dur - edgeWalk;
    if (t >= t0) {
      const k = smooth(0, 1, clamp((t - t0) / edgeWalk, 0, 1));
      flow.x = lerp(slotX, end, k);
      flow.dir = end >= slotX ? 1 : -1;
    }
  } else if (leave === "door") {
    const t0 = dur - doorVanish - doorWalk;
    const t1 = dur - doorVanish;
    if (t >= t0) {
      flow.nearDoor = true;
      if (t < t1) {
        const k = smooth(0, 1, (t - t0) / doorWalk);
        flow.x = lerp(slotX, doorXf, k);
        flow.dir = doorXf >= slotX ? 1 : -1;
        if (k > 0.86) {
          flow.atDoor = true;
          flow.clipDoor = true;
        }
      } else {
        flow.x = doorXf;
        flow.atDoor = true;
        flow.clipDoor = true;
      }
    }
  }
  return flow;
}

/** Draws a simple cartoon house front with a door on the left of the frame, used in house, school and dojo places. */
function houseFrontSvg(width: number, height: number, groundY: number, doorOpen: boolean): string {
  const d = doorRect(width, height, groundY);
  const wallH = d.h * 1.28;
  const roofH = d.h * 0.72;
  const wallL = d.x - d.w * 1.35;
  const wallR = d.x + d.w * 2.15;
  const wallT = groundY - wallH;
  const wall = "#f4e2c4";
  const wallShade = "#e2c9a0";
  const roofCol = "#e2583e";
  const roofDark = "#b8402c";
  const ow = Math.max(2, height * 0.008);
  const parts: string[] = [];
  // Soft shadow under the house.
  parts.push(`<ellipse cx="${n((wallL + wallR) / 2)}" cy="${n(groundY)}" rx="${n((wallR - wallL) * 0.56)}" ry="${n(height * 0.028)}" fill="#000000" opacity=".22"/>`);
  // Wall.
  parts.push(`<rect x="${n(wallL)}" y="${n(wallT)}" width="${n(wallR - wallL)}" height="${n(wallH)}" fill="${wall}" stroke="${INK}" stroke-width="${n(ow * 1.6)}" stroke-linejoin="round"/>`);
  parts.push(`<rect x="${n(wallL)}" y="${n(wallT)}" width="${n(wallR - wallL)}" height="${n(wallH * 0.2)}" fill="${wallShade}" opacity=".55"/>`);
  // Roof.
  const roofOver = d.w * 0.5;
  parts.push(`<polygon points="${n(wallL - roofOver)},${n(wallT)} ${n((wallL + wallR) / 2)},${n(wallT - roofH)} ${n(wallR + roofOver)},${n(wallT)}" fill="${roofCol}" stroke="${INK}" stroke-width="${n(ow * 1.6)}" stroke-linejoin="round"/>`);
  parts.push(`<polygon points="${n(wallL - roofOver * 0.4)},${n(wallT - 1)} ${n((wallL + wallR) / 2)},${n(wallT - roofH * 0.72)} ${n(wallR + roofOver * 0.4)},${n(wallT - 1)}" fill="${roofDark}" opacity=".35"/>`);
  // Window right of the door.
  const wx = d.x + d.w * 1.25;
  const wy = wallT + wallH * 0.24;
  const ww = d.w * 0.62;
  const wh = d.h * 0.3;
  parts.push(`<rect x="${n(wx)}" y="${n(wy)}" width="${n(ww)}" height="${n(wh)}" rx="${n(ww * 0.08)}" fill="#9fd8ff" stroke="${INK}" stroke-width="${n(ow * 1.3)}"/>`);
  parts.push(`<line x1="${n(wx + ww / 2)}" y1="${n(wy)}" x2="${n(wx + ww / 2)}" y2="${n(wy + wh)}" stroke="${INK}" stroke-width="${n(ow)}"/><line x1="${n(wx)}" y1="${n(wy + wh / 2)}" x2="${n(wx + ww)}" y2="${n(wy + wh / 2)}" stroke="${INK}" stroke-width="${n(ow)}"/>`);
  parts.push(`<line x1="${n(wx - ww * 0.12)}" y1="${n(wy + wh + ow * 0.8)}" x2="${n(wx + ww * 1.12)}" y2="${n(wy + wh + ow * 0.8)}" stroke="${INK}" stroke-width="${n(ow * 1.6)}" stroke-linecap="round"/>`);
  // Door frame and doorway.
  const fr = ow * 1.4;
  if (doorOpen) {
    // Open doorway: dark inside, the door leaf swung open to the left.
    parts.push(`<rect x="${n(d.x - fr)}" y="${n(d.y - fr)}" width="${n(d.w + fr * 2)}" height="${n(d.h + fr)}" fill="#3a2c44" stroke="${INK}" stroke-width="${n(ow * 1.6)}"/>`);
    parts.push(`<path d="M ${n(d.x - fr)} ${n(d.y)} L ${n(d.x - d.w * 0.8)} ${n(d.y + d.w * 0.16)} L ${n(d.x - d.w * 0.8)} ${n(d.y + d.h - d.w * 0.1)} L ${n(d.x - fr)} ${n(d.y + d.h)}" fill="#a8693a" stroke="${INK}" stroke-width="${n(ow * 1.4)}" stroke-linejoin="round"/>`);
  } else {
    // Closed wooden door with a knob.
    parts.push(`<rect x="${n(d.x - fr)}" y="${n(d.y - fr)}" width="${n(d.w + fr * 2)}" height="${n(d.h + fr)}" fill="${roofDark}" stroke="${INK}" stroke-width="${n(ow * 1.6)}"/>`);
    parts.push(`<rect x="${n(d.x)}" y="${n(d.y)}" width="${n(d.w)}" height="${n(d.h)}" fill="#b9783f" stroke="${INK}" stroke-width="${n(ow * 1.3)}"/>`);
    parts.push(`<rect x="${n(d.x + d.w * 0.16)}" y="${n(d.y + d.h * 0.12)}" width="${n(d.w * 0.68)}" height="${n(d.h * 0.3)}" fill="#a3662f" stroke="${INK}" stroke-width="${n(ow * 0.9)}"/><rect x="${n(d.x + d.w * 0.16)}" y="${n(d.y + d.h * 0.54)}" width="${n(d.w * 0.68)}" height="${n(d.h * 0.34)}" fill="#a3662f" stroke="${INK}" stroke-width="${n(ow * 0.9)}"/>`);
    parts.push(`<circle cx="${n(d.x + d.w * 0.84)}" cy="${n(d.y + d.h * 0.52)}" r="${n(Math.max(2.5, d.w * 0.07))}" fill="#ffd34d" stroke="${INK}" stroke-width="${n(ow * 0.9)}"/>`);
  }
  // Small doorstep.
  parts.push(`<rect x="${n(d.x - fr * 2)}" y="${n(groundY - ow)}" width="${n(d.w + fr * 4)}" height="${n(ow * 2.4)}" rx="${n(ow)}" fill="#c9b28a" stroke="${INK}" stroke-width="${n(ow)}"/>`);
  return parts.join("");
}

export interface RigFrameOptions {
  width: number;
  height: number;
  time: number;
  duration: number;
  scene: FilmScene;
  cast: CharacterSpec[];
  characterImages?: Record<number, string>;
  style: AnimStyle;
  palette: Palette;
  seed: number;
}

/**
 * Builds one transparent full-frame SVG with every animated character in the
 * shot. The renderer rasterizes these frames and lays them over the painted
 * background, so the figures really walk, run, jump and fight.
 */
export function rigFrameSvg(o: RigFrameOptions): string {
  const { width, height, scene, cast } = o;
  if (!scene.actors.length || !cast.length) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"></svg>`;
  }
  const clipDuration = Math.max(o.duration, scene.duration);
  const segments = shotSegments(scene, clipDuration);
  const view: ShotView | null = segments ? segmentAt(segments, o.time).view : null;
  const layoutKey: ShotKey = view ?? scene.shotKey;
  const layout = LAYOUTS[layoutKey] ?? LAYOUTS.wide;
  const portrait = width < height;
  const count = scene.actors.length;
  // Keep every character readable and inside the frame, from 2 up to 5 cast members.
  const widthFactor =
    count <= 1
      ? portrait ? 0.82 : 0.46
      : count === 2
        ? portrait ? 0.48 : 0.32
        : count === 3
          ? portrait ? 0.36 : 0.265
          : count === 4
            ? portrait ? 0.3 : 0.225
            : portrait ? 0.255 : 0.21;
  // Fight clips keep the two fighters closer together so punches and kicks visibly connect.
  const fightMode = scene.actors.some((a) => a.action === "fight");
  // Close and medium views draw the cast larger inside the same frame.
  const viewSize = fightMode
    ? view === "closeup" ? 1.16 : view === "medium" ? 1.06 : view === "action" ? 1.08 : 1
    : view === "closeup" ? 1.36 : view === "medium" ? 1.12 : 1;
  const styleSize = o.style === "fight" || o.style === "kids" ? 1.06 : 1;
  const maxByWidth = width * widthFactor * viewSize;
  // Fight clips keep the feet above the bottom edge and the whole pair inside the frame.
  const fightGroundFrac = Math.min(layout.ground, 0.9);
  const fightPull = view === "closeup" ? 0.72 : view === "medium" ? 0.74 : 0.7;
  let fightCap = Infinity;
  if (fightMode) {
    const marginX = width * 0.045;
    const groundPx = height * fightGroundFrac;
    // Head room for the tallest pose (a jump or raised weapon is about 1.42 fighter heights).
    fightCap = (groundPx - height * 0.04) / 1.42;
    // Horizontal room from each fighter's slot centre: arm, blade, hair and knock-back drift.
    for (const actor of scene.actors) {
      const slot = 0.5 + ((SLOTS[actor.slot] ?? 0.5) - 0.5) * fightPull;
      const dx = Math.abs(slot - 0.5) * width;
      fightCap = Math.min(fightCap, (width / 2 - marginX - dx) / 1.0);
    }
  }
  if (Number.isFinite(fightCap)) {
    // Each fighter is drawn bigger by build and by the style scale, so cap the base size for that.
    const maxGrow = Math.max(...scene.actors.map((a) => ((cast[a.char] ?? cast[0])?.build || 1) * METRICS[o.style].scale), 1);
    fightCap = fightCap / maxGrow;
  }
  const baseSize = Math.max(1, Math.min(height * layout.size, maxByWidth, fightCap) * styleSize);

  // House front with a working door: only in house, school and dojo places, never in fights.
  const hasDoor = scene.entrance && !fightMode;
  const groundY = height * (fightMode ? fightGroundFrac : layout.ground);
  const door = doorRect(width, height, groundY);
  const doorXf = door.cx / width;

  const flows = scene.actors.map((actor, index) => {
    let slotX = SLOTS[actor.slot] ?? 0.5;
    if (fightMode) {
      slotX = 0.5 + (slotX - 0.5) * fightPull;
    } else if (view === "closeup") {
      slotX = 0.5 + (slotX - 0.5) * 0.8;
    } else if (view === "medium") {
      slotX = 0.5 + (slotX - 0.5) * 0.86;
    }
    // If two actors share a slot, nudge them apart so they stay readable.
    const sameSlotBefore = scene.actors.slice(0, index).filter((a) => a.slot === actor.slot).length;
    const base = clamp(slotX + sameSlotBefore * 0.06, 0.08, 0.92);
    // Fighters stay in frame. Without a house front a door request falls back to a plain slot.
    const effective: SceneActor = fightMode
      ? { ...actor, enter: "none", leave: "none" }
      : hasDoor
        ? actor
        : { ...actor, enter: actor.enter === "door" ? "none" : actor.enter, leave: actor.leave === "door" ? "none" : actor.leave };
    return { base, ...actorFlow(effective, o.time, clipDuration, base, doorXf) };
  });
  const doorOpen = hasDoor && flows.some((f) => f.nearDoor);

  const defs = `<defs><radialGradient id="rigAura" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${o.palette.glow}" stop-opacity=".9"/><stop offset=".45" stop-color="${o.palette.accent}" stop-opacity=".42"/><stop offset="1" stop-color="${o.palette.accent}" stop-opacity="0"/></radialGradient>${hasDoor ? `<clipPath id="rigDoorClip"><rect x="${n(door.x)}" y="${n(door.y)}" width="${n(door.w)}" height="${n(door.h)}"/></clipPath>` : ""}</defs>`;
  const house = hasDoor ? houseFrontSvg(width, height, groundY, doorOpen) : "";

  const groups: string[] = [];
  scene.actors.forEach((actor, index) => {
    const spec = cast[actor.char] ?? cast[0];
    if (!spec) return;
    const size = baseSize * (spec.build || 1) * METRICS[o.style].scale;
    const flow = flows[index];
    // At the door the actor stands on the doorstep; otherwise it sits on its slot.
    const atDoorX = hasDoor ? doorXf : flow.x;
    const moving = flow.dir !== 0 || flow.clipDoor || flow.atDoor;
    const x = moving ? (flow.clipDoor && flow.dir === 0 ? atDoorX : flow.x) : flow.base;
    // The other fighter's element colours this fighter's clash sparks.
    const otherSpec = fightMode
      ? scene.actors
          .filter((_, i) => i !== index)
          .map((a) => cast[a.char] ?? cast[0])
          .find((s) => s && s.element && s.element !== spec.element)
      : undefined;
    const svg = drawActor({
      scene,
      spec,
      characterImages: o.characterImages,
      style: o.style,
      palette: o.palette,
      t: o.time,
      duration: o.duration,
      phase: (o.seed % 97) * 0.03 + index * 2.1,
      width,
      height,
      index,
      slotX: x,
      size,
      groundY,
      flowDir: flow.dir,
      atDoor: flow.atDoor,
      otherElement: otherSpec?.element,
    });
    // While stepping through the doorway the actor is clipped by the door opening.
    groups.push(flow.clipDoor && hasDoor ? `<g clip-path="url(#rigDoorClip)">${svg}</g>` : svg);
  });

  const inner = house + groups.join("");
  // A mirrored setup flips the whole acting layer, giving a fresh reverse angle without redrawing the cast.
  const frame = scene.mirror
    ? `<g transform="translate(${width} 0) scale(-1 1)">${inner}</g>`
    : inner;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${defs}${frame}</svg>`;
}

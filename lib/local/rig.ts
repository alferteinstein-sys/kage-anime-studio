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
import { PLACE_FLOORS } from "./painter";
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
  fightSeed = 0,
  fightFinale = true,
): Pose {
  if (action === "fight") {
    return fightPose(role === "rival" ? "defender" : "attacker", t, duration, phase, facing, fightSeed, fightFinale);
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
    case "pickup": {
      // Bend down, grab something from the ground and lift it up to the chest.
      const u = clamp(t / Math.max(duration * 0.85, 2.6), 0, 1);
      const down = smooth(0, 0.34, u);
      const up = smooth(0.48, 0.78, u);
      const k = down * (1 - up);
      const hold = up;
      const wobble = Math.sin(t * 6 + phase) * 0.04 * k;
      p.lean = 0.78 * k + 0.05 * hold;
      p.bob = 0.17 * k + 0.012 * Math.sin(t * 2.2) * hold;
      p.thighA = 1.15 * k + 0.1 * hold;
      p.kneeA = 1.75 * k + 0.12;
      p.thighB = 0.55 * k - 0.06 * hold;
      p.kneeB = 1.35 * k + 0.1;
      p.armA = [lerp(lerp(0.2, 1.35, k), 0.95, hold) + wobble, lerp(lerp(0.3, 0.18, k), 1.75, hold)];
      p.armB = [lerp(-0.1, -0.4, k), lerp(0.3, 0.55, k)];
      p.head = 0.28 * k - 0.04 * hold;
      p.expr = hold > 0.6 ? "happy" : "determined";
      break;
    }
    case "throw": {
      // Wind the arm back, whip it forward and follow through.
      const u = clamp(t / Math.max(duration * 0.8, 2.4), 0, 1);
      const wind = smooth(0.02, 0.26, u);
      const rel = smooth(0.26, 0.44, u);
      const settle = smooth(0.66, 1, u);
      p.armA = [lerp(lerp(0.2, -2.3, wind), 1.45, rel) - 0.25 * settle, lerp(lerp(0.3, 1.1, wind), 0.1, rel)];
      p.armB = [lerp(lerp(-0.1, -1.25, wind), 0.85, rel), lerp(0.3, 0.9, wind) - 0.2 * settle];
      p.lean = lerp(lerp(0.03, -0.22, wind), 0.34, rel) - 0.14 * settle;
      p.thighA = 0.55 * rel - 0.3 * wind;
      p.kneeA = 0.1 + 0.55 * rel + 0.2 * wind;
      p.thighB = -0.42 * rel + 0.2 * wind;
      p.kneeB = 0.08 + 0.45 * rel;
      p.hipShift = 0.055 * rel - 0.03 * settle;
      p.head = -0.04 + 0.06 * rel;
      p.fast = Math.sin(Math.PI * clamp((u - 0.22) / 0.24, 0, 1));
      p.expr = "angry";
      break;
    }
    case "sit": {
      // Lower down and sit on the ground, legs folded forward, gentle breathing.
      const u = clamp(t / Math.max(duration * 0.8, 2.4), 0, 1);
      const k = smooth(0, 0.32, u);
      const breath = Math.sin(t * 1.7 + phase);
      p.bob = 0.33 * k + 0.008 * breath * k;
      p.lean = -0.06 * k + 0.02 * breath * k;
      p.thighA = 1.5 * k + 0.05 * breath * k;
      p.kneeA = 0.55 * k + 0.08;
      p.thighB = 1.18 * k - 0.05 * breath * k;
      p.kneeB = 0.85 * k + 0.08;
      p.armA = [lerp(0.14, 0.18, k), lerp(0.3, 0.2, k)];
      p.armB = [lerp(-0.06, -0.42, k), lerp(0.24, 0.18, k)];
      p.hipShift = -0.03 * k;
      p.head = 0.05 * breath * k + 0.04 * k;
      p.expr = "happy";
      p.dust = k > 0.9 ? 0.4 * k : 0;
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
  turn = 0,
): string {
  // turn leans the features to one side for a three-quarter look, so the face still
  // reads well when the camera turns or the actor faces the other fighter.
  const t = clamp(turn, -0.45, 0.45);
  const ex1 = (0.2 + t * 0.1) * r;
  const ex2 = (0.6 + t * 0.14) * r;
  const ey = 0.06 * r;
  const s = style === "chibi" || style === "kids" ? 1.25 : style === "fight" ? 1.2 : style === "cartoon" ? 1.1 : 1;
  // Every drawn style gets the full anime treatment: bigger eyes with a ringed iris, eyelid shadow and cel shading.
  const detailed = style !== "stick";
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
      `<path d="M ${n(x - irx * 1.12)} ${n(ey - iry * 0.68)} Q ${n(x)} ${n(ey - iry * 1.32)} ${n(x + irx * 1.12)} ${n(ey - iry * 0.64)}" fill="none" stroke="${INK}" stroke-width="${n(0.056 * r)}" stroke-linecap="round"/>` +
      (detailed
        ? // Ringed iris, top eyelid shadow, lower lid hint and a second glint give the eye real anime depth.
          `<ellipse cx="${n(x)}" cy="${n(ey + iry * 0.02)}" rx="${n(irx * 0.82)}" ry="${n(iry * 0.8)}" fill="none" stroke="${shade(spec.eye, 0.5)}" stroke-width="${n(0.024 * r)}" opacity=".85"/>` +
          `<ellipse cx="${n(x)}" cy="${n(ey + iry * 0.3)}" rx="${n(irx * 0.34)}" ry="${n(iry * 0.24)}" fill="${shade(spec.eye, 1.75)}" opacity=".8"/>` +
          `<path d="M ${n(x - irx * 1.0)} ${n(ey - iry * 0.55)} Q ${n(x)} ${n(ey - iry * 1.18)} ${n(x + irx * 1.0)} ${n(ey - iry * 0.5)} Q ${n(x)} ${n(ey - iry * 0.86)} ${n(x - irx * 1.0)} ${n(ey - iry * 0.55)} Z" fill="${INK}" opacity=".7"/>` +
          `<path d="M ${n(x - irx * 0.74)} ${n(ey + iry * 0.86)} Q ${n(x)} ${n(ey + iry * 1.12)} ${n(x + irx * 0.74)} ${n(ey + iry * 0.84)}" fill="none" stroke="${INK}" stroke-width="${n(0.026 * r)}" stroke-linecap="round" opacity=".55"/>` +
          `<circle cx="${n(x + irx * 0.42)}" cy="${n(ey + iry * 0.2)}" r="${n(irx * 0.12)}" fill="#ffffff" opacity=".75"/>`
        : "")
    );
  };

  let out = eye(ex1, 1 - Math.max(0, t) * 0.28) + eye(ex2, 0.82 + Math.max(0, t) * 0.14);

  const browY = ey - ry * 1.5;
  const tilt = expr === "angry" ? 0.17 * r : expr === "determined" ? 0.11 * r : expr === "surprised" ? -0.12 * r : 0;
  const bw = (detailed ? 0.066 : 0.05) * r;
  if (detailed) {
    // Cel shading under the jaw, on the temple and under the brow ridge shapes the face.
    out += `<path d="M ${n(-0.66 * r)} ${n(0.56 * r)} Q ${n(0)} ${n(0.9 * r)} ${n(0.62 * r)} ${n(0.54 * r)}" fill="none" stroke="${INK}" stroke-opacity=".14" stroke-width="${n(0.11 * r)}" stroke-linecap="round"/>`;
    out += `<path d="M ${n(0.8 * r)} ${n(-0.18 * r)} Q ${n(0.9 * r)} ${n(0.14 * r)} ${n(0.78 * r)} ${n(0.42 * r)}" fill="none" stroke="${INK}" stroke-opacity=".1" stroke-width="${n(0.09 * r)}" stroke-linecap="round"/>`;
    out += `<path d="M ${n(ex1 - 0.16 * r)} ${n(browY + 0.06 * r)} L ${n(ex1 + 0.15 * r)} ${n(browY + 0.06 * r)}" fill="none" stroke="${INK}" stroke-opacity=".08" stroke-width="${n(0.08 * r)}" stroke-linecap="round"/>`;
  }
  out += `<path d="M ${n(ex1 - 0.17 * r)} ${n(browY - tilt)} L ${n(ex1 + 0.15 * r)} ${n(browY + tilt)}" fill="none" stroke="${INK}" stroke-width="${n(bw)}" stroke-linecap="round"/>`;
  out += `<path d="M ${n(ex2 - 0.13 * r)} ${n(browY + tilt)} L ${n(ex2 + 0.13 * r)} ${n(browY - tilt)}" fill="none" stroke="${INK}" stroke-width="${n(bw)}" stroke-linecap="round"/>`;

  if (spec.accessory === "glasses") {
    const gw = rx * 1.45;
    const gh = ry * 1.35;
    out += `<g fill="#ffffff" fill-opacity=".14" stroke="${INK}" stroke-width="${n(0.042 * r)}"><rect x="${n(ex1 - gw)} " y="${n(ey - gh)}" width="${n(gw * 2)}" height="${n(gh * 2)}" rx="${n(gw * 0.34)}"/><rect x="${n(ex2 - gw * 0.86)}" y="${n(ey - gh)}" width="${n(gw * 1.72)}" height="${n(gh * 2)}" rx="${n(gw * 0.34)}"/><line x1="${n(ex1 + gw)}" y1="${n(ey)}" x2="${n(ex2 - gw * 0.86)}" y2="${n(ey)}"/><line x1="${n(ex1 - gw)}" y1="${n(ey - gh * 0.2)}" x2="${n(-0.9 * r)}" y2="${n(ey - gh * 0.5)}"/></g>`;
  }

  const mx = (0.36 + t * 0.16) * r;
  const my = 0.52 * r;
  // Small nose bridge for a more finished face.
  out += `<path d="M ${n(mx - 0.03 * r)} ${n(0.24 * r)} Q ${n(mx)} ${n(0.34 * r)} ${n(mx + 0.03 * r)} ${n(0.24 * r)}" fill="none" stroke="${INK}" stroke-width="${n(detailed ? 0.03 : 0.022) * r}" stroke-linecap="round" opacity="${detailed ? ".75" : ".55"}"/>`;
  // Soft blush on both cheeks gives every face a warmer, less flat look.
  const blush = expr === "happy" ? 0.4 : 0.24;
  out += `<ellipse cx="${n((0.05 + t * 0.1) * r)}" cy="${n(0.34 * r)}" rx="${n(0.155 * r)}" ry="${n(0.075 * r)}" fill="#ff7f9f" opacity="${blush}"/><ellipse cx="${n((0.72 + t * 0.1) * r)}" cy="${n(0.34 * r)}" rx="${n(0.115 * r)}" ry="${n(0.06 * r)}" fill="#ff7f9f" opacity="${n(blush * 0.85)}"/>`;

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
  // Stronger sway plus a slower second wave makes long hair, ponytails and bobs move in the wind.
  const b = sway * 0.2 + Math.sin(sway * 2.1) * 0.05;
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

function hairFrontMarkup(hairStyle: HairStyle, r: number, color: string, ink: string, sw: number, highlight: string, sway = 0): string {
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
    const sb = sway * 0.06 * r;
    out += `<path d="M ${n(-0.96 * r)} ${n(-0.2 * r)} Q ${n(-1.05 * r + sb * 0.4)} ${n(0.7 * r)} ${n(-0.86 * r + sb)} ${n(1.25 * r)} L ${n(-0.66 * r + sb)} ${n(1.2 * r)} Q ${n(-0.78 * r + sb * 0.5)} ${n(0.6 * r)} ${n(-0.74 * r)} ${n(-0.05 * r)} Z" fill="${color}" stroke="${ink}" stroke-width="${n(sw * 0.8)}" stroke-linejoin="round"/>`;
    out += `<path d="M ${n(0.9 * r)} ${n(-0.16 * r)} Q ${n(0.98 * r + sb * 0.5)} ${n(0.6 * r)} ${n(0.82 * r + sb)} ${n(1.05 * r)} L ${n(0.66 * r + sb)} ${n(1.0 * r)} Q ${n(0.76 * r)} ${n(0.5 * r)} ${n(0.72 * r)} ${n(-0.05 * r)} Z" fill="${color}" stroke="${ink}" stroke-width="${n(sw * 0.75)}" stroke-linejoin="round"/>`;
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
function drawDragonActor(o: ActorFrame, spec: CharacterSpec, poseIn: Pose, _palette: Palette, facing: 1 | -1): string {
  // Dragons fly: they hover above the arena, rise and dip on a slow wingbeat, and swoop
  // higher on every attack. Their body never flips like a fighter; they stay upright in the air
  // with the legs tucked up under them.
  const flightAttack = clamp(poseIn.fast, 0, 1);
  const swoop = 0.5 + 0.5 * Math.sin(o.t * 1.15 + o.phase * 1.7);
  const flightLift = 0.16 + 0.08 * swoop + 0.07 * flightAttack + 0.024 * Math.abs(Math.sin(o.t * 7.5 + o.phase));
  const pose: Pose = {
    ...poseIn,
    lift: flightLift,
    rootTilt: 0,
    lean: clamp(poseIn.lean, -0.32, 0.32) - 0.05 * (swoop - 0.5),
  };
  const elem = spec.element ? ELEMENT_COLORS[spec.element] : ELEMENT_COLORS.fire;
  const ink = INK;
  const ow = 0.012;
  const bodyCol = spec.top;
  const bellyCol = spec.bottom;
  const accent = spec.accent;
  const t = o.t;
  // Wingbeats get faster and wider on an attack, so the dragon visibly drives each blow with its wings.
  const dragonAttack = clamp(pose.fast, 0, 1);
  const flapSpeed = 11.5 + 5 * dragonAttack;
  const flap = Math.sin(t * flapSpeed + o.phase) * (1.4 + 0.4 * dragonAttack);
  const spread = 1.02 - 0.06 * (0.5 + 0.5 * Math.sin(t * flapSpeed + o.phase + 1.2));
  const sway = Math.sin(t * 2.2 + o.phase);
  const breathe = Math.sin(t * 2.6 + o.phase) * 0.008;
  const attack = clamp(pose.fast, 0, 1);
  const jaw = 0.05 + 0.33 * attack + 0.025 * Math.sin(t * 5 + o.phase);
  const tired = pose.expr === "dizzy" || pose.rootTilt < -0.4;
  const P = (x: number, y: number): string => `${n(x)} ${n(y)}`;
  const back: string[] = [];
  const front: string[] = [];
  const bodyShade2 = shade(bodyCol, 0.78);
  const bodyDark = shade(bodyCol, 0.58);
  const bodyLite = shade(bodyCol, 1.32);
  const bellyShade = shade(bellyCol, 0.72);
  const bellyGlow = shade(bellyCol, 1.2);
  const accentDark = shade(accent, 0.68);
  const accentLite = shade(accent, 1.25);
  const clawCol = "#fff3dd";
  const gid = `dg${o.index}`;
  // Dragon armor: steel plates with a pulsing elemental glow on the trim and gems.
  const pulse = 0.7 + 0.3 * Math.sin(t * 6 + o.phase);
  const dLight = "#f4f8ff";
  const dMid = "#c2d2e6";
  const dDark = "#8a9fbc";
  const dDeep = "#55688a";
  const dTrim = elem.bright;
  const dGem = elem.glow;
  const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const toward = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  const aura = (x: number, y: number, r: number): string =>
    `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="url(#${gid}gl)" opacity="${n(0.9 * pulse)}"/>`;
  const jewel = (x: number, y: number, r: number): string =>
    aura(x, y, r * 3.4) +
    `<path d="M ${P(x, y - r)} L ${P(x + r * 0.82, y)} L ${P(x, y + r)} L ${P(x - r * 0.82, y)} Z" fill="${dGem}" stroke="${ink}" stroke-width=".018" stroke-linejoin="round"/>` +
    `<path d="M ${P(x, y - r * 0.45)} L ${P(x + r * 0.36, y)} L ${P(x, y + r * 0.45)} L ${P(x - r * 0.36, y)} Z" fill="#ffffff" opacity=".85"/>`;

  const defs =
    `<defs>` +
    `<linearGradient id="${gid}w" x1="0.15" y1="0" x2="0.55" y2="1"><stop offset="0" stop-color="${accentLite}"/><stop offset="0.45" stop-color="${accent}"/><stop offset="1" stop-color="${accentDark}"/></linearGradient>` +
    `<linearGradient id="${gid}fw" x1="0.15" y1="0" x2="0.55" y2="1"><stop offset="0" stop-color="${shade(accent, 0.95)}"/><stop offset="0.5" stop-color="${shade(accent, 0.62)}"/><stop offset="1" stop-color="${shade(accent, 0.42)}"/></linearGradient>` +
    `<linearGradient id="${gid}b" x1="0.35" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="${bodyLite}"/><stop offset="0.38" stop-color="${bodyCol}"/><stop offset="1" stop-color="${bodyDark}"/></linearGradient>` +
    `<linearGradient id="${gid}bl" x1="0.3" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="${bellyGlow}"/><stop offset="0.55" stop-color="${bellyCol}"/><stop offset="1" stop-color="${bellyShade}"/></linearGradient>` +
    `<radialGradient id="${gid}gl" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${elem.glow}" stop-opacity=".95"/><stop offset=".45" stop-color="${elem.bright}" stop-opacity=".5"/><stop offset="1" stop-color="${elem.main}" stop-opacity="0"/></radialGradient>` +
    `</defs>`;

  // One bat wing: arm bones, four fingers, scalloped membrane, thumb claw and membrane sheen.
  const wing = (bone: string, boneLite: string, dy: number, sc: number, gradId: string): string => {
    const s = spread * sc;
    const S: Pt = [0.09, -0.46 + dy];
    const E: Pt = [-0.01, -0.63 - 0.1 * s + dy];
    const W: Pt = [-0.19 - 0.09 * s, -0.8 - 0.13 * s - 0.05 * flap + dy];
    const F1: Pt = [-0.6 - 0.13 * s, -0.94 - 0.07 * s - 0.1 * flap + dy];
    const F2: Pt = [-0.71 - 0.13 * s, -0.58 - 0.05 * s + 0.08 * flap + dy];
    const F3: Pt = [-0.57 - 0.11 * s, -0.3 + 0.07 * flap + dy];
    const F4: Pt = [-0.31 - 0.07 * s, -0.25 + 0.05 * flap + dy];
    const mw1 = mid(W, F1);
    const lc: Pt = [mw1[0], mw1[1] - 0.06];
    const c1 = toward(mid(F1, F2), W, 0.32);
    const c2 = toward(mid(F2, F3), W, 0.32);
    const c3 = toward(mid(F3, F4), W, 0.32);
    const c4 = toward(mid(F4, S), [S[0] - 0.1, S[1] + 0.12], 0.65);
    let g = `<path d="M ${P(S[0], S[1])} L ${P(E[0], E[1])} L ${P(W[0], W[1])} Q ${P(lc[0], lc[1])} ${P(F1[0], F1[1])} Q ${P(c1[0], c1[1])} ${P(F2[0], F2[1])} Q ${P(c2[0], c2[1])} ${P(F3[0], F3[1])} Q ${P(c3[0], c3[1])} ${P(F4[0], F4[1])} Q ${P(c4[0], c4[1])} ${P(S[0], S[1])} Z" fill="url(#${gradId})" stroke="${ink}" stroke-width="${n(ow * 2.4)}" stroke-linejoin="round"/>`;
    // soft shading in the lower folds and a lighter sheen along the leading edge
    g += `<path d="M ${P(W[0], W[1])} L ${P(F3[0], F3[1])} L ${P(F4[0], F4[1])} Q ${P(c4[0], c4[1])} ${P(S[0], S[1])} Z" fill="#000000" opacity=".16"/>`;
    const sh0 = toward(W, F1, 0.16);
    const sh1 = toward(W, F1, 0.56);
    const sh2 = toward(W, F1, 0.88);
    g += `<path d="M ${P(sh0[0], sh0[1] + 0.02)} Q ${P(sh1[0], sh1[1] + 0.025)} ${P(sh2[0], sh2[1] + 0.012)}" fill="none" stroke="${boneLite}" stroke-width=".018" stroke-linecap="round" opacity=".6"/>`;
    // finger bones then the arm
    for (const f of [F1, F2, F3, F4]) {
      g += line(W, f, 0.027, ink) + line(W, f, 0.01, bone) + line(W, f, 0.004, boneLite, 0.85);
    }
    g += line(S, E, 0.088, ink) + line(S, E, 0.06, bone) + line(S, E, 0.02, boneLite, 0.9);
    g += line(E, W, 0.072, ink) + line(E, W, 0.046, bone) + line(E, W, 0.016, boneLite, 0.9);
    g += `<circle cx="${n(E[0])}" cy="${n(E[1])}" r=".034" fill="${bone}" stroke="${ink}" stroke-width="${n(ow * 1.8)}"/>`;
    g += `<circle cx="${n(E[0] - 0.009)}" cy="${n(E[1] - 0.011)}" r=".012" fill="${boneLite}"/>`;
    g += `<circle cx="${n(W[0])}" cy="${n(W[1])}" r=".032" fill="${bone}" stroke="${ink}" stroke-width="${n(ow * 1.8)}"/>`;
    g += `<circle cx="${n(W[0] - 0.008)}" cy="${n(W[1] - 0.01)}" r=".011" fill="${boneLite}"/>`;
    // hooked thumb claw at the wrist
    g += `<path d="M ${P(W[0] + 0.012, W[1] - 0.014)} Q ${P(W[0] + 0.016, W[1] - 0.07)} ${P(W[0] + 0.066, W[1] - 0.058)} Q ${P(W[0] + 0.045, W[1] - 0.03)} ${P(W[0] + 0.026, W[1] + 0.012)} Z" fill="${clawCol}" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`;
    return g;
  };

  // Claw / talon shape.
  const talon = (base: Pt, ang: number, len: number, w: number, col: string): string => {
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const nx = -sa;
    const ny = ca;
    const tip: Pt = [base[0] + ca * len, base[1] + sa * len];
    const a: Pt = [base[0] + nx * w, base[1] + ny * w];
    const b: Pt = [base[0] - nx * w, base[1] - ny * w];
    const c1: Pt = [base[0] + nx * w * 0.8 + ca * len * 0.62, base[1] + ny * w * 0.8 + sa * len * 0.62];
    const c2: Pt = [base[0] - nx * w * 0.8 + ca * len * 0.62, base[1] - ny * w * 0.8 + sa * len * 0.62];
    return `<path d="M ${P(a[0], a[1])} Q ${P(c1[0], c1[1])} ${P(tip[0], tip[1])} Q ${P(c2[0], c2[1])} ${P(b[0], b[1])} Z" fill="${col}" stroke="${ink}" stroke-width="${n(ow * 1.45)}" stroke-linejoin="round"/>`;
  };

  // A curved fin / spine: base at (x, y), leaning back by lean, height h.
  const spine = (x: number, y: number, h: number, lean: number, col: string, dark: string): string =>
    `<path d="M ${P(x - 0.055, y + 0.012)} Q ${P(x - 0.02, y - h * 0.5)} ${P(x - lean, y - h)} Q ${P(x + 0.03, y - h * 0.42)} ${P(x + 0.06, y + 0.014)} Z" fill="${col}" stroke="${ink}" stroke-width="${n(ow * 2.1)}" stroke-linejoin="round"/>` +
    `<path d="M ${P(x - 0.02, y - 0.006)} Q ${P(x - 0.012, y - h * 0.4)} ${P(x - lean + 0.03, y - h * 0.74)} Q ${P(x + 0.02, y - h * 0.34)} ${P(x + 0.03, y - 0.004)} Z" fill="${dark}" opacity=".7"/>`;

  // A tapered scaly leg through a chain of joints, with ink outline, muscle sheen and claws.
  const legChain = (pts: Pt[], ws: number[], col: string, lite: string, hoof: Pt, clawAngles: number[], clawLen: number): string => {
    let g = "";
    for (let i = 0; i < pts.length - 1; i += 1) {
      g += line(pts[i], pts[i + 1], ws[i] + ow * 1.9, ink);
    }
    for (let i = 0; i < pts.length - 1; i += 1) {
      g += line(pts[i], pts[i + 1], ws[i], col);
    }
    // lighter muscle sheen down the front of the thigh
    g += line(toward(pts[0], pts[1], 0.2), toward(pts[0], pts[1], 0.75), ws[0] * 0.28, lite, 0.5);
    // joint bumps
    for (let i = 1; i < pts.length - 1; i += 1) {
      g += `<circle cx="${n(pts[i][0])}" cy="${n(pts[i][1])}" r="${n(ws[i] * 0.62)}" fill="${col}"/>`;
    }
    for (let i = 0; i < clawAngles.length; i += 1) {
      g += talon(hoof, clawAngles[i], clawLen * (i === 1 ? 1.12 : 0.95), 0.03, clawCol);
    }
    return g;
  };

  // ---------- far wing (behind everything) ----------
  back.push(wing(bodyDark, bodyShade2, -0.015, 0.93, `${gid}fw`));

  // ---------- tail: tapered, segmented, with belly scales, spines and a spade tip ----------
  const tailPt = (u: number): Pt => {
    const B: Pt = [-0.34, -0.36];
    const C: Pt = [-0.68, -0.36 + 0.05 * sway];
    const E2: Pt = [-0.94, -0.12 + 0.1 * sway];
    const k = 1 - u;
    return [k * k * B[0] + 2 * u * k * C[0] + u * u * E2[0], k * k * B[1] + 2 * u * k * C[1] + u * u * E2[1]];
  };
  const tailSegs = 10;
  for (let i = 0; i < tailSegs; i += 1) {
    const u0 = i / tailSegs;
    const u1 = (i + 1) / tailSegs;
    const w = 0.2 * Math.pow(1 - u0, 1.25) + 0.03;
    back.push(line(tailPt(u0), tailPt(u1), w + ow * 2.6, ink));
  }
  for (let i = 0; i < tailSegs; i += 1) {
    const u0 = i / tailSegs;
    const u1 = (i + 1) / tailSegs;
    const w = 0.2 * Math.pow(1 - u0, 1.25) + 0.03;
    back.push(line(tailPt(u0), tailPt(u1), w, shade(bodyCol, 0.95 - 0.25 * u0)));
  }
  // tail spines and belly ridge
  for (let i = 1; i <= 4; i += 1) {
    const u = i * 0.17;
    const p = tailPt(u);
    back.push(spine(p[0], p[1] - (0.2 * Math.pow(1 - u, 1.25) + 0.03) * 0.45, 0.075 - i * 0.008, 0.06, accent, accentDark));
  }
  for (let i = 2; i <= 6; i += 1) {
    const u = i * 0.13;
    const p = tailPt(u);
    back.push(line([p[0] + 0.01, p[1] + 0.01], [p[0] - 0.025, p[1] + 0.032], 0.018, bellyShade, 0.75));
  }
  // spade tip
  {
    const tip = tailPt(1);
    const dirx = tip[0] - tailPt(0.9)[0];
    const diry = tip[1] - tailPt(0.9)[1];
    const L = Math.hypot(dirx, diry) || 1;
    const ux = dirx / L;
    const uy = diry / L;
    const px = -uy;
    const py = ux;
    const spTip: Pt = [tip[0] + ux * 0.11, tip[1] + uy * 0.11];
    const spA: Pt = [tip[0] + px * 0.07 - ux * 0.015, tip[1] + py * 0.07 - uy * 0.015];
    const spB: Pt = [tip[0] - px * 0.07 - ux * 0.015, tip[1] - py * 0.07 - uy * 0.015];
    const notA: Pt = [tip[0] + px * 0.022 + ux * 0.02, tip[1] + py * 0.022 + uy * 0.02];
    const notB: Pt = [tip[0] - px * 0.022 + ux * 0.02, tip[1] - py * 0.022 + uy * 0.02];
    back.push(
      `<path d="M ${P(tip[0], tip[1])} L ${P(spA[0], spA[1])} Q ${P((spA[0] + spTip[0]) / 2 + px * 0.02, (spA[1] + spTip[1]) / 2 + py * 0.02)} ${P(spTip[0], spTip[1])} Q ${P((spB[0] + spTip[0]) / 2 - px * 0.02, (spB[1] + spTip[1]) / 2 - py * 0.02)} ${P(spB[0], spB[1])} L ${P(notA[0], notA[1])} Z" fill="${accent}" stroke="${ink}" stroke-width="${n(ow * 2.2)}" stroke-linejoin="round"/>`,
    );
    back.push(line([tip[0] + ux * 0.01, tip[1] + uy * 0.01], spTip, 0.012, accentLite, 0.8));
  }

  // ---------- far legs (darker, behind the body) ----------
  const farCol = shade(bodyCol, 0.5);
  const farLite = shade(bodyCol, 0.72);
  // Each leg steps on its own rhythm: diagonal pairs lift together while the dragon shifts its weight,
  // it stomps harder when it lunges or attacks, and all four legs tuck up in the air.
  const stride = clamp(Math.abs(pose.drift) * 2 + attack * 1.1 + Math.max(0, pose.lift) * 2.2, 0, 1.4);
  const airTuck = clamp(pose.lift * 3.5, 0, 1);
  const stepped = (base: Pt[], ph: number, tuckBack: number): { pts: Pt[]; hoof: Pt; liftOne: number } => {
    const wave = Math.sin(t * (2.6 + 5.2 * stride) + o.phase + ph);
    const up = Math.max(0, wave) * (0.03 + 0.085 * stride) + airTuck * 0.055;
    const fwd = wave * (0.02 + 0.07 * stride) + airTuck * tuckBack;
    const pts = base.map((q, i) => {
      const f = i / (base.length - 1);
      return [q[0] + fwd * f, q[1] - up * f] as Pt;
    });
    const last = pts[pts.length - 1];
    const hoof: Pt = [last[0] + 0.085, last[1] - 0.004 - up * 0.1];
    return { pts, hoof, liftOne: up };
  };
  const fh = stepped([[-0.08, -0.34], [-0.18, -0.21], [-0.1, -0.09], [-0.09, -0.012]], 2.1, -0.02);
  back.push(legChain(fh.pts, [0.15, 0.11, 0.08, 0.085], farCol, farLite, fh.hoof, [0.36, 0.1, -0.16], 0.135));
  const ff = stepped([[0.28, -0.4], [0.36, -0.26], [0.31, -0.1], [0.32, -0.012]], 1.1, 0.02);
  back.push(legChain(ff.pts, [0.12, 0.095, 0.075, 0.08], farCol, farLite, ff.hoof, [0.36, 0.1, -0.16], 0.13));

  // ---------- torso silhouette ----------
  const bodyPath =
    `M ${P(-0.44, -0.36)} ` +
    `C ${P(-0.47, -0.56)} ${P(-0.37, -0.67)} ${P(-0.2, -0.64)} ` +
    `C ${P(-0.06, -0.71)} ${P(0.1, -0.69)} ${P(0.23, -0.65)} ` +
    `C ${P(0.35, -0.63)} ${P(0.45, -0.52)} ${P(0.42, -0.36)} ` +
    `C ${P(0.4, -0.24)} ${P(0.3, -0.17)} ${P(0.12, -0.18)} ` +
    `C ${P(-0.04, -0.16)} ${P(-0.24, -0.16)} ${P(-0.35, -0.22)} ` +
    `C ${P(-0.41, -0.26)} ${P(-0.43, -0.3)} ${P(-0.44, -0.36)} Z`;
  front.push(`<path d="${bodyPath}" fill="url(#${gid}b)" stroke="${ink}" stroke-width="${n(ow * 2.7)}" stroke-linejoin="round"/>`);

  // belly plates: bright underbelly with curved scute lines and a soft glow edge
  const bellyPath =
    `M ${P(0.4, -0.36)} ` +
    `C ${P(0.39, -0.25)} ${P(0.3, -0.17)} ${P(0.12, -0.18)} ` +
    `C ${P(-0.04, -0.16)} ${P(-0.24, -0.16)} ${P(-0.38, -0.225)} ` +
    `L ${P(-0.33, -0.32)} ` +
    `C ${P(-0.2, -0.28)} ${P(0.0, -0.29)} ${P(0.14, -0.32)} ` +
    `C ${P(0.26, -0.34)} ${P(0.34, -0.36)} ${P(0.4, -0.36)} Z`;
  front.push(`<path d="${bellyPath}" fill="url(#${gid}bl)" stroke="${ink}" stroke-width="${n(ow * 1.5)}" stroke-linejoin="round"/>`);
  for (let i = 0; i < 7; i += 1) {
    const bx = 0.3 - i * 0.095;
    const topY = -0.31 - 0.015 * Math.sin(i * 0.7);
    front.push(`<path d="M ${P(bx - 0.012, topY)} Q ${P(bx + 0.022, -0.235)} ${P(bx - 0.016, -0.176)}" fill="none" stroke="${bellyShade}" stroke-width=".013" stroke-linecap="round" opacity=".9"/>`);
  }
  front.push(`<path d="M ${P(0.28, -0.285)} C ${P(0.14, -0.245)} ${P(-0.06, -0.235)} ${P(-0.27, -0.262)}" fill="none" stroke="${bellyGlow}" stroke-width=".014" stroke-linecap="round" opacity=".55"/>`);

  // scales on the flank: rows of small arcs, darker toward the back
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 7; col += 1) {
      const sx = -0.34 + col * 0.095 + (row % 2) * 0.045;
      const sy = -0.585 + row * 0.062;
      if (sy > -0.31) continue;
      front.push(`<path d="M ${P(sx - 0.036, sy)} Q ${P(sx, sy + 0.036)} ${P(sx + 0.036, sy)}" fill="none" stroke="${row < 2 ? bodyShade2 : bodyDark}" stroke-width=".012" stroke-linecap="round" opacity="${row < 2 ? 0.75 : 0.55}"/>`);
    }
  }
  // bright rim light along the top of the back and haunch
  front.push(`<path d="M ${P(-0.34, -0.61)} C ${P(-0.22, -0.665)} ${P(-0.1, -0.67)} ${P(0.02, -0.655)}" fill="none" stroke="${bodyLite}" stroke-width=".026" stroke-linecap="round" opacity=".55"/>`);
  front.push(`<ellipse cx="-0.24" cy="-0.44" rx="0.1" ry="0.13" fill="${bodyLite}" opacity=".22" transform="rotate(-18 -0.24 -0.44)"/>`);
  // soft shadow under the wing shoulder and a hip crease line
  front.push(`<path d="M ${P(-0.1, -0.36)} Q ${P(-0.17, -0.33)} ${P(-0.24, -0.34)}" fill="none" stroke="${bodyDark}" stroke-width=".016" stroke-linecap="round" opacity=".7"/>`);

  // dorsal fins along the back, biggest over the shoulders
  front.push(spine(-0.3, -0.6, 0.115, 0.07, accent, accentDark));
  front.push(spine(-0.17, -0.635, 0.15, 0.08, accent, accentDark));
  front.push(spine(-0.03, -0.65, 0.165, 0.085, accent, accentDark));
  front.push(spine(0.11, -0.655, 0.14, 0.075, accent, accentDark));
  front.push(spine(0.23, -0.63, 0.1, 0.06, accent, accentDark));

  // ---------- near legs ----------
  // near hind leg: heavy haunch, bent knee, hock and three talons plus a rear spur
  const nh = stepped([[-0.24, -0.37], [-0.31, -0.21], [-0.21, -0.09], [-0.215, -0.022]], 0, -0.03);
  front.push(legChain(nh.pts, [0.2, 0.135, 0.088, 0.07], bodyCol, bodyLite, nh.hoof, [0.3, 0.04, -0.22], 0.175));
  front.push(talon([nh.pts[3][0] - 0.04, nh.pts[3][1] - 0.008], Math.PI - 0.15, 0.07, 0.017, clawCol));
  // knee scale patch follows the moving knee
  {
    const kn: Pt = nh.pts[1];
    front.push(`<path d="M ${P(kn[0] - 0.05, kn[1] - 0.03)} Q ${P(kn[0] + 0.01, kn[1] - 0.07)} ${P(kn[0] + 0.05, kn[1] - 0.03)}" fill="none" stroke="${bodyDark}" stroke-width=".013" stroke-linecap="round" opacity=".8"/>`);
    front.push(`<path d="M ${P(kn[0] - 0.035, kn[1] + 0.01)} Q ${P(kn[0] + 0.015, kn[1] - 0.025)} ${P(kn[0] + 0.05, kn[1] + 0.01)}" fill="none" stroke="${bodyDark}" stroke-width=".012" stroke-linecap="round" opacity=".7"/>`);
  }

  // near fore leg: shoulder, elbow with a spur, forearm and talons
  const nf = stepped([[0.25, -0.44], [0.195, -0.28], [0.29, -0.11], [0.27, -0.022]], 3.1, 0.03);
  front.push(legChain(nf.pts, [0.145, 0.108, 0.078, 0.064], bodyCol, bodyLite, nf.hoof, [0.3, 0.04, -0.22], 0.17));
  front.push(spine(nf.pts[1][0] - 0.01, nf.pts[1][1] + 0.01, 0.085, 0.02, accent, accentDark));
  front.push(talon([nf.pts[3][0] - 0.035, nf.pts[3][1] - 0.008], Math.PI - 0.2, 0.06, 0.018, clawCol));

  // ---------- dragon armor: haunch shield, chest plate and glowing leg cuffs ----------
  // Armored haunch shield over the back thigh, with a back spike and a glowing gem.
  front.push(`<path d="M ${P(-0.42, -0.5)} L ${P(-0.36, -0.61)} L ${P(-0.2, -0.615)} L ${P(-0.08, -0.5)} L ${P(-0.09, -0.36)} C ${P(-0.16, -0.28)} ${P(-0.34, -0.28)} ${P(-0.4, -0.36)} Z" fill="${dMid}" stroke="${ink}" stroke-width="${n(ow * 2.4)}" stroke-linejoin="round"/>`);
  front.push(`<path d="M ${P(-0.36, -0.58)} L ${P(-0.22, -0.585)} L ${P(-0.12, -0.49)} L ${P(-0.13, -0.4)} L ${P(-0.2, -0.45)} L ${P(-0.3, -0.5)} Z" fill="${dLight}" opacity=".7"/>`);
  front.push(`<path d="M ${P(-0.4, -0.36)} C ${P(-0.34, -0.28)} ${P(-0.16, -0.28)} ${P(-0.09, -0.36)}" fill="none" stroke="${dTrim}" stroke-width=".05" stroke-linecap="round" opacity="${n(0.3 + 0.35 * pulse)}"/>`);
  front.push(`<path d="M ${P(-0.4, -0.36)} C ${P(-0.34, -0.28)} ${P(-0.16, -0.28)} ${P(-0.09, -0.36)}" fill="none" stroke="${dTrim}" stroke-width=".022" stroke-linecap="round"/>`);
  front.push(`<path d="M ${P(-0.42, -0.5)} L ${P(-0.56, -0.6)} L ${P(-0.38, -0.58)} Z" fill="${dDark}" stroke="${ink}" stroke-width="${n(ow * 2.2)}" stroke-linejoin="round"/>`);
  front.push(jewel(-0.25, -0.45, 0.042));
  // Chest plate across the front of the torso with two spikes and a glowing center gem.
  front.push(`<path d="M ${P(0.16, -0.55)} L ${P(0.33, -0.56)} L ${P(0.43, -0.47)} L ${P(0.43, -0.34)} L ${P(0.34, -0.25)} L ${P(0.2, -0.27)} L ${P(0.12, -0.39)} Z" fill="${dMid}" stroke="${ink}" stroke-width="${n(ow * 2.4)}" stroke-linejoin="round"/>`);
  front.push(`<path d="M ${P(0.19, -0.52)} L ${P(0.32, -0.53)} L ${P(0.39, -0.46)} L ${P(0.38, -0.38)} L ${P(0.28, -0.42)} L ${P(0.18, -0.44)} Z" fill="${dLight}" opacity=".7"/>`);
  front.push(`<path d="M ${P(0.16, -0.55)} L ${P(0.12, -0.67)} L ${P(0.24, -0.58)} Z" fill="${dDark}" stroke="${ink}" stroke-width="${n(ow * 2.2)}" stroke-linejoin="round"/>`);
  front.push(`<path d="M ${P(0.3, -0.57)} L ${P(0.33, -0.7)} L ${P(0.39, -0.56)} Z" fill="${dDark}" stroke="${ink}" stroke-width="${n(ow * 2.2)}" stroke-linejoin="round"/>`);
  front.push(`<path d="M ${P(0.34, -0.25)} L ${P(0.2, -0.27)} L ${P(0.12, -0.39)}" fill="none" stroke="${dTrim}" stroke-width=".05" stroke-linecap="round" stroke-linejoin="round" opacity="${n(0.3 + 0.35 * pulse)}"/>`);
  front.push(`<path d="M ${P(0.34, -0.25)} L ${P(0.2, -0.27)} L ${P(0.12, -0.39)}" fill="none" stroke="${dTrim}" stroke-width=".022" stroke-linecap="round" stroke-linejoin="round"/>`);
  front.push(jewel(0.32, -0.4, 0.045));
  // Glowing steel bands fitted around both near ankles, drawn across the leg.
  for (const [p0, p1] of [[nh.pts[2], nh.pts[3]], [nf.pts[2], nf.pts[3]]] as Array<[Pt, Pt]>) {
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const L = Math.hypot(dx, dy) || 1;
    const nx = -dy / L;
    const ny = dx / L;
    const a: Pt = [p0[0] + nx * 0.105, p0[1] + ny * 0.105];
    const b: Pt = [p0[0] - nx * 0.105, p0[1] - ny * 0.105];
    front.push(line(a, b, 0.1, dGem, 0.3 * pulse));
    front.push(line(a, b, 0.075 + ow * 2.4, ink));
    front.push(line(a, b, 0.07, dMid));
    front.push(line([lerp(a[0], b[0], 0.3), lerp(a[1], b[1], 0.3)], [lerp(a[0], b[0], 0.7), lerp(a[1], b[1], 0.7)], 0.022, dTrim, 0.95));
  }

  // ---------- near wing (in front of the shoulder) ----------
  front.push(wing(bodyCol, accentLite, 0, 1, `${gid}w`));

  // ---------- neck ----------
  const neckPts: Pt[] = [
    [0.3, -0.5],
    [0.36, -0.6],
    [0.42, -0.7],
    [0.48, -0.78],
  ];
  const neckW = [0.27, 0.215, 0.175, 0.15];
  for (let i = 0; i < neckPts.length - 1; i += 1) {
    front.push(line(neckPts[i], neckPts[i + 1], neckW[i] + ow * 2.7, ink));
  }
  for (let i = 0; i < neckPts.length - 1; i += 1) {
    front.push(line(neckPts[i], neckPts[i + 1], neckW[i], i === 0 ? bodyCol : shade(bodyCol, 1.05)));
  }
  // Armored neck collar: two glowing steel bands around the base of the neck with a gem.
  for (const [cx, cy, half, w] of [[0.318, -0.535, 0.165, 0.1], [0.355, -0.595, 0.14, 0.082]] as const) {
    const a: Pt = [cx - half, cy + half * 0.6];
    const b: Pt = [cx + half, cy - half * 0.6];
    front.push(line(a, b, w + ow * 2.6, ink));
    front.push(line(a, b, w, dMid));
    front.push(line([lerp(a[0], b[0], 0.15), lerp(a[1], b[1], 0.15) - 0.012], [lerp(a[0], b[0], 0.6), lerp(a[1], b[1], 0.6) - 0.012], w * 0.28, dLight, 0.75));
    front.push(line(a, b, w * 0.22, dTrim, 0.95));
  }
  front.push(jewel(0.335, -0.565, 0.036));
  // lit rim along the back of the neck and a soft shadow on the throat side
  front.push(line(toward(neckPts[0], neckPts[3], 0.12), toward(neckPts[0], neckPts[3], 0.95), 0.03, bodyLite, 0.5));
  // throat plates: a lighter strip down the front of the neck with cross lines
  front.push(line([0.36, -0.5], [0.53, -0.745], 0.07, bellyCol));
  for (let i = 0; i < 5; i += 1) {
    const k = 0.12 + i * 0.17;
    const c = toward([0.36, -0.5], [0.53, -0.745], k);
    front.push(line([c[0] - 0.035, c[1] - 0.012], [c[0] + 0.035, c[1] + 0.014], 0.012, bellyShade, 0.85));
  }
  // neck fins on the top edge
  front.push(spine(0.33, -0.6, 0.11, 0.06, accent, accentDark));
  front.push(spine(0.4, -0.69, 0.09, 0.055, accent, accentDark));
  front.push(spine(0.455, -0.775, 0.07, 0.045, accent, accentDark));

  // ---------- head (built in local coordinates, facing right) ----------
  const headX = 0.47;
  const headY = -0.8 + breathe;
  const headTilt = 4 + 5 * attack;
  const head: string[] = [];
  // far horn behind the skull
  head.push(`<path d="M ${P(0.075, -0.2)} C ${P(0.03, -0.33)} ${P(-0.04, -0.42)} ${P(-0.17, -0.48)} C ${P(-0.05, -0.39)} ${P(0.01, -0.31)} ${P(0.03, -0.18)} Z" fill="${shade(bellyCol, 0.8)}" stroke="${ink}" stroke-width="${n(ow * 2.3)}" stroke-linejoin="round"/>`);
  // cheek frill spikes behind the jaw
  head.push(spine(0.04, -0.07, 0.085, 0.02, accent, accentDark));
  head.push(spine(0.07, -0.13, 0.095, -0.02, accent, accentDark));

  // mouth interior (dark wedge) sits behind both jaws
  head.push(`<path d="M ${P(0.06, -0.01)} L ${P(0.345, -0.03)} L ${P(0.32, 0.05)} L ${P(0.08, 0.06)} Z" fill="#3a1016"/>`);
  // tongue, hinged with the lower jaw
  const jawDeg = jaw * 92;
  head.push(
    `<g transform="rotate(${n(jawDeg)} 0.055 0)">` +
      `<path d="M ${P(0.07, 0.0)} Q ${P(0.16, -0.035)} ${P(0.27, -0.012)} Q ${P(0.29, 0.0)} ${P(0.26, 0.012)} Q ${P(0.16, 0.018)} ${P(0.07, 0.02)} Z" fill="#e0576f" stroke="${ink}" stroke-width="${n(ow * 1.5)}" stroke-linejoin="round"/>` +
      // lower jaw with chin barbels and small teeth
      `<path d="M ${P(0.04, -0.005)} L ${P(0.31, 0.014)} Q ${P(0.335, 0.032)} ${P(0.3, 0.052)} L ${P(0.21, 0.075)} Q ${P(0.12, 0.088)} ${P(0.045, 0.055)} Q ${P(0.0, 0.03)} ${P(0.04, -0.005)} Z" fill="${shade(bodyCol, 0.86)}" stroke="${ink}" stroke-width="${n(ow * 2.5)}" stroke-linejoin="round"/>` +
      `<path d="M ${P(0.09, 0.058)} Q ${P(0.19, 0.072)} ${P(0.29, 0.048)}" fill="none" stroke="${bellyCol}" stroke-width=".016" stroke-linecap="round" opacity=".55"/>` +
      `<polygon points="${P(0.12, 0.004)} ${P(0.146, 0.006)} ${P(0.134, -0.034)}" fill="${clawCol}" stroke="${ink}" stroke-width="${n(ow * 1.3)}" stroke-linejoin="round"/>` +
      `<polygon points="${P(0.21, 0.008)} ${P(0.238, 0.01)} ${P(0.226, -0.03)}" fill="${clawCol}" stroke="${ink}" stroke-width="${n(ow * 1.3)}" stroke-linejoin="round"/>` +
      `<polygon points="${P(0.285, 0.012)} ${P(0.313, 0.014)} ${P(0.3, -0.032)}" fill="${clawCol}" stroke="${ink}" stroke-width="${n(ow * 1.3)}" stroke-linejoin="round"/>` +
      `</g>`,
  );
  // upper head: skull, brow, long snout, nostril bump
  head.push(`<path d="M ${P(-0.06, -0.05)} C ${P(-0.085, -0.19)} ${P(-0.01, -0.275)} ${P(0.11, -0.255)} C ${P(0.175, -0.245)} ${P(0.2, -0.19)} ${P(0.26, -0.16)} C ${P(0.315, -0.145)} ${P(0.375, -0.135)} C ${P(0.395, -0.085)} ${P(0.375, -0.02)} ${P(0.31, -0.018)} L ${P(0.11, -0.004)} C ${P(0.045, 0.004)} ${P(-0.015, 0.02)} ${P(-0.06, -0.05)} Z" fill="${bodyCol}" stroke="${ink}" stroke-width="${n(ow * 2.7)}" stroke-linejoin="round"/>`);
  // top-of-snout highlight and jawline shadow
  head.push(`<path d="M ${P(0.08, -0.235)} C ${P(0.15, -0.235)} ${P(0.2, -0.19)} ${P(0.26, -0.16)} C ${P(0.3, -0.15)} ${P(0.34, -0.14)} ${P(0.37, -0.115)}" fill="none" stroke="${bodyLite}" stroke-width=".026" stroke-linecap="round" opacity=".6"/>`);
  head.push(`<path d="M ${P(0.08, -0.03)} Q ${P(0.2, -0.012)} ${P(0.33, -0.032)}" fill="none" stroke="${bodyDark}" stroke-width=".016" stroke-linecap="round" opacity=".75"/>`);
  // nostril with a small flare bump
  head.push(`<path d="M ${P(0.3, -0.1)} Q ${P(0.335, -0.112)} ${P(0.36, -0.085)}" fill="none" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linecap="round"/>`);
  head.push(`<ellipse cx="0.338" cy="-0.068" rx="0.015" ry="0.009" fill="${ink}" transform="rotate(-20 0.338 -0.068)"/>`);
  // bright ridge scales along the snout bridge
  for (let i = 0; i < 4; i += 1) {
    const sx = 0.15 + i * 0.05;
    const sy = -0.232 + i * 0.019;
    head.push(`<path d="M ${P(sx, sy)} Q ${P(sx + 0.02, sy - 0.02)} ${P(sx + 0.04, sy + 0.008)}" fill="none" stroke="${bodyShade2}" stroke-width=".012" stroke-linecap="round" opacity=".8"/>`);
  }
  // upper teeth: a big front fang and three smaller ones
  head.push(`<polygon points="${P(0.255, -0.028)} ${P(0.288, -0.026)} ${P(0.272, 0.034)}" fill="${clawCol}" stroke="${ink}" stroke-width="${n(ow * 1.4)}" stroke-linejoin="round"/>`);
  for (let i = 0; i < 3; i += 1) {
    const tx = 0.18 - i * 0.048;
    head.push(`<polygon points="${P(tx, -0.024)} ${P(tx + 0.03, -0.022)} ${P(tx + 0.015, 0.018)}" fill="${clawCol}" stroke="${ink}" stroke-width="${n(ow * 1.3)}" stroke-linejoin="round"/>`);
  }
  // eye: angular glowing dragon eye with a slit pupil and heavy brow
  if (tired) {
    head.push(`<path d="M ${P(0.135, -0.155)} L ${P(0.205, -0.125)} M ${P(0.205, -0.165)} L ${P(0.135, -0.12)}" stroke="${ink}" stroke-width=".03" stroke-linecap="round"/>`);
  } else {
    const pulse = 0.75 + 0.25 * Math.sin(t * 7 + o.phase);
    // The brow moves with the mood: lowered when angry, lifted when happy or surprised.
    const browLift = pose.expr === "surprised" || pose.expr === "happy" ? -0.02 : pose.expr === "angry" ? 0.012 : 0;
    const browTilt = pose.expr === "angry" ? 0.024 : pose.expr === "surprised" || pose.expr === "happy" ? -0.01 : 0;
    head.push(`<ellipse cx="0.17" cy="${-0.145 + browLift * 0.4}" rx="0.055" ry="0.04" fill="${elem.main}" opacity="${n(0.45 * pulse)}"/>`);
    head.push(`<path d="M ${P(0.128, -0.143 + browLift * 0.4)} Q ${P(0.168, -0.19 + browLift * 0.4)} ${P(0.212, -0.148 + browLift * 0.4)} Q ${P(0.175, -0.112 + browLift * 0.4)} ${P(0.128, -0.143 + browLift * 0.4)} Z" fill="${elem.bright}" stroke="${ink}" stroke-width="${n(ow * 1.8)}" stroke-linejoin="round"/>`);
    head.push(`<ellipse cx="0.174" cy="${-0.146 + browLift * 0.4}" rx="0.011" ry="0.028" fill="${ink}" transform="rotate(-8 0.174 -0.146)"/>`);
    head.push(`<circle cx="0.158" cy="${-0.157 + browLift * 0.4}" r="0.009" fill="#ffffff"/>`);
    head.push(`<path d="M ${P(0.112, -0.178 + browLift + browTilt)} Q ${P(0.165, -0.212 + browLift)} ${P(0.224, -0.172 + browLift - browTilt)}" fill="none" stroke="${ink}" stroke-width=".027" stroke-linecap="round"/>`);
    head.push(`<path d="M ${P(0.128, -0.185 + browLift + browTilt * 0.8)} Q ${P(0.17, -0.208 + browLift)} ${P(0.212, -0.182 + browLift - browTilt * 0.8)}" fill="none" stroke="${bodyLite}" stroke-width=".012" stroke-linecap="round" opacity=".5"/>`);
  }
  // Dragon head armor: armored brow plate, snout guard and cheek plate with glowing trim and gems.
  head.push(`<path d="M ${P(0.03, -0.2)} C ${P(0.08, -0.3)} ${P(0.2, -0.3)} ${P(0.275, -0.2)} L ${P(0.25, -0.172)} C ${P(0.19, -0.235)} ${P(0.09, -0.23)} ${P(0.045, -0.165)} Z" fill="${dMid}" stroke="${ink}" stroke-width="${n(ow * 2.2)}" stroke-linejoin="round"/>`);
  head.push(`<path d="M ${P(0.06, -0.22)} C ${P(0.11, -0.275)} ${P(0.19, -0.275)} ${P(0.245, -0.21)}" fill="none" stroke="${dLight}" stroke-width=".016" stroke-linecap="round" opacity=".9"/>`);
  head.push(`<path d="M ${P(0.045, -0.165)} C ${P(0.09, -0.23)} ${P(0.19, -0.235)} ${P(0.25, -0.172)}" fill="none" stroke="${dTrim}" stroke-width=".045" stroke-linecap="round" opacity="${n(0.3 + 0.35 * pulse)}"/>`);
  head.push(`<path d="M ${P(0.045, -0.165)} C ${P(0.09, -0.23)} ${P(0.19, -0.235)} ${P(0.25, -0.172)}" fill="none" stroke="${dTrim}" stroke-width=".02" stroke-linecap="round"/>`);
  head.push(jewel(0.155, -0.262, 0.03));
  head.push(`<path d="M ${P(0.255, -0.17)} L ${P(0.365, -0.135)} L ${P(0.385, -0.075)} L ${P(0.29, -0.075)} L ${P(0.24, -0.13)} Z" fill="${dMid}" stroke="${ink}" stroke-width="${n(ow * 2.1)}" stroke-linejoin="round"/>`);
  head.push(`<path d="M ${P(0.26, -0.162)} L ${P(0.35, -0.13)}" fill="none" stroke="${dLight}" stroke-width=".014" stroke-linecap="round" opacity=".85"/>`);
  head.push(`<path d="M ${P(0.29, -0.085)} L ${P(0.378, -0.082)}" fill="none" stroke="${dTrim}" stroke-width=".03" stroke-linecap="round" opacity="${n(0.4 + 0.45 * pulse)}"/>`);
  head.push(`<path d="M ${P(0.29, -0.085)} L ${P(0.378, -0.082)}" fill="none" stroke="${dTrim}" stroke-width=".014" stroke-linecap="round"/>`);
  head.push(`<path d="M ${P(0.02, -0.105)} L ${P(0.115, -0.115)} L ${P(0.13, -0.02)} L ${P(0.07, 0.005)} L ${P(0.02, -0.03)} Z" fill="${dMid}" stroke="${ink}" stroke-width="${n(ow * 2.1)}" stroke-linejoin="round"/>`);
  head.push(`<path d="M ${P(0.04, -0.09)} L ${P(0.105, -0.1)}" fill="none" stroke="${dLight}" stroke-width=".012" stroke-linecap="round" opacity=".8"/>`);
  // big near horn sweeping back, with growth ridges and a lit edge
  head.push(`<path d="M ${P(0.14, -0.235)} C ${P(0.1, -0.38)} ${P(-0.02, -0.49)} ${P(-0.21, -0.56)} C ${P(-0.05, -0.45)} ${P(0.025, -0.36)} ${P(0.035, -0.215)} Z" fill="${bellyCol}" stroke="${ink}" stroke-width="${n(ow * 2.5)}" stroke-linejoin="round"/>`);
  head.push(`<path d="M ${P(0.105, -0.3)} Q ${P(0.07, -0.35)} ${P(0.02, -0.39)}" fill="none" stroke="${bellyShade}" stroke-width=".014" stroke-linecap="round"/>`);
  head.push(`<path d="M ${P(0.06, -0.37)} Q ${P(0.02, -0.425)} ${P(-0.04, -0.47)}" fill="none" stroke="${bellyShade}" stroke-width=".013" stroke-linecap="round"/>`);
  head.push(`<path d="M ${P(0.125, -0.25)} C ${P(0.09, -0.36)} ${P(0.0, -0.46)} ${P(-0.15, -0.53)}" fill="none" stroke="${bellyGlow}" stroke-width=".014" stroke-linecap="round" opacity=".65"/>`);
  // small brow horn in front of the big one
  head.push(`<path d="M ${P(0.2, -0.235)} C ${P(0.2, -0.3)} ${P(0.16, -0.35)} ${P(0.1, -0.39)} C ${P(0.15, -0.33)} ${P(0.16, -0.27)} ${P(0.155, -0.225)} Z" fill="${shade(bellyCol, 0.9)}" stroke="${ink}" stroke-width="${n(ow * 2.2)}" stroke-linejoin="round"/>`);
  // ear fin below the horn
  head.push(`<path d="M ${P(0.045, -0.16)} Q ${P(-0.04, -0.18)} ${P(-0.075, -0.11)} Q ${P(-0.02, -0.115)} ${P(0.03, -0.09)} Z" fill="${accent}" stroke="${ink}" stroke-width="${n(ow * 2.1)}" stroke-linejoin="round"/>`);

  // Element breath from the open mouth during attacks, drawn in the head frame so it follows the jaw.
  if (attack > 0.05) {
    const el: ElementKey = spec.element ?? "fire";
    const fl = 0.24 + 0.68 * attack;
    const flick = 0.06 * Math.sin(t * 24 + o.phase);
    const fx0 = 0.355;
    const fy0 = -0.03;
    // soft glow around the blast and a hot glow at the lips
    head.push(`<ellipse cx="${n(fx0 + fl * 0.45)}" cy="${n(fy0)}" rx="${n(fl * 0.64)}" ry="${n(0.2 + 0.1 * attack)}" fill="${elem.main}" opacity="${n(0.22 * attack)}"/>`);
    head.push(`<circle cx="${n(fx0 + 0.02)}" cy="${n(fy0)}" r="${n(0.085 + 0.03 * attack)}" fill="${elem.glow}" opacity="${n(0.55 * attack)}"/>`);
    if (el === "ice") {
      // Frost blast: sharp ice crystals fan out of the mouth with icy mist and twinkling snow stars.
      for (let i = 0; i < 3; i += 1) {
        const mx = fx0 + fl * (0.2 + i * 0.22);
        head.push(`<ellipse cx="${n(mx)}" cy="${n(fy0 + Math.sin(t * 5 + i * 1.7) * 0.05)}" rx="${n(0.09 + i * 0.02)}" ry="${n(0.07 + i * 0.015)}" fill="${elem.bright}" opacity=".22"/>`);
      }
      for (let i = 0; i < 7; i += 1) {
        const ia = -0.52 + i * 0.175 + 0.03 * Math.sin(t * 8 + i + o.phase);
        const L = fl * (0.62 + 0.38 * Math.sin(i * 1.9 + t * 4 + o.phase));
        const bx = fx0 + 0.005;
        const by = fy0 + ia * 0.055;
        const tip: Pt = [bx + Math.cos(ia) * L, by + Math.sin(ia) * L + flick * 0.25];
        const nx = -Math.sin(ia);
        const ny = Math.cos(ia);
        const w = 0.036;
        const b1: Pt = [bx + nx * w, by + ny * w];
        const b2: Pt = [bx - nx * w, by - ny * w];
        head.push(`<polygon points="${P(b1[0], b1[1])} ${P(tip[0], tip[1])} ${P(b2[0], b2[1])}" fill="${i % 2 ? elem.bright : elem.main}" stroke="${ink}" stroke-width="${n(ow * 1.5)}" stroke-linejoin="round"/>`);
        head.push(`<polygon points="${P(bx + nx * w * 0.28, by + ny * w * 0.28)} ${P(tip[0], tip[1])} ${P(bx, by)}" fill="${elem.glow}" opacity=".85"/>`);
      }
      for (let i = 0; i < 8; i += 1) {
        const k = (i + 0.6) / 8;
        const px = fx0 + fl * (0.35 + 0.8 * k);
        const py = fy0 + Math.sin(t * 6 + i * 2.3 + o.phase) * 0.14 * k;
        const sz = (0.022 - k * 0.01) * (0.8 + 0.4 * Math.abs(Math.sin(t * 9 + i)));
        head.push(`<polygon points="${P(px, py - sz)} ${P(px + sz * 0.7, py)} ${P(px, py + sz)} ${P(px - sz * 0.7, py)}" fill="${i % 2 ? elem.glow : "#ffffff"}" opacity=".9"/>`);
      }
    } else if (el === "lightning") {
      // Forked lightning: a crackling zigzag bolt with two branches and flying sparks.
      const bolt = (len: number, seed: number, amp: number): Pt[] => {
        const pts: Pt[] = [[fx0 + 0.005, fy0]];
        const segs = 6;
        for (let i = 1; i <= segs; i += 1) {
          const k = i / segs;
          const jitter = i === segs ? flick * 0.6 : Math.sin(t * 27 + i * 2.3 + seed + o.phase) * amp * (1 - k * 0.35);
          pts.push([fx0 + len * k, fy0 + jitter]);
        }
        return pts;
      };
      const drawBolt = (pts: Pt[], wMain: number, wMid: number, wCore: number) => {
        const d = `M ${pts.map((q) => P(q[0], q[1])).join(" L ")}`;
        head.push(`<path d="${d}" fill="none" stroke="${elem.main}" stroke-width="${n(wMain)}" stroke-linejoin="round" stroke-linecap="round" opacity=".85"/>`);
        head.push(`<path d="${d}" fill="none" stroke="${elem.bright}" stroke-width="${n(wMid)}" stroke-linejoin="round" stroke-linecap="round"/>`);
        head.push(`<path d="${d}" fill="none" stroke="${elem.glow}" stroke-width="${n(wCore)}" stroke-linejoin="round" stroke-linecap="round"/>`);
      };
      const bolts = bolt(fl, 0, 0.1);
      for (let bi = 0; bi < 2; bi += 1) {
        const st = bolts[2 + bi];
        const dir = bi === 0 ? -1 : 1;
        const br: Pt[] = [
          st,
          [st[0] + fl * 0.14, st[1] + dir * 0.09],
          [st[0] + fl * 0.26, st[1] + dir * 0.1 + 0.04 * Math.sin(t * 31 + bi + o.phase)],
        ];
        const d2 = `M ${br.map((q) => P(q[0], q[1])).join(" L ")}`;
        head.push(`<path d="${d2}" fill="none" stroke="${elem.bright}" stroke-width=".024" stroke-linejoin="round" stroke-linecap="round"/>`);
        head.push(`<path d="${d2}" fill="none" stroke="${elem.glow}" stroke-width=".01" stroke-linejoin="round" stroke-linecap="round"/>`);
      }
      drawBolt(bolts, 0.075, 0.042, 0.018);
      for (let i = 0; i < 10; i += 1) {
        const k = (i + 0.4) / 10;
        const px = fx0 + fl * (0.25 + 0.9 * k);
        const py = fy0 + Math.sin(t * 23 + i * 2.1 + o.phase) * 0.16 * k;
        const tw = 0.6 + 0.4 * Math.sin(t * 40 + i * 3);
        head.push(`<circle cx="${n(px)}" cy="${n(py)}" r="${n((0.024 - k * 0.012) * tw)}" fill="${i % 2 ? elem.glow : elem.bright}"/>`);
      }
    } else if (el === "earth") {
      // Boulders: tumbling rocks and rolling dust pour out of the mouth.
      for (let i = 0; i < 4; i += 1) {
        const k = (i + 0.5) / 4;
        head.push(`<ellipse cx="${n(fx0 + fl * (0.2 + 0.65 * k))}" cy="${n(fy0 + Math.sin(t * 7 + i * 1.4) * 0.05)}" rx="${n(0.1 - k * 0.03)}" ry="${n(0.08 - k * 0.025)}" fill="${elem.main}" opacity=".28"/>`);
      }
      for (let i = 0; i < 7; i += 1) {
        const k = (i + 0.5) / 7;
        const sz = 0.085 - k * 0.045;
        const cx = fx0 + fl * (0.12 + 0.82 * k);
        const cy = fy0 + Math.sin(t * 8 + i * 2.1 + o.phase) * 0.11 * k + (i % 2 === 0 ? -0.02 : 0.03);
        const ang = i * 1.3 + t * (5 + i);
        const rock = (rad: number, rot: number): string => {
          const pts: Pt[] = [];
          for (let j = 0; j < 5; j += 1) {
            const aa = rot + (j * TAU) / 5;
            const rr = rad * (0.78 + 0.3 * ((i + j) % 2));
            pts.push([cx + Math.cos(aa) * rr, cy + Math.sin(aa) * rr]);
          }
          return pts.map((q) => P(q[0], q[1])).join(" ");
        };
        head.push(`<polygon points="${rock(sz, ang)}" fill="${i % 2 ? elem.main : elem.bright}" stroke="${ink}" stroke-width="${n(ow * 1.6)}" stroke-linejoin="round"/>`);
        head.push(`<polygon points="${rock(sz * 0.5, ang + 0.5)}" fill="${elem.glow}" opacity=".45"/>`);
      }
    } else if (el === "wind") {
      // Cutting gusts: layered swirling ribbons with curled tips and flying wisps.
      for (let i = 0; i < 5; i += 1) {
        const y = fy0 + (i - 2) * 0.052;
        const len = fl * (0.55 + 0.4 * Math.abs(Math.sin(i * 1.3 + t * 5 + o.phase)));
        const wob = 0.045 * Math.sin(t * 10 + i + o.phase);
        const x0 = fx0 + 0.02;
        const x1 = fx0 + len;
        head.push(`<path d="M ${P(x0, y)} Q ${P((x0 + x1) / 2, y - 0.075 + wob)} ${P(x1, y + wob * 0.6)} Q ${P((x0 + x1) / 2, y + 0.03 + wob)} ${P(x0, y + 0.022)} Z" fill="${i % 2 ? elem.bright : elem.main}" opacity=".85"/>`);
        head.push(`<path d="M ${P(x1, y + wob * 0.6)} Q ${P(x1 + 0.07, y - 0.05)} ${P(x1 + 0.02, y - 0.085)} Q ${P(x1 - 0.015, y - 0.06)} ${P(x1 + 0.02, y - 0.035)}" fill="none" stroke="${elem.glow}" stroke-width=".022" stroke-linecap="round"/>`);
      }
      for (let i = 0; i < 6; i += 1) {
        const k = (i + 0.5) / 6;
        const px = fx0 + fl * (0.4 + 0.75 * k);
        const py = fy0 + Math.sin(t * 12 + i * 1.9 + o.phase) * 0.13 * k;
        head.push(`<circle cx="${n(px)}" cy="${n(py)}" r="${n(0.02 - k * 0.01)}" fill="${elem.glow}" opacity=".8"/>`);
      }
    } else {
      // Fire: ragged outer tongues, a bright inner flame, a white-hot core and drifting embers.
      // outer ragged flame with pointed tongues streaming forward
      const T1: Pt = [fx0 + fl * 0.46, fy0 - 0.21 - 0.03 * Math.sin(t * 20 + o.phase)];
      const V1: Pt = [fx0 + fl * 0.4, fy0 - 0.105];
      const T2: Pt = [fx0 + fl * 0.74, fy0 - 0.15 + 0.035 * Math.sin(t * 23 + 1 + o.phase)];
      const V2: Pt = [fx0 + fl * 0.62, fy0 - 0.065];
      const TIP: Pt = [fx0 + fl, fy0 + flick];
      const V3: Pt = [fx0 + fl * 0.62, fy0 + 0.055];
      const T3: Pt = [fx0 + fl * 0.7, fy0 + 0.14 + 0.035 * Math.sin(t * 21 + 2 + o.phase)];
      const V4: Pt = [fx0 + fl * 0.38, fy0 + 0.085];
      const T4: Pt = [fx0 + fl * 0.34, fy0 + 0.155 + 0.025 * Math.sin(t * 18 + 3 + o.phase)];
      const outerD =
        `M ${P(fx0 + 0.01, fy0 - 0.08)} ` +
        `Q ${P(fx0 + fl * 0.18, fy0 - 0.17)} ${P(T1[0], T1[1])} ` +
        `Q ${P(fx0 + fl * 0.42, fy0 - 0.13)} ${P(V1[0], V1[1])} ` +
        `Q ${P(fx0 + fl * 0.52, fy0 - 0.15)} ${P(T2[0], T2[1])} ` +
        `Q ${P(fx0 + fl * 0.68, fy0 - 0.09)} ${P(V2[0], V2[1])} ` +
        `L ${P(TIP[0], TIP[1])} ` +
        `Q ${P(fx0 + fl * 0.7, fy0 + 0.04)} ${P(V3[0], V3[1])} ` +
        `Q ${P(fx0 + fl * 0.6, fy0 + 0.11)} ${P(T3[0], T3[1])} ` +
        `Q ${P(fx0 + fl * 0.46, fy0 + 0.08)} ${P(V4[0], V4[1])} ` +
        `Q ${P(fx0 + fl * 0.32, fy0 + 0.13)} ${P(T4[0], T4[1])} ` +
        `Q ${P(fx0 + fl * 0.13, fy0 + 0.11)} ${P(fx0 + 0.01, fy0 + 0.085)} Z`;
      head.push(`<path d="${outerD}" fill="${elem.main}" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
      // bright middle flame with its own pointed tongue
      const MC1: Pt = [fx0 + fl * 0.5, fy0 - 0.12 - 0.02 * Math.sin(t * 22 + o.phase)];
      const MV1: Pt = [fx0 + fl * 0.4, fy0 - 0.035];
      const midD =
        `M ${P(fx0 + 0.012, fy0 - 0.05)} ` +
        `Q ${P(fx0 + fl * 0.22, fy0 - 0.11)} ${P(MC1[0], MC1[1])} ` +
        `Q ${P(fx0 + fl * 0.5, fy0 - 0.06)} ${P(fx0 + fl * 0.82, fy0 + 0.015 + flick * 0.7)} ` +
        `Q ${P(fx0 + fl * 0.48, fy0 + 0.09)} ${P(MV1[0], MV1[1])} ` +
        `Q ${P(fx0 + fl * 0.46, fy0 + 0.1)} ${P(fx0 + fl * 0.36, fy0 + 0.12 + 0.02 * Math.sin(t * 19 + o.phase))} ` +
        `Q ${P(fx0 + fl * 0.2, fy0 + 0.08)} ${P(fx0 + 0.012, fy0 + 0.06)} Z`;
      head.push(`<path d="${midD}" fill="${elem.bright}"/>`);
      // white-hot core
      const coreD = `M ${P(fx0 + 0.01, fy0 - 0.028)} Q ${P(fx0 + fl * 0.26, fy0 - 0.05)} ${P(fx0 + fl * 0.5, fy0 + 0.01 + flick * 0.3)} Q ${P(fx0 + fl * 0.26, fy0 + 0.05)} ${P(fx0 + 0.01, fy0 + 0.032)} Z`;
      head.push(`<path d="${coreD}" fill="${elem.glow}"/>`);
      // glowing sparks and drifting embers
      for (let i = 0; i < 9; i += 1) {
        const k = (i + 0.5) / 9;
        const px = fx0 + fl * (0.3 + 0.85 * k);
        const py = fy0 + Math.sin(t * 17 + i * 1.7 + o.phase) * 0.1 * k + (i % 2 === 0 ? -0.02 : 0.03);
        head.push(`<circle cx="${n(px)}" cy="${n(py)}" r="${n(0.024 - k * 0.013)}" fill="${i % 3 === 0 ? elem.glow : i % 3 === 1 ? elem.bright : elem.main}"/>`);
      }
      // loose flame wisps drifting off the main blast
      for (let i = 0; i < 3; i += 1) {
        const k = 0.5 + i * 0.17;
        const cx = fx0 + fl * k + 0.03 * Math.sin(t * 13 + i + o.phase);
        const cy = fy0 + Math.sin(t * 15 + i * 2.1 + o.phase) * 0.12 * (i % 2 === 0 ? 1 : -1);
        const ws = 0.052 - i * 0.009;
        head.push(`<path d="M ${P(cx - ws, cy)} Q ${P(cx, cy - ws * 1.35)} ${P(cx + ws * 1.7, cy - ws * 0.25)} Q ${P(cx, cy + ws * 1.1)} ${P(cx - ws, cy)} Z" fill="${i % 2 ? elem.bright : elem.main}" stroke="${ink}" stroke-width="${n(ow * 1.4)}" stroke-linejoin="round"/>`);
      }
    }
  }

  front.push(`<g transform="translate(${n(headX)} ${n(headY)}) rotate(${n(headTilt)})">${head.join("")}</g>`);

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
  const rotTilt = Math.atan2(Math.sin(pose.rootTilt), Math.cos(pose.rootTilt));
  const rot = -(pose.lean * 45) - rotTilt * (180 / Math.PI);
  const shadowScale = clamp(1 - Math.max(0, pose.lift) * 1.4, 0.45, 1);
  const outer = defs + [
    `<ellipse cx="${n(bodyCx)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.46 * shadowScale)}" ry="${n(o.size * 0.075 * shadowScale)}" fill="#000000" opacity="${n(0.4 * shadowScale)}"/>`,
    `<ellipse cx="${n(bodyCx)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.62 * shadowScale)}" ry="${n(o.size * 0.1 * shadowScale)}" fill="#000000" opacity="${n(0.14 * shadowScale)}"/>`,
  ].join("");
  return `${outer}<g transform="translate(${n(bodyCx)} ${n(o.groundY - lift)}) scale(${facing * o.size} ${o.size})"><g transform="rotate(${n(rot)} 0 -0.32)">${back.join("")}${front.join("")}</g></g>`;
}
/**
 * Draws a cartoon animal character (puppy, kitten, rabbit, horse, wolf and so on) for story
 * films, with the same feet-on-floor anchor and pose timing as the human rig.
 */
function drawAnimalActor(
  o: ActorFrame,
  spec: CharacterSpec,
  pose: Pose,
  _palette: Palette,
  facing: 1 | -1,
  mouthOpen = 0,
  speaking = false,
): string {
  const kind = spec.animal ?? "dog";
  const t = o.t;
  const ink = INK;
  const isKids = o.style === "kids";
  const ow = o.style === "blocky" ? 0.022 : 0.016;
  const strides = clamp(Math.abs(pose.drift) * 2 + pose.fast * 1.2 + Math.abs(pose.armA[0]) * 0.4, 0.12, 1.5);
  const rate = 3.2 + strides * 4.2;
  const gait = t * rate + o.phase;
  const bob = Math.sin(t * rate * 0.9 + o.phase) * (0.008 + 0.012 * strides);
  const tilt = clamp(pose.rootTilt, -0.5, 0.5) + pose.lean * 0.25 + Math.sin(gait * 0.5) * 0.012 * strides;
  const breath = Math.sin(t * 2.4 + o.phase) * 0.006;
  const lift = clamp(pose.lift, 0, 1.6);
  const tailWag = Math.sin(t * (kind === "dog" || kind === "cat" ? 5.5 : 3) + o.phase) * 0.16;

  type Look = { body: string; belly: string; ear: string; muzzle: string; nose: string; paw: string };
  const looks: Record<string, Look> = {
    dog: { body: "#d9a05a", belly: "#f6dfb8", ear: "#9a6634", muzzle: "#f6dfb8", nose: "#2a1d18", paw: "#f6dfb8" },
    cat: { body: "#f0a04a", belly: "#fff1d6", ear: "#f0a04a", muzzle: "#fff1d6", nose: "#ff8fa3", paw: "#fff1d6" },
    fox: { body: "#f08a3a", belly: "#fff6e8", ear: "#c85f28", muzzle: "#fff6e8", nose: "#2a1d18", paw: "#3a2a24" },
    rabbit: { body: "#f2f0ea", belly: "#ffffff", ear: "#f2f0ea", muzzle: "#ffffff", nose: "#ff8fa3", paw: "#ffffff" },
    horse: { body: "#b07a4a", belly: "#e0b98a", ear: "#b07a4a", muzzle: "#e0b98a", nose: "#3a2a22", paw: "#4a3428" },
    wolf: { body: "#7f8a9c", belly: "#d7dee8", ear: "#5f6a7c", muzzle: "#d7dee8", nose: "#1f2430", paw: "#4a5262" },
    bear: { body: "#9a6a44", belly: "#d9b68c", ear: "#9a6a44", muzzle: "#d9b68c", nose: "#2a1d18", paw: "#6a452a" },
    lion: { body: "#e8b04a", belly: "#fbe6b8", ear: "#e8b04a", muzzle: "#fbe6b8", nose: "#4a2f22", paw: "#d99a36" },
    tiger: { body: "#f08a2f", belly: "#ffe9c4", ear: "#f08a2f", muzzle: "#ffe9c4", nose: "#2a1d18", paw: "#ffe9c4" },
    panda: { body: "#f8f8f8", belly: "#ffffff", ear: "#24242c", muzzle: "#ffffff", nose: "#24242c", paw: "#24242c" },
    mouse: { body: "#9aa0b0", belly: "#e6e9f0", ear: "#9aa0b0", muzzle: "#e6e9f0", nose: "#ff8fa3", paw: "#e6e9f0" },
    bird: { body: "#5fa8e8", belly: "#d9efff", ear: "#5fa8e8", muzzle: "#ffb347", nose: "#ffb347", paw: "#ffb347" },
  };
  const look = looks[kind] ?? looks.dog;
  const bodyShade = shade(look.body, 0.78);
  const bodyLite = shade(look.body, 1.16);
  const back: string[] = [];
  const front: string[] = [];
  const P = (x: number, y: number) => `${n(x)} ${n(y)}`;

  // ---------- bird: a small round bird with a beak and thin legs ----------
  if (kind === "bird") {
    const hop = Math.abs(Math.sin(gait * 0.8)) * 0.035 * strides;
    back.push(`<ellipse cx="${n(-0.16)} ${n(-0.3)} " rx="0.1" ry="0.05" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow)}" transform="rotate(${n(-24 + tailWag * 30)} -0.16 -0.3)"/>`);
    front.push(`<ellipse cx="0" cy="${n(-0.36 + breath - hop)}" rx="0.24" ry="0.25" fill="${look.body}" stroke="${ink}" stroke-width="${n(ow * 1.4)}"/>`);
    front.push(`<ellipse cx="0.05" cy="${n(-0.3 - hop)}" rx="0.15" ry="0.16" fill="${look.belly}" opacity=".9"/>`);
    // Wing flaps a little while talking or moving.
    const flap = Math.sin(t * 6 + o.phase) * 0.12 * (speaking ? 1 : 0.4);
    front.push(`<path d="M -0.02 ${n(-0.42 - hop)} Q -0.24 ${n(-0.5 - flap - hop)} -0.2 ${n(-0.24 - hop)} Q -0.08 ${n(-0.27 - hop)} -0.02 ${n(-0.42 - hop)} Z" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
    // Head.
    const hy = -0.66 - hop;
    front.push(`<circle cx="0.1" cy="${n(hy)}" r="0.19" fill="${look.body}" stroke="${ink}" stroke-width="${n(ow * 1.4)}"/>`);
    front.push(`<ellipse cx="0.06" cy="${n(hy + 0.04)}" rx="0.09" ry="0.08" fill="${look.belly}" opacity=".85"/>`);
    // Beak opens when the bird speaks.
    const open = 0.02 + mouthOpen * 0.06;
    front.push(`<path d="M 0.27 ${n(hy - 0.02)} L 0.43 ${n(hy + 0.01)} L 0.27 ${n(hy + 0.03)} Z" fill="${look.nose}" stroke="${ink}" stroke-width="${n(ow * 0.9)}" stroke-linejoin="round"/>`);
    front.push(`<path d="M 0.27 ${n(hy + 0.03)} L 0.39 ${n(hy + 0.03 + open)} L 0.26 ${n(hy + 0.06)}" fill="${shade(look.nose, 0.8)}" stroke="${ink}" stroke-width="${n(ow * 0.8)}" stroke-linejoin="round"/>`);
    front.push(eyeMark(0.15, hy - 0.04, 0.04, ink));
    if (kind === "bird") front.push(`<path d="M 0.04 ${n(hy - 0.15)} Q 0.1 ${n(hy - 0.24)} 0.16 ${n(hy - 0.13)}" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 0.9)}"/>`);
    // Legs and toes.
    for (const lx of [-0.06, 0.08]) {
      front.push(line([lx, -0.14], [lx, 0.02], 0.04, ink));
      front.push(line([lx, -0.14], [lx, 0.02], 0.024, look.paw));
      front.push(line([lx - 0.06, 0.03], [lx + 0.06, 0.03], 0.026, look.paw));
    }
    const out = `<g transform="translate(${n(o.slotX * o.width)} ${n(o.groundY)})"><g transform="translate(0 ${n(-lift * o.size)}) scale(${facing * o.size} ${o.size})"><g transform="rotate(${n((tilt * 180) / Math.PI)} 0 -0.2)">${back.join("")}${front.join("")}</g></g></g>`;
    const shadow = `<ellipse cx="${n(o.slotX * o.width)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.24)}" ry="${n(o.size * 0.05)}" fill="#000000" opacity="${n(0.34 - lift * 0.14)}"/>`;
    return shadow + out;
  }

  // ---------- tail (behind the body) ----------
  const tailBase: Pt = [-0.34, -0.56];
  if (kind === "rabbit" || kind === "bear" || kind === "panda") {
    back.push(`<circle cx="${n(-0.4)}" cy="${n(-0.52)}" r="${kind === "rabbit" ? 0.1 : 0.07}" fill="${kind === "rabbit" ? look.belly : look.ear}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
  } else if (kind === "mouse") {
    back.push(`<path d="M -0.34 -0.42 Q -0.6 -0.34 ${n(-0.62 + tailWag * 0.5)} -0.08" fill="none" stroke="${ink}" stroke-width="${n(ow * 2.2)}" stroke-linecap="round"/>`);
    back.push(`<path d="M -0.34 -0.42 Q -0.6 -0.34 ${n(-0.62 + tailWag * 0.5)} -0.08" fill="none" stroke="#ffb8c8" stroke-width="${n(ow * 1.2)}" stroke-linecap="round"/>`);
  } else if (kind === "fox" || kind === "wolf" || kind === "dog") {
    // Bushy tail with a lighter tip, wagging behind the body.
    const tx = -0.58 + tailWag * 0.3;
    const ty = -0.74 - tailWag * 0.12;
    back.push(`<path d="M ${P(-0.3, -0.56)} Q ${P(-0.5, -0.62)} ${P(tx, ty)} Q ${P(-0.54, -0.44)} ${P(-0.3, -0.42)} Z" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.3)}" stroke-linejoin="round"/>`);
    back.push(`<circle cx="${n(tx)} " cy="${n(ty)}" r="0.075" fill="${look.belly}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
  } else if (kind === "horse" || kind === "lion") {
    const tx = -0.44 + tailWag * 0.16;
    back.push(`<path d="M ${P(tailBase[0], tailBase[1])} Q ${P(-0.56, -0.5)} ${P(tx, -0.26)} L ${P(tx + 0.06, -0.12)} Q ${P(-0.46, -0.34)} ${P(-0.3, -0.48)} Z" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.2)}" stroke-linejoin="round"/>`);
  } else {
    const tx = -0.5 + tailWag * 0.3;
    back.push(`<path d="M ${P(-0.32, -0.5)} Q ${P(-0.48, -0.56)} ${P(tx, -0.84 - tailWag * 0.1)}" fill="none" stroke="${ink}" stroke-width="${n(ow * 2.6)}" stroke-linecap="round"/>`);
    back.push(`<path d="M ${P(-0.32, -0.5)} Q ${P(-0.48, -0.56)} ${P(tx, -0.84 - tailWag * 0.1)}" fill="none" stroke="${look.body}" stroke-width="${n(ow * 1.5)}" stroke-linecap="round"/>`);
  }

  // ---------- legs: four legs with a simple walk swing ----------
  const legXs: Array<{ x: number; off: number; back: boolean }> = [
    { x: -0.22, off: Math.PI, back: true },
    { x: 0.18, off: 0, back: true },
    { x: -0.18, off: 0, back: false },
    { x: 0.22, off: Math.PI, back: false },
  ];
  const drawLeg = (lx: number, off: number, backLeg: boolean): string => {
    const swing = Math.sin(gait + off) * 0.1 * strides;
    const top: Pt = [lx, -0.4];
    const foot: Pt = [lx + swing, 0.0];
    const col = backLeg ? bodyShade : look.body;
    const thick = kind === "mouse" ? 0.07 : 0.095;
    let s = line(top, [foot[0], foot[1] - 0.035], thick, ink);
    s += line(top, [foot[0], foot[1] - 0.035], thick * 0.72, col);
    s += `<ellipse cx="${n(foot[0] + 0.03)} " cy="${n(-0.03)}" rx="${n(thick * 0.85)}" ry="${n(0.045)}" fill="${look.paw}" stroke="${ink}" stroke-width="${n(ow)}"/>`;
    return s;
  };
  for (const l of legXs) if (l.back) back.push(drawLeg(l.x, l.off, true));
  for (const l of legXs) if (!l.back) front.push(drawLeg(l.x, l.off, false));

  // ---------- body ----------
  const small = kind === "mouse";
  const brx = small ? 0.24 : 0.36;
  const bry = small ? 0.17 : 0.22;
  const by = -0.52 + breath - bob;
  front.push(`<ellipse cx="0" cy="${n(by)}" rx="${n(brx + ow * 1.4)}" ry="${n(bry + ow * 1.4)}" fill="${ink}"/>`);
  front.push(`<ellipse cx="0" cy="${n(by)}" rx="${n(brx)}" ry="${n(bry)}" fill="${look.body}"/>`);
  if (!isKids) front.push(`<ellipse cx="-0.02" cy="${n(by - bry * 0.45)}" rx="${n(brx * 0.72)}" ry="${n(bry * 0.3)}" fill="${bodyLite}" opacity=".45"/>`);
  front.push(`<ellipse cx="0.03" cy="${n(by + bry * 0.42)}" rx="${n(brx * 0.66)}" ry="${n(bry * 0.46)}" fill="${look.belly}" opacity=".95"/>`);
  if (kind === "tiger") {
    for (const sx of [-0.2, -0.04, 0.14]) {
      front.push(`<path d="M ${n(sx)} ${n(by - bry * 0.55)} Q ${n(sx + 0.03)} ${n(by)} ${n(sx - 0.01)} ${n(by + bry * 0.4)}" fill="none" stroke="#3a2418" stroke-width=".035" stroke-linecap="round" opacity=".8"/>`);
    }
  }
  if (kind === "panda") {
    front.push(`<ellipse cx="0.02" cy="${n(by - 0.02)}" rx="${n(brx * 0.98)}" ry="${n(0.1)}" fill="#24242c"/>`);
  }

  // ---------- neck, head and face ----------
  const headX = kind === "horse" ? 0.44 : small ? 0.26 : 0.36;
  const headY = (kind === "horse" ? -0.92 : small ? -0.68 : -0.82) - bob;
  const hr = kind === "horse" ? 0.17 : small ? 0.15 : 0.2;
  // Neck.
  front.push(line([0.2, by - 0.08], [headX - 0.04, headY + 0.08], 0.19, ink));
  front.push(line([0.2, by - 0.08], [headX - 0.04, headY + 0.08], kind === "horse" || kind === "wolf" ? 0.1 : 0.14, look.body));
  // Collar in the character accent color.
  front.push(line([headX - 0.1, headY + 0.17], [headX - 0.02, headY + 0.13], 0.055, ink));
  front.push(line([headX - 0.1, headY + 0.17], [headX - 0.02, headY + 0.13], 0.035, spec.accent));
  front.push(`<circle cx="${n(headX - 0.06)}" cy="${n(headY + 0.24)}" r="0.028" fill="${spec.accent}" stroke="${ink}" stroke-width="${n(ow * 0.8)}"/>`);

  // Ears behind the head circle.
  if (kind === "dog") {
    front.push(`<ellipse cx="${n(headX - 0.12)}" cy="${n(headY - 0.02)}" rx="0.075" ry="0.13" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.2)}"/>`);
    front.push(`<ellipse cx="${n(headX - 0.02)}" cy="${n(headY - 0.1)}" rx="0.065" ry="0.11" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.2)}" transform="rotate(18 ${n(headX - 0.02)} ${n(headY - 0.1)})"/>`);
  } else if (kind === "rabbit") {
    for (const [ex, rot] of [[-0.08, -16], [0.06, 8]] as const) {
      front.push(`<ellipse cx="${n(headX + ex)}" cy="${n(headY - 0.24)}" rx="0.065" ry="0.17" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.2)}" transform="rotate(${rot} ${n(headX + ex)} ${n(headY - 0.1)})"/>`);
      front.push(`<ellipse cx="${n(headX + ex)}" cy="${n(headY - 0.24)}" rx="0.03" ry="0.11" fill="#ffb8c8" transform="rotate(${rot} ${n(headX + ex)} ${n(headY - 0.1)})"/>`);
    }
  } else if (kind === "cat" || kind === "fox" || kind === "wolf" || kind === "horse") {
    const ear = 0.12;
    front.push(`<path d="M ${P(headX - 0.17, headY - 0.08)} L ${P(headX - 0.14, headY - 0.08 - ear * 1.9)} L ${P(headX - 0.01, headY - 0.16)} Z" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.2)}" stroke-linejoin="round"/>`);
    front.push(`<path d="M ${P(headX + 0.02, headY - 0.16)} L ${P(headX + 0.14, headY - 0.08 - ear * 1.9)} L ${P(headX + 0.19, headY - 0.06)} Z" fill="${look.body}" stroke="${ink}" stroke-width="${n(ow * 1.2)}" stroke-linejoin="round"/>`);
    if (kind === "cat" || kind === "fox") {
      front.push(`<path d="M ${P(headX - 0.13, headY - 0.14)} L ${P(headX - 0.125, headY - 0.08 - ear * 1.35)} L ${P(headX - 0.05, headY - 0.16)} Z" fill="#ffb8c8" opacity=".8"/>`);
      front.push(`<path d="M ${P(headX + 0.06, headY - 0.16)} L ${P(headX + 0.125, headY - 0.08 - ear * 1.35)} L ${P(headX + 0.15, headY - 0.1)} Z" fill="#ffb8c8" opacity=".8"/>`);
    }
  } else if (kind === "mouse") {
    front.push(`<circle cx="${n(headX - 0.12)}" cy="${n(headY - 0.15)}" r="0.115" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.2)}"/>`);
    front.push(`<circle cx="${n(headX + 0.06)}" cy="${n(headY - 0.16)}" r="0.115" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.2)}"/>`);
    front.push(`<circle cx="${n(headX - 0.12)}" cy="${n(headY - 0.15)}" r="0.07" fill="#ffb8c8" opacity=".8"/>`);
    front.push(`<circle cx="${n(headX + 0.06)}" cy="${n(headY - 0.16)}" r="0.07" fill="#ffb8c8" opacity=".8"/>`);
  } else {
    // bear, panda, lion, tiger: round ears
    front.push(`<circle cx="${n(headX - 0.14)}" cy="${n(headY - 0.16)}" r="0.075" fill="${kind === "panda" ? look.ear : look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.2)}"/>`);
    front.push(`<circle cx="${n(headX + 0.1)}" cy="${n(headY - 0.17)}" r="0.075" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow * 1.2)}"/>`);
    if (kind === "lion") {
      // Fluffy mane around the head.
      front.push(`<circle cx="${n(headX)}" cy="${n(headY)}" r="${n(hr * 1.5)}" fill="#c87f2a" stroke="${ink}" stroke-width="${n(ow * 1.3)}"/>`);
      for (let i = 0; i < 9; i += 1) {
        const a = (i / 9) * TAU;
        front.push(`<circle cx="${n(headX + Math.cos(a) * hr * 1.45)}" cy="${n(headY + Math.sin(a) * hr * 1.45)}" r="${n(hr * 0.34)}" fill="#c87f2a" stroke="${ink}" stroke-width="${n(ow)}"/>`);
      }
      front.push(`<circle cx="${n(headX)}" cy="${n(headY)}" r="${n(hr * 1.2)}" fill="${look.body}"/>`);
    }
  }

  // Head circle.
  front.push(`<circle cx="${n(headX)}" cy="${n(headY)}" r="${n(hr + ow * 1.4)}" fill="${ink}"/>`);
  front.push(`<circle cx="${n(headX)}" cy="${n(headY)}" r="${n(hr)}" fill="${kind === "panda" ? look.body : look.body}"/>`);
  if (!isKids) front.push(`<ellipse cx="${n(headX - hr * 0.1)}" cy="${n(headY - hr * 0.42)}" rx="${n(hr * 0.6)}" ry="${n(hr * 0.3)}" fill="${bodyLite}" opacity=".45"/>`);

  // Muzzle, nose and mouth.
  const snoutX = headX + hr * (kind === "horse" ? 0.95 : 0.72);
  const snoutY = headY + hr * 0.28;
  front.push(`<ellipse cx="${n(snoutX)} " cy="${n(snoutY)}" rx="${n(hr * (kind === "horse" ? 0.75 : 0.62))}" ry="${n(hr * (kind === "horse" ? 0.55 : 0.48))}" fill="${look.muzzle}" stroke="${ink}" stroke-width="${n(ow * 1.1)}"/>`);
  if (kind === "panda") {
    front.push(`<ellipse cx="${n(headX + hr * 0.16)}" cy="${n(headY - hr * 0.05)}" rx="${n(hr * 0.3)}" ry="${n(hr * 0.34)}" fill="#24242c"/>`);
    front.push(`<ellipse cx="${n(headX + hr * 0.78)}" cy="${n(headY - hr * 0.05)}" rx="${n(hr * 0.26)}" ry="${n(hr * 0.32)}" fill="#24242c"/>`);
  }
  const noseX = snoutX + hr * 0.42;
  const noseY = snoutY - hr * 0.12;
  front.push(`<ellipse cx="${n(noseX)}" cy="${n(noseY)}" rx="${n(hr * 0.2)}" ry="${n(hr * 0.15)}" fill="${look.nose}"/>`);
  if (kind === "horse") {
    // Nostril and forelock.
    front.push(`<circle cx="${n(noseX + hr * 0.05)}" cy="${n(snoutY + hr * 0.1)}" r="${n(hr * 0.08)}" fill="${ink}" opacity=".5"/>`);
    front.push(`<path d="M ${P(headX - 0.02, headY - hr * 0.9)} Q ${P(headX - 0.14, headY - hr * 1.2)} ${P(headX + 0.04, headY - hr * 1.15)} Q ${P(headX + 0.12, headY - hr * 0.9)} ${P(headX + 0.06, headY - hr * 0.7)} Z" fill="${look.ear}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
  }
  // Mouth: open when speaking, small smile otherwise.
  const mouthY = snoutY + hr * 0.22;
  if (mouthOpen > 0.04 || speaking) {
    const open = 0.025 + mouthOpen * 0.06;
    front.push(`<ellipse cx="${n(snoutX + hr * 0.2)}" cy="${n(mouthY + open * 0.4)}" rx="${n(hr * 0.24)}" ry="${n(open)}" fill="#7a2430" stroke="${ink}" stroke-width="${n(ow * 0.8)}"/>`);
    front.push(`<ellipse cx="${n(snoutX + hr * 0.2)}" cy="${n(mouthY + open * 0.62)}" rx="${n(hr * 0.13)}" ry="${n(open * 0.42)}" fill="#ff8fa3"/>`);
  } else {
    front.push(`<path d="M ${P(snoutX + hr * 0.02, mouthY)} Q ${P(snoutX + hr * 0.22, mouthY + hr * 0.18)} ${P(snoutX + hr * 0.42, mouthY)}" fill="none" stroke="${ink}" stroke-width="${n(ow * 0.95)}" stroke-linecap="round"/>`);
  }
  if (kind === "dog" || kind === "fox" || kind === "wolf") {
    // Small tongue for a friendly pet.
    if (mouthOpen > 0.04 || speaking) front.push(`<ellipse cx="${n(snoutX + hr * 0.28)}" cy="${n(mouthY + hr * 0.32)}" rx="${n(hr * 0.12)}" ry="${n(hr * 0.16)}" fill="#ff7f9f"/>`);
  }
  if (kind === "cat" || kind === "fox" || kind === "rabbit" || kind === "mouse") {
    // Whiskers.
    for (const dy of [-0.06, 0.04]) {
      front.push(line([snoutX, snoutY + dy * hr], [snoutX + hr * 0.95, snoutY + (dy - 0.12) * hr], 0.012, ink, 0.65));
      front.push(line([snoutX, snoutY + dy * hr], [snoutX + hr * 0.95, snoutY + (dy + 0.14) * hr], 0.012, ink, 0.65));
    }
  }
  if (kind === "wolf") {
    front.push(`<path d="M ${P(snoutX + hr * 0.22, snoutY + hr * 0.26)} L ${P(snoutX + hr * 0.3, snoutY + hr * 0.44)} L ${P(snoutX + hr * 0.38, snoutY + hr * 0.24)} Z" fill="#ffffff" stroke="${ink}" stroke-width="${n(ow * 0.7)}"/>`);
  }
  // Eye with a highlight, placed near the side of the head.
  const eyeX = kind === "panda" ? headX + hr * 0.16 : headX + hr * 0.36;
  const eyeY = kind === "panda" ? headY - hr * 0.05 : headY - hr * 0.24;
  front.push(eyeMark(eyeX, eyeY, hr * 0.27, ink));
  if (kind === "panda") front.push(eyeMark(headX + hr * 0.78, headY - hr * 0.05, hr * 0.23, ink));
  if (o.style !== "kids" && (kind === "cat" || kind === "rabbit" || kind === "mouse" || kind === "dog")) {
    front.push(`<ellipse cx="${n(headX + hr * 0.05)}" cy="${n(headY + hr * 0.28)}" rx="${n(hr * 0.26)}" ry="${n(hr * 0.13)}" fill="#ff7f9f" opacity=".35"/>`);
  }

  const inner = `<g transform="translate(${n(o.slotX * o.width)} ${n(o.groundY)})"><g transform="translate(0 ${n(-lift * o.size)})"><g transform="scale(${facing * o.size} ${o.size})"><g transform="rotate(${n((tilt * 180) / Math.PI)} 0 -0.2)">${back.join("")}${front.join("")}</g></g></g></g>`;
  const shadow = `<ellipse cx="${n(o.slotX * o.width)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.44)}" ry="${n(o.size * 0.07)}" fill="#000000" opacity="${n(0.38 - lift * 0.16)}"/>`;
  return shadow + inner;
}

/** One cartoon eye: dark oval with a white glint. */
function eyeMark(x: number, y: number, r: number, ink: string): string {
  return `<ellipse cx="${n(x)}" cy="${n(y)}" rx="${n(r * 0.8)}" ry="${n(r)}" fill="${ink}"/><circle cx="${n(x + r * 0.22)}" cy="${n(y - r * 0.3)}" r="${n(r * 0.32)}" fill="#ffffff"/>`;
}

function drawMountActor(o: ActorFrame, spec: CharacterSpec, pose: Pose, _palette: Palette, facing: 1 | -1): string {
  const kind: "horse" | "polarBear" | "armoredWolf" | "armoredStag" =
    spec.mount === "polarBear" || spec.mount === "armoredWolf" || spec.mount === "armoredStag" ? spec.mount : "horse";
  // Wolves and stags use the lean, long-legged body; only the polar bear has the heavy bear build.
  const horseLike = kind !== "polarBear";
  const isPaw = kind === "polarBear" || kind === "armoredWolf";
  const elem = spec.element ? ELEMENT_COLORS[spec.element] : ELEMENT_COLORS.fire;
  const ink = INK;
  const ow = 0.012;
  const t = o.t;
  const pulse = 0.7 + 0.3 * Math.sin(t * 6 + o.phase);
  const trim = elem.bright;
  const gem = elem.glow;
  const sLight = "#f4f8ff";
  const sMid = "#cfe0f2";
  const sDark = "#93a8c6";
  const sDeep = "#5b6f90";
  const gid = `mt${o.index}`;
  const P = (x: number, y: number): string => `${n(x)} ${n(y)}`;
  const attack = clamp(pose.fast, 0, 1);
  const stride = clamp(Math.abs(pose.drift) * 2 + attack * 1.1, 0, 1.4);
  const gallopRate = 3 + 5 * stride;
  const bob = Math.sin(t * gallopRate * 0.9 + o.phase) * (0.008 + 0.012 * stride);
  const sway = Math.sin(t * gallopRate * 0.5 + o.phase);
  const coats: Record<typeof kind, [string, string, string, string]> = {
    horse: ["#a86a3c", "#d19a64", "#6e4427", "#472b18"],
    polarBear: ["#eef4fb", "#ffffff", "#c3d4e8", "#8ea6c2"],
    armoredWolf: ["#5c6678", "#8794aa", "#39414f", "#232933"],
    armoredStag: ["#b07a4a", "#d9a870", "#7a4f2c", "#4c2f1a"],
  };
  const [coat, coatLite, coatDark, coatDeep] = coats[kind];
  const defs =
    `<defs>` +
    `<radialGradient id="${gid}gl" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${gem}" stop-opacity=".95"/><stop offset=".45" stop-color="${trim}" stop-opacity=".5"/><stop offset="1" stop-color="${elem.main}" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="${gid}fur" x1="0.15" y1="0" x2="0.55" y2="1"><stop offset="0" stop-color="${coatLite}"/><stop offset="0.42" stop-color="${coat}"/><stop offset="1" stop-color="${coatDark}"/></linearGradient>` +
    `<linearGradient id="${gid}leg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${shade(coat, 1.28)}"/><stop offset="0.5" stop-color="${coat}"/><stop offset="1" stop-color="${shade(coat, 0.72)}"/></linearGradient>` +
    `<linearGradient id="${gid}mane" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${shade(coatDeep, 1.7)}"/><stop offset="0.5" stop-color="${coatDeep}"/><stop offset="1" stop-color="${shade(coatDeep, 0.7)}"/></linearGradient>` +
    `<linearGradient id="${gid}st" x1="0.1" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="${sLight}"/><stop offset="0.5" stop-color="${sMid}"/><stop offset="1" stop-color="${sDark}"/></linearGradient>` +
    `<linearGradient id="${gid}st2" x1="0.1" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="${sMid}"/><stop offset="0.5" stop-color="${sDark}"/><stop offset="1" stop-color="${sDeep}"/></linearGradient>` +
    `<linearGradient id="${gid}bl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${elem.bright}"/><stop offset="0.6" stop-color="${elem.main}"/><stop offset="1" stop-color="${elem.glow}"/></linearGradient>` +
    `</defs>`;
  const aura = (x: number, y: number, r: number): string =>
    `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="url(#${gid}gl)" opacity="${n(0.9 * pulse)}"/>`;
  const jewel = (x: number, y: number, r: number): string =>
    aura(x, y, r * 3.4) +
    `<path d="M ${P(x, y - r)} L ${P(x + r * 0.82, y)} L ${P(x, y + r)} L ${P(x - r * 0.82, y)} Z" fill="${gem}" stroke="${ink}" stroke-width=".018" stroke-linejoin="round"/>` +
    `<path d="M ${P(x, y - r * 0.45)} L ${P(x + r * 0.36, y)} L ${P(x, y + r * 0.45)} L ${P(x - r * 0.36, y)} Z" fill="#ffffff" opacity=".85"/>`;
  const plate = (d: string, fill: string): string => `<path d="${d}" fill="${fill}" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`;
  // Small steel rivet with an ink rim and a white shine.
  const rivet = (x: number, y: number, rr = 0.012): string =>
    `<circle cx="${n(x)}" cy="${n(y)}" r="${n(rr)}" fill="${sLight}" stroke="${ink}" stroke-width="${n(ow * 0.85)}"/>` +
    `<circle cx="${n(x - rr * 0.3)}" cy="${n(y - rr * 0.3)}" r="${n(rr * 0.35)}" fill="#ffffff" opacity=".9"/>`;
  // Engraved glowing rune swirl on a steel plate.
  const engrave = (d: string): string => `<path d="${d}" fill="none" stroke="${trim}" stroke-width=".012" stroke-linecap="round" opacity="${n(0.75 * pulse)}"/>`;
  // Short curved hair / fur stroke.
  const tuft = (x: number, y: number, dx: number, dy: number, col: string, op = 0.5, w = 0.012): string =>
    `<path d="M ${P(x, y)} q ${n(dx * 0.5)} ${n(dy * 0.6)} ${n(dx)} ${n(dy)}" fill="none" stroke="${col}" stroke-width="${n(w)}" stroke-linecap="round" opacity="${n(op)}"/>`;

  const back: string[] = [];
  const front: string[] = [];

  // Four legs with an alternating, weight-shifting stride that speeds up in a charge.
  const leg = (hx: number, hy: number, ph: number, far: boolean, frontLeg: boolean, w: number): string => {
    const wave = Math.sin(t * gallopRate + o.phase + ph);
    const up = Math.max(0, wave) * (0.02 + 0.075 * stride);
    const fwd = wave * (0.025 + 0.09 * stride);
    const col = far ? coatDark : coat;
    const lite = far ? coat : coatLite;
    const knee: Pt = [hx + (frontLeg ? 0.035 : -0.03) + fwd * 0.55, hy + (horseLike ? 0.17 : 0.11) - up * 0.55];
    const hoof: Pt = [hx + fwd, -0.014 - up];
    let g = "";
    g += line([hx, hy], knee, w + ow * 2.2, ink);
    g += line(knee, hoof, w * 0.82 + ow * 2.2, ink);
    g += line([hx, hy], knee, w, `url(#${gid}leg)`);
    g += line(knee, hoof, w * 0.82, far ? coatDark : `url(#${gid}leg)`);
    g += line([hx, hy + 0.02] as Pt, [knee[0] - w * 0.18, knee[1] - 0.02] as Pt, w * 0.3, lite, 0.55);
    // muscle line and a few hair strokes down the leg
    g += line([hx + w * 0.25, hy + 0.04], [knee[0] + w * 0.2, knee[1] - 0.03], w * 0.12, coatDeep, 0.35);
    if (!far) {
      g += tuft(hx - w * 0.35, hy + 0.05, -0.02, 0.04, coatDeep, 0.35, 0.01);
      g += tuft(knee[0] - w * 0.42, knee[1] + 0.005, -0.018, 0.03, coatDeep, 0.32, 0.009);
    }
    // steel knee plate and a glowing hoof band
    if (!far) {
      g += `<circle cx="${n(knee[0] + 0.01)}" cy="${n(knee[1])}" r="${n(w * 0.62)}" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.6)}"/>`;
      g += jewel(knee[0] + 0.01, knee[1], 0.022);
      const cuff: Pt = [hoof[0] + (knee[0] - hoof[0]) * 0.18, hoof[1] + (knee[1] - hoof[1]) * 0.18];
      g += line(hoof, cuff, w * 0.95 + ow * 1.6, ink);
      g += line(hoof, cuff, w * 0.95, sMid);
      g += line([cuff[0] - w * 0.4, cuff[1] + 0.006], [cuff[0] + w * 0.4, cuff[1] + 0.006], w * 0.9, trim, 0.85 * pulse);
    }
    // hoof or paw
    if (!isPaw) {
      g += `<path d="M ${P(hoof[0] - 0.045, hoof[1] - 0.02)} L ${P(hoof[0] + 0.035, hoof[1] - 0.02)} L ${P(hoof[0] + 0.055, hoof[1] + 0.026)} L ${P(hoof[0] - 0.05, hoof[1] + 0.026)} Z" fill="${sDeep}" stroke="${ink}" stroke-width="${n(ow * 1.8)}" stroke-linejoin="round"/>`;
      g += `<line x1="${n(hoof[0] - 0.02)}" y1="${n(hoof[1] + 0.026)}" x2="${n(hoof[0] - 0.01)}" y2="${n(hoof[1] - 0.018)}" stroke="${trim}" stroke-width="${n(ow * 1.2)}" opacity="${n(0.8 * pulse)}"/>`;
    } else {
      g += `<path d="M ${P(hoof[0] - w * 0.75, hoof[1] - 0.02)} Q ${P(hoof[0] - w * 0.5, hoof[1] + 0.035)} ${P(hoof[0] + 0.02, hoof[1] + 0.028)} L ${P(hoof[0] + w * 0.9, hoof[1] + 0.022)} Q ${P(hoof[0] + w * 0.8, hoof[1] - 0.02)} ${P(hoof[0] + w * 0.3, hoof[1] - 0.02)} Z" fill="${far ? coatDark : coat}" stroke="${ink}" stroke-width="${n(ow * 1.8)}" stroke-linejoin="round"/>`;
      for (let c = 0; c < 3; c += 1) {
        g += `<path d="M ${P(hoof[0] + w * 0.45 + c * 0.028, hoof[1] + 0.01)} L ${P(hoof[0] + w * 0.62 + c * 0.03, hoof[1] + 0.045)} L ${P(hoof[0] + w * 0.7 + c * 0.03, hoof[1] + 0.016)} Z" fill="#fff8e6" stroke="${ink}" stroke-width="${n(ow * 1.2)}" stroke-linejoin="round"/>`;
      }
    }
    return g;
  };

  if (horseLike) {
    // far legs
    back.push(leg(-0.26, -0.46, 2.2, true, false, 0.062));
    back.push(leg(0.18, -0.46, 1.1, true, true, 0.056));
    // tail: flowing strands of hair
    const tx = -0.36;
    back.push(
      `<path d="M ${P(tx, -0.62)} Q ${P(tx - 0.14, -0.56 + sway * 0.03)} ${P(tx - 0.21 + sway * 0.04, -0.28)} Q ${P(tx - 0.09, -0.40)} ${P(tx - 0.02, -0.52)} Z" fill="url(#${gid}mane)" stroke="${ink}" stroke-width="${n(ow * 2)}" stroke-linejoin="round"/>`,
    );
    back.push(`<path d="M ${P(tx - 0.05, -0.58)} Q ${P(tx - 0.16, -0.50 + sway * 0.03)} ${P(tx - 0.18 + sway * 0.04, -0.31)}" fill="none" stroke="${shade(coatDeep, 1.55)}" stroke-width=".016" stroke-linecap="round" opacity=".75"/>`);
    back.push(`<path d="M ${P(tx - 0.09, -0.56)} Q ${P(tx - 0.20, -0.48)} ${P(tx - 0.22 + sway * 0.05, -0.33)}" fill="none" stroke="${coatDeep}" stroke-width=".012" stroke-linecap="round" opacity=".8"/>`);
    // barrel with gradient coat, belly shadow, rib shading and dapple highlights
    const barrel =
      `M -0.36 -0.56 C -0.38 -0.68 -0.27 -0.73 -0.10 -0.71 C 0.06 -0.73 0.22 -0.71 0.30 -0.60 C 0.37 -0.52 0.34 -0.40 0.22 -0.36 C 0.06 -0.32 -0.16 -0.32 -0.29 -0.38 C -0.35 -0.42 -0.37 -0.48 -0.36 -0.56 Z`;
    front.push(`<path d="${barrel}" fill="url(#${gid}fur)" stroke="${ink}" stroke-width="${n(ow * 2.4)}" stroke-linejoin="round"/>`);
    front.push(`<path d="M -0.30 -0.42 C -0.10 -0.36 0.10 -0.36 0.24 -0.40 L 0.22 -0.37 C 0.06 -0.33 -0.16 -0.33 -0.29 -0.38 Z" fill="${coatDeep}" opacity=".7"/>`);
    front.push(`<path d="M -0.28 -0.66 Q -0.1 -0.71 0.12 -0.69" fill="none" stroke="${coatLite}" stroke-width=".03" stroke-linecap="round" opacity=".65"/>`);
    front.push(`<path d="M -0.22 -0.66 Q -0.24 -0.50 -0.18 -0.40" fill="none" stroke="${coatDark}" stroke-width=".022" stroke-linecap="round" opacity=".45"/>`);
    front.push(`<path d="M -0.02 -0.69 Q -0.03 -0.52 0.02 -0.42" fill="none" stroke="${coatDark}" stroke-width=".022" stroke-linecap="round" opacity=".35"/>`);
    for (const d of [[-0.30, -0.55, 0.016], [-0.24, -0.50, 0.012], [-0.12, -0.60, 0.018], [-0.05, -0.53, 0.012], [0.06, -0.62, 0.014], [-0.17, -0.46, 0.011]]) {
      front.push(`<ellipse cx="${n(d[0])}" cy="${n(d[1])}" rx="${n(d[2] * 1.4)}" ry="${n(d[2])}" fill="${coatLite}" opacity=".3"/>`);
    }
    for (let i = 0; i < 5; i += 1) {
      front.push(tuft(-0.32 + i * 0.12, -0.40 - (i % 2) * 0.012, -0.015, 0.035, coatDeep, 0.35, 0.01));
    }
  } else {
    // far bear legs
    back.push(leg(-0.28, -0.44, 2.2, true, false, 0.115));
    back.push(leg(0.16, -0.44, 1.1, true, true, 0.11));
    // stubby tail
    back.push(`<circle cx="${n(-0.40)}" cy="${n(-0.58)}" r=".055" fill="${coatDark}" stroke="${ink}" stroke-width="${n(ow * 1.9)}"/>`);
    // big bear body
    const barrel =
      `M -0.40 -0.54 C -0.42 -0.70 -0.30 -0.78 -0.10 -0.77 C 0.08 -0.79 0.26 -0.76 0.34 -0.62 C 0.40 -0.52 0.36 -0.38 0.22 -0.33 C 0.04 -0.28 -0.18 -0.28 -0.32 -0.36 C -0.39 -0.40 -0.41 -0.46 -0.40 -0.54 Z`;
    // shaggy fur outline behind the silhouette
    for (let i = 0; i < 14; i += 1) {
      const u = i / 13;
      const fx = -0.40 + u * 0.74;
      const fy = u < 0.5 ? -0.74 - Math.sin(u * Math.PI) * 0.045 : -0.31 - Math.sin(u * Math.PI) * 0.02;
      back.push(tuft(fx, fy, -0.02 + (i % 3) * 0.012, u < 0.5 ? -0.035 : 0.035, coatDark, 0.85, 0.018));
    }
    front.push(`<path d="${barrel}" fill="url(#${gid}fur)" stroke="${ink}" stroke-width="${n(ow * 2.4)}" stroke-linejoin="round"/>`);
    front.push(`<path d="M -0.34 -0.40 C -0.12 -0.32 0.10 -0.32 0.26 -0.38 L 0.22 -0.33 C 0.04 -0.28 -0.18 -0.28 -0.32 -0.36 Z" fill="${coatDeep}" opacity=".55"/>`);
    front.push(`<path d="M -0.30 -0.70 Q -0.08 -0.76 0.16 -0.73" fill="none" stroke="${coatLite}" stroke-width=".04" stroke-linecap="round" opacity=".85"/>`);
    // shoulder hump shading, fur clumps and belly fluff
    front.push(`<path d="M 0.02 -0.76 Q 0.20 -0.73 0.31 -0.60 Q 0.21 -0.66 0.06 -0.67 Z" fill="${coatDark}" opacity=".35"/>`);
    for (const d of [
      [-0.32, -0.64, 0.03, 0.05, 0.5], [-0.24, -0.70, 0.025, 0.055, 0.45], [-0.14, -0.68, 0.03, 0.05, 0.4],
      [-0.04, -0.72, 0.025, 0.045, 0.4], [0.08, -0.70, 0.03, 0.05, 0.4], [0.18, -0.65, 0.03, 0.045, 0.42],
      [-0.28, -0.48, 0.022, 0.05, 0.4], [-0.12, -0.43, 0.026, 0.045, 0.4], [0.04, -0.43, 0.024, 0.045, 0.38],
      [0.16, -0.46, 0.026, 0.04, 0.4], [-0.22, -0.36, 0.02, 0.04, 0.5], [-0.02, -0.34, 0.022, 0.042, 0.5],
      [0.12, -0.35, 0.022, 0.04, 0.5],
    ]) {
      front.push(tuft(d[0], d[1], d[2], d[3], coatDeep, d[4], 0.013));
    }
    for (const d of [[-0.26, -0.58, 0.022], [-0.10, -0.63, 0.026], [0.06, -0.61, 0.024], [0.18, -0.55, 0.02], [-0.16, -0.40, 0.02], [0.04, -0.38, 0.022]]) {
      front.push(`<ellipse cx="${n(d[0])}" cy="${n(d[1])}" rx="${n(d[2] * 1.5)}" ry="${n(d[2])}" fill="${coatLite}" opacity=".55"/>`);
    }
  }

  // ---------- neck and head ----------
  const headX = 0.40;
  const headY = horseLike ? (kind === "armoredWolf" ? -0.82 : -0.86) : -0.76;
  if (horseLike) {
    front.push(line([0.20, -0.60], [0.34, -0.82], 0.19, ink));
    front.push(line([0.20, -0.60], [0.34, -0.82], 0.15, `url(#${gid}leg)`));
    // neck muscle shading and hair strokes
    front.push(line([0.23, -0.64], [0.33, -0.80], 0.05, coatDark, 0.35));
    front.push(line([0.19, -0.62], [0.31, -0.80], 0.022, coatLite, 0.5));
    for (let i = 0; i < 4; i += 1) {
      front.push(tuft(0.21 + i * 0.03, -0.68 - i * 0.03, 0.02, -0.03, coatDark, 0.4, 0.011));
    }
    // flowing mane: layered locks with highlights
    front.push(
      `<path d="M ${P(0.17, -0.68)} Q ${P(0.22, -0.88)} ${P(0.36, -1.03)} Q ${P(0.31, -0.86)} ${P(0.31, -0.71)} Z" fill="url(#${gid}mane)" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`,
    );
    front.push(`<path d="M ${P(0.19, -0.72)} Q ${P(0.24, -0.90)} ${P(0.34, -1.0)}" fill="none" stroke="${shade(coatDeep, 1.6)}" stroke-width=".015" stroke-linecap="round" opacity=".7"/>`);
    for (let i = 0; i < 4; i += 1) {
      front.push(`<path d="M ${P(0.20 + i * 0.026, -0.72 - i * 0.045)} Q ${P(0.22 + i * 0.028, -0.80 - i * 0.04)} ${P(0.28 + i * 0.022, -0.86 - i * 0.035)}" fill="none" stroke="${ink}" stroke-width=".011" stroke-linecap="round" opacity=".55"/>`);
    }
    // armored neck bands
    for (let i = 0; i < 3; i += 1) {
      const u = 0.2 + i * 0.27;
      const cx0 = 0.20 + (0.34 - 0.20) * u;
      const cy0 = -0.60 + (-0.82 + 0.60) * u;
      front.push(line([cx0 - 0.085, cy0 + 0.02], [cx0 + 0.085, cy0 - 0.01], 0.058, ink));
      front.push(line([cx0 - 0.085, cy0 + 0.02], [cx0 + 0.085, cy0 - 0.01], 0.038, i % 2 ? sMid : sDark));
      front.push(line([cx0 - 0.075, cy0 + 0.035], [cx0 + 0.075, cy0 + 0.005], 0.011, trim, 0.9 * pulse));
    }
    jewel(0.28, -0.68, 0.032);
    // head
    const head = `<g transform="translate(${n(headX)} ${n(headY)})">
      <path d="M -0.05 -0.02 Q -0.06 -0.14 0.02 -0.14 L 0.06 -0.05 Z" fill="${coat}" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>
      <path d="M -0.09 -0.045 Q -0.13 -0.03 -0.10 0.005 L -0.06 0.02 Z" fill="${coatDark}" stroke="${ink}" stroke-width="${n(ow * 1.6)}"/>
      <path d="M -0.08 -0.05 C -0.02 -0.11 0.10 -0.09 0.15 -0.03 L 0.23 0.05 Q 0.24 0.11 0.16 0.10 L 0.02 0.09 Q -0.07 0.07 -0.09 0.00 Z" fill="${coat}" stroke="${ink}" stroke-width="${n(ow * 2.1)}" stroke-linejoin="round"/>
      <path d="M -0.04 0.05 Q 0.06 0.10 0.16 0.09" fill="none" stroke="${coatLite}" stroke-width=".022" stroke-linecap="round" opacity=".6"/>
      <path d="M -0.05 0.02 Q 0.03 0.055 0.12 0.05" fill="none" stroke="${ink}" stroke-width="0.012" stroke-linecap="round" opacity=".8"/>
      <path d="M 0.02 -0.03 Q 0.05 -0.07 0.10 -0.055" fill="none" stroke="${coatDark}" stroke-width="0.014" stroke-linecap="round"/>
      <circle cx="0.07" cy="-0.015" r="0.023" fill="${ink}"/>
      <circle cx="0.063" cy="-0.022" r="0.007" fill="#ffffff"/>
      <path d="M 0.055 0.03 Q 0.055 0.05 0.045 0.06" fill="none" stroke="${ink}" stroke-width="0.011" stroke-linecap="round" opacity=".6"/>
      <ellipse cx="0.215" cy="0.068" rx="0.016" ry="0.012" fill="${ink}"/>
      <ellipse cx="0.185" cy="0.052" rx="0.012" ry="0.007" fill="${coatLite}" opacity=".6"/>
    </g>`;
    front.push(head);
    // chanfron (face armor) with a glowing horn and gem
    front.push(
      `<g transform="translate(${n(headX)} ${n(headY)})">` +
        plate(`M -0.07 -0.065 C -0.02 -0.135 0.12 -0.105 0.16 -0.045 L 0.20 0.0 L 0.12 0.035 L 0.03 -0.03 Q -0.03 -0.05 -0.07 -0.02 Z`, `url(#${gid}st)`) +
        `<path d="M -0.065 -0.062 C -0.015 -0.128 0.115 -0.10 0.155 -0.042 L 0.195 0.0" fill="none" stroke="${trim}" stroke-width=".014" opacity="${n(0.9 * pulse)}"/>` +
        `<path d="M 0.03 -0.12 Q 0.06 -0.30 0.16 -0.33 Q 0.11 -0.20 0.11 -0.09 Z" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 2)}" stroke-linejoin="round"/>` +
        `<path d="M 0.06 -0.14 Q 0.09 -0.26 0.15 -0.30" fill="none" stroke="${sLight}" stroke-width=".012" opacity=".8"/>` +
        `<path d="M 0.05 -0.07 L 0.14 -0.055 L 0.17 -0.01" fill="none" stroke="${ink}" stroke-width="${n(ow * 1.4)}" opacity=".7"/>` +
        `</g>`,
    );
    // brow gem sits on the forehead
    jewel(headX + 0.09, headY - 0.07, 0.03);
  } else {
    front.push(line([0.20, -0.60], [0.32, -0.78], 0.24, ink));
    front.push(line([0.20, -0.60], [0.32, -0.78], 0.20, `url(#${gid}leg)`));
    // thick neck fur ruff strokes
    for (let i = 0; i < 7; i += 1) {
      const a = -0.5 + i * 0.17;
      front.push(tuft(0.20 + Math.cos(a) * 0.09, -0.60 + Math.sin(a) * 0.11, 0.03 * Math.cos(a), 0.04 * Math.sin(a), coatDeep, 0.5, 0.014));
    }
    // head with rounded ears, fluffy cheeks, detailed muzzle, nose, tooth and brow
    const head = `<g transform="translate(${n(headX)} ${n(headY)})">
      <circle cx="-0.10" cy="-0.11" r="0.052" fill="${coat}" stroke="${ink}" stroke-width="${n(ow * 2)}"/>
      <circle cx="-0.10" cy="-0.11" r="0.03" fill="${coatDark}"/>
      <circle cx="-0.10" cy="-0.11" r="0.018" fill="#f3c9d4" opacity=".8"/>
      <circle cx="0.055" cy="-0.14" r="0.052" fill="${coat}" stroke="${ink}" stroke-width="${n(ow * 2)}"/>
      <circle cx="0.055" cy="-0.14" r="0.03" fill="${coatDark}"/>
      <circle cx="0.055" cy="-0.14" r="0.018" fill="#f3c9d4" opacity=".8"/>
      <circle cx="0.0" cy="0.0" r="0.145" fill="url(#${gid}fur)" stroke="${ink}" stroke-width="${n(ow * 2.3)}"/>
      <path d="M -0.12 -0.03 Q -0.155 0.02 -0.13 0.055 Q -0.095 0.03 -0.10 -0.01 Z" fill="${coat}" stroke="${ink}" stroke-width="${n(ow * 1.6)}" stroke-linejoin="round"/>
      <path d="M -0.02 -0.13 Q 0.03 -0.155 0.08 -0.125" fill="none" stroke="${coatLite}" stroke-width=".022" stroke-linecap="round" opacity=".8"/>
      <path d="M 0.07 -0.045 Q 0.18 -0.06 0.24 0.0 Q 0.25 0.07 0.16 0.075 Q 0.07 0.07 0.05 0.02 Z" fill="${coatLite}" stroke="${ink}" stroke-width="${n(ow * 2)}" stroke-linejoin="round"/>
      <path d="M 0.08 0.04 Q 0.14 0.07 0.21 0.055" fill="none" stroke="${coatDark}" stroke-width=".015" stroke-linecap="round" opacity=".6"/>
      <ellipse cx="0.235" cy="0.005" rx="0.038" ry="0.028" fill="#20242c" stroke="${ink}" stroke-width="${n(ow * 1.2)}"/>
      <ellipse cx="0.225" cy="-0.007" rx="0.013" ry="0.007" fill="#ffffff" opacity=".75"/>
      <path d="M 0.10 0.062 Q 0.13 0.095 0.18 0.075 Q 0.15 0.06 0.12 0.055 Z" fill="#fff8e6" stroke="${ink}" stroke-width="${n(ow * 1.1)}" stroke-linejoin="round"/>
      <path d="M 0.02 -0.065 Q 0.06 -0.095 0.11 -0.07" fill="none" stroke="${coatDark}" stroke-width=".016" stroke-linecap="round"/>
      <circle cx="0.058" cy="-0.042" r="0.024" fill="${ink}"/>
      <circle cx="0.05" cy="-0.05" r="0.008" fill="#ffffff"/>
      <path d="M 0.10 0.055 Q 0.15 0.09 0.20 0.06" fill="none" stroke="${ink}" stroke-width=".012" stroke-linecap="round"/>
      <path d="M -0.09 0.03 Q -0.04 0.05 0.0 0.045" fill="none" stroke="${coatDark}" stroke-width=".014" stroke-linecap="round" opacity=".6"/>
    </g>`;
    front.push(head);
    // spiked collar
    front.push(line([0.10, -0.66], [0.24, -0.62], 0.09, ink));
    front.push(line([0.10, -0.66], [0.24, -0.62], 0.065, `url(#${gid}st)`));
    front.push(line([0.09, -0.70], [0.24, -0.66], 0.016, trim, 0.9 * pulse));
    for (let s = 0; s < 3; s += 1) {
      const sx = 0.11 + s * 0.05;
      const sy = -0.70 - s * 0.015;
      front.push(
        `<path d="M ${P(sx - 0.028, sy)} L ${P(sx + 0.005, sy - 0.095)} L ${P(sx + 0.03, sy + 0.005)} Z" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.7)}" stroke-linejoin="round"/>`,
      );
    }
    // helm brow plate with gem and horns
    front.push(
      `<g transform="translate(${n(headX)} ${n(headY)})">` +
        plate(`M -0.14 -0.055 C -0.14 -0.14 -0.02 -0.17 0.10 -0.145 C 0.16 -0.13 0.175 -0.09 0.15 -0.06 L 0.06 -0.075 Q -0.04 -0.06 -0.14 -0.055 Z`, `url(#${gid}st)`) +
        `<path d="M -0.135 -0.058 C -0.13 -0.136 -0.02 -0.165 0.10 -0.14 C 0.155 -0.126 0.17 -0.09 0.148 -0.063" fill="none" stroke="${trim}" stroke-width=".014" opacity="${n(0.9 * pulse)}"/>` +
        `<path d="M -0.10 -0.14 Q -0.22 -0.22 -0.18 -0.34 Q -0.10 -0.25 0.01 -0.165 Z" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 2)}" stroke-linejoin="round"/>` +
        `<path d="M 0.02 -0.165 Q 0.10 -0.28 0.12 -0.38 Q 0.02 -0.27 -0.03 -0.155 Z" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 2)}" stroke-linejoin="round"/>` +
        `<path d="M 0.02 -0.07 L 0.14 -0.085" fill="none" stroke="${ink}" stroke-width="${n(ow * 1.3)}" opacity=".7"/>` +
        `</g>`,
    );
    jewel(headX + 0.03, headY - 0.09, 0.03);
  }

  // ---------- body armor and saddle ----------
  // Rump shield plate on both mounts.
  front.push(plate(`M -0.40 -0.60 C -0.36 -0.72 -0.20 -0.77 -0.05 -0.74 L -0.06 -0.46 C -0.18 -0.42 -0.32 -0.44 -0.39 -0.50 Z`, `url(#${gid}st)`));
  front.push(`<path d="M -0.39 -0.60 C -0.35 -0.71 -0.20 -0.76 -0.06 -0.73 L -0.07 -0.47" fill="none" stroke="${trim}" stroke-width=".015" opacity="${n(0.9 * pulse)}"/>`);
  jewel(-0.22, -0.58, 0.04);
  // Engraved swirl, trim and rivets on the rump shield plate.
  front.push(engrave(`M -0.34 -0.56 Q -0.27 -0.66 -0.17 -0.62 Q -0.11 -0.57 -0.17 -0.54 Q -0.21 -0.53 -0.21 -0.57`));
  front.push(engrave(`M -0.12 -0.68 Q -0.09 -0.58 -0.10 -0.50`));
  for (const d of [[-0.37, -0.59], [-0.33, -0.69], [-0.20, -0.72], [-0.07, -0.70], [-0.08, -0.50], [-0.26, -0.46], [-0.36, -0.52]]) {
    front.push(rivet(d[0], d[1], 0.011));
  }
  // Under-layer plate peeking from the rump shield.
  front.push(plate(`M -0.35 -0.50 C -0.30 -0.44 -0.20 -0.42 -0.08 -0.44 L -0.09 -0.39 C -0.22 -0.37 -0.32 -0.40 -0.37 -0.45 Z`, `url(#${gid}st2)`));
  // shoulder / chest plate with spikes and gem.
  const shy = horseLike ? -0.56 : -0.60;
  front.push(plate(`M 0.10 ${shy - 0.12} C 0.22 ${shy - 0.16} 0.34 ${shy - 0.09} 0.36 ${shy + 0.03} C 0.34 ${shy + 0.13} 0.24 ${shy + 0.16} 0.14 ${shy + 0.12} C 0.08 ${shy + 0.06} 0.07 ${shy - 0.05} 0.10 ${shy - 0.12} Z`, `url(#${gid}st)`));
  front.push(`<path d="M 0.11 ${shy - 0.115} C 0.22 ${shy - 0.155} 0.33 ${shy - 0.085} 0.355 ${shy + 0.025}" fill="none" stroke="${trim}" stroke-width=".016" opacity="${n(0.9 * pulse)}"/>`);
  front.push(`<path d="M 0.16 ${shy - 0.05} L 0.24 ${shy - 0.03} L 0.20 ${shy + 0.06} Z" fill="${sLight}" opacity=".55"/>`);
  jewel(0.24, shy - 0.01, 0.04);
  // Chest plate engraving, rim line and rivets.
  front.push(engrave(`M 0.12 ${shy - 0.07} Q 0.19 ${shy - 0.12} 0.27 ${shy - 0.08}`));
  front.push(engrave(`M 0.13 ${shy + 0.07} Q 0.21 ${shy + 0.11} 0.30 ${shy + 0.06} Q 0.32 ${shy + 0.02} 0.29 ${shy - 0.01}`));
  for (const d of [[0.13, shy - 0.09], [0.19, shy - 0.125], [0.28, shy - 0.10], [0.32, shy - 0.04], [0.31, shy + 0.07], [0.24, shy + 0.12], [0.16, shy + 0.10]]) {
    front.push(rivet(d[0], d[1], 0.011));
  }
  // Layered neck/chest guard under the main plate.
  front.push(plate(`M 0.07 ${shy - 0.06} C 0.10 ${shy - 0.15} 0.20 ${shy - 0.20} 0.28 ${shy - 0.15} L 0.24 ${shy - 0.10} C 0.18 ${shy - 0.13} 0.12 ${shy - 0.10} 0.10 ${shy - 0.03} Z`, `url(#${gid}st2)`));
  // Spikes get ridge lines and bright tips.
  front.push(`<path d="M 0.10 ${shy - 0.11} L 0.03 ${shy - 0.28}" stroke="${sLight}" stroke-width=".012" opacity=".75"/>`);
  front.push(`<path d="M 0.22 ${shy - 0.12} L 0.19 ${shy - 0.31}" stroke="${sLight}" stroke-width=".012" opacity=".75"/>`);
  front.push(`<circle cx="0.03" cy="${shy - 0.28}" r="0.014" fill="${trim}" opacity="${n(0.9 * pulse)}"/><circle cx="0.19" cy="${shy - 0.31}" r="0.014" fill="${trim}" opacity="${n(0.9 * pulse)}"/>`);
  // big shoulder spikes
  front.push(`<path d="M 0.13 ${shy - 0.10} L 0.03 ${shy - 0.28} L 0.20 ${shy - 0.12} Z" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
  front.push(`<path d="M 0.21 ${shy - 0.11} L 0.19 ${shy - 0.31} L 0.29 ${shy - 0.07} Z" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
  // saddle blanket and saddle
  const sx = horseLike ? -0.04 : -0.06;
  const sy = horseLike ? -0.74 : -0.80;
  front.push(plate(`M ${sx - 0.17} ${sy + 0.03} L ${sx + 0.17} ${sy + 0.02} L ${sx + 0.15} ${sy + 0.20} L ${sx + 0.02} ${sy + 0.25} L ${sx - 0.14} ${sy + 0.18} Z`, spec.accent));
  front.push(`<path d="M ${sx - 0.16} ${sy + 0.05} L ${sx + 0.16} ${sy + 0.04}" stroke="${trim}" stroke-width=".014" opacity="${n(0.8 * pulse)}"/>`);
  front.push(`<path d="M ${sx - 0.15} ${sy + 0.075} L ${sx + 0.15} ${sy + 0.065}" stroke="${sLight}" stroke-width=".008" opacity=".5"/>`);
  front.push(`<path d="M ${sx - 0.05} ${sy + 0.08} L ${sx - 0.02} ${sy + 0.22} L ${sx + 0.04} ${sy + 0.23} L ${sx + 0.05} ${sy + 0.08} Z" fill="${shade(spec.accent, 1.35)}" opacity=".5"/>`);
  // Fringe tassels along the bottom edge of the blanket.
  for (let i = 0; i < 6; i += 1) {
    const fx = sx - 0.13 + i * 0.048;
    const fy = sy + 0.19 + Math.sin((i / 5) * Math.PI) * 0.055;
    // Tassels trail behind the gallop, so the saddle cloth moves with the bear.
    const trail = sway * 0.016 * (i % 2 === 0 ? 1 : 0.6) + stride * 0.012;
    front.push(`<line x1="${n(fx)}" y1="${n(fy)}" x2="${n(fx - 0.008 - trail)}" y2="${n(fy + 0.045)}" stroke="${spec.accent}" stroke-width=".011" stroke-linecap="round"/>`);
    front.push(`<circle cx="${n(fx - 0.008 - trail)}" cy="${n(fy + 0.048)}" r="0.011" fill="${spec.accent}" stroke="${ink}" stroke-width=".008"/>`);
  }
  front.push(`<path d="M ${sx - 0.13} ${sy - 0.01} Q ${sx} ${sy + 0.03} ${sx + 0.13} ${sy - 0.01} L ${sx + 0.12} ${sy + 0.05} L ${sx - 0.12} ${sy + 0.05} Z" fill="#4b3220" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
  front.push(`<path d="M ${sx - 0.12} ${sy - 0.005} Q ${sx} ${sy + 0.035} ${sx + 0.12} ${sy - 0.005} L ${sx + 0.12} ${sy + 0.012} Q ${sx} ${sy + 0.052} ${sx - 0.12} ${sy + 0.012} Z" fill="${shade(spec.accent, 1.2)}" opacity=".8"/>`);
  for (let i = 0; i < 6; i += 1) {
    front.push(`<circle cx="${n(sx - 0.10 + i * 0.04)}" cy="${n(sy + 0.022 + Math.sin((i / 5) * Math.PI) * 0.012)}" r="0.006" fill="${spec.accent}" opacity=".9"/>`);
  }
  // Girth strap around the belly with a steel buckle.
  front.push(`<path d="M ${sx + 0.02} ${sy + 0.05} Q ${sx + 0.05} ${sy + 0.20} ${sx + 0.02} ${sy + 0.30}" fill="none" stroke="#3a2718" stroke-width=".03"/>`);
  front.push(`<rect x="${n(sx - 0.005)}" y="${n(sy + 0.135)}" width="0.05" height="0.04" rx="0.008" fill="url(#${gid}st)" stroke="${ink}" stroke-width=".013"/>`);
  front.push(rivet(sx + 0.02, sy + 0.155, 0.011));

  // Near legs drawn after the body so they sit in front.
  if (horseLike) {
    front.push(leg(-0.20, -0.46, 0.15, false, false, 0.068));
    front.push(leg(0.24, -0.46, 3.25, false, true, 0.062));
  } else {
    front.push(leg(-0.22, -0.44, 0.15, false, false, 0.125));
    front.push(leg(0.22, -0.44, 3.25, false, true, 0.12));
  }
  // Stirrup and leather strap under the saddle.
  front.push(line([sx + 0.03, sy + 0.08], [sx + 0.05, sy + 0.30], 0.018, "#3a2718"));
  front.push(`<path d="M ${sx - 0.01} ${sy + 0.30} L ${sx + 0.11} ${sy + 0.30} L ${sx + 0.09} ${sy + 0.37} L ${sx + 0.01} ${sy + 0.37} Z" fill="none" stroke="${sLight}" stroke-width=".014"/>`);

  // ---------- wolf ears and tail, or stag antlers ----------
  if (kind === "armoredWolf") {
    // Two pointed ears and a bushy tail make the lean body read as a dire wolf.
    front.push(`<path d="M ${P(headX - 0.10, headY - 0.12)} L ${P(headX - 0.16, headY - 0.30)} L ${P(headX - 0.02, headY - 0.19)} Z" fill="${coatDark}" stroke="${ink}" stroke-width="${n(ow * 2)}" stroke-linejoin="round"/>`);
    front.push(`<path d="M ${P(headX + 0.06, headY - 0.14)} L ${P(headX + 0.02, headY - 0.32)} L ${P(headX + 0.16, headY - 0.18)} Z" fill="${coat}" stroke="${ink}" stroke-width="${n(ow * 2)}" stroke-linejoin="round"/>`);
    front.push(`<path d="M ${P(headX - 0.09, headY - 0.17)} L ${P(headX - 0.12, headY - 0.25)} L ${P(headX - 0.05, headY - 0.19)} Z" fill="${trim}" opacity=".65"/>`);
    front.push(`<path d="M ${P(headX + 0.07, headY - 0.18)} L ${P(headX + 0.05, headY - 0.27)} L ${P(headX + 0.11, headY - 0.19)} Z" fill="${trim}" opacity=".65"/>`);
    for (let i = 0; i < 5; i += 1) {
      const u = i / 4;
      back.push(tuft(-0.46 - u * 0.05, -0.62 - u * 0.14 + sway * 0.02 * u, -0.07, -0.09, coatDark, 0.9, 0.02));
      back.push(tuft(-0.44 - u * 0.06, -0.60 - u * 0.13 + sway * 0.03 * u, -0.05, -0.11, coat, 0.85, 0.022));
    }
    // Fangs under the muzzle.
    front.push(`<path d="M ${P(headX + 0.33, headY + 0.15)} L ${P(headX + 0.35, headY + 0.25)} L ${P(headX + 0.38, headY + 0.15)} Z" fill="#ffffff" stroke="${ink}" stroke-width="${n(ow * 1.3)}" stroke-linejoin="round"/>`);
  }
  if (kind === "armoredStag") {
    // Branching antlers with glowing tips rise above the head.
    for (const side of [-1, 1]) {
      const ax = headX + side * 0.1;
      const ay = headY - 0.14;
      const tipX = ax + side * 0.16;
      const tipY = ay - 0.34;
      front.push(line([ax, ay], [ax + side * 0.06, ay - 0.16], 0.032, ink));
      front.push(line([ax, ay], [ax + side * 0.06, ay - 0.16], 0.02, "#e9d6b4"));
      front.push(line([ax + side * 0.06, ay - 0.16], [tipX, tipY], 0.028, ink));
      front.push(line([ax + side * 0.06, ay - 0.16], [tipX, tipY], 0.016, "#f4e6c8"));
      for (const [bx, by, tx, ty] of [[0.02, -0.08, 0.16, -0.14], [0.04, -0.14, 0.19, -0.26], [0.06, -0.2, 0.1, -0.34]] as const) {
        front.push(line([ax + side * bx, ay + by], [ax + side * tx, ay + ty], 0.024, ink));
        front.push(line([ax + side * bx, ay + by], [ax + side * tx, ay + ty], 0.013, "#f4e6c8"));
      }
      front.push(`<circle cx="${n(tipX)}" cy="${n(tipY)}" r="${n(0.03)}" fill="${gem}" opacity="${n(0.7 + 0.3 * pulse)}"/>`);
    }
  }
  // ---------- the rider ----------
  const rider: string[] = [];
  const swing = Math.sin(t * 2.6 + o.phase) * 0.14;
  const ang = -1.55 + swing + attack * 1.95;
  const lean = -0.10 - attack * 0.10;
  // far leg
  rider.push(line([0.0, 0.0], [0.10, 0.04], 0.055, ink));
  rider.push(line([0.10, 0.04], [0.07, 0.19], 0.05, ink));
  rider.push(line([0.0, 0.0], [0.10, 0.04], 0.036, sDeep));
  rider.push(line([0.10, 0.04], [0.07, 0.19], 0.032, sDeep));
  // cape
  rider.push(
    `<path d="M -0.01 -0.24 Q ${P(-0.14, -0.20 + sway * 0.02)} ${P(-0.20, -0.02 + sway * 0.05)} Q ${P(-0.08, -0.06)} ${P(-0.02, -0.08)} Z" fill="${spec.accent}" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`,
  );
  // near leg: cuisse, knee cop and greave into the stirrup
  rider.push(line([0.0, -0.01], [0.11, 0.05], 0.06, ink));
  rider.push(line([0.11, 0.05], [0.08, 0.24], 0.052, ink));
  rider.push(line([0.0, -0.01], [0.11, 0.05], 0.04, sMid));
  rider.push(line([0.11, 0.05], [0.08, 0.24], 0.034, sLight));
  rider.push(`<circle cx="0.11" cy="0.05" r="0.042" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.7)}"/>`);
  rider.push(jewel(0.11, 0.05, 0.02));
  rider.push(line([0.085, 0.245], [0.15, 0.26], 0.05, ink));
  rider.push(line([0.085, 0.255], [0.155, 0.268], 0.032, sDark));
  rider.push(line([0.075, 0.20], [0.095, 0.21], 0.03, trim, 0.9 * pulse));
  // torso plate
  rider.push(plate(`M -0.07 0.0 L 0.08 0.0 L 0.10 -0.24 L -0.01 -0.30 L -0.09 -0.16 Z`, `url(#${gid}st)`));
  rider.push(`<path d="M -0.04 -0.26 L 0.03 -0.15 L 0.085 -0.25" fill="none" stroke="${trim}" stroke-width=".016" opacity="${n(0.9 * pulse)}"/>`);
  rider.push(line([-0.07, -0.03], [0.08, -0.03], 0.026, "#3a2718"));
  rider.push(`<circle cx="0.03" cy="-0.03" r="0.018" fill="${gem}" stroke="${ink}" stroke-width=".012"/>`);
  jewel(0.025, -0.17, 0.03);
  // Breastplate engraving and rivets.
  rider.push(engrave(`M -0.045 -0.20 Q 0.02 -0.25 0.07 -0.20`));
  rider.push(engrave(`M -0.055 -0.09 Q 0.02 -0.06 0.08 -0.10`));
  for (const d of [[-0.06, -0.02], [0.07, -0.02], [0.085, -0.21], [-0.02, -0.275]]) {
    rider.push(`<circle cx="${n(d[0])}" cy="${n(d[1])}" r="0.011" fill="${sLight}" stroke="${ink}" stroke-width=".009"/>`);
  }
  // near arm holding the blade
  const hand: Pt = [0.21, -0.17 + attack * 0.03];
  rider.push(line([0.04, -0.24], [0.14, -0.10], 0.052, ink));
  rider.push(line([0.14, -0.10], hand, 0.05, ink));
  rider.push(line([0.04, -0.24], [0.14, -0.10], 0.034, sMid));
  rider.push(line([0.14, -0.10], hand, 0.032, sLight));
  rider.push(jewel(0.14, -0.10, 0.018));
  // pauldron with spike and gem
  rider.push(`<circle cx="0.015" cy="-0.26" r="0.075" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.9)}"/>`);
  rider.push(`<path d="M -0.035 -0.31 Q -0.11 -0.36 -0.10 -0.44 Q -0.03 -0.39 0.02 -0.33 Z" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.8)}" stroke-linejoin="round"/>`);
  rider.push(`<path d="M -0.05 -0.265 Q 0.01 -0.335 0.075 -0.275" fill="none" stroke="${trim}" stroke-width=".014" opacity="${n(0.9 * pulse)}"/>`);
  rider.push(jewel(0.02, -0.265, 0.026));
  // helm: steel shell, dark visor with a glowing slit, brow glow, horns and plume
  const hx = 0.075 + lean * 0.2;
  const hy = -0.41;
  rider.push(
    `<path d="M ${P(hx - 0.06, hy - 0.075)} Q ${P(hx - 0.22, hy - 0.14)} ${P(hx - 0.25, hy - 0.02 + sway * 0.02)} Q ${P(hx - 0.15, hy + 0.01)} ${P(hx - 0.06, hy + 0.01)} Z" fill="${trim}" stroke="${ink}" stroke-width="${n(ow * 1.8)}" stroke-linejoin="round"/>`,
  );
  rider.push(`<path d="M ${P(hx - 0.05, hy - 0.07)} Q ${P(hx - 0.18, hy - 0.12)} ${P(hx - 0.22, hy - 0.03)}" fill="none" stroke="${gem}" stroke-width=".02" opacity="${n(0.7 * pulse)}"/>`);
  rider.push(`<circle cx="${n(hx)}" cy="${n(hy)}" r="0.09" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 2)}"/>`);
  rider.push(`<path d="M ${P(hx - 0.07, hy - 0.01)} L ${P(hx + 0.085, hy - 0.015)} L ${P(hx + 0.07, hy + 0.035)} L ${P(hx - 0.03, hy + 0.05)} Z" fill="#1c2230" stroke="${ink}" stroke-width="${n(ow * 1.4)}"/>`);
  rider.push(`<line x1="${n(hx - 0.045)}" y1="${n(hy + 0.012)}" x2="${n(hx + 0.07)}" y2="${n(hy + 0.008)}" stroke="${gem}" stroke-width=".018" stroke-linecap="round" opacity="${n(0.95 * pulse)}"/>`);
  rider.push(aura(hx + 0.01, hy + 0.01, 0.075));
  rider.push(`<path d="M ${P(hx - 0.065, hy - 0.04)} Q ${P(hx - 0.02, hy - 0.09)} ${P(hx + 0.08, hy - 0.05)}" fill="none" stroke="${trim}" stroke-width=".016" opacity="${n(0.9 * pulse)}"/>`);
  rider.push(`<path d="M ${P(hx - 0.055, hy - 0.06)} Q ${P(hx - 0.14, hy - 0.14)} ${P(hx - 0.15, hy - 0.24)} Q ${P(hx - 0.07, hy - 0.16)} ${P(hx - 0.01, hy - 0.08)} Z" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
  rider.push(`<path d="M ${P(hx + 0.03, hy - 0.08)} Q ${P(hx + 0.12, hy - 0.19)} ${P(hx + 0.16, hy - 0.26)} Q ${P(hx + 0.07, hy - 0.17)} ${P(hx + 0.00, hy - 0.07)} Z" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
  // blade: glowing elemental sword with a slash arc on attack
  const dir: Pt = [Math.cos(ang), Math.sin(ang)];
  const perp: Pt = [-dir[1], dir[0]];
  const bladeBase: Pt = [hand[0] + dir[0] * 0.06, hand[1] + dir[1] * 0.06];
  const bladeTip: Pt = [hand[0] + dir[0] * 0.48, hand[1] + dir[1] * 0.48];
  if (attack > 0.12) {
    const arcR = 0.44;
    const a0 = ang - 1.05;
    const a1 = ang + 0.08;
    const p0: Pt = [hand[0] + Math.cos(a0) * arcR, hand[1] + Math.sin(a0) * arcR];
    const p1: Pt = [hand[0] + Math.cos(a1) * arcR, hand[1] + Math.sin(a1) * arcR];
    rider.push(`<path d="M ${P(p0[0], p0[1])} A ${n(arcR)} ${n(arcR)} 0 0 1 ${P(p1[0], p1[1])}" fill="none" stroke="${trim}" stroke-width="${n(0.075 * attack + 0.02)}" stroke-linecap="round" opacity="${n(0.55 * attack)}"/>`);
    rider.push(`<path d="M ${P(p0[0], p0[1])} A ${n(arcR)} ${n(arcR)} 0 0 1 ${P(p1[0], p1[1])}" fill="none" stroke="#ffffff" stroke-width=".022" stroke-linecap="round" opacity="${n(0.7 * attack)}"/>`);
  }
  rider.push(line([bladeBase[0], bladeBase[1]], [bladeTip[0], bladeTip[1]], 0.1, trim, 0.28 * pulse));
  rider.push(`<path d="M ${P(bladeBase[0] + perp[0] * 0.042, bladeBase[1] + perp[1] * 0.042)} L ${P(bladeTip[0], bladeTip[1])} L ${P(bladeBase[0] - perp[0] * 0.042, bladeBase[1] - perp[1] * 0.042)} Z" fill="url(#${gid}bl)" stroke="${ink}" stroke-width="${n(ow * 1.9)}" stroke-linejoin="round"/>`);
  rider.push(line([bladeBase[0], bladeBase[1]], [bladeTip[0] - dir[0] * 0.03, bladeTip[1] - dir[1] * 0.03], 0.012, "#ffffff", 0.8));
  rider.push(line([hand[0] - perp[0] * 0.07, hand[1] - perp[1] * 0.07], [hand[0] + perp[0] * 0.07, hand[1] + perp[1] * 0.07], 0.03, ink));
  rider.push(line([hand[0] - perp[0] * 0.06, hand[1] - perp[1] * 0.06], [hand[0] + perp[0] * 0.06, hand[1] + perp[1] * 0.06], 0.018, trim));
  rider.push(`<circle cx="${n(hand[0])}" cy="${n(hand[1])}" r="0.035" fill="url(#${gid}st)" stroke="${ink}" stroke-width="${n(ow * 1.8)}"/>`);

  front.push(`<g transform="translate(${n(sx)} ${n(sy - 0.02 + bob)}) rotate(${n(-attack * 6)})">${rider.join("")}</g>`);

  // Frame position: same drift, lift and knock-back clamp as the other actors.
  let bodyCx = o.slotX * o.width + pose.drift * o.size * 0.6;
  const actor = o.scene.actors[o.index];
  if (o.style === "fight" && actor?.action === "fight") {
    const margin = o.width * 0.03;
    const reach = o.size * 0.7;
    const lo = margin + reach;
    const hi = o.width - margin - reach;
    bodyCx = lo <= hi ? clamp(bodyCx, lo, hi) : o.width / 2;
  }
  // Animals stay planted on the ground: no backflips, no jumping and no tumbling. Only a small
  // lean when the rider lunges keeps the mount looking alive while the fighter does the stunts.
  const rot = -(clamp(pose.lean, -0.6, 0.6) * 9);
  const outer = defs + [
    `<ellipse cx="${n(bodyCx)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.56)}" ry="${n(o.size * 0.085)}" fill="#000000" opacity=".4"/>`,
    `<ellipse cx="${n(bodyCx)}" cy="${n(o.groundY)}" rx="${n(o.size * 0.74)}" ry="${n(o.size * 0.11)}" fill="#000000" opacity=".14"/>`,
  ].join("");
  const mounted = bob < 0 ? -0.008 : 0.008;
  return `${outer}<g transform="translate(${n(bodyCx)} ${n(o.groundY)}) scale(${facing * o.size} ${o.size})"><g transform="rotate(${n(rot)} 0.1 -0.1)"><g transform="translate(0 ${n(-mounted)})">${back.join("")}${front.join("")}</g></g></g>`;
}
function drawActor(o: ActorFrame): string {
  const actor = o.scene.actors[o.index];
  const { spec, style, palette } = o;
  // Animals always use the animal rig, never a reference cutout or the human body.
  const cutout = spec.animal ? undefined : o.characterImages?.[actor?.char ?? -1];
  if (cutout) return spriteActor(o, cutout);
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
  const pose = computePose(
    actionEff,
    o.t,
    clipDuration,
    o.phase,
    speaking,
    spec.role,
    facing === 1 ? 1 : -1,
    o.scene.seed ?? 0,
    o.scene.finale !== false,
  );
  // Dragons and other monsters replace the rival stick fighter with a real beast.
  if (spec.monster === "dragon" || spec.animal === "dragon") {
    return drawDragonActor(o, spec, pose, palette, facing === 1 ? 1 : -1);
  }
  // Story animals (puppy, kitten, rabbit, horse, wolf and so on) get a real animal body.
  if (spec.animal) {
    return drawAnimalActor(o, spec, pose, palette, facing === 1 ? 1 : -1, mouthOpen, speaking);
  }
  // Armored mounts: the fighter rides an armored horse, polar bear, wolf or stag into battle.
  if (spec.mount) {
    return drawMountActor(o, spec, pose, palette, facing === 1 ? 1 : -1);
  }
  const edge = style === "stick" ? 0 : 1;

  // Stick figures use bright lines; the fight look uses ink-outlined colored stick bodies;
  // kids cartoon uses flat bright fills with thick clean outlines.
  const stickLine = "#f3efff";
  const isStick = style === "stick" || style === "fight";
  const isKids = style === "kids";
  const ow = style === "blocky" ? 0.018 : style === "chibi" || style === "kids" ? 0.018 : style === "fight" ? 0.013 : 0.014;
  const ink = INK;
  const limbW = m.limb;
  const outlineW = limbW + ow * 1.7;
  const dim = (c: string, k = 0.72) => shade(c, k);

  // Soft top-lit gradients give clothes, hair and skin real form instead of flat fills.
  const gradientDefs: string[] = [];
  const gradientIds = new Map<string, string>();
  const paint = (color: string): string => {
    if (style === "stick" || style === "kids") return color;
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
    // Far bracer in shadow so both arms look armored.
    const fb0: Pt = [lerp(armB.e[0], armB.h[0], 0.2), lerp(armB.e[1], armB.h[1], 0.2)];
    back.push(line(fb0, armB.h, limbW * 0.92 + ow * 1.6, ink) + line(fb0, armB.h, limbW * 0.92, "#7c91ae"));
  }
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
    // Clothing folds: soft creases across the chest and hips that follow the lean of the body.
    if (style !== "kids") {
      const fw = Math.sin(o.t * 1.8 + o.phase) * 0.004;
      const foldMid: Pt = [lerp(topL[0], botL[0], 0.5) + perp[0] * 0.012, lerp(topL[1], botL[1], 0.5) + fw];
      const foldLo: Pt = [lerp(topL[0], botL[0], 0.82) + perp[0] * 0.022, lerp(topL[1], botL[1], 0.82) - fw];
      torso.push(`<path d="M ${n(foldMid[0])} ${n(foldMid[1])} Q ${n(foldMid[0] + hipW * 0.35)} ${n(foldMid[1] + hipW * 0.18)} ${n(foldLo[0] + hipW * 0.45)} ${n(foldLo[1] - hipW * 0.1)}" fill="none" stroke="${ink}" stroke-width="${n(ow * 0.7)}" stroke-linecap="round" opacity=".22"/>`);
      torso.push(`<path d="M ${n(lerp(topR[0], botR[0], 0.62) - perp[0] * 0.014)} ${n(lerp(topR[1], botR[1], 0.62) + fw)} Q ${n(lerp(topR[0], botR[0], 0.72) - perp[0] * 0.04)} ${n(lerp(topR[1], botR[1], 0.72) + hipW * 0.2)} ${n(lerp(topR[0], botR[0], 0.9) - perp[0] * 0.01)} ${n(lerp(topR[1], botR[1], 0.9))}" fill="none" stroke="${ink}" stroke-width="${n(ow * 0.65)}" stroke-linecap="round" opacity=".18"/>`);
      torso.push(`<path d="M ${n(lerp(topL[0], botL[0], 0.28) - perp[0] * 0.004)} ${n(lerp(topL[1], botL[1], 0.28) - fw)} Q ${n(lerp(topL[0], botL[0], 0.4))} ${n(lerp(topL[1], botL[1], 0.4) + hipW * 0.16)} ${n(lerp(topL[0], botL[0], 0.54))} ${n(lerp(topL[1], botL[1], 0.54) + fw)}" fill="none" stroke="${palette.highlight}" stroke-width="${n(ow * 0.55)}" stroke-linecap="round" opacity=".22"/>`);
    }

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
      // Fold lines from the belt to the hem of the skirt or shorts.
      for (const fx of [-0.4, 0.25]) {
        torso.push(line([perp[0] * hipW * fx + 0.01, 0.012], [perp[0] * w2 * fx + 0.015 + s1, skirtH - 0.01], 0.008, ink, 0.22));
      }
    }
    if (style === "chibi" || style === "cartoon" || isKids) {
      torso.push(`<path d="M ${n(shA[0] + perp[0] * 0.015)} ${n(shA[1] + 0.02)} Q ${n(botR[0] * 0.9 + 0.01)} ${n(-0.06)} ${n(botR[0] * 0.92)} ${n(-0.02)}" fill="none" stroke="${spec.accent}" stroke-width="${n(0.03)}" stroke-linecap="round"/>`);
    }
  }

  // Shining steel armor for fight-scene fighters: breastplate, layered pauldrons, bracers, leg plates and a horned helm.
  const armored = style === "fight";
  const armorElem = spec.element ? ELEMENT_COLORS[spec.element] : null;
  // Armor tint follows the plan: prompt colors like "green plate" give green plates, not steel.
  const armorBase = spec.armor ?? "#c7d7ea";
  const plateLight = spec.armor ? shade(armorBase, 1.28) : "#f8fbff";
  const plateMid = spec.armor ? armorBase : "#c7d7ea";
  const plateDark = spec.armor ? shade(armorBase, 0.78) : "#8ea4c2";
  const plateDeep = spec.armor ? shade(armorBase, 0.52) : "#5b7191";
  const armorStyle = spec.armorStyle ?? "plate";
  // A polished steel gradient swept across every plate gives the suit real metal depth.
  const steelGid = `r${o.index}steel`;
  gradientDefs.push(
    `<linearGradient id="${steelGid}" x1="0.1" y1="0" x2="0.9" y2="1"><stop offset="0" stop-color="${plateLight}"/><stop offset="0.5" stop-color="${plateMid}"/><stop offset="1" stop-color="${plateDark}"/></linearGradient>`,
  );
  const plateFill = `url(#${steelGid})`;
  const armorTrim = armorElem ? armorElem.bright : spec.accent;
  const armorGem = armorElem ? armorElem.glow : "#ffffff";
  const aow = ow * 0.7;
  const leanDeg = pose.lean * (180 / Math.PI);
  const pp = (x: number, y: number): string => `${n(x)} ${n(y)}`;
  // Pulsing glow for the fighter's elemental armor trim and gems.
  const glowPulse = 0.65 + 0.35 * Math.sin(o.t * 6 + o.phase);
  // Diamond emblem: a small faceted gem, sharper than a round rivet, with a soft glow halo.
  const gemAt = (c: Pt, gr: number, col: string, core: string, sw: number): string =>
    `<circle cx="${n(c[0])}" cy="${n(c[1])}" r="${n(gr * 2.7)}" fill="${core}" opacity="${n(0.5 * glowPulse)}"/>` +
    `<polygon points="${n(c[0])},${n(c[1] - gr)} ${n(c[0] + gr * 0.8)},${n(c[1])} ${n(c[0])},${n(c[1] + gr)} ${n(c[0] - gr * 0.8)},${n(c[1])}" fill="${col}" stroke="${ink}" stroke-width="${n(sw)}" stroke-linejoin="round"/>` +
    `<polygon points="${n(c[0])},${n(c[1] - gr * 0.45)} ${n(c[0] + gr * 0.36)},${n(c[1])} ${n(c[0])},${n(c[1] + gr * 0.45)} ${n(c[0] - gr * 0.36)},${n(c[1])}" fill="${core}"/>`;
  // Carried shield on the off arm: only with a one-hand weapon in the main hand.
  const shElem = spec.element ? ELEMENT_COLORS[spec.element] : null;
  const shieldOn =
    style === "fight" && !!spec.shield && !!spec.weapon && !!shElem && spec.weapon !== "staff" && spec.weapon !== "scythe";
  // The shield hangs on the off forearm (armB) and follows its angle through every pose.
  const shieldCenter: Pt = [lerp(armB.e[0], armB.h[0], 0.8) + 0.012, lerp(armB.e[1], armB.h[1], 0.8) + 0.008];
  const shieldFace: Pt = [shieldCenter[0] + 0.015, shieldCenter[1]];
  // A fallen fighter lets the shield hang and tilt off the arm with the body.
  const shieldKo = clamp(-pose.rootTilt - 0.2, 0, 1.6);
  const shieldRot = clamp((armB.fa - 2.3) * 0.55, -0.85, 0.85) * (180 / Math.PI) + shieldKo * 45;
  const shieldMarkup = (): string => {
    if (!shieldOn || !spec.shield || !shElem) return "";
    const round = spec.shield === "round";
    const rimGlow = armorStyle === "rune" || armorStyle === "crystal";
    const block = clamp(pose.blockGlow, 0, 1);
    const outer = round
      ? "M 0 -.135 A .135 .135 0 1 1 0 .135 A .135 .135 0 1 1 0 -.135 Z"
      : "M 0 -.165 Q .08 -.155 .105 -.1 L .105 .005 Q .1 .1 0 .175 Q -.1 .1 -.105 .005 L -.105 -.1 Q -.08 -.155 0 -.165 Z";
    const inner = round
      ? "M 0 -.102 A .102 .102 0 1 1 0 .102 A .102 .102 0 1 1 0 -.102 Z"
      : "M 0 -.135 Q .06 -.128 .078 -.085 L .078 0 Q .074 .075 0 .135 Q -.074 .075 -.078 0 L -.078 -.085 Q -.06 -.128 0 -.135 Z";
    const bits: string[] = [];
    // Element glow behind the shield, brighter while it is raised to block.
    bits.push(`<circle cx="0" cy="0" r="${n(0.2 + 0.02 * block)}" fill="${shElem.main}" opacity="${n(0.22 * glowPulse + 0.3 * block)}"/>`);
    // Shield body in the fighter's armor color, with a metal rim in the element color.
    bits.push(`<path d="${outer}" fill="${plateFill}" stroke="${ink}" stroke-width="${n(aow * 4)}" stroke-linejoin="round"/>`);
    bits.push(`<path d="${inner}" fill="${shade(plateMid, armorStyle === "crystal" ? 0.86 : 0.92)}" stroke="${plateDark}" stroke-width="${n(aow * 1.3)}" stroke-linejoin="round"/>`);
    bits.push(`<path d="${outer}" fill="none" stroke="${armorTrim}" stroke-width="${n(0.018 + 0.008 * block)}" stroke-linejoin="round"/>`);
    // Armor style detail on the shield face.
    if (armorStyle === "scale") {
      for (let row = 0; row < 3; row += 1) {
        const sy = -0.07 + row * 0.045;
        for (let k = -1; k <= 1; k += 1) {
          const sx = k * 0.042 + (row % 2 ? 0.02 : 0);
          bits.push(`<path d="M ${n(sx - 0.021)} ${n(sy)} Q ${n(sx)} ${n(sy + 0.022)} ${n(sx + 0.021)} ${n(sy)}" fill="none" stroke="${plateDark}" stroke-width=".01" stroke-linecap="round" opacity=".72"/>`);
        }
      }
    } else if (armorStyle === "rune") {
      bits.push(`<circle cx="0" cy="0" r=".068" fill="none" stroke="${armorTrim}" stroke-width=".011" stroke-dasharray=".018 .016" opacity="${n(0.75 * glowPulse)}"/>`);
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * TAU + 0.3;
        bits.push(line([Math.cos(a) * 0.058, Math.sin(a) * 0.058], [Math.cos(a) * 0.09, Math.sin(a) * 0.09], 0.01, armorGem, 0.8));
      }
    } else if (armorStyle === "crystal") {
      bits.push(`<path d="M 0 -.12 L .058 -.02 L 0 .12 L -.058 -.02 Z" fill="${plateLight}" opacity=".34" stroke="${armorTrim}" stroke-width=".01" stroke-linejoin="round"/>`);
      bits.push(`<path d="M 0 -.12 L 0 .12 M -.058 -.02 L .058 -.02" fill="none" stroke="${plateLight}" stroke-width=".009" opacity=".7"/>`);
    }
    // Rivets around the rim.
    const rivets: Pt[] = round
      ? [[0, -0.118], [0.102, -0.06], [0.102, 0.06], [0, 0.118], [-0.102, 0.06], [-0.102, -0.06]]
      : [[0, -0.138], [0.082, -0.082], [0.082, 0.006], [0, 0.132], [-0.082, 0.006], [-0.082, -0.082]];
    for (const rv of rivets) {
      bits.push(`<circle cx="${n(rv[0])}" cy="${n(rv[1])}" r=".008" fill="${plateDeep}" stroke="${ink}" stroke-width=".006"/>`);
    }
    // Metal boss with an element gem in the middle.
    bits.push(`<circle cx="0" cy="0" r=".054" fill="${plateDark}" stroke="${ink}" stroke-width="${n(aow * 2.2)}"/>`);
    bits.push(`<circle cx="0" cy="0" r=".042" fill="${plateLight}" opacity=".65"/>`);
    bits.push(`<polygon points="0,-.034 .027,0 0,.034 -.027,0" fill="${armorGem}" stroke="${shElem.main}" stroke-width="${n(aow * 1.4)}" stroke-linejoin="round"/>`);
    bits.push(`<circle cx="-.01" cy="-.012" r=".009" fill="#ffffff" opacity=".9"/>`);
    // Rune and crystal armor carry a glowing trim line; every shield flashes brighter when it blocks.
    if (rimGlow) {
      bits.push(`<path d="${inner}" fill="none" stroke="${armorGem}" stroke-width="${n(0.014 + 0.006 * block)}" stroke-linejoin="round" opacity="${n((0.5 + 0.5 * block) * (0.65 + 0.35 * glowPulse))}"/>`);
    }
    if (block > 0.05) {
      bits.push(`<path d="${outer}" fill="none" stroke="${armorGem}" stroke-width=".036" stroke-linejoin="round" opacity="${n(0.7 * block)}"/>`);
      bits.push(`<path d="${outer}" fill="none" stroke="#ffffff" stroke-width=".012" stroke-linejoin="round" opacity="${n(0.85 * block)}"/>`);
    }
    // The shield pushes forward and grows a touch when it is raised to block.
    return `<g transform="translate(${n(shieldCenter[0] + 0.035 * block)} ${n(shieldCenter[1])}) rotate(${n(shieldRot)}) scale(${n(1 + 0.12 * block)})">${bits.join("")}</g>`;
  };
  if (armored) {
    // Soft pulsing elemental aura behind the whole suit of armor.
    back.push(`<ellipse cx="0" cy="-0.15" rx="0.17" ry="0.22" fill="${armorGem}" opacity="${n(0.2 * glowPulse)}"/>`);
    // Far pauldron behind the shoulder: same layered shape in shadow.
    back.push(
      `<g transform="translate(${n(shB[0])} ${n(shB[1])}) rotate(${n(leanDeg)})">` +
        `<path d="M ${pp(-0.06, 0.022)} C ${pp(-0.068, -0.04)} ${pp(-0.04, -0.072)} ${pp(0.004, -0.072)} C ${pp(0.05, -0.072)} ${pp(0.076, -0.032)} ${pp(0.07, 0.024)} L ${pp(0.054, 0.046)} L ${pp(0.018, 0.026)} L ${pp(-0.018, 0.03)} L ${pp(-0.048, 0.048)} Z" fill="${plateDark}" stroke="${ink}" stroke-width="${n(aow * 2)}" stroke-linejoin="round"/>` +
        `</g>`,
    );
    // Far thigh plate, greave and knee cap sit behind the torso too.
    back.push(line([0, 0], legB.k, limbW * 1.48 + aow * 2, ink) + line([0, 0], legB.k, limbW * 1.48, plateDark));
    back.push(line(legB.k, legB.a, limbW * 1.32 + aow * 2, ink) + line(legB.k, legB.a, limbW * 1.32, plateDark));
    back.push(`<circle cx="${n(legB.k[0])}" cy="${n(legB.k[1])}" r="${n(limbW * 1.3)}" fill="${plateDeep}" stroke="${ink}" stroke-width="${n(aow * 1.9)}"/>`);

    // Style extras on the chest: scale rows, rune ring or crystal facets set each suit apart.
    let styleExtra = "";
    if (armorStyle === "scale") {
      for (let row = 0; row < 4; row += 1) {
        for (let k = -1; k <= 1; k += 1) {
          const sx = k * 0.05 + (row % 2 ? 0.024 : 0);
          const sy = -0.216 + row * 0.04;
          styleExtra += `<path d="M ${pp(sx - 0.026, sy)} Q ${pp(sx, sy + 0.026)} ${pp(sx + 0.026, sy)}" fill="none" stroke="${plateDark}" stroke-width=".011" stroke-linecap="round" opacity=".72"/>`;
        }
      }
      styleExtra += `<path d="M ${pp(-0.088, -0.228)} Q ${pp(0, -0.2)} ${pp(0.088, -0.228)}" fill="none" stroke="${armorTrim}" stroke-width=".014" stroke-linecap="round" opacity="${n(0.7 * glowPulse)}"/>`;
    } else if (armorStyle === "rune") {
      styleExtra += `<circle cx="0" cy="${n(-0.128)}" r=".066" fill="none" stroke="${armorTrim}" stroke-width=".015" opacity="${n(0.62 * glowPulse)}"/>`;
      styleExtra += `<circle cx="0" cy="${n(-0.128)}" r=".083" fill="none" stroke="${armorGem}" stroke-width=".01" opacity="${n(0.4 * glowPulse)}" stroke-dasharray=".018 .022"/>`;
      for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        styleExtra += line([Math.cos(a) * 0.077, -0.128 + Math.sin(a) * 0.077], [Math.cos(a) * 0.096, -0.128 + Math.sin(a) * 0.096], 0.012, armorGem, 0.85);
      }
    } else if (armorStyle === "crystal") {
      styleExtra += `<path d="M 0 -0.2 L .055 -.155 L .038 -.07 L 0 -.04 L -.038 -.07 L -.055 -.155 Z" fill="${plateLight}" opacity=".38" stroke="${armorTrim}" stroke-width=".011" stroke-linejoin="round"/>`;
      styleExtra += `<path d="M 0 -0.2 L 0 -.04 M -.055 -.155 L .055 -.155" fill="none" stroke="${plateLight}" stroke-width=".01" opacity=".7"/>`;
      styleExtra += `<path d="M ${pp(-0.11, -0.22)} L ${pp(-0.155, -0.285)} L ${pp(-0.075, -0.25)} Z" fill="${plateLight}" stroke="${ink}" stroke-width=".012" stroke-linejoin="round" opacity=".95"/>`;
      styleExtra += `<path d="M ${pp(0.11, -0.22)} L ${pp(0.155, -0.285)} L ${pp(0.075, -0.25)} Z" fill="${plateMid}" stroke="${ink}" stroke-width=".012" stroke-linejoin="round" opacity=".95"/>`;
    }
    // Breastplate: sculpted shape with a neck scoop, lit half, ridge, trim and a centre gem.
    torso.push(
      `<g transform="rotate(${n(leanDeg)})">` +
        `<path d="M ${pp(-0.082, -0.242)} Q ${pp(0, -0.214)} ${pp(0.082, -0.242)} L ${pp(0.104, -0.18)} Q ${pp(0.098, -0.1)} ${pp(0.058, -0.048)} L ${pp(0, -0.032)} L ${pp(-0.058, -0.048)} Q ${pp(-0.098, -0.1)} ${pp(-0.104, -0.18)} Z" fill="${plateFill}" stroke="${ink}" stroke-width="${n(aow * 2.3)}" stroke-linejoin="round"/>` +
        `<path d="M ${pp(-0.08, -0.236)} Q ${pp(-0.04, -0.22)} ${pp(-0.002, -0.216)} L ${pp(-0.002, -0.04)} L ${pp(-0.056, -0.052)} Q ${pp(-0.094, -0.102)} ${pp(-0.1, -0.18)} Z" fill="${plateLight}" opacity=".95"/>` +
        `<path d="M ${pp(-0.09, -0.15)} Q ${pp(-0.05, -0.128)} ${pp(-0.012, -0.142)}" fill="none" stroke="${plateDark}" stroke-width=".012" stroke-linecap="round" opacity=".8"/>` +
        `<path d="M ${pp(0.09, -0.15)} Q ${pp(0.05, -0.128)} ${pp(0.012, -0.142)}" fill="none" stroke="${plateDark}" stroke-width=".012" stroke-linecap="round" opacity=".6"/>` +
        `<circle cx="${n(-0.066)}" cy="${n(-0.204)}" r=".009" fill="${plateDeep}"/><circle cx="${n(0.066)}" cy="${n(-0.204)}" r=".009" fill="${plateDeep}"/>` +
        `<path d="M ${pp(-0.06, -0.054)} L ${pp(0, -0.036)} L ${pp(0.06, -0.054)}" fill="none" stroke="${armorTrim}" stroke-width=".055" stroke-linejoin="round" stroke-linecap="round" opacity="${n(0.5 * glowPulse)}"/>` +
        `<path d="M ${pp(-0.06, -0.054)} L ${pp(0, -0.036)} L ${pp(0.06, -0.054)}" fill="none" stroke="${armorTrim}" stroke-width=".024" stroke-linejoin="round" stroke-linecap="round"/>` +
        gemAt([0, -0.128], 0.034, armorTrim, armorGem, aow * 1.8) +
        // leather belt with a diamond buckle
        `<rect x="-.078" y="-.05" width=".156" height=".04" rx=".012" fill="#3f2c22" stroke="${ink}" stroke-width="${n(aow * 1.8)}"/>` +
        gemAt([0, -0.03], 0.028, armorTrim, armorGem, aow * 1.5) +
        // hanging hip plates (tassets) with bright trim along the bottom edge
        `<path d="M ${pp(-0.072, -0.014)} L ${pp(-0.012, -0.014)} L ${pp(-0.02, 0.07)} L ${pp(-0.062, 0.062)} Z" fill="${plateFill}" stroke="${ink}" stroke-width="${n(aow * 2)}" stroke-linejoin="round"/>` +
        `<path d="M ${pp(0.072, -0.014)} L ${pp(0.012, -0.014)} L ${pp(0.02, 0.07)} L ${pp(0.062, 0.062)} Z" fill="${shade(plateMid, 0.88)}" stroke="${ink}" stroke-width="${n(aow * 2)}" stroke-linejoin="round"/>` +
        `<path d="M ${pp(-0.06, 0.056)} L ${pp(-0.024, 0.063)}" fill="none" stroke="${armorTrim}" stroke-width=".038" stroke-linecap="round" opacity="${n(0.45 * glowPulse)}"/>` +
        `<path d="M ${pp(0.06, 0.057)} L ${pp(0.024, 0.064)}" fill="none" stroke="${armorTrim}" stroke-width=".038" stroke-linecap="round" opacity="${n(0.45 * glowPulse)}"/>` +
        `<path d="M ${pp(-0.06, 0.056)} L ${pp(-0.024, 0.063)}" fill="none" stroke="${armorTrim}" stroke-width=".016" stroke-linecap="round"/>` +
        `<path d="M ${pp(0.06, 0.057)} L ${pp(0.024, 0.064)}" fill="none" stroke="${armorTrim}" stroke-width=".016" stroke-linecap="round"/>` +
        styleExtra +
        `</g>`,
    );
  }

  // Near leg, drawn over the torso hem.
  front.push(limbDraw([0, 0], legA.k, limbW, spec.bottom, true));
  front.push(limbDraw(legA.k, legA.a, limbW * 0.86, spec.bottom, true));
  if (armored) {
    // Steel cuisse on the thigh, a pointed knee cop, a fitted greave and a bright ankle cuff.
    const th0: Pt = [lerp(0, legA.k[0], 0.16), lerp(0, legA.k[1], 0.16)];
    const th1: Pt = [lerp(0, legA.k[0], 0.88), lerp(0, legA.k[1], 0.88)];
    front.push(line(th0, th1, limbW * 1.6 + aow * 2.1, ink) + line(th0, th1, limbW * 1.6, plateMid));
    front.push(line([lerp(th0[0], th1[0], 0.12) - 0.009, lerp(th0[1], th1[1], 0.12)], [lerp(th0[0], th1[0], 0.8) - 0.009, lerp(th0[1], th1[1], 0.8)], 0.012, plateLight, 0.85));
    const gr0: Pt = [lerp(legA.k[0], legA.a[0], 0.1), lerp(legA.k[1], legA.a[1], 0.1)];
    const gr1: Pt = [lerp(legA.k[0], legA.a[0], 0.97), lerp(legA.k[1], legA.a[1], 0.97)];
    front.push(line(gr0, gr1, limbW * 1.44 + aow * 2.1, ink) + line(gr0, gr1, limbW * 1.44, plateFill));
    front.push(line([lerp(gr0[0], gr1[0], 0.14) - 0.01, lerp(gr0[1], gr1[1], 0.14)], [lerp(gr0[0], gr1[0], 0.82) - 0.01, lerp(gr0[1], gr1[1], 0.82)], 0.011, plateLight, 0.85));
    front.push(line([lerp(gr0[0], gr1[0], 0.84), lerp(gr0[1], gr1[1], 0.84)], [lerp(gr0[0], gr1[0], 0.96), lerp(gr0[1], gr1[1], 0.96)], limbW * 1.5, armorTrim, 0.28 * glowPulse));
    front.push(line([lerp(gr0[0], gr1[0], 0.84), lerp(gr0[1], gr1[1], 0.84)], [lerp(gr0[0], gr1[0], 0.96), lerp(gr0[1], gr1[1], 0.96)], limbW * 1.12, armorTrim));
    const kdx = legA.a[0] - legA.k[0];
    const kdy = legA.a[1] - legA.k[1];
    const klen = Math.hypot(kdx, kdy) || 1;
    const kux: Pt = [kdx / klen, kdy / klen];
    const kpx: Pt = [-kux[1], kux[0]];
    const kc = legA.k;
    const kR = limbW * 1.55;
    const kTop: Pt = [kc[0] - kux[0] * kR, kc[1] - kux[1] * kR];
    const kBot: Pt = [kc[0] + kux[0] * kR * 1.18, kc[1] + kux[1] * kR * 1.18];
    const kL: Pt = [kc[0] - kpx[0] * kR * 1.02, kc[1] - kpx[1] * kR * 1.02];
    const kRt: Pt = [kc[0] + kpx[0] * kR * 1.02, kc[1] + kpx[1] * kR * 1.02];
    front.push(`<path d="M ${n(kTop[0])} ${n(kTop[1])} Q ${n(kRt[0])} ${n(kRt[1])} ${n(kBot[0])} ${n(kBot[1])} Q ${n(kL[0])} ${n(kL[1])} ${n(kTop[0])} ${n(kTop[1])} Z" fill="${plateFill}" stroke="${ink}" stroke-width="${n(aow * 2.2)}" stroke-linejoin="round"/>`);
    front.push(`<path d="M ${n(kTop[0])} ${n(kTop[1])} Q ${n(kL[0])} ${n(kL[1])} ${n(kBot[0])} ${n(kBot[1])} Q ${n(kc[0])} ${n(kc[1])} ${n(kTop[0])} ${n(kTop[1])} Z" fill="${plateLight}" opacity=".85"/>`);
    front.push(gemAt(kc, limbW * 0.5, armorTrim, armorGem, aow * 1.4));
  }
  if (style === "blocky") {
    front.push(`<g transform="translate(${n(legA.a[0])} ${n(legA.a[1])})"><rect x="${n(-limbW * 0.5)}" y="${n(-0.01)}" width="${n(limbW * 1.5)}" height="${n(m.foot * 0.5)}" rx="${n(limbW * 0.16)}" fill="${spec.accent}" stroke="${ink}" stroke-width="${n(ow)}"/></g>`);
  } else if (style !== "stick") {
    // Armored fighters wear steel sabatons with a lit toe and an accent cuff.
    front.push(limbDraw(legA.a, legA.toe, limbW * 0.95, armored ? plateDark : spec.accent, true));
    if (armored) {
      front.push(line([lerp(legA.a[0], legA.toe[0], 0.3), lerp(legA.a[1], legA.toe[1], 0.3) - 0.008], [lerp(legA.a[0], legA.toe[0], 0.82), lerp(legA.a[1], legA.toe[1], 0.82) - 0.008], 0.011, plateLight, 0.8));
      front.push(line([legA.a[0], legA.a[1] - 0.004], [lerp(legA.a[0], legA.toe[0], 0.2), lerp(legA.a[1], legA.toe[1], 0.2) - 0.004], limbW * 1.5, armorTrim, 0.28 * glowPulse));
      front.push(line([legA.a[0], legA.a[1] - 0.004], [lerp(legA.a[0], legA.toe[0], 0.2), lerp(legA.a[1], legA.toe[1], 0.2) - 0.004], limbW * 1.14, armorTrim));
    }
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
  const faceTurn = 0.24 + clamp(pose.head * 0.4, -0.12, 0.12);
  headParts.push(faceMarkup(pose.expr, r, spec, style, mouthOpen, speaking, blink, faceTurn));
  if (armored) {
    // Open-face horned helm: cheek guards, steel dome with a lit side, brow trim, flowing plume, horns and a gem.
    const hr = r * 1.1;
    // Hair spills from under the helm: a flowing mass behind the head and two locks framing the face.
    const hs = hairSway * hr * 0.14;
    headParts.push(`<path d="M ${n(-hr * 0.95)} ${n(-hr * 0.15)} C ${n(-hr * 1.6)} ${n(hr * 0.1 + hs * 0.4)} ${n(-hr * 1.9)} ${n(hr * 0.56 + hs)} ${n(-hr * 1.66)} ${n(hr * 1.06 + hs)} C ${n(-hr * 1.55)} ${n(hr * 1.05 + hs * 0.7)} ${n(-hr * 1.3)} ${n(hr * 1.2 + hs * 0.6)} ${n(-hr * 1.05)} ${n(hr * 1.02 + hs * 0.4)} C ${n(-hr * 0.9)} ${n(hr * 0.7)} ${n(-hr * 0.78)} ${n(hr * 0.3)} ${n(-hr * 0.72)} ${n(-hr * 0.1)} Z" fill="${paint(dim(spec.hair, 0.86))}" stroke="${ink}" stroke-width="${n(aow * 2)}" stroke-linejoin="round"/>`);
    headParts.push(`<path d="M ${n(-hr * 1.52)} ${n(hr * 0.36 + hs * 0.6)} C ${n(-hr * 1.72)} ${n(hr * 0.68 + hs * 0.8)} ${n(-hr * 1.72)} ${n(hr * 0.95 + hs)} ${n(-hr * 1.55)} ${n(hr * 1.12 + hs)}" fill="none" stroke="${paint(spec.hair)}" stroke-width="${n(hr * 0.1)}" stroke-linecap="round" opacity=".85"/>`);
    headParts.push(`<path d="M ${n(-hr * 0.74)} ${n(-hr * 0.12)} C ${n(-hr * 0.9)} ${n(hr * 0.26)} ${n(-hr * 0.86)} ${n(hr * 0.58)} ${n(-hr * 0.64)} ${n(hr * 0.76)} C ${n(-hr * 0.57)} ${n(hr * 0.44)} ${n(-hr * 0.54)} ${n(hr * 0.16)} ${n(-hr * 0.46)} ${n(-hr * 0.08)} Z" fill="${paint(spec.hair)}" stroke="${ink}" stroke-width="${n(aow * 1.8)}" stroke-linejoin="round"/>`);
    headParts.push(`<path d="M ${n(hr * 0.72)} ${n(-hr * 0.12)} C ${n(hr * 0.88)} ${n(hr * 0.26)} ${n(hr * 0.84)} ${n(hr * 0.58)} ${n(hr * 0.62)} ${n(hr * 0.74)} C ${n(hr * 0.57)} ${n(hr * 0.44)} ${n(hr * 0.54)} ${n(hr * 0.16)} ${n(hr * 0.46)} ${n(-hr * 0.08)} Z" fill="${paint(dim(spec.hair, 0.86))}" stroke="${ink}" stroke-width="${n(aow * 1.8)}" stroke-linejoin="round"/>`);
    headParts.push(`<path d="M ${n(-hr * 1.08)} ${n(-hr * 0.12)} L ${n(-hr * 1.2)} ${n(hr * 0.62)} L ${n(-hr * 0.84)} ${n(hr * 0.5)} L ${n(-hr * 0.8)} ${n(-hr * 0.16)} Z" fill="${plateFill}" stroke="${ink}" stroke-width="${n(aow * 2.1)}" stroke-linejoin="round"/>`);
    headParts.push(`<path d="M ${n(hr * 1.04)} ${n(-hr * 0.12)} L ${n(hr * 1.1)} ${n(hr * 0.5)} L ${n(hr * 0.82)} ${n(hr * 0.44)} L ${n(hr * 0.76)} ${n(-hr * 0.16)} Z" fill="${shade(plateMid, 0.86)}" stroke="${ink}" stroke-width="${n(aow * 2.1)}" stroke-linejoin="round"/>`);
    headParts.push(`<path d="M ${n(-hr * 1.1)} ${n(-hr * 0.14)} C ${n(-hr * 1.18)} ${n(-hr * 1.1)} ${n(-hr * 0.7)} ${n(-hr * 1.62)} ${n(0)} ${n(-hr * 1.62)} C ${n(hr * 0.78)} ${n(-hr * 1.62)} ${n(hr * 1.28)} ${n(-hr * 1.05)} ${n(hr * 1.2)} ${n(-hr * 0.2)} L ${n(hr * 0.82)} ${n(-hr * 0.3)} L ${n(hr * 0.3)} ${n(-hr * 0.44)} L ${n(0)} ${n(-hr * 0.34)} L ${n(-hr * 0.34)} ${n(-hr * 0.44)} L ${n(-hr * 0.82)} ${n(-hr * 0.3)} Z" fill="${plateFill}" stroke="${ink}" stroke-width="${n(aow * 2.3)}" stroke-linejoin="round"/>`);
    headParts.push(`<path d="M ${n(-hr * 0.82)} ${n(-hr * 0.62)} C ${n(-hr * 0.6)} ${n(-hr * 1.15)} ${n(-hr * 0.22)} ${n(-hr * 1.42)} ${n(hr * 0.1)} ${n(-hr * 1.4)} C ${n(-hr * 0.22)} ${n(-hr * 1.2)} ${n(-hr * 0.48)} ${n(-hr * 0.92)} ${n(-hr * 0.6)} ${n(-hr * 0.55)} Z" fill="${plateLight}" opacity=".95"/>`);
    headParts.push(`<path d="M ${n(hr * 0.05)} ${n(-hr * 1.58)} Q ${n(hr * 0.2)} ${n(-hr * 0.95)} ${n(hr * 0.02)} ${n(-hr * 0.5)}" fill="none" stroke="${plateDark}" stroke-width="${n(hr * 0.14)}" stroke-linecap="round"/>`);
    headParts.push(`<path d="M ${n(hr * 0.05)} ${n(-hr * 1.5)} Q ${n(hr * 0.17)} ${n(-hr * 0.95)} ${n(hr * 0.02)} ${n(-hr * 0.55)}" fill="none" stroke="${plateLight}" stroke-width="${n(hr * 0.055)}" stroke-linecap="round" opacity=".8"/>`);
    headParts.push(`<path d="M ${n(-hr * 0.86)} ${n(-hr * 0.3)} L ${n(-hr * 0.34)} ${n(-hr * 0.44)} L ${n(0)} ${n(-hr * 0.34)} L ${n(hr * 0.3)} ${n(-hr * 0.44)} L ${n(hr * 0.84)} ${n(-hr * 0.3)}" fill="none" stroke="${armorTrim}" stroke-width="${n(hr * 0.32)}" stroke-linejoin="round" stroke-linecap="round" opacity="${n(0.5 * glowPulse)}"/>`);
    headParts.push(`<path d="M ${n(-hr * 0.86)} ${n(-hr * 0.3)} L ${n(-hr * 0.34)} ${n(-hr * 0.44)} L ${n(0)} ${n(-hr * 0.34)} L ${n(hr * 0.3)} ${n(-hr * 0.44)} L ${n(hr * 0.84)} ${n(-hr * 0.3)}" fill="none" stroke="${armorTrim}" stroke-width="${n(hr * 0.13)}" stroke-linejoin="round" stroke-linecap="round"/>`);
    headParts.push(`<circle cx="${n(-hr * 0.55)}" cy="${n(-hr * 0.56)}" r="${n(hr * 0.07)}" fill="${plateDeep}"/><circle cx="${n(hr * 0.55)}" cy="${n(-hr * 0.56)}" r="${n(hr * 0.07)}" fill="${plateDeep}"/>`);
    // Plume sweeps back from the crown and sways a little.
    const psway = Math.sin(o.t * 4 + o.phase) * hr * 0.16;
    headParts.push(`<path d="M ${n(-hr * 0.12)} ${n(-hr * 1.5)} C ${n(-hr * 0.55)} ${n(-hr * 2.1 + psway * 0.4)} ${n(-hr * 1.3)} ${n(-hr * 1.95 + psway)} ${n(-hr * 1.75)} ${n(-hr * 1.45 + psway)} C ${n(-hr * 1.2)} ${n(-hr * 1.62 + psway * 0.6)} ${n(-hr * 0.62)} ${n(-hr * 1.62 + psway * 0.3)} ${n(-hr * 0.34)} ${n(-hr * 1.28)} Z" fill="${armorTrim}" stroke="${ink}" stroke-width="${n(aow * 2.1)}" stroke-linejoin="round"/>`);
    headParts.push(`<path d="M ${n(-hr * 0.3)} ${n(-hr * 1.42)} C ${n(-hr * 0.7)} ${n(-hr * 1.8 + psway * 0.4)} ${n(-hr * 1.2)} ${n(-hr * 1.72 + psway)} ${n(-hr * 1.55)} ${n(-hr * 1.5 + psway)}" fill="none" stroke="${armorGem}" stroke-width="${n(hr * 0.32)}" stroke-linecap="round" opacity="${n(0.42 * glowPulse)}"/>`);
    headParts.push(`<path d="M ${n(-hr * 0.3)} ${n(-hr * 1.42)} C ${n(-hr * 0.7)} ${n(-hr * 1.8 + psway * 0.4)} ${n(-hr * 1.2)} ${n(-hr * 1.72 + psway)} ${n(-hr * 1.55)} ${n(-hr * 1.5 + psway)}" fill="none" stroke="${armorGem}" stroke-width="${n(hr * 0.09)}" stroke-linecap="round" opacity=".85"/>`);
    // Curved steel horns on both sides, with a growth line each.
    for (const side of [-1, 1]) {
      headParts.push(`<path d="M ${n(side * hr * 0.88)} ${n(-hr * 0.85)} C ${n(side * hr * 1.35)} ${n(-hr * 1.05)} ${n(side * hr * 1.62)} ${n(-hr * 1.45)} ${n(side * hr * 1.38)} ${n(-hr * 1.98)} C ${n(side * hr * 1.28)} ${n(-hr * 1.5)} ${n(side * hr * 1.02)} ${n(-hr * 1.22)} ${n(side * hr * 0.72)} ${n(-hr * 1.1)} Z" fill="${side < 0 ? plateLight : shade(plateLight, 0.86)}" stroke="${ink}" stroke-width="${n(aow * 2.2)}" stroke-linejoin="round"/>`);
      headParts.push(`<path d="M ${n(side * hr * 1.16)} ${n(-hr * 1.28)} Q ${n(side * hr * 1.22)} ${n(-hr * 1.34)} ${n(side * hr * 1.3)} ${n(-hr * 1.36)}" fill="none" stroke="${plateDark}" stroke-width="${n(hr * 0.08)}" stroke-linecap="round"/>`);
    }
    headParts.push(gemAt([hr * 0.03, -hr * 0.84], hr * 0.17, armorTrim, armorGem, aow * 1.7));
    // Helm crest varies by armor style so each fighter reads as a different silhouette.
    if (armorStyle === "scale") {
      for (let i = 0; i < 4; i += 1) {
        const fx = -hr * (0.35 + i * 0.24);
        const fh = hr * (0.42 - i * 0.06);
        headParts.push(`<path d="M ${n(fx + hr * 0.2)} ${n(-hr * 1.52)} L ${n(fx - hr * 0.06)} ${n(-hr * 1.52 - fh)} L ${n(fx - hr * 0.24)} ${n(-hr * 1.48)} Z" fill="${plateDark}" stroke="${ink}" stroke-width="${n(aow * 1.9)}" stroke-linejoin="round"/>`);
      }
    } else if (armorStyle === "crystal") {
      for (const side of [-1, 1]) {
        headParts.push(`<path d="M ${n(side * hr * 0.6)} ${n(-hr * 1.36)} L ${n(side * hr * 1.05)} ${n(-hr * 2.15)} L ${n(side * hr * 1.18)} ${n(-hr * 1.22)} Z" fill="${side < 0 ? plateLight : plateMid}" stroke="${ink}" stroke-width="${n(aow * 2.1)}" stroke-linejoin="round"/>`);
        headParts.push(`<path d="M ${n(side * hr * 0.74)} ${n(-hr * 1.4)} L ${n(side * hr * 1.03)} ${n(-hr * 1.95)}" fill="none" stroke="${armorGem}" stroke-width=".012" opacity="${n(0.8 * glowPulse)}"/>`);
      }
    } else if (armorStyle === "rune") {
      const halo = 0.75 + 0.25 * Math.sin(o.t * 3 + o.phase);
      headParts.push(`<ellipse cx="0" cy="${n(-hr * 2.05)}" rx="${n(hr * 0.72)}" ry="${n(hr * 0.24)}" fill="none" stroke="${armorGem}" stroke-width="${n(hr * 0.1)}" opacity="${n(0.75 * halo)}"/>`);
      headParts.push(`<ellipse cx="0" cy="${n(-hr * 2.05)}" rx="${n(hr * 0.95)}" ry="${n(hr * 0.33)}" fill="none" stroke="${armorTrim}" stroke-width=".013" opacity="${n(0.55 * halo)}" stroke-dasharray=".04 .05"/>`);
    }
  }
  if (style !== "stick" && style !== "fight") {
    // Soft cel shading on the jaw and under the fringe gives the face more depth.
    headParts.push(`<path d="M ${n(-0.62 * r)} ${n(0.58 * r)} Q ${n(0)} ${n(0.9 * r)} ${n(0.6 * r)} ${n(0.54 * r)}" fill="none" stroke="${ink}" stroke-opacity=".12" stroke-width="${n(0.11 * r)}" stroke-linecap="round"/>`);
    headParts.push(`<path d="M ${n(-0.8 * r)} ${n(-0.36 * r)} Q ${n(0)} ${n(-0.6 * r)} ${n(0.8 * r)} ${n(-0.38 * r)}" fill="none" stroke="${ink}" stroke-opacity=".1" stroke-width="${n(0.13 * r)}" stroke-linecap="round"/>`);
    headParts.push(hairFrontMarkup(spec.hairStyle, r, paint(spec.hair), ink, ow, palette.highlight, hairSway));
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
    // Steel bracer from elbow to wrist: flared cuff, lit edge and a bright wrist band.
    const br0: Pt = [lerp(armA.e[0], armA.h[0], 0.22), lerp(armA.e[1], armA.h[1], 0.22)];
    const br1: Pt = [lerp(armA.e[0], armA.h[0], 0.92), lerp(armA.e[1], armA.h[1], 0.92)];
    front.push(line(br0, br1, limbW * 1.46 + aow * 2.1, ink) + line(br0, br1, limbW * 1.46, plateFill));
    const cuff0: Pt = [lerp(armA.e[0], armA.h[0], 0.12), lerp(armA.e[1], armA.h[1], 0.12)];
    // Steel rerebrace on the upper arm with a lit ridge, so the whole arm reads as armored.
    const ur0: Pt = [lerp(shA[0], armA.e[0], 0.2), lerp(shA[1], armA.e[1], 0.2)];
    const ur1: Pt = [lerp(shA[0], armA.e[0], 0.94), lerp(shA[1], armA.e[1], 0.94)];
    front.push(line(ur0, ur1, limbW * 1.36 + aow * 2.1, ink) + line(ur0, ur1, limbW * 1.36, plateFill));
    front.push(line([lerp(ur0[0], ur1[0], 0.1) - 0.008, lerp(ur0[1], ur1[1], 0.1)], [lerp(ur0[0], ur1[0], 0.86) - 0.008, lerp(ur0[1], ur1[1], 0.86)], 0.011, plateLight, 0.8));
    front.push(line(cuff0, br0, limbW * 1.74 + aow * 2, ink) + line(cuff0, br0, limbW * 1.74, plateDark));
    front.push(line([lerp(br0[0], br1[0], 0.14) - 0.008, lerp(br0[1], br1[1], 0.14)], [lerp(br0[0], br1[0], 0.8) - 0.008, lerp(br0[1], br1[1], 0.8)], 0.011, plateLight, 0.85));
    front.push(line([lerp(br0[0], br1[0], 0.82), lerp(br0[1], br1[1], 0.82)], [lerp(br0[0], br1[0], 0.95), lerp(br0[1], br1[1], 0.95)], limbW * 1.5, armorTrim, 0.28 * glowPulse));
    front.push(line([lerp(br0[0], br1[0], 0.82), lerp(br0[1], br1[1], 0.82)], [lerp(br0[0], br1[0], 0.95), lerp(br0[1], br1[1], 0.95)], limbW * 1.14, armorTrim));
  }
  if (style === "fight") {
    front.push(`<circle cx="${n(armA.h[0])}" cy="${n(armA.h[1])}" r="${n(limbW * 1.22)}" fill="${armored ? plateMid : spec.accent}" stroke="${ink}" stroke-width="${n(armored ? aow * 2 : ow * 1.3)}"/>`);
    if (armored) {
      // Steel gauntlet with a knuckle highlight and a bright gem on the back of the hand.
      front.push(`<ellipse cx="${n(armA.h[0] - limbW * 0.3)}" cy="${n(armA.h[1] - limbW * 0.34)}" rx="${n(limbW * 0.46)}" ry="${n(limbW * 0.34)}" fill="${plateLight}" opacity=".9"/>`);
      front.push(gemAt([armA.h[0] + limbW * 0.05, armA.h[1] + limbW * 0.05], limbW * 0.45, armorTrim, armorGem, aow * 1.3));
    }
  } else if (style !== "stick") {
    front.push(`<circle cx="${n(armA.h[0])}" cy="${n(armA.h[1])}" r="${n(limbW * 0.5)}" fill="${spec.skin}" stroke="${ink}" stroke-width="${n(ow)}"/>`);
    // Cuff accent at the wrist.
    front.push(line([lerp(armA.e[0], armA.h[0], 0.86), lerp(armA.e[1], armA.h[1], 0.86)], [lerp(armA.e[0], armA.h[0], 0.94), lerp(armA.e[1], armA.h[1], 0.94)], limbW * 0.92, spec.accent));
  }

  // Layered steel pauldron with a spike, bright rim and diamond gem covers the near shoulder.
  if (armored) {
    const pc: Pt = [shA[0] + perp[0] * 0.04 - up[0] * 0.002, shA[1] + perp[1] * 0.04 - up[1] * 0.002];
    front.push(
      `<g transform="translate(${n(pc[0])} ${n(pc[1])}) rotate(${n(leanDeg)}) scale(0.92)">` +
        `<polygon points="${pp(0.02, -0.07)} ${pp(0.13, -0.175)} ${pp(0.085, -0.045)}" fill="${armorTrim}" stroke="${ink}" stroke-width="${n(aow * 2.1)}" stroke-linejoin="round"/>` +
        `<path d="M ${pp(-0.072, 0.02)} Q ${pp(0.0, 0.062)} ${pp(0.082, 0.02)} L ${pp(0.07, 0.068)} Q ${pp(0.0, 0.108)} ${pp(-0.062, 0.066)} Z" fill="${plateDark}" stroke="${ink}" stroke-width="${n(aow * 2)}" stroke-linejoin="round"/>` +
        `<path d="M ${pp(-0.078, 0.03)} C ${pp(-0.086, -0.045)} ${pp(-0.05, -0.09)} ${pp(0.004, -0.09)} C ${pp(0.06, -0.09)} ${pp(0.094, -0.04)} ${pp(0.088, 0.03)} L ${pp(0.068, 0.056)} L ${pp(0.03, 0.032)} L ${pp(-0.022, 0.038)} L ${pp(-0.058, 0.06)} Z" fill="${plateFill}" stroke="${ink}" stroke-width="${n(aow * 2.2)}" stroke-linejoin="round"/>` +
        `<path d="M ${pp(-0.062, -0.03)} C ${pp(-0.046, -0.07)} ${pp(-0.012, -0.082)} ${pp(0.02, -0.078)} C ${pp(-0.006, -0.062)} ${pp(-0.034, -0.048)} ${pp(-0.046, -0.024)} Z" fill="${plateLight}" opacity=".9"/>` +
        `<path d="M ${pp(-0.07, 0.03)} Q ${pp(0.004, 0.07)} ${pp(0.08, 0.03)}" fill="none" stroke="${armorTrim}" stroke-width=".042" stroke-linecap="round" opacity="${n(0.45 * glowPulse)}"/>` +
        `<path d="M ${pp(-0.07, 0.03)} Q ${pp(0.004, 0.07)} ${pp(0.08, 0.03)}" fill="none" stroke="${armorTrim}" stroke-width=".018" stroke-linecap="round"/>` +
        gemAt([0.002, -0.022], 0.026, armorTrim, armorGem, aow * 1.5) +
        `</g>`,
    );
  }

  // The carried shield sits over the body on the off arm.
  if (shieldOn) front.push(shieldMarkup());
  // Aura, slash, shield and dust effects (in body space so they follow the owner).
  const fx: string[] = [];
  fx.push(...weaponFx);
  if (pose.aura > 0.01) {
    const pulse = 1 + 0.07 * Math.sin(o.t * 11);
    fx.push(`<circle cx="0" cy="${n(-0.42)}" r="${n(0.46 * pulse)}" fill="none" stroke="${palette.highlight}" stroke-width=".011" opacity="${n(0.34 * pose.aura)}"/>`);
  }
  if (pose.blockGlow > 0.01) {
    if (shieldOn) {
      // Carried shield block: the glow and clash sparks sit on the shield face, not a floating guard glow.
      const gx = shieldFace[0];
      const gy = shieldFace[1];
      const other = clashPal && clashPal !== elemPal ? clashPal : elemPal;
      fx.push(`<circle cx="${n(gx)}" cy="${n(gy)}" r="${n(0.155 + 0.01 * Math.sin(o.t * 18))}" fill="none" stroke="${palette.highlight}" stroke-width=".016" opacity="${n(0.85 * pose.blockGlow)}"/>`);
      if (elemPal) {
        for (let i = 0; i < 10; i += 1) {
          const a = (i / 10) * TAU + o.t * 3;
          const r0 = 0.12;
          const r1 = (i % 2 === 0 ? 0.26 : 0.2) * (0.75 + 0.25 * pose.blockGlow);
          const pal = other && i % 2 === 1 ? other : elemPal;
          const p0: Pt = [gx + Math.cos(a) * r0, gy + Math.sin(a) * r0];
          const p1: Pt = [gx + Math.cos(a) * r1, gy + Math.sin(a) * r1];
          fx.push(line(p0, p1, 0.024, ink, pose.blockGlow));
          fx.push(line(p0, p1, 0.015, i % 2 === 0 ? elemPal.bright : pal.main, pose.blockGlow));
        }
      }
    } else {
    // A block holds the weapon or fist in front; the clash glow sits on it.
    const guard: Pt = style === "fight" && weaponTip ? weaponTip : [armA.h[0] + 0.1, armA.h[1] - 0.02];
    const bx = guard[0];
    const by = guard[1];
    fx.push(`<circle cx="${n(bx)}" cy="${n(by)}" r="${n(0.17)}" fill="url(#rigAura)" opacity="${n(0.7 * pose.blockGlow)}"/>`);
    fx.push(`<circle cx="${n(bx)}" cy="${n(by)}" r="${n(0.15 + 0.01 * Math.sin(o.t * 18))}" fill="none" stroke="${palette.highlight}" stroke-width=".013" opacity="${n(0.6 * pose.blockGlow)}"/>`);
    if (style === "fight" && elemPal) {
      // Elemental shield: a kite shield in the fighter's element color that snaps up for blocks.
      const shieldPal = clashPal && clashPal !== elemPal ? clashPal : elemPal;
      const shPulse = 0.72 + 0.28 * pose.blockGlow;
      const sx = bx + 0.06;
      const sy = by + 0.03;
      const swd = 0.14 * shPulse;
      const sht = 0.2 * shPulse;
      const shieldPath = `M ${n(sx)} ${n(sy - sht)} Q ${n(sx + swd)} ${n(sy - sht * 0.8)} ${n(sx + swd)} ${n(sy - sht * 0.1)} Q ${n(sx + swd * 0.82)} ${n(sy + sht * 0.55)} ${n(sx)} ${n(sy + sht)} Q ${n(sx - swd * 0.82)} ${n(sy + sht * 0.55)} ${n(sx - swd)} ${n(sy - sht * 0.1)} Q ${n(sx - swd)} ${n(sy - sht * 0.8)} ${n(sx)} ${n(sy - sht)} Z`;
      fx.push(`<path d="${shieldPath}" fill="${shieldPal.main}" fill-opacity=".92" stroke="${ink}" stroke-width=".02" stroke-linejoin="round" opacity="${n(0.96 * pose.blockGlow)}"/>`);
      fx.push(`<path d="${shieldPath}" fill="none" stroke="${shieldPal.bright}" stroke-width=".013" stroke-linejoin="round" opacity="${n(pose.blockGlow)}"/>`);
      fx.push(`<path d="M ${n(sx)} ${n(sy - sht * 0.92)} L ${n(sx)} ${n(sy + sht * 0.9)}" stroke="${ink}" stroke-width=".012" opacity="${n(0.5 * pose.blockGlow)}"/>`);
      fx.push(`<circle cx="${n(sx)}" cy="${n(sy - sht * 0.1)}" r="${n(0.036)}" fill="${shieldPal.glow}" stroke="${ink}" stroke-width=".016"/>`);
      fx.push(`<circle cx="${n(sx - 0.008)}" cy="${n(sy - sht * 0.1 - 0.008)}" r="${n(0.012)}" fill="#ffffff" opacity=".85"/>`);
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
  }
  // Big final knockout shockwave: expanding rings and bright speed rays at the blow.
  if (pose.shock > 0.01) {
    const shockPal = clashPal && clashPal !== elemPal ? clashPal : elemPal;
    const so: Pt = style === "fight" && weaponTip ? weaponTip : [armA.h[0] + 0.08, armA.h[1] - 0.08];
    const grow = 1 - pose.shock;
    for (let i = 0; i < 2; i += 1) {
      const rr = 0.14 + grow * 0.46 + i * 0.09;
      fx.push(`<circle cx="${n(so[0])}" cy="${n(so[1])}" r="${n(rr)}" fill="none" stroke="${i === 0 ? palette.highlight : shockPal ? shockPal.bright : palette.accent}" stroke-width="${n(0.026 - i * 0.008)}" opacity="${n(pose.shock * (i === 0 ? 0.85 : 0.5))}"/>`);
    }
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * TAU + o.t * 0.4;
      const r0 = 0.16 + grow * 0.2;
      const r1 = r0 + (i % 2 === 0 ? 0.26 : 0.16) * pose.shock;
      fx.push(line([so[0] + Math.cos(a) * r0, so[1] + Math.sin(a) * r0], [so[0] + Math.cos(a) * r1, so[1] + Math.sin(a) * r1], i % 2 === 0 ? 0.02 : 0.012, i % 2 === 0 ? palette.highlight : shockPal ? shockPal.main : palette.accent, pose.shock));
    }
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU;
      const dx = so[0] + Math.cos(a) * (0.2 + grow * 0.3);
      const dy = so[1] + Math.sin(a) * (0.2 + grow * 0.3);
      fx.push(`<circle cx="${n(dx)}" cy="${n(dy)}" r="${n(0.02 * pose.shock + 0.006)}" fill="${palette.highlight}" opacity="${n(pose.shock)}"/>`);
    }
  }
  // Hit spark at the point of contact: weapon tip when a fighter holds a weapon, else hand or foot.
  if (pose.spark > 0.01) {
    const onFoot = pose.sparkLeg > 0.5;
    // The attacker sparks at the blade tip; the defender sparks on the chest where the blow lands.
    const chest: Pt = [shoulder[0] + up[0] * 0.1, shoulder[1] + up[1] * 0.1];
    const defenderHit = style === "fight" && actor.action === "fight" && spec.role === "rival";
    // Sparks and red splashes land on the shield face while a carried shield blocks a blow.
    const shieldHit = shieldOn && pose.blockGlow > 0.05;
    const origin: Pt = shieldHit ? shieldFace : defenderHit ? chest : style === "fight" && weaponTip ? weaponTip : onFoot ? legA.toe : armA.h;
    // A shield block keeps the burst compact so the shield face stays readable under the sparks.
    const pulse = (0.78 + 0.42 * pose.spark) * (shieldHit ? 0.62 : 1);
    const mine = style === "fight" && elemPal ? elemPal : null;
    // A quick contact shock ring and a white flash sell the force of every landed hit or clash.
    const ringR = 0.1 + (1 - pose.spark) * 0.26;
    fx.push(`<circle cx="${n(origin[0])}" cy="${n(origin[1])}" r="${n(ringR)}" fill="none" stroke="${palette.highlight}" stroke-width=".022" opacity="${n(0.55 * pose.spark)}"/>`);
    fx.push(`<circle cx="${n(origin[0])}" cy="${n(origin[1])}" r="${n(ringR * 0.68)}" fill="none" stroke="${mine ? mine.bright : palette.accent}" stroke-width=".014" opacity="${n(0.75 * pose.spark)}"/>`);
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
  // Cartoon red impact splash: sharp streaks and droplets flung out from the blow, fading fast.
  // No puddles: every drop flies out and vanishes within about 0.3 seconds.
  if (pose.splash > 0.01 && pose.splashSize > 0.01) {
    const onFoot = pose.sparkLeg > 0.5;
    const chest: Pt = [shoulder[0] + up[0] * 0.1, shoulder[1] + up[1] * 0.1];
    const defenderHit = style === "fight" && actor.action === "fight" && spec.role === "rival";
    // Sparks and red splashes land on the shield face while a carried shield blocks a blow.
    const shieldHit = shieldOn && pose.blockGlow > 0.05;
    const origin: Pt = shieldHit ? shieldFace : defenderHit ? chest : style === "fight" && weaponTip ? weaponTip : onFoot ? legA.toe : armA.h;
    const fade = pose.splash;
    const grow = 1 - fade;
    const scale = 0.55 + 0.65 * pose.splashSize;
    const redDeep = "#6d0b18";
    const redMain = "#d92136";
    const redLight = "#ff6b6b";
    // Red streaks thrown outward; they move out and shorten as the splash fades.
    const dirs = [-2.74, -2.12, -1.56, -0.98, -0.4, 0.2, 2.94];
    for (let i = 0; i < dirs.length; i += 1) {
      const a = dirs[i] + (i % 2 === 0 ? -0.06 : 0.07);
      const cs = Math.cos(a);
      const sn = Math.sin(a);
      const r0 = (0.045 + 0.16 * grow) * scale;
      const alive = 1 - 0.55 * grow;
      const len = (0.15 + 0.11 * pose.splashSize) * (i % 2 === 0 ? 1 : 0.72) * alive * scale;
      const w = (0.016 + 0.016 * pose.splashSize) * alive * scale;
      const bx = origin[0] + cs * r0;
      const by = origin[1] + sn * r0;
      const tip: Pt = [bx + cs * len, by + sn * len];
      const p1: Pt = [bx - sn * w, by + cs * w];
      const p2: Pt = [bx + sn * w, by - cs * w];
      fx.push(
        `<polygon points="${n(p1[0])},${n(p1[1])} ${n(tip[0])},${n(tip[1])} ${n(p2[0])},${n(p2[1])}" fill="${i % 3 === 0 ? redLight : redMain}" stroke="${redDeep}" stroke-width="${n(0.014 * scale)}" stroke-linejoin="round" opacity="${n(fade)}"/>`,
      );
    }
    // Small round red droplets trailing the streaks.
    for (let i = 0; i < 6; i += 1) {
      const a = -2.5 + i * 0.56 + (i % 2 === 0 ? 0.05 : -0.05);
      const d = (0.17 + 0.2 * grow + 0.05 * (i % 3)) * scale;
      const dx = origin[0] + Math.cos(a) * d;
      const dy = origin[1] + Math.sin(a) * d;
      const rr = (0.011 + 0.012 * pose.splashSize) * (0.4 + 0.6 * fade) * scale;
      fx.push(
        `<circle cx="${n(dx)}" cy="${n(dy)}" r="${n(rr)}" fill="${i % 2 === 0 ? redMain : redLight}" stroke="${redDeep}" stroke-width="${n(rr * 0.5)}" opacity="${n(fade)}"/>`,
      );
    }
    // A short red flash right on the contact point for the first instant.
    fx.push(`<circle cx="${n(origin[0])}" cy="${n(origin[1])}" r="${n(0.05 * scale * (0.5 + 0.5 * fade))}" fill="${redMain}" opacity="${n(0.55 * fade)}"/>`);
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
  if (pose.slash > 0.01 && spec.weapon) {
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
      fx.push(`<ellipse cx="${n(dx + 0.02)}" cy="${n(-0.02 - (i % 2) * 0.014)}" rx="${n(0.034 + 0.008 * i)}" ry="${n(0.012)}" fill="${palette.highlight}" opacity="${n(0.22 * pose.dust)}" stroke="${ink}" stroke-width=".01" stroke-opacity=".35"/>`);
    }
    // Small flying grit kicked up with the dust cloud.
    for (let i = 0; i < 5; i += 1) {
      const gx = -0.26 + i * 0.11;
      const gy = -0.05 - (i % 3) * 0.022 * pose.dust;
      fx.push(`<circle cx="${n(gx)}" cy="${n(gy)}" r="${n(0.009 + (i % 2) * 0.004)}" fill="${palette.highlight}" opacity="${n(0.55 * pose.dust)}"/>`);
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
  const tiltNorm = Math.atan2(Math.sin(pose.rootTilt), Math.cos(pose.rootTilt));
  const tilted = Math.abs(tiltNorm) > 0.15;
  let shadowCx = bodyCx + hipX * o.size;
  if (tilted) {
    const midPts: Pt[] = [[0, 0], headC, legA.a, legB.a, armA.h];
    let meanX = 0;
    for (const q of midPts) meanX += q[0] * cosT - q[1] * sinT;
    meanX /= midPts.length;
    shadowCx = bodyCx + facing * o.size * (hipX + meanX);
  }
  const shadowWide = 1 + Math.abs(tiltNorm) * 0.55;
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
  // Painted-place data gives the safe standing line: feet stay on the bridge deck, the boardwalk,
  // the path or the arena floor, never in water or in the air. The cast scales to match.
  const floor = PLACE_FLOORS[scene.environment] ?? { min: 0.66, max: 1.06 };
  const rawGroundFight = Math.min(layout.ground, 0.9);
  const fightGroundFrac = clamp(rawGroundFight, floor.min, floor.max);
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
  // Non-fight shots clamp the layout floor to the place: on a bridge the feet land on the deck top.
  const rawGround = fightMode ? fightGroundFrac : layout.ground;
  const placedGround = fightMode ? fightGroundFrac : clamp(layout.ground, floor.min, floor.max);
  const floorScale = rawGround > 0 ? placedGround / rawGround : 1;
  const baseSize = Math.max(1, Math.min(height * layout.size, maxByWidth, fightCap) * styleSize) * floorScale;

  // House front with a working door: only in house, school and dojo places, never in fights.
  const hasDoor = scene.entrance && !fightMode;
  const groundY = height * placedGround;
  const door = doorRect(width, height, groundY);
  const doorXf = door.cx / width;

  const flows = scene.actors.map((actor, index) => {
    let slotX = SLOTS[actor.slot] ?? 0.5;
    if (fightMode) {
      slotX = 0.5 + (slotX - 0.5) * fightPull;
      // A flying dragon spreads its wings wide, so it stands a little closer to the middle.
      const flowSpec = cast[actor.char] ?? cast[0];
      if (flowSpec?.monster === "dragon") slotX = 0.5 + (slotX - 0.5) * 0.86;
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
    // Dragons fly high on spread wings, so they are drawn a little smaller to keep the whole
    // beast, wings and horns inside the frame.
    const dragonScale = spec.monster === "dragon" && fightMode ? 0.72 : 1;
    const size = baseSize * (spec.build || 1) * METRICS[o.style].scale * dragonScale;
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

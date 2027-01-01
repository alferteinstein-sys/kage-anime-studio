import type { AnimAction } from "../types";

/** Face expression names shared by the 2D rig. */
export type FightExpr = "neutral" | "determined" | "angry" | "happy" | "surprised" | "dizzy";

/** One full body pose of a fighter. Angles are radians; limb lengths come from the rig. */
export interface Pose {
  lean: number;
  head: number;
  hipShift: number;
  bob: number;
  lift: number;
  thighA: number;
  kneeA: number;
  thighB: number;
  kneeB: number;
  armA: [number, number];
  armB: [number, number];
  expr: FightExpr;
  aura: number;
  slash: number;
  blockGlow: number;
  rootTilt: number;
  drift: number;
  dust: number;
  /** Hit spark strength 0..1, drawn at the striking limb. */
  spark: number;
  /** 1 when the spark belongs to a kick (drawn at the foot). */
  sparkLeg: number;
  /** Speed-line strength 0..1 during fast moves. */
  fast: number;
  /** 1 when the fast move is a kick (speed lines on the foot). */
  fastLeg: number;
}

export function emptyPose(): Pose {
  return {
    lean: 0.03,
    head: 0,
    hipShift: 0,
    bob: 0,
    lift: 0,
    thighA: 0.06,
    kneeA: 0.08,
    thighB: -0.05,
    kneeB: 0.05,
    armA: [0.14, 0.3],
    armB: [-0.08, 0.24],
    expr: "neutral",
    aura: 0,
    slash: 0,
    blockGlow: 0,
    rootTilt: 0,
    drift: 0,
    dust: 0,
    spark: 0,
    sparkLeg: 0,
    fast: 0,
    fastLeg: 0,
  };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/* ---------- pose library (joint angles for the stick fighter) ---------- */

type PoseSeed = Partial<Pose>;

const GUARD: PoseSeed = {
  lean: 0.1,
  head: -0.02,
  hipShift: 0,
  bob: 0.016,
  thighA: 0.32,
  kneeA: 0.42,
  thighB: -0.28,
  kneeB: 0.36,
  armA: [0.8, 1.95],
  armB: [0.5, 2.2],
  expr: "determined",
};

function makePose(seed: PoseSeed): Pose {
  return { ...emptyPose(), ...seed, spark: 0, sparkLeg: 0, fast: 0, fastLeg: 0 };
}

/** Named poses. Every pose is complete, so blending never keeps a stale limb. */
export const FIGHT_POSES: Record<string, Pose> = {
  guard: makePose(GUARD),
  windup: makePose({
    lean: -0.14,
    head: 0.04,
    hipShift: -0.04,
    bob: 0.01,
    thighA: 0.28,
    kneeA: 0.36,
    thighB: -0.34,
    kneeB: 0.42,
    armA: [-1.15, 0.9],
    armB: [0.95, 1.85],
    expr: "angry",
    drift: -0.05,
  }),
  bigWindup: makePose({
    lean: -0.24,
    head: 0.06,
    hipShift: -0.07,
    bob: 0.03,
    thighA: 0.36,
    kneeA: 0.52,
    thighB: -0.4,
    kneeB: 0.5,
    armA: [-1.4, 0.75],
    armB: [1.1, 1.6],
    expr: "angry",
    drift: -0.1,
  }),
  punch: makePose({
    lean: 0.36,
    head: 0.05,
    hipShift: 0.06,
    bob: 0.01,
    thighA: 0.52,
    kneeA: 0.36,
    thighB: -0.44,
    kneeB: 0.3,
    armA: [1.5, 0.04],
    armB: [0.12, 2.2],
    expr: "angry",
    drift: 0.38,
  }),
  kickWind: makePose({
    lean: -0.06,
    head: 0.02,
    hipShift: -0.02,
    bob: 0.02,
    thighA: 0.78,
    kneeA: 1.55,
    thighB: -0.14,
    kneeB: 0.24,
    armA: [0.9, 1.9],
    armB: [-0.55, 1.7],
    expr: "angry",
  }),
  kick: makePose({
    lean: -0.3,
    head: 0.1,
    hipShift: -0.05,
    bob: 0.01,
    lift: 0.03,
    thighA: 1.5,
    kneeA: 0.05,
    thighB: -0.16,
    kneeB: 0.16,
    armA: [2.3, 0.5],
    armB: [-1.9, 0.6],
    expr: "angry",
    drift: 0.22,
  }),
  block: makePose({
    lean: -0.06,
    head: -0.04,
    hipShift: 0,
    bob: 0.05,
    thighA: 0.42,
    kneeA: 0.8,
    thighB: -0.32,
    kneeB: 0.6,
    armA: [1.35, 1.0],
    armB: [1.05, 1.25],
    expr: "determined",
    blockGlow: 1,
    drift: -0.04,
  }),
  dodge: makePose({
    lean: -0.38,
    head: -0.15,
    hipShift: -0.1,
    bob: 0.03,
    thighA: 0.5,
    kneeA: 0.55,
    thighB: -0.05,
    kneeB: 0.5,
    armA: [0.4, 1.7],
    armB: [-0.4, 1.6],
    expr: "surprised",
    drift: -0.3,
  }),
  jump: makePose({
    lean: 0.1,
    head: 0.02,
    hipShift: 0,
    bob: 0,
    lift: 0.26,
    thighA: 0.85,
    kneeA: 1.5,
    thighB: 0.25,
    kneeB: 1.2,
    armA: [2.3, 0.3],
    armB: [-2.2, 0.3],
    expr: "determined",
    drift: 0.15,
  }),
  land: makePose({
    lean: 0.2,
    head: 0.02,
    hipShift: 0,
    bob: 0.05,
    thighA: 0.62,
    kneeA: 0.9,
    thighB: -0.1,
    kneeB: 0.7,
    armA: [0.6, 0.5],
    armB: [0.2, 0.6],
    expr: "determined",
    dust: 1,
    drift: 0.25,
  }),
  hit: makePose({
    lean: -0.42,
    head: -0.3,
    hipShift: -0.05,
    bob: 0.02,
    thighA: 0.28,
    kneeA: 0.5,
    thighB: -0.28,
    kneeB: 0.55,
    armA: [2.0, 0.4],
    armB: [-1.5, 0.6],
    expr: "surprised",
    drift: -0.16,
  }),
  fall: makePose({
    lean: 0,
    head: -0.2,
    hipShift: 0,
    bob: 0,
    lift: 0.012,
    thighA: 0.35,
    kneeA: 0.5,
    thighB: 0.12,
    kneeB: 0.7,
    armA: [2.1, 0.3],
    armB: [-1.9, 0.4],
    expr: "dizzy",
    rootTilt: -1.45,
    drift: -0.3,
  }),
  getup: makePose({
    lean: 0.3,
    head: 0.05,
    hipShift: 0,
    bob: 0.07,
    thighA: 0.8,
    kneeA: 1.25,
    thighB: 0.4,
    kneeB: 1.0,
    armA: [0.8, 0.7],
    armB: [0.4, 1.0],
    expr: "determined",
    rootTilt: -0.3,
    drift: -0.12,
  }),
  victory: makePose({
    lean: -0.05,
    head: 0.02,
    hipShift: 0,
    bob: 0.01,
    thighA: 0.16,
    kneeA: 0.16,
    thighB: -0.12,
    kneeB: 0.12,
    armA: [2.75, 0.2],
    armB: [-2.65, 0.2],
    expr: "happy",
    aura: 0.45,
  }),
};

/* ---------- easing between poses ---------- */

type Ease = "linear" | "inout" | "out" | "in" | "back";

const EASES: Record<Ease, (k: number) => number> = {
  linear: (k) => k,
  inout: (k) => k * k * (3 - 2 * k),
  out: (k) => 1 - (1 - k) * (1 - k),
  in: (k) => k * k,
  // Snap out with a small overshoot, used for punches and kicks.
  back: (k) => {
    const c = 1.35;
    const x = k - 1;
    return 1 + (c + 1) * x * x * x + c * x * x;
  },
};

function mixPose(a: Pose, b: Pose, k: number): Pose {
  return {
    lean: lerp(a.lean, b.lean, k),
    head: lerp(a.head, b.head, k),
    hipShift: lerp(a.hipShift, b.hipShift, k),
    bob: lerp(a.bob, b.bob, k),
    lift: lerp(a.lift, b.lift, k),
    thighA: lerp(a.thighA, b.thighA, k),
    kneeA: lerp(a.kneeA, b.kneeA, k),
    thighB: lerp(a.thighB, b.thighB, k),
    kneeB: lerp(a.kneeB, b.kneeB, k),
    armA: [lerp(a.armA[0], b.armA[0], k), lerp(a.armA[1], b.armA[1], k)],
    armB: [lerp(a.armB[0], b.armB[0], k), lerp(a.armB[1], b.armB[1], k)],
    expr: k < 0.5 ? a.expr : b.expr,
    aura: lerp(a.aura, b.aura, k),
    slash: lerp(a.slash, b.slash, k),
    blockGlow: lerp(a.blockGlow, b.blockGlow, k),
    rootTilt: lerp(a.rootTilt, b.rootTilt, k),
    drift: lerp(a.drift, b.drift, k),
    dust: lerp(a.dust, b.dust, k),
    spark: 0,
    sparkLeg: 0,
    fast: 0,
    fastLeg: 0,
  };
}

interface Key {
  t: number;
  pose: Pose;
  ease: Ease;
}

/** Interpolates a key list over time. Each key eases from the previous key to its own pose. */
function evalKeys(keys: Key[], t: number): Pose {
  if (keys.length === 0) return FIGHT_POSES.guard;
  if (t <= keys[0].t) return { ...keys[0].pose };
  for (let i = 1; i < keys.length; i += 1) {
    const prev = keys[i - 1];
    const next = keys[i];
    if (t <= next.t) {
      const span = Math.max(0.0001, next.t - prev.t);
      const raw = clamp((t - prev.t) / span, 0, 1);
      const k = EASES[next.ease](raw);
      return mixPose(prev.pose, next.pose, k);
    }
  }
  return { ...keys[keys.length - 1].pose };
}

/* ---------- fight choreography timeline ---------- */

type Reaction = "hit" | "block" | "knockdown";

interface Move {
  kind: string;
  dur: number;
  reaction?: Reaction;
}

interface Strike {
  start: number;
  end: number;
  impact: number;
  reaction: Reaction;
  leg: boolean;
}

interface FightScript {
  duration: number;
  attacker: Key[];
  defender: Key[];
  strikes: Strike[];
}

const M = (kind: string, dur: number, reaction?: Reaction): Move => ({ kind, dur, reaction });

/**
 * Move lists for a 4 s, 8 s and 12 s fight. Wind-ups are slow (about a third of
 * a second) and strikes are fast (3 to 4 frames at 24 fps), which is what makes
 * a cartoon punch feel like it snaps out and back.
 */
function moveList(duration: number): Move[] {
  if (duration >= 10) {
    return [
      M("guard", 0.8), M("windup", 0.42), M("punch", 0.13, "hit"), M("recover", 0.22),
      M("windup", 0.34), M("punch", 0.13, "block"), M("recover", 0.35),
      M("kickWind", 0.38), M("kick", 0.17, "hit"), M("recover", 0.3),
      M("dodge", 0.32), M("windup", 0.36), M("punch", 0.13, "hit"), M("recover", 0.3),
      M("jump", 0.42), M("punch", 0.13, "hit"), M("recover", 0.4), M("guard", 0.3),
      M("kickWind", 0.34), M("kick", 0.17, "block"), M("recover", 0.4),
      M("block", 0.35), M("windup", 0.3), M("punch", 0.13, "hit"), M("recover", 0.32),
      M("windup", 0.3), M("punch", 0.13, "hit"), M("recover", 0.25),
      M("kickWind", 0.32), M("kick", 0.17, "hit"), M("recover", 0.5), M("guard", 0.3),
      M("bigWindup", 0.6), M("punch", 0.15, "knockdown"), M("recover", 0.3), M("guard", 0.4),
    ];
  }
  if (duration >= 6) {
    return [
      M("guard", 0.5), M("windup", 0.42), M("punch", 0.13, "hit"), M("recover", 0.25),
      M("kickWind", 0.4), M("kick", 0.17, "hit"), M("recover", 0.3),
      M("dodge", 0.34), M("windup", 0.36), M("punch", 0.13, "hit"), M("recover", 0.35),
      M("block", 0.35), M("kickWind", 0.34), M("kick", 0.17, "block"), M("recover", 0.3),
      M("guard", 0.25), M("bigWindup", 0.55), M("punch", 0.15, "knockdown"), M("recover", 0.3), M("guard", 0.3),
    ];
  }
  return [
    M("guard", 0.4), M("windup", 0.4), M("punch", 0.13, "hit"), M("recover", 0.22),
    M("kickWind", 0.36), M("kick", 0.17, "block"), M("recover", 0.25),
    M("dodge", 0.32), M("windup", 0.3), M("punch", 0.13, "hit"), M("recover", 0.2), M("guard", 0.1),
  ];
}

const MOVE_POSE: Record<string, string> = {
  guard: "guard",
  recover: "guard",
  windup: "windup",
  bigWindup: "bigWindup",
  punch: "punch",
  kickWind: "kickWind",
  kick: "kick",
  dodge: "dodge",
  jump: "jump",
  land: "land",
  block: "block",
  victory: "victory",
};

const MOVE_EASE: Record<string, Ease> = {
  guard: "inout",
  recover: "inout",
  windup: "inout",
  bigWindup: "inout",
  kickWind: "inout",
  punch: "back",
  kick: "back",
  dodge: "out",
  jump: "out",
  land: "out",
  block: "out",
  victory: "out",
};

const scriptCache = new Map<number, FightScript>();

function buildScript(rawDuration: number): FightScript {
  const duration = Math.round(rawDuration);
  const cached = scriptCache.get(duration);
  if (cached) return cached;

  const moves = moveList(duration);
  const used = moves.reduce((sum, m) => sum + m.dur, 0);
  const victoryAt = Math.max(0.6, Math.min(duration - 0.35, Math.max(used + 0.05, duration - 1.0)));

  // Timeline of the attacker: one key per move, plus a guard hold and the victory pose.
  const attacker: Key[] = [{ t: 0, pose: FIGHT_POSES.guard, ease: "linear" }];
  const strikes: Strike[] = [];
  let cursor = 0;
  const pushMove = (move: Move) => {
    const start = cursor;
    const end = Math.min(duration, start + move.dur);
    if (end <= start + 0.001) return;
    const poseName = MOVE_POSE[move.kind] ?? "guard";
    const pose = FIGHT_POSES[poseName] ?? FIGHT_POSES.guard;
    attacker.push({ t: end, pose, ease: MOVE_EASE[move.kind] ?? "inout" });
    if (move.reaction && (move.kind === "punch" || move.kind === "kick")) {
      const impact = start + (end - start) * 0.85;
      strikes.push({ start, end, impact, reaction: move.reaction, leg: move.kind === "kick" });
    }
    cursor = end;
  };
  for (const move of moves) {
    if (cursor >= victoryAt - 0.02) break;
    pushMove(move);
  }
  if (victoryAt > cursor + 0.02) {
    attacker.push({ t: victoryAt, pose: FIGHT_POSES.guard, ease: "inout" });
  }
  const victoryEnd = Math.min(duration, victoryAt + Math.max(0.5, Math.min(1.0, duration - victoryAt)));
  attacker.push({ t: victoryEnd, pose: FIGHT_POSES.victory, ease: "out" });
  if (victoryEnd < duration) {
    attacker.push({ t: duration, pose: FIGHT_POSES.victory, ease: "linear" });
  }

  // Defender: reacts to each landed hit, block or knockdown, then gets back up.
  const defender: Key[] = [{ t: 0, pose: FIGHT_POSES.guard, ease: "linear" }];
  let lastT = 0;
  const addKey = (t: number, pose: Pose, ease: Ease) => {
    const at = Math.min(duration, Math.max(t, lastT + 0.02));
    defender.push({ t: at, pose, ease });
    lastT = at;
  };
  for (const strike of strikes) {
    const impact = strike.impact;
    if (strike.reaction === "block") {
      addKey(impact - 0.1, FIGHT_POSES.block, "out");
      addKey(impact + 0.22, FIGHT_POSES.block, "linear");
      addKey(impact + 0.48, FIGHT_POSES.guard, "inout");
    } else if (strike.reaction === "knockdown") {
      addKey(impact + 0.05, FIGHT_POSES.hit, "out");
      addKey(impact + 0.24, FIGHT_POSES.fall, "in");
      addKey(impact + 0.6, FIGHT_POSES.fall, "linear");
      const getupEnd = Math.min(duration - 0.05, impact + 1.62);
      const getupStart = Math.max(impact + 0.7, getupEnd - 0.55);
      if (getupStart > lastT + 0.02 && getupStart < getupEnd - 0.05) {
        addKey(getupStart, FIGHT_POSES.getup, "out");
        addKey(getupEnd, FIGHT_POSES.guard, "inout");
      }
    } else {
      addKey(impact + 0.05, FIGHT_POSES.hit, "out");
      addKey(impact + 0.28, FIGHT_POSES.hit, "linear");
      addKey(impact + 0.58, FIGHT_POSES.guard, "inout");
    }
  }
  if (lastT < duration) {
    defender.push({ t: duration, pose: defender[defender.length - 1].pose, ease: "linear" });
  }

  const script: FightScript = { duration, attacker, defender, strikes };
  scriptCache.set(duration, script);
  return script;
}

function reactAndBounce(pose: Pose, script: FightScript, t: number, phase: number, facing: 1 | -1): Pose {
  const p = { ...pose, drift: pose.drift * facing };
  // Constant fighting bounce keeps both fighters alive between the big moves.
  const bounce = Math.sin(t * 9.5 + phase);
  const sway = Math.sin(t * 4.7 + phase * 0.7);
  const loose = 1 - Math.min(1, pose.blockGlow);
  p.bob += 0.012 * bounce * loose;
  p.armA = [p.armA[0] + 0.04 * sway, p.armA[1] + 0.07 * bounce * loose];
  p.armB = [p.armB[0] - 0.03 * sway, p.armB[1] - 0.06 * bounce * loose];
  p.hipShift += 0.012 * sway * loose;
  p.lean += 0.015 * sway * loose;
  // Victory bounces happily.
  if (pose.aura > 0.01) {
    p.lift = Math.abs(Math.sin(t * 5.6 + phase)) * 0.05;
    p.armA = [p.armA[0] + 0.1 * Math.sin(t * 5.6 + phase), p.armA[1] + 0.12 * Math.sin(t * 7 + phase)];
    p.armB = [p.armB[0] - 0.1 * Math.sin(t * 5.6 + phase + 0.6), p.armB[1] - 0.12 * Math.sin(t * 7 + phase + 0.6)];
  }
  return p;
}

/** Returns the pose for one fighter at time t in a fight clip. */
export function fightPose(
  role: "attacker" | "defender",
  t: number,
  duration: number,
  phase: number,
  facing: 1 | -1,
): Pose {
  const script = buildScript(duration);
  const keys = role === "attacker" ? script.attacker : script.defender;
  const pose = reactAndBounce(evalKeys(keys, t), script, t, phase, facing);

  if (role === "attacker") {
    // Hit spark and speed lines ride on the attacker's strike windows.
    for (const strike of script.strikes) {
      if (t >= strike.start && t <= strike.end + 0.02) {
        pose.fast = clamp((t - strike.start) / Math.max(0.04, strike.impact - strike.start), 0, 1);
        pose.fastLeg = strike.leg ? 1 : 0;
      }
      const age = t - strike.impact;
      if (age >= -0.035 && age <= 0.18) {
        pose.spark = clamp(1 - Math.max(0, age) / 0.18, 0, 1);
        pose.sparkLeg = strike.leg ? 1 : 0;
      }
    }
  } else {
    // The shield glow of a block follows the block key window.
    if (pose.blockGlow > 0.05) {
      pose.blockGlow *= 0.85 + 0.15 * Math.sin(t * 30);
    }
    // The defender also sparks at each landed clash, in its own element (fire flare vs ice crystals).
    for (const strike of script.strikes) {
      const age = t - strike.impact;
      if (age >= -0.035 && age <= 0.18) {
        pose.spark = Math.max(pose.spark, clamp(1 - Math.max(0, age) / 0.18, 0, 1));
      }
    }
  }
  return pose;
}

/** Impact times (seconds) of one fight clip, used for the screen shake and flash. */
export function fightImpactTimes(duration: number): Array<{ t: number; reaction: Reaction }> {
  const script = buildScript(duration);
  return script.strikes.map((s) => ({ t: s.impact, reaction: s.reaction }));
}

/* ---------- single action clips (punch, kick, dodge, hit, getup, victory) ---------- */

interface SingleScript {
  keys: Key[];
  impacts: Array<{ t: number; leg: boolean }>;
}

const singleCache = new Map<string, SingleScript>();

function buildSingle(action: string, rawDuration: number, phase: number): SingleScript {
  const duration = Math.round(rawDuration);
  const key = `${action}|${duration}|${Math.round(phase * 10)}`;
  const cached = singleCache.get(key);
  if (cached) return cached;
  const keys: Key[] = [{ t: 0, pose: FIGHT_POSES.guard, ease: "linear" }];
  const impacts: Array<{ t: number; leg: boolean }> = [];
  const cycle = action === "kick" ? 1.6 : action === "punch" ? 1.25 : 1.5;
  const offset = ((phase % 1) + 1) % 1 * 0.4;

  if (action === "getup") {
    const total = Math.max(2, duration);
    keys.push({ t: total * 0.22, pose: FIGHT_POSES.fall, ease: "out" });
    keys.push({ t: total * 0.34, pose: FIGHT_POSES.fall, ease: "linear" });
    keys.push({ t: total * 0.58, pose: FIGHT_POSES.getup, ease: "inout" });
    keys.push({ t: total * 0.86, pose: FIGHT_POSES.guard, ease: "inout" });
    const script = { keys, impacts };
    singleCache.set(key, script);
    return script;
  }
  if (action === "victory") {
    keys.push({ t: Math.min(0.55, duration * 0.3), pose: FIGHT_POSES.victory, ease: "out" });
    const script = { keys, impacts };
    singleCache.set(key, script);
    return script;
  }

  for (let start = offset; start < duration - 0.1; start += cycle) {
    if (action === "punch" || action === "kick") {
      const wind = action === "kick" ? 0.4 : 0.32;
      const hit = action === "kick" ? 0.16 : 0.13;
      const rec = cycle - wind - hit - 0.08;
      keys.push({ t: start + wind, pose: FIGHT_POSES[action === "kick" ? "kickWind" : "windup"], ease: "inout" });
      keys.push({ t: start + wind + hit, pose: FIGHT_POSES[action], ease: "back" });
      impacts.push({ t: start + wind + hit * 0.85, leg: action === "kick" });
      keys.push({ t: start + wind + hit + rec, pose: FIGHT_POSES.guard, ease: "inout" });
      keys.push({ t: Math.min(duration, start + cycle), pose: FIGHT_POSES.guard, ease: "linear" });
    } else if (action === "dodge") {
      keys.push({ t: start + 0.22, pose: FIGHT_POSES.dodge, ease: "out" });
      keys.push({ t: start + 0.5, pose: FIGHT_POSES.dodge, ease: "linear" });
      keys.push({ t: start + 0.95, pose: FIGHT_POSES.guard, ease: "inout" });
    } else if (action === "hit") {
      keys.push({ t: start + 0.08, pose: FIGHT_POSES.hit, ease: "out" });
      keys.push({ t: start + 0.34, pose: FIGHT_POSES.hit, ease: "linear" });
      keys.push({ t: start + 0.8, pose: FIGHT_POSES.guard, ease: "inout" });
    } else {
      break;
    }
  }
  keys.push({ t: duration, pose: keys[keys.length - 1].pose, ease: "linear" });
  const script = { keys, impacts };
  singleCache.set(key, script);
  return script;
}

/** Pose for one of the single fight actions (punch, kick, dodge, hit, getup, victory). */
export function singleActionPose(
  action: AnimAction | string,
  t: number,
  duration: number,
  phase: number,
  facing: 1 | -1,
): Pose {
  const script = buildSingle(action, duration, phase);
  const pose = { ...evalKeys(script.keys, t), drift: evalKeys(script.keys, t).drift * facing };
  for (const impact of script.impacts) {
    const age = t - impact.t;
    if (t >= impact.t - 0.16 && t <= impact.t + 0.02) {
      pose.fast = 1;
      pose.fastLeg = impact.leg ? 1 : 0;
    }
    if (age >= -0.035 && age <= 0.18) {
      pose.spark = clamp(1 - Math.max(0, age) / 0.18, 0, 1);
      pose.sparkLeg = impact.leg ? 1 : 0;
    }
  }
  if (action === "victory" && pose.aura > 0.01) {
    pose.lift = Math.abs(Math.sin(t * 5.6 + phase)) * 0.05;
    pose.armA = [pose.armA[0] + 0.1 * Math.sin(t * 5.6 + phase), pose.armA[1] + 0.12 * Math.sin(t * 7 + phase)];
    pose.armB = [pose.armB[0] - 0.1 * Math.sin(t * 5.6 + phase + 0.6), pose.armB[1] - 0.12 * Math.sin(t * 7 + phase + 0.6)];
  }
  return pose;
}

/** Impact times (seconds) of a single punch or kick clip. */
export function singleActionImpacts(action: string, duration: number, phase: number): number[] {
  if (action !== "punch" && action !== "kick") return [];
  return buildSingle(action, duration, phase).impacts.map((i) => i.t);
}

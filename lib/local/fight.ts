import type { AnimAction } from "../types";
import { makeRng } from "./random";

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
  /** Shockwave strength 0..1 of a big final knockout hit. */
  shock: number;
  /** Red impact splash fade 0..1, drawn at the contact point on landed hits and clashes. */
  splash: number;
  /** Red splash size: 0 none, small for clashes, bigger for hits and largest for a knockout. */
  splashSize: number;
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
    shock: 0,
    splash: 0,
    splashSize: 0,
  };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const TAU = Math.PI * 2;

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
  // Hit snap: the instant of impact. Head whips back, back arches, the weapon arm flies out.
  hitSnap: makePose({
    lean: -0.6,
    head: -0.52,
    hipShift: 0.06,
    bob: 0.03,
    thighA: 0.42,
    kneeA: 0.6,
    thighB: -0.36,
    kneeB: 0.3,
    armA: [2.25, 0.25],
    armB: [-1.8, 0.5],
    expr: "surprised",
    dust: 0.5,
    drift: -0.08,
  }),
  // Stagger: the fighter drops back a step, knees bent, arms wide to keep balance.
  stagger: makePose({
    lean: -0.3,
    head: -0.2,
    hipShift: -0.06,
    bob: 0.06,
    thighA: 0.64,
    kneeA: 0.72,
    thighB: -0.62,
    kneeB: 0.55,
    armA: [1.7, 0.55],
    armB: [-1.25, 0.85],
    expr: "surprised",
    dust: 0.9,
    drift: -0.34,
  }),
  // Recoil: the attacker bounces off a block or a parry and pulls the weapon arm back.
  recoil: makePose({
    lean: -0.22,
    head: 0.04,
    hipShift: -0.04,
    bob: 0.04,
    thighA: 0.44,
    kneeA: 0.56,
    thighB: -0.44,
    kneeB: 0.5,
    armA: [0.45, 1.55],
    armB: [-0.55, 1.4],
    expr: "surprised",
    dust: 0.45,
    drift: -0.16,
  }),
  // Block push: braced behind the shield while the whole body slides back from the blow.
  blockPush: makePose({
    lean: -0.16,
    head: -0.06,
    hipShift: -0.03,
    bob: 0.08,
    thighA: 0.7,
    kneeA: 0.95,
    thighB: -0.5,
    kneeB: 0.75,
    armA: [0.62, 1.3],
    armB: [0.34, 2.05],
    expr: "determined",
    blockGlow: 1,
    dust: 0.85,
    drift: -0.2,
  }),
  // Rising uppercut: deep coil, then the lead arm hooks up through the target.
  uppercut: makePose({
    lean: 0.18,
    head: -0.1,
    hipShift: 0.05,
    bob: 0.02,
    lift: 0.07,
    thighA: 0.5,
    kneeA: 0.62,
    thighB: -0.4,
    kneeB: 0.24,
    armA: [2.65, 0.08],
    armB: [0.3, 1.9],
    expr: "angry",
    slash: 0.85,
    aura: 0.2,
    drift: 0.24,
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
  crouch: makePose({
    lean: 0.34,
    head: 0.04,
    hipShift: 0.02,
    bob: 0.09,
    thighA: 0.95,
    kneeA: 1.5,
    thighB: 0.4,
    kneeB: 1.3,
    armA: [-0.9, 1.0],
    armB: [0.8, 1.6],
    expr: "angry",
    drift: -0.04,
  }),
  leapStrike: makePose({
    lean: 0.46,
    head: 0.12,
    hipShift: 0.04,
    bob: 0,
    lift: 0.34,
    thighA: 0.9,
    kneeA: 1.05,
    thighB: -0.3,
    kneeB: 0.9,
    armA: [2.25, 0.25],
    armB: [-1.8, 0.5],
    expr: "angry",
    slash: 1,
    aura: 0.35,
    drift: 0.42,
  }),
  // Weapon parry: blade raised across the body to meet an incoming weapon in a clash.
  parry: makePose({
    lean: -0.08,
    head: 0.02,
    hipShift: -0.02,
    bob: 0.03,
    thighA: 0.4,
    kneeA: 0.5,
    thighB: -0.36,
    kneeB: 0.46,
    armA: [0.95, 1.45],
    armB: [0.25, 1.9],
    expr: "determined",
    blockGlow: 1,
    slash: 0.45,
    aura: 0.25,
  }),
  // Shield brace: crouched behind a raised elemental shield.
  shieldBrace: makePose({
    lean: 0.18,
    head: -0.03,
    hipShift: 0.02,
    bob: 0.08,
    thighA: 0.66,
    kneeA: 0.9,
    thighB: -0.44,
    kneeB: 0.72,
    armA: [0.55, 1.25],
    armB: [0.3, 2.0],
    expr: "determined",
    blockGlow: 1,
  }),
  lunge: makePose({
    lean: 0.5,
    head: 0.1,
    hipShift: 0.08,
    bob: 0.04,
    thighA: 0.95,
    kneeA: 0.55,
    thighB: -0.55,
    kneeB: 0.2,
    armA: [1.55, 0.03],
    armB: [-0.6, 0.8],
    expr: "angry",
    slash: 1,
    drift: 0.52,
  }),
  leapBack: makePose({
    lean: -0.25,
    head: -0.1,
    hipShift: -0.04,
    bob: 0,
    lift: 0.3,
    thighA: 0.5,
    kneeA: 1.5,
    thighB: -0.5,
    kneeB: 1.2,
    armA: [1.6, 0.6],
    armB: [-1.0, 0.6],
    expr: "surprised",
    drift: -0.34,
  }),
  // Fighting stances: low bladed crouch, high boxer guard and a wide challenger pose.
  stanceLow: makePose({
    lean: 0.2,
    head: -0.04,
    hipShift: 0.04,
    bob: 0.075,
    thighA: 0.8,
    kneeA: 1.05,
    thighB: -0.54,
    kneeB: 0.95,
    armA: [1.05, 0.75],
    armB: [-0.75, 1.45],
    expr: "determined",
  }),
  stanceHigh: makePose({
    lean: 0.04,
    head: 0.02,
    hipShift: 0,
    bob: 0.016,
    thighA: 0.3,
    kneeA: 0.34,
    thighB: -0.32,
    kneeB: 0.4,
    armA: [1.3, 1.85],
    armB: [0.78, 2.05],
    expr: "angry",
  }),
  stanceWide: makePose({
    lean: -0.05,
    head: 0,
    hipShift: 0,
    bob: 0.045,
    thighA: 0.46,
    kneeA: 0.5,
    thighB: -0.44,
    kneeB: 0.46,
    armA: [1.95, 0.9],
    armB: [-1.6, 1.0],
    expr: "determined",
  }),
  // Backflip parts: crouch, tucked spin in the air and a crouched landing.
  flipCrouch: makePose({
    lean: 0.3,
    head: -0.08,
    hipShift: 0,
    bob: 0.1,
    thighA: 0.95,
    kneeA: 1.45,
    thighB: 0.3,
    kneeB: 1.2,
    armA: [-1.2, 0.8],
    armB: [-1.4, 0.9],
    expr: "determined",
  }),
  flipAir: makePose({
    lean: 0.12,
    head: 0.06,
    hipShift: 0,
    bob: 0,
    lift: 0.5,
    thighA: 1.15,
    kneeA: 1.85,
    thighB: 1.0,
    kneeB: 1.7,
    armA: [1.35, 1.75],
    armB: [0.95, 1.9],
    expr: "determined",
  }),
  flipLand: makePose({
    lean: 0.26,
    head: 0.02,
    hipShift: 0,
    bob: 0.085,
    thighA: 0.85,
    kneeA: 1.2,
    thighB: -0.4,
    kneeB: 0.85,
    armA: [0.9, 0.85],
    armB: [-0.5, 1.35],
    expr: "determined",
    dust: 1,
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
    // Spins take the short way around, so a finished 360 degree flip settles back to zero without unwinding.
    rootTilt: a.rootTilt + (b.rootTilt - a.rootTilt - TAU * Math.round((b.rootTilt - a.rootTilt) / TAU)) * k,
    drift: lerp(a.drift, b.drift, k),
    dust: lerp(a.dust, b.dust, k),
    shock: lerp(a.shock, b.shock, k),
    spark: 0,
    sparkLeg: 0,
    fast: 0,
    fastLeg: 0,
    splash: 0,
    splashSize: 0,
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

type Reaction = "hit" | "block" | "clash" | "dodge" | "knockdown";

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
  /** Strikes landed by the defender (the rival), so both fighters attack. */
  defenderStrikes: Strike[];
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
  crouch: "crouch",
  leapStrike: "leapStrike",
  lunge: "lunge",
  leapBack: "leapBack",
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

const scriptCache = new Map<string, FightScript>();

/**
 * Builds the choreography for one fight clip. seed picks a different exchange of blows for each
 * shot of a film, and finale adds the closing knockdown and victory; other shots cut off mid-duel
 * so a long film is not the same 12 second fight repeated.
 */
function buildScript(rawDuration: number, seed = 0, finale = true): FightScript {
  const duration = Math.round(rawDuration);
  const cacheKey = `${duration}|${Math.abs(Math.floor(seed)) % 100003}|${finale ? 1 : 0}`;
  const cached = scriptCache.get(cacheKey);
  if (cached) return cached;

  // Both fighters attack, fast and mixing it up. The next strike is picked at
  // random from whoever is free to move, so the fight is not one hit each in a
  // row: one fighter can land a quick double, the other answers right after,
  // and blocks and hits come in any order. The last blow is a big knockdown,
  // thrown by the fighter who landed more hits, then the winner cheers.
  const rng = makeRng(7301 + duration * 97 + (Math.abs(Math.floor(seed)) % 100003) * 7919 + (finale ? 0 : 131));
  const victoryAt = Math.max(1.0, Math.min(duration - 0.35, duration - 1.0));
  // Each fighter has a favourite fighting stance and switches it up now and then.
  const STANCES: Pose[] = [FIGHT_POSES.guard, FIGHT_POSES.stanceLow, FIGHT_POSES.stanceHigh, FIGHT_POSES.stanceWide];
  const stanceOf: [Pose, Pose] = [
    STANCES[Math.floor(rng() * STANCES.length)],
    STANCES[Math.floor(rng() * STANCES.length)],
  ];
  const attacker: Key[] = [{ t: 0, pose: stanceOf[0], ease: "linear" }];
  const defender: Key[] = [{ t: 0, pose: stanceOf[1], ease: "linear" }];
  const strikes: Strike[] = [];
  const defenderStrikes: Strike[] = [];
  const lastT: [number, number] = [0, 0];
  const addKey = (side: 0 | 1, t: number, pose: Pose, ease: Ease) => {
    const keys = side === 0 ? attacker : defender;
    const at = Math.min(duration, Math.max(t, lastT[side] + 0.02));
    // Returning to guard means settling into the fighter's current stance, which changes now and then.
    let p = pose;
    if (pose === FIGHT_POSES.guard) {
      if (rng() < 0.3) stanceOf[side] = STANCES[Math.floor(rng() * STANCES.length)];
      p = stanceOf[side];
    }
    keys.push({ t: at, pose: p, ease });
    lastT[side] = at;
    return at;
  };

  // When each fighter is free to start a new move, how many hits each landed,
  // and how many strikes in a row the same fighter has thrown.
  const freeAt: [number, number] = [0, 0];
  const landed: [number, number] = [0, 0];
  let lastSide: 0 | 1 = rng() < 0.5 ? 0 : 1;
  let streak = 0;
  let cursor = 0.2;
  let moveCount = 0;
  let winner: 0 | 1 = 0;

  for (let guard = 0; guard < 400; guard += 1) {
    const readyA = freeAt[0] <= cursor;
    const readyB = freeAt[1] <= cursor;
    if (!readyA && !readyB) {
      cursor = Math.min(freeAt[0], freeAt[1]);
      continue;
    }
    let side: 0 | 1;
    if (readyA && readyB) {
      // Fresh side at random, but never one fighter three times in a row.
      side = streak >= 2 ? ((1 - lastSide) as 0 | 1) : rng() < 0.5 ? 0 : 1;
    } else {
      side = readyA ? 0 : 1;
      // If that would be the third strike in a row for the same fighter, give
      // the other one a moment to recover so the fight swaps back and forth.
      const otherSide = (1 - side) as 0 | 1;
      if (side === lastSide && streak >= 2 && freeAt[otherSide] - cursor < 0.5) {
        cursor = freeAt[otherSide];
        continue;
      }
    }
    if (side === lastSide) streak += 1;
    else {
      streak = 0;
      lastSide = side;
    }
    const other = (1 - side) as 0 | 1;

    // Real duel moves: kicks, lunging thrusts, leaping air strikes and punches.
    const roll = rng();
    // Short films always get one big leaping air strike so the duel feels real.
    const mustLeap = moveCount === 1 && cursor + 0.9 < victoryAt;
    let kind: "punch" | "kick" | "leap" | "lunge" | "flipKick" | "big";
    if (mustLeap) kind = "leap";
    else if (roll < 0.2) kind = "kick";
    else if (roll < 0.4) kind = "leap";
    else if (roll < 0.58) kind = "lunge";
    else if (roll < 0.78) kind = "flipKick";
    else kind = "punch";
    let wind =
      (kind === "kick" ? 0.25 : kind === "leap" ? 0.23 : kind === "lunge" ? 0.16 : kind === "flipKick" ? 0.26 : 0.19) +
      (rng() - 0.5) * 0.06;
    let strikeT = kind === "kick" ? 0.15 : kind === "leap" ? 0.3 : kind === "lunge" ? 0.14 : kind === "flipKick" ? 0.4 : 0.11;
    // The closing blow: a big windup. Only the last shot of the film adds the knockdown and victory.
    const closing = cursor + wind + strikeT + 0.9 >= victoryAt;
    const final = closing && finale;
    if (closing) {
      kind = "big";
      wind = 0.4;
      strikeT = 0.2;
    }
    const recover = kind === "leap" ? 0.24 : kind === "flipKick" ? 0.2 : 0.15;
    // A backflip kick lands its blow halfway through the spin, in mid air.
    const impact = kind === "flipKick" ? cursor + wind + strikeT * 0.52 : cursor + wind + strikeT * 0.85;
    const avoid = rng();
    const reaction: Reaction = final
      ? "knockdown"
      : closing
        ? "hit"
        : avoid < 0.28
          ? "block"
          : avoid < 0.44
            ? "clash"
            : avoid < 0.58
              ? "dodge"
              : "hit";

    const windPos = kind === "kick" ? "kickWind" : kind === "big" ? "bigWindup" : kind === "leap" ? "crouch" : kind === "flipKick" ? "flipCrouch" : "windup";
    const upPick = kind === "punch" && rng() < 0.45;
    const hitPos = kind === "kick" ? "kick" : kind === "leap" ? "leapStrike" : kind === "lunge" ? "lunge" : upPick ? "uppercut" : "punch";
    // A blocked or parried blow makes the attacker bounce back, so the turn gives to the other fighter.
    const reactHold = reaction === "block" ? 0.42 : reaction === "clash" ? 0.36 : recover;
    addKey(side, cursor + wind, FIGHT_POSES[windPos], "inout");
    if (kind === "flipKick") {
      // Crouch, then launch backwards into a full backflip with the kicking leg out, and land in a crouch.
      const spinA: Pose = { ...FIGHT_POSES.kick, lean: -0.1, rootTilt: Math.PI * 0.62, lift: 0.44, drift: -0.16 };
      const spinB: Pose = { ...FIGHT_POSES.kick, lean: -0.1, rootTilt: Math.PI * 1.3, lift: 0.52, drift: -0.36 };
      const spinC: Pose = { ...FIGHT_POSES.kick, lean: 0.06, rootTilt: Math.PI * 1.8, lift: 0.26, drift: -0.44 };
      addKey(side, cursor + wind + strikeT * 0.34, spinA, "out");
      addKey(side, cursor + wind + strikeT * 0.62, spinB, "linear");
      addKey(side, cursor + wind + strikeT * 0.86, spinC, "linear");
      addKey(side, cursor + wind + strikeT, { ...FIGHT_POSES.flipLand, rootTilt: TAU, drift: -0.46 }, "in");
    } else {
      addKey(side, cursor + wind + strikeT, FIGHT_POSES[hitPos], kind === "leap" ? "out" : "back");
    }
    // A leaping fighter lands with a puff of dust before returning to guard.
    if (kind === "leap") {
      addKey(side, cursor + wind + strikeT + 0.1, FIGHT_POSES.land, "out");
    }
    if (reaction === "block" || reaction === "clash") {
      addKey(side, impact + 0.05, FIGHT_POSES.recoil, "out");
    }
    const backAt = addKey(side, cursor + wind + strikeT + reactHold, FIGHT_POSES.guard, "inout");
    freeAt[side] = backAt;

    const strike: Strike = { start: cursor + wind, end: cursor + wind + strikeT, impact, reaction, leg: kind === "kick" || kind === "flipKick" };
    if (side === 0) strikes.push(strike);
    else defenderStrikes.push(strike);
    moveCount += 1;

    if (reaction === "block") {
      // Shield brace, then both fighters slide back a little from the push of the blow.
      addKey(other, impact - 0.09, FIGHT_POSES.shieldBrace, "out");
      addKey(other, impact + 0.03, FIGHT_POSES.blockPush, "out");
      addKey(other, impact + 0.24, FIGHT_POSES.blockPush, "linear");
      const doneAt = addKey(other, impact + 0.46, FIGHT_POSES.guard, "inout");
      freeAt[other] = Math.max(freeAt[other], doneAt);
    } else if (reaction === "clash") {
      // Weapon clash: both blades meet at the centre, push hard, then spring apart.
      addKey(other, impact - 0.09, FIGHT_POSES.parry, "out");
      addKey(other, impact + 0.1, FIGHT_POSES.parry, "linear");
      addKey(other, impact + 0.22, FIGHT_POSES.windup, "inout");
      const doneAt = addKey(other, impact + 0.42, FIGHT_POSES.guard, "inout");
      freeAt[other] = Math.max(freeAt[other], doneAt);
    } else if (reaction === "dodge") {
      if (rng() < 0.55) {
        // Full backflip dodge: crouch, spin backwards through the air and land in a crouch.
        const flipA: Pose = { ...FIGHT_POSES.flipAir, rootTilt: 0.55, lift: 0.36, drift: -0.2 };
        const flipB: Pose = { ...FIGHT_POSES.flipAir, rootTilt: Math.PI * 1.12, lift: 0.58, drift: -0.44 };
        const flipC: Pose = { ...FIGHT_POSES.flipAir, rootTilt: Math.PI * 1.86, lift: 0.3, drift: -0.52 };
        addKey(other, impact - 0.18, FIGHT_POSES.flipCrouch, "out");
        addKey(other, impact - 0.03, flipA, "out");
        addKey(other, impact + 0.13, flipB, "linear");
        addKey(other, impact + 0.29, flipC, "linear");
        addKey(other, impact + 0.42, { ...FIGHT_POSES.flipLand, rootTilt: TAU, drift: -0.5 }, "in");
        const doneAt = addKey(other, impact + 0.68, FIGHT_POSES.guard, "inout");
        freeAt[other] = Math.max(freeAt[other], doneAt);
      } else {
        // The defender springs back out of reach, so the strike cuts air.
        addKey(other, impact - 0.14, FIGHT_POSES.leapBack, "out");
        addKey(other, impact + 0.04, FIGHT_POSES.leapBack, "linear");
        const doneAt = addKey(other, impact + 0.26, FIGHT_POSES.guard, "inout");
        freeAt[other] = Math.max(freeAt[other], doneAt);
      }
    } else if (reaction === "knockdown") {
      addKey(other, impact + 0.02, FIGHT_POSES.hitSnap, "out");
      addKey(other, impact + 0.2, FIGHT_POSES.fall, "in");
      addKey(other, impact + 0.7, FIGHT_POSES.fall, "linear");
      winner = side;
      break;
    } else {
      landed[side] += 1;
      // Full hit reaction: sharp snap at the contact, then a stagger step back and a recovery.
      addKey(other, impact + 0.02, FIGHT_POSES.hitSnap, "out");
      addKey(other, impact + 0.13, FIGHT_POSES.stagger, "out");
      addKey(other, impact + 0.32, FIGHT_POSES.stagger, "linear");
      const doneAt = addKey(other, impact + 0.52, FIGHT_POSES.guard, "inout");
      freeAt[other] = Math.max(freeAt[other], doneAt);
    }
    if (closing) break;
    // Next strike follows quickly, so the fight keeps moving.
    cursor += 0.5 + rng() * 0.2;
  }

  if (finale) {
    // If the loop ran out before a knockdown was placed, the fight still ends
    // with the score leader cheering.
    if (lastT[0] < victoryAt && lastT[1] < victoryAt) {
      winner = landed[0] === landed[1] ? (rng() < 0.5 ? 0 : 1) : landed[0] > landed[1] ? 0 : 1;
    }

    // The winner raises both fists once the loser is down; the loser stays down.
    const winnerKeys = winner === 0 ? attacker : defender;
    const winAt = Math.min(duration - 0.05, lastT[winner] + 0.4);
    addKey(winner, winAt, FIGHT_POSES.victory, "out");
    if (winAt < duration) winnerKeys.push({ t: duration, pose: FIGHT_POSES.victory, ease: "linear" });
    const loser = (1 - winner) as 0 | 1;
    const loserKeys = loser === 0 ? attacker : defender;
    loserKeys.push({ t: duration, pose: loserKeys[loserKeys.length - 1].pose, ease: "linear" });
  } else {
    // No knockdown here: both fighters hold their last pose until the camera cuts to the next shot.
    for (const keys of [attacker, defender]) {
      if (keys[keys.length - 1].t < duration) {
        keys.push({ t: duration, pose: keys[keys.length - 1].pose, ease: "linear" });
      }
    }
  }

  const script: FightScript = { duration, attacker, defender, strikes, defenderStrikes };
  scriptCache.set(cacheKey, script);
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
  seed = 0,
  finale = true,
): Pose {
  const script = buildScript(duration, seed, finale);
  const isHero = role === "attacker";
  const keys = isHero ? script.attacker : script.defender;
  const ownStrikes = isHero ? script.strikes : script.defenderStrikes;
  const pose = reactAndBounce(evalKeys(keys, t), script, t, phase, facing);

  // Hit sparks and speed lines ride on this fighter's own strike windows, so
  // both fighters get them when they attack.
  for (const strike of ownStrikes) {
    if (t >= strike.start && t <= strike.end + 0.02) {
      pose.fast = clamp((t - strike.start) / Math.max(0.04, strike.impact - strike.start), 0, 1);
      pose.fastLeg = strike.leg ? 1 : 0;
    }
    const age = t - strike.impact;
    const sparkWindow = strike.reaction === "clash" ? 0.3 : strike.reaction === "knockdown" ? 0.34 : 0.18;
    if (age >= -0.035 && age <= sparkWindow) {
      pose.spark = clamp(1 - Math.max(0, age) / sparkWindow, 0, 1);
      pose.sparkLeg = strike.leg ? 1 : 0;
    }
    // Quick red impact splash: small on a clash, bigger on a hit, biggest on the knockout.
    // A blocked blow cuts nobody, so it gets no red splash.
    const splashPower = strike.reaction === "knockdown" ? 1.35 : strike.reaction === "clash" ? 0.34 : strike.reaction === "hit" ? 0.78 : 0;
    const splashWindow = strike.reaction === "knockdown" ? 0.32 : strike.reaction === "clash" ? 0.22 : 0.26;
    if (splashPower > 0 && age >= -0.02 && age <= splashWindow) {
      pose.splash = Math.max(pose.splash, clamp(1 - Math.max(0, age) / splashWindow, 0, 1));
      pose.splashSize = Math.max(pose.splashSize, splashPower);
    }
    // The closing blow sends out a big shockwave ring.
    if (strike.reaction === "knockdown" && age >= -0.02 && age <= 0.6) {
      pose.shock = clamp(1 - Math.max(0, age) / 0.6, 0, 1);
    }
    // Weapon swings sweep through a visible arc on every non-kick strike.
    if (!strike.leg && t >= strike.impact - 0.17 && t <= strike.impact + 0.07) {
      const sweep = clamp((t - (strike.impact - 0.17)) / 0.24, 0, 1);
      pose.slash = Math.max(pose.slash, Math.sin(sweep * Math.PI));
    }
  }
  // A clash also sparks on the fighter who took it, in its own element.
  for (const strike of isHero ? script.defenderStrikes : script.strikes) {
    const age = t - strike.impact;
    const window = strike.reaction === "clash" ? 0.3 : strike.reaction === "knockdown" ? 0.34 : 0.18;
    if (age >= -0.08 && age <= window) {
      pose.spark = Math.max(pose.spark, clamp(1 - Math.max(0, age) / window, 0, 1));
      pose.sparkLeg = strike.reaction === "clash" ? 0 : strike.leg ? 0 : pose.sparkLeg;
    }
    if (strike.reaction === "knockdown" && age >= -0.02 && age <= 0.6) {
      pose.shock = Math.max(pose.shock, clamp(1 - Math.max(0, age) / 0.6, 0, 1));
    }
    // The fighter who takes the blow also shows the red splash at the contact point.
    const splashPower = strike.reaction === "knockdown" ? 1.35 : strike.reaction === "clash" ? 0.34 : strike.reaction === "hit" ? 0.78 : 0;
    const splashWindow = strike.reaction === "knockdown" ? 0.32 : strike.reaction === "clash" ? 0.22 : 0.26;
    if (splashPower > 0 && age >= -0.02 && age <= splashWindow) {
      pose.splash = Math.max(pose.splash, clamp(1 - Math.max(0, age) / splashWindow, 0, 1));
      pose.splashSize = Math.max(pose.splashSize, splashPower);
    }
  }
  // The shield glow of a block follows the block key window.
  if (pose.blockGlow > 0.05) {
    pose.blockGlow *= 0.85 + 0.15 * Math.sin(t * 30);
  }
  return pose;
}

/** Impact times (seconds) of one fight clip, used for the screen shake and flash. */
export function fightImpactTimes(duration: number, seed = 0, finale = true): Array<{ t: number; reaction: Reaction }> {
  const script = buildScript(duration, seed, finale);
  return [...script.strikes, ...script.defenderStrikes]
    .map((s) => ({ t: s.impact, reaction: s.reaction }))
    .sort((a, b) => a.t - b.t);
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
      keys.push({ t: start + 0.06, pose: FIGHT_POSES.hitSnap, ease: "out" });
      keys.push({ t: start + 0.18, pose: FIGHT_POSES.stagger, ease: "out" });
      keys.push({ t: start + 0.42, pose: FIGHT_POSES.stagger, ease: "linear" });
      keys.push({ t: start + 0.9, pose: FIGHT_POSES.guard, ease: "inout" });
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

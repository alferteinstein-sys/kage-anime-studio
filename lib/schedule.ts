import type { Quality, SceneDuration } from "./types";

export const MIN_DURATION = 8;
export const MAX_DURATION = 120;
export const DURATION_STEP = 4;

export function isValidDuration(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_DURATION &&
    value <= MAX_DURATION &&
    value % DURATION_STEP === 0
  );
}

export function sceneDurations(totalSeconds: number): SceneDuration[] {
  if (!isValidDuration(totalSeconds)) {
    throw new Error("Duration must be 8 to 120 seconds in steps of 4.");
  }
  const count = Math.ceil(totalSeconds / 12);
  const durations: SceneDuration[] = [];
  for (let i = 0; i < count - 1; i += 1) durations.push(12);
  durations.push((totalSeconds - 12 * (count - 1)) as SceneDuration);
  return durations;
}

export function estimateVideoCost(totalSeconds: number, quality: Quality): number {
  const perSecond = quality === "cinematic" ? 0.5 : 0.1;
  return totalSeconds * perSecond;
}

export function formatEstimate(usd: number): string {
  return usd.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

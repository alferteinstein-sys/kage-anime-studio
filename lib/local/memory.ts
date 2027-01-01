import { readFileSync } from "node:fs";
import os from "node:os";
import v8 from "node:v8";
import vm from "node:vm";

function readNumber(file: string): number | null {
  try {
    const text = readFileSync(file, "utf8").trim();
    if (!text || text === "max") return null;
    const value = Number(text);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

let cachedLimitMb: number | null = null;

/** Total memory this container may use, in MiB. Uses the cgroup limit when it is present. */
export function memoryLimitMb(): number {
  if (cachedLimitMb !== null) return cachedLimitMb;
  const bytes =
    readNumber("/sys/fs/cgroup/memory.max") ??
    readNumber("/sys/fs/cgroup/memory/memory.limit_in_bytes");
  const host = Math.round(os.totalmem() / (1024 * 1024));
  // Some hosts report a huge v1 limit; treat anything above 1 TiB as "no limit".
  cachedLimitMb = bytes !== null && bytes < 1024 ** 4 ? Math.round(bytes / (1024 * 1024)) : host;
  return cachedLimitMb;
}

/** Memory in active use now, in MiB. Reclaimable file cache is not counted. */
export function memoryUsedMb(): number {
  const current = readNumber("/sys/fs/cgroup/memory.current");
  if (current !== null) {
    let inactive = 0;
    try {
      const stat = readFileSync("/sys/fs/cgroup/memory.stat", "utf8");
      const match = /^inactive_file\s+(\d+)/m.exec(stat);
      if (match) inactive = Number(match[1]);
    } catch {
      // No memory.stat: use the raw current value.
    }
    return Math.round(Math.max(0, current - inactive) / (1024 * 1024));
  }
  const v1 = readNumber("/sys/fs/cgroup/memory/memory.usage_in_bytes");
  if (v1 !== null) return Math.round(v1 / (1024 * 1024));
  return Math.round(process.memoryUsage().rss / (1024 * 1024));
}

export function memoryAvailableMb(): number {
  return Math.max(0, memoryLimitMb() - memoryUsedMb());
}

/** Rough peak memory one shot render needs, in MiB (Node, sharp, ffmpeg and frame buffers). */
export function shotMemoryBudgetMb(width: number, height: number): number {
  const megapixels = (width * height) / (1280 * 720);
  return Math.round(190 + megapixels * 130);
}

/** Rough peak memory the final join needs, in MiB. */
export function stitchMemoryBudgetMb(width: number, height: number): number {
  const megapixels = (width * height) / (1280 * 720);
  return Math.round(150 + megapixels * 95);
}

/** Ring buffer of memory readings, newest last, kept so a job can show where memory goes. */
const trace: Array<{ label: string; usedMb: number; availableMb: number; at: string }> = [];

/** Records the memory now in use under a short label. Cheap, for diagnosing leaks. */
export function noteMemory(label: string): void {
  trace.push({
    label,
    usedMb: memoryUsedMb(),
    availableMb: memoryAvailableMb(),
    at: new Date().toISOString(),
  });
  if (trace.length > 40) trace.splice(0, trace.length - 40);
}

/** The memory readings taken since the server started, newest last. */
export function memoryTrace(): Array<{ label: string; usedMb: number; availableMb: number; at: string }> {
  return trace.slice();
}

let forcedGc: (() => void) | null = null;

/**
 * Runs one full garbage collection. Uses global.gc when node was started with
 * --expose-gc. Otherwise it asks V8 for the same collector through a temporary
 * context, so memory is still handed back on servers started without the flag.
 */
function collectGarbage(): void {
  const withGc = globalThis as unknown as { gc?: () => void };
  if (typeof withGc.gc === "function") {
    try {
      withGc.gc();
      return;
    } catch {
      // Fall through to the V8 fallback.
    }
  }
  try {
    if (!forcedGc) {
      v8.setFlagsFromString("--expose_gc");
      forcedGc = vm.runInNewContext("gc") as () => void;
    }
    forcedGc();
  } catch {
    // No way to force a collection here; the caller still waits for natural GC.
  }
}

/**
 * Gives memory back to the system after a render step: forces garbage collection
 * and lets the event loop and libc return freed pages. Safe to call at any time.
 */
export async function releaseMemory(): Promise<void> {
  collectGarbage();
  await new Promise<void>((resolve) => setImmediate(resolve));
  collectGarbage();
  await new Promise<void>((resolve) => setTimeout(resolve, 25));
  collectGarbage();
}

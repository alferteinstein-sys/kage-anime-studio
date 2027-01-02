import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { AppError } from "../errors";
import { FPS, TRANSITION_SECONDS, videoTarget } from "../models";
import { stitchClips } from "../stitch";
import { isPaletteKey } from "../style";
import type { AnimStyle, Aspect, FilmPlan, FilmScene, Quality } from "../types";
import { extractReferenceColors } from "./colors";
import "./sharpLimits";
import {
  memoryAvailableMb,
  memoryLimitMb,
  memoryTrace,
  noteMemory,
  releaseMemory,
  shotMemoryBudgetMb,
  stitchMemoryBudgetMb,
} from "./memory";
import { renderConcurrency, renderLocalClip } from "./motion";
import { paintKeyframe } from "./painter";
import { releaseSpeechEngine } from "./speech";
import { ANIM_STYLES, parseCast, parseScene } from "./validate";

export type JobStatus = "queued" | "running" | "stitching" | "done" | "error" | "cancelled";
export type JobShotStatus = "queued" | "keyframe" | "rendering" | "done" | "error";

export interface JobShot {
  id: number;
  status: JobShotStatus;
  /** 0..100 for this shot. The keyframe step fills 0..15, the clip fills 15..100. */
  progress: number;
  stage?: string;
  error?: string;
  clipId?: string;
  /** True once the keyframe image is saved on disk. */
  keyframe: boolean;
  attempts: number;
}

export interface JobFinalVideo {
  id: string;
  url: string;
  downloadUrl: string;
  totalSeconds: number;
  title: string;
  width: number;
  height: number;
  scenes: Array<{ id?: number; title: string; duration: number; shotType?: string }>;
}

export interface Job {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: JobStatus;
  error?: string;
  plan: FilmPlan;
  aspect: Aspect;
  quality: Quality;
  shots: JobShot[];
  renderId?: string;
  finalVideo?: JobFinalVideo;
}

interface JobsRuntime {
  loaded: boolean;
  pumpScheduled: boolean;
  jobs: Map<string, Job>;
  /** In-flight shot and stitch tasks, keyed by "jobId:shotIndex" or "jobId:stitch". */
  active: Map<string, Promise<void>>;
  controllers: Map<string, AbortController>;
  persistTimer: Map<string, NodeJS.Timeout>;
  persistChain: Promise<void>;
}

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNFINISHED: JobStatus[] = ["queued", "running", "stitching", "error", "cancelled"];
/** How long a single shot may run before the queue stops it, so one stuck shot never blocks the rest. */
function shotTimeoutMs(scene: FilmScene, quality: Quality): number {
  // A full 12 second shot with the whole cast, effects and sound can take about 6 minutes on the
  // free server, so a long film never fails a shot for being slow.
  const perSecond = quality === "cinematic" ? 34 : 20;
  const base = quality === "cinematic" ? 200_000 : 130_000;
  return Math.max(180_000, Math.round((scene.duration + 2) * perSecond * 1000 + base));
}

/** How often and how long a shot waits for free memory before it gives up. */
const MEMORY_WAIT_STEP_MS = 10_000;
const MEMORY_WAIT_MAX_MS = 120_000;

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason instanceof Error ? signal.reason : new AppError(499, "Render cancelled."));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new AppError(499, "Render cancelled."));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    timer.unref?.();
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** True when this small server cannot hold another step of the given size right now. */
function memoryShort(budgetMb: number): boolean {
  return memoryLimitMb() <= 1200 && memoryAvailableMb() < budgetMb - 40;
}

/**
 * Waits for free memory instead of failing a film straight away. Frees what the
 * last step left behind, then checks every 10 s for up to 2 minutes. A passing
 * check is confirmed once more after a short pause. Returns false only when the
 * server stays short on memory for the whole wait.
 */
async function waitForMemory(
  budgetMb: number,
  signal?: AbortSignal,
  onWait?: (availableMb: number, waitedMs: number) => void,
): Promise<boolean> {
  if (!memoryShort(budgetMb)) return true;
  const startedAt = Date.now();
  for (;;) {
    await releaseMemory();
    if (!memoryShort(budgetMb)) {
      // Re-check after a short pause so a freeing spike does not start a shot too early.
      await pause(300, signal);
      if (!memoryShort(budgetMb)) return true;
    }
    const waited = Date.now() - startedAt;
    if (waited >= MEMORY_WAIT_MAX_MS) {
      noteMemory(`memory short: ${memoryAvailableMb()} MB free, need ${budgetMb} MB`);
      return false;
    }
    const available = memoryAvailableMb();
    console.log(`[kage] waiting for memory: ${available} MB free, need ${budgetMb} MB, waited ${Math.round(waited / 1000)} s`);
    onWait?.(available, waited);
    await pause(Math.min(MEMORY_WAIT_STEP_MS, MEMORY_WAIT_MAX_MS - waited), signal);
  }
}

function runtime(): JobsRuntime {
  const g = globalThis as unknown as { __kageJobsRuntime?: JobsRuntime };
  if (!g.__kageJobsRuntime) {
    g.__kageJobsRuntime = {
      loaded: false,
      pumpScheduled: false,
      jobs: new Map(),
      active: new Map(),
      controllers: new Map(),
      persistTimer: new Map(),
      persistChain: Promise.resolve(),
    };
  }
  return g.__kageJobsRuntime;
}

const jobsDir = () => path.join(process.cwd(), ".data", "jobs");
const clipsDir = () => path.join(process.cwd(), ".data", "clips");
const jobFile = (id: string) => path.join(jobsDir(), `${id}.json`);
const jobRefFile = (id: string) => path.join(jobsDir(), `${id}.ref.jpg`);
/** Path of a shot keyframe image (used by the jobs API to show thumbnails). */
export const jobKeyframePath = (id: string, shotId: number) => path.join(jobsDir(), `${id}.kf-${shotId}.jpg`);

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function errorText(error: unknown, fallback: string): string {
  if (error instanceof AppError) return error.message;
  if (error instanceof Error && error.message) return error.message.slice(0, 300);
  return fallback;
}

/** Saves a job record to disk. Writes are chained so two saves never race each other. */
function persist(job: Job): void {
  const rt = runtime();
  job.updatedAt = new Date().toISOString();
  const snapshot = JSON.stringify(job, null, 2);
  const file = jobFile(job.id);
  const tmp = `${file}.tmp`;
  rt.persistChain = rt.persistChain
    .then(async () => {
      await mkdir(jobsDir(), { recursive: true });
      await writeFile(tmp, snapshot, "utf8");
      await rename(tmp, file);
    })
    .catch((error) => {
      console.error("[kage] could not save job", job.id, error);
    });
}

/** Progress ticks are saved at most about twice a second; the full state is saved at every step. */
function persistSoon(job: Job): void {
  const rt = runtime();
  if (rt.persistTimer.has(job.id)) return;
  const timer = setTimeout(() => {
    rt.persistTimer.delete(job.id);
    persist(job);
  }, 600);
  timer.unref?.();
  rt.persistTimer.set(job.id, timer);
}

function schedulePump(): void {
  const rt = runtime();
  if (rt.pumpScheduled) return;
  rt.pumpScheduled = true;
  const timer = setTimeout(pump, 10);
  timer.unref?.();
}

/**
 * Loads saved jobs once per server process. Jobs that were mid-render when the
 * server stopped are put back in the queue, so nothing stays stuck after a restart.
 */
export function ensureJobs(): void {
  const rt = runtime();
  if (rt.loaded) return;
  rt.loaded = true;
  let resumed = 0;
  try {
    for (const name of readdirSync(jobsDir())) {
      if (!name.endsWith(".json")) continue;
      try {
        const job = JSON.parse(readFileSync(path.join(jobsDir(), name), "utf8")) as Job;
        if (!job || typeof job.id !== "string" || !JOB_ID.test(job.id) || !Array.isArray(job.shots)) continue;
        if (!job.plan || !Array.isArray(job.plan.scenes)) continue;
        let changed = false;
        for (const shot of job.shots) {
          if (shot.status === "keyframe" || shot.status === "rendering") {
            shot.status = "queued";
            shot.progress = 0;
            shot.stage = undefined;
            changed = true;
          }
        }
        if (job.status === "stitching" && job.renderId) {
          job.status = "done";
          changed = true;
        }
        rt.jobs.set(job.id, job);
        if (changed) persist(job);
        if (job.status === "queued" || job.status === "running" || job.status === "stitching") resumed += 1;
      } catch {
        // Skip a broken record; other jobs still load.
      }
    }
  } catch {
    // No jobs saved yet.
  }
  if (resumed > 0) {
    console.log(`[kage] resuming ${resumed} unfinished film job(s) from local storage`);
    schedulePump();
  }
}

function nextQueuedShot(): { job: Job; index: number } | null {
  const rt = runtime();
  const jobs = [...rt.jobs.values()].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  for (const job of jobs) {
    if (job.status !== "queued" && job.status !== "running") continue;
    const index = job.shots.findIndex((shot) => shot.status === "queued");
    if (index >= 0) return { job, index };
  }
  return null;
}

/** Works out the next state of a job once no task for it is running. */
function settleJob(job: Job): void {
  const rt = runtime();
  if ([...rt.active.keys()].some((key) => key.startsWith(`${job.id}:`))) return;
  if (job.status === "cancelled") return;
  if (job.shots.every((shot) => shot.status === "done")) {
    if (job.status !== "stitching" || !job.renderId) {
      if (job.status !== "done" && !job.renderId) {
        job.status = "stitching";
        job.error = undefined;
        persist(job);
        schedulePump();
      }
    }
    return;
  }
  const failed = job.shots.filter((shot) => shot.status === "error");
  const queued = job.shots.some((shot) => shot.status === "queued");
  if (failed.length > 0 && !queued && job.status !== "error") {
    job.status = "error";
    job.error =
      failed.length === 1
        ? `Shot ${failed[0].id} could not be rendered. ${failed[0].error || "Try again."}`
        : `${failed.length} shots could not be rendered. ${failed[0].error || "Try again."}`;
    persist(job);
  }
}

function launchShot(job: Job, index: number): void {
  const rt = runtime();
  const shot = job.shots[index];
  const scene = job.plan.scenes[index];
  if (!shot || !scene) return;

  noteMemory(`shot ${shot.id} start`);
  shot.status = "keyframe";
  shot.progress = 0;
  shot.stage = "Painting frame";
  shot.error = undefined;
  shot.clipId = undefined;
  shot.keyframe = false;
  shot.attempts += 1;
  job.status = "running";
  job.error = undefined;
  persist(job);

  const key = `${job.id}:${index}`;
  const needsFade = job.plan.scenes.some((scene) => scene.transition === "fade");
  const controller = new AbortController();
  rt.controllers.set(key, controller);

  const task = (async () => {
    let timer: NodeJS.Timeout | undefined;
    // Image buffers live only for this shot and are dropped before the shot ends.
    let keyframe: Buffer | null = null;
    let layers: { background: Buffer; midground: Buffer; foreground: Buffer } | null = null;
    try {
      const reference = await readFile(jobRefFile(job.id)).catch(() => {
        throw new AppError(500, "The reference image for this film is missing. Generate the film again.");
      });
      const target = videoTarget(job.aspect, job.quality);
      // Never start a shot the machine cannot hold. If memory is tight, wait and try
      // again before giving up, so a film after another film still runs.
      const budgetMb = shotMemoryBudgetMb(target.width, target.height);
      const ready = await waitForMemory(budgetMb, controller.signal, (availableMb) => {
        if (shot.status === "keyframe") {
          shot.stage = `Waiting for free memory (${availableMb} MB free)`;
          persistSoon(job);
        }
      });
      if (!ready) {
        throw new AppError(
          503,
          "The server is short on memory right now. Use a shorter film or fewer shots, then try again.",
        );
      }
      timer = setTimeout(() => {
        controller.abort(new AppError(504, `Shot ${scene.id} took too long and was stopped. Retry the failed shots.`));
      }, shotTimeoutMs(scene, job.quality));
      timer.unref?.();

      const painted = await paintKeyframe(reference, scene, { width: target.width, height: target.height }, {
        story: job.plan.logline || job.plan.title,
        mood: job.plan.mood,
        title: job.plan.title,
        style: job.plan.style,
        // Every shot of one film paints the same place with the same mood and seed,
        // so the backdrop reads as one continuous world from the first shot to the last.
        world: {
          environment: job.plan.scenes[0]?.environment ?? scene.environment,
          palette: job.plan.scenes[0]?.palette ?? scene.palette,
          weather: job.plan.scenes[0]?.weather ?? scene.weather,
          weatherAmount: job.plan.scenes[0]?.weatherAmount ?? scene.weatherAmount,
          seed: job.plan.scenes[0]?.seed ?? scene.seed,
        },
      });
      if (controller.signal.aborted) throw controller.signal.reason ?? new AppError(499, "Render cancelled.");
      noteMemory(`shot ${shot.id} painted`);
      keyframe = painted.image;
      layers = painted.layers ?? null;
      await writeFile(jobKeyframePath(job.id, scene.id), keyframe);
      shot.keyframe = true;
      shot.status = "rendering";
      shot.progress = 15;
      shot.stage = "Animating characters";
      persist(job);

      const refColors = await extractReferenceColors(reference);
      noteMemory(`shot ${shot.id} colors ready`);
      const result = await renderLocalClip({
        keyframe,
        layers: layers ?? undefined,
        scene,
        cast: job.plan.cast,
        refColors,
        style: job.plan.style,
        width: target.width,
        height: target.height,
        fps: FPS,
        isFirst: index === 0,
        isLast: index === job.shots.length - 1,
        // Only a fade between shots needs an extra tail to overlap; cuts add no tail.
        tailPad: index === 0 || !needsFade ? 0 : TRANSITION_SECONDS,
        outputDir: clipsDir(),
        signal: controller.signal,
        onProgress: (progress, stage) => {
          if (shot.status !== "rendering") return;
          shot.progress = Math.min(99, Math.max(15, Math.round(15 + progress * 0.85)));
          shot.stage = stage;
          persistSoon(job);
        },
      });
      noteMemory(`shot ${shot.id} clip done`);
      shot.status = "done";
      shot.progress = 100;
      shot.clipId = result.id;
      shot.stage = "Shot ready";
      shot.error = undefined;
    } catch (error) {
      const reason = controller.signal.aborted ? controller.signal.reason : null;
      if (job.status === "cancelled") {
        // The owner stopped the render: the shot goes back in the queue so it can continue later.
        shot.status = "queued";
        shot.progress = 0;
        shot.stage = undefined;
        shot.error = undefined;
      } else if (reason instanceof AppError) {
        shot.status = "error";
        shot.error = reason.message;
        shot.stage = undefined;
      } else {
        shot.status = "error";
        shot.error = errorText(error, "The local engine could not render this shot. Try again.");
        shot.stage = undefined;
        console.error("[kage] job shot failed", job.id, scene.id, error);
      }
    } finally {
      if (timer) clearTimeout(timer);
      keyframe = null;
      layers = null;
      rt.controllers.delete(key);
      // Drop the shot buffers and hand freed memory back before the next step starts.
      await releaseMemory();
      noteMemory(`shot ${shot.id} released`);
      rt.active.delete(key);
      persist(job);
      settleJob(job);
      schedulePump();
    }
  })();
  rt.active.set(key, task);
}

function launchStitch(job: Job): void {
  const rt = runtime();
  const key = `${job.id}:stitch`;
  if (rt.active.has(key)) return;
  job.status = "stitching";
  job.error = undefined;
  persist(job);

  const task = (async () => {
    try {
      // Joining every clip at once needs room for the decoders and the encoder.
      const target = videoTarget(job.aspect, job.quality);
      const ready = await waitForMemory(stitchMemoryBudgetMb(target.width, target.height));
      if (!ready) {
        throw new AppError(
          503,
          "The server is short on memory to join this film. Use a shorter film or fewer shots, then try again.",
        );
      }
      // The final cut must contain every planned scene, in order, all fully rendered.
      if (
        job.shots.length !== job.plan.scenes.length ||
        job.shots.some((shot) => shot.status !== "done" || !shot.clipId)
      ) {
        throw new AppError(409, "Some shots are not rendered yet. Retry the failed shots, then join the film again.");
      }
      const totalSeconds = job.plan.scenes.reduce((sum, scene) => sum + scene.duration, 0);
      noteMemory("stitch start");
      const result = await stitchClips({
        videoIds: job.shots.map((shot) => shot.clipId as string),
        title: job.plan.title,
        totalSeconds,
        mood: job.plan.mood,
        transitions: job.plan.scenes.slice(1).map((scene) => scene.transition),
        durations: job.plan.scenes.map((scene) => scene.duration),
        transitionSeconds: TRANSITION_SECONDS,
        scenes: job.plan.scenes.map((scene) => ({
          title: scene.title,
          duration: scene.duration,
          shotType: scene.shotType,
          lines: scene.lines ?? [],
          actors: scene.actors.map((actor) => ({ char: actor.char, action: actor.action })),
          weather: scene.weather,
        })),
        meta: {
          aspect: job.aspect,
          quality: job.quality,
          style: job.plan.style,
          genre: job.plan.genre,
          cast: job.plan.cast.map((member) => ({ name: member.name, role: member.role, voice: member.voice })),
        },
      });
      const expectedScenes = job.plan.scenes.length;
      if (!Array.isArray(result.scenes) || result.scenes.length !== expectedScenes) {
        throw new AppError(500, `The final film has ${result.scenes?.length ?? 0} scenes but ${expectedScenes} were planned. Press Join final cut to try again.`);
      }
      noteMemory("stitch done");
      job.renderId = result.id;
      job.finalVideo = {
        id: result.id,
        url: result.url,
        downloadUrl: `${result.url}?download=1`,
        totalSeconds: result.totalSeconds,
        title: result.title,
        width: result.width,
        height: result.height,
        scenes: result.scenes,
      };
      job.status = "done";
      job.error = undefined;
      // The film is joined: the shot clips, keyframes and reference are no longer needed.
      try {
        await cleanupFinishedJobFiles(job);
      } catch (error) {
        console.error("[kage] could not clean finished job files", job.id, error);
      }
    } catch (error) {
      job.status = "error";
      job.error = `Could not join the shots into the final film. ${errorText(error, "Press Join final cut to try again.")}`;
      console.error("[kage] job stitch failed", job.id, error);
    } finally {
      rt.active.delete(key);
      // Release the voice model and any buffers the join used, so the next film starts clean.
      await releaseSpeechEngine();
      await releaseMemory();
      noteMemory("stitch released");
      persist(job);
      schedulePump();
    }
  })();
  rt.active.set(key, task);
}

/** Removes the temporary files of jobs that are finished: keyframes, reference and shot clips. */
async function cleanupFinishedJobFiles(job: Job): Promise<void> {
  await cleanupJobTemps(job);
  for (const shot of job.shots) {
    if (!shot.clipId) continue;
    await rm(path.join(clipsDir(), `${shot.clipId}.mp4`), { force: true }).catch(() => undefined);
    await rm(path.join(clipsDir(), `${shot.clipId}.json`), { force: true }).catch(() => undefined);
  }
}

/** Removes keyframe thumbnails and the reference image of one job. */
async function cleanupJobTemps(job: Job): Promise<void> {
  const names = await readdir(jobsDir()).catch(() => [] as string[]);
  for (const name of names) {
    if (name.startsWith(`${job.id}.kf-`)) {
      await rm(path.join(jobsDir(), name), { force: true }).catch(() => undefined);
    }
  }
  await rm(jobRefFile(job.id), { force: true }).catch(() => undefined);
}

/** Starts queued shots and stitches while there is a free render slot. Safe to call at any time. */
function pump(): void {
  const rt = runtime();
  rt.pumpScheduled = false;
  try {
    if (!rt.loaded) ensureJobs();
    const limit = Math.max(1, Math.floor(renderConcurrency() || 1));
    for (;;) {
      if (rt.active.size >= limit) break;
      const next = nextQueuedShot();
      if (next) {
        launchShot(next.job, next.index);
        continue;
      }
      const stitchJob = [...rt.jobs.values()].find(
        (job) => job.status === "stitching" && !job.renderId && !rt.active.has(`${job.id}:stitch`),
      );
      if (stitchJob) {
        launchStitch(stitchJob);
        continue;
      }
      break;
    }
    for (const job of rt.jobs.values()) settleJob(job);
  } catch (error) {
    console.error("[kage] job pump error", error);
  }
}

function findJob(id: string): Job {
  ensureJobs();
  if (!JOB_ID.test(id)) throw new AppError(400, "Invalid job id.");
  const job = runtime().jobs.get(id);
  if (!job) throw new AppError(404, "This render job was not found. Plan the film again.");
  return job;
}

/** Keeps the jobs folder small: old finished jobs are removed first. */
function pruneJobs(): void {
  try {
    const rt = runtime();
    const jobs = [...rt.jobs.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const names = readdirSync(jobsDir());
    for (let i = 20; i < jobs.length; i += 1) {
      const job = jobs[i];
      if (job.status === "queued" || job.status === "running" || job.status === "stitching") continue;
      rt.jobs.delete(job.id);
      for (const name of names) {
        if (name.startsWith(job.id)) void rm(path.join(jobsDir(), name), { force: true }).catch(() => undefined);
      }
      for (const shot of job.shots) {
        if (!shot.clipId) continue;
        void rm(path.join(clipsDir(), `${shot.clipId}.mp4`), { force: true }).catch(() => undefined);
        void rm(path.join(clipsDir(), `${shot.clipId}.json`), { force: true }).catch(() => undefined);
      }
    }
  } catch {
    // Pruning is best effort.
  }
}

export interface CreateJobInput {
  plan: unknown;
  aspect: unknown;
  quality: unknown;
  reference: Buffer;
}

/** Validates a plan from the browser and queues it for the local render worker. */
export async function createJob(input: CreateJobInput): Promise<Job> {
  ensureJobs();
  if (input.aspect !== "16:9" && input.aspect !== "9:16") {
    throw new AppError(400, "Aspect ratio must be 16:9 or 9:16.");
  }
  if (input.quality !== "standard" && input.quality !== "cinematic") {
    throw new AppError(400, "Quality must be standard or cinematic.");
  }
  if (!input.plan || typeof input.plan !== "object") {
    throw new AppError(400, "The film plan is missing. Plan the film again.");
  }
  const raw = input.plan as Record<string, unknown>;
  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  if (rawScenes.length < 1 || rawScenes.length > 10) {
    throw new AppError(400, "A film needs between 1 and 10 shots.");
  }
  const scenes: FilmScene[] = rawScenes.map((scene, index) => ({ ...parseScene(scene), id: index + 1 }));
  const totalSeconds = scenes.reduce((sum, scene) => sum + scene.duration, 0);
  if (totalSeconds <= 0 || totalSeconds > 120) {
    throw new AppError(400, "The final film must be no longer than 120 seconds.");
  }
  // Check the server memory before a job is queued, so an impossible size never starts a render.
  const targetSize = videoTarget(input.aspect, input.quality);
  const neededMb = shotMemoryBudgetMb(targetSize.width, targetSize.height);
  const limitMb = memoryLimitMb();
  if (limitMb <= neededMb + 40) {
    throw new AppError(
      413,
      `This server has about ${limitMb} MB of memory. A ${targetSize.size} shot needs about ${neededMb} MB. Use standard quality, a shorter film or fewer shots, then try again.`,
    );
  }
  const style: AnimStyle = (ANIM_STYLES as unknown[]).includes(raw.style) ? (raw.style as AnimStyle) : "anime";
  const plan: FilmPlan = {
    title: clean(raw.title, 100) || "KAGE film",
    logline: clean(raw.logline, 400),
    styleBible: clean(raw.styleBible, 2000),
    characterSheet: clean(raw.characterSheet, 2000),
    mood: isPaletteKey(raw.mood) ? raw.mood : "moonBlue",
    style,
    genre: clean(raw.genre, 60) || "Story",
    cast: parseCast(raw.cast),
    scenes,
  };

  let reference: Buffer;
  try {
    reference = await sharp(input.reference)
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 92 })
      .toBuffer();
  } catch {
    throw new AppError(400, "The reference image could not be read. Use a PNG, JPG or WebP file.");
  }

  const now = new Date().toISOString();
  const job: Job = {
    id: randomUUID(),
    createdAt: now,
    updatedAt: now,
    status: "queued",
    plan,
    aspect: input.aspect,
    quality: input.quality,
    shots: scenes.map((scene) => ({
      id: scene.id,
      status: "queued",
      progress: 0,
      keyframe: false,
      attempts: 0,
    })),
  };

  await mkdir(jobsDir(), { recursive: true });
  await writeFile(jobRefFile(job.id), reference);
  runtime().jobs.set(job.id, job);
  persist(job);
  pruneJobs();
  schedulePump();
  return job;
}

/** Unfinished jobs from the last day, newest first. The studio resumes the newest one. */
export function listJobs(): Job[] {
  ensureJobs();
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return [...runtime().jobs.values()]
    .filter((job) => UNFINISHED.includes(job.status) && Date.parse(job.createdAt) >= cutoff)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 6);
}

export function getJob(id: string): Job {
  return findJob(id);
}

/** Puts failed or stopped shots back in the queue (or starts the final join). */
export function retryJob(id: string): Job {
  const job = findJob(id);
  if (job.status === "done") return job;
  const allDone = job.shots.every((shot) => shot.status === "done");
  if (allDone) {
    if (!job.renderId) job.status = "stitching";
    job.error = undefined;
    persist(job);
    schedulePump();
    return job;
  }
  for (const shot of job.shots) {
    if (shot.status === "error") {
      shot.status = "queued";
      shot.progress = 0;
      shot.error = undefined;
      shot.stage = undefined;
    }
  }
  if (job.status === "error" || job.status === "cancelled") {
    job.status = "queued";
    job.error = undefined;
  }
  persist(job);
  schedulePump();
  return job;
}

/** Stops a running job. Finished shots stay, and the rest goes back in the queue. */
export function cancelJob(id: string): Job {
  const rt = runtime();
  const job = findJob(id);
  if (job.status === "done") return job;
  job.status = "cancelled";
  for (const shot of job.shots) {
    if (shot.status === "keyframe" || shot.status === "rendering") {
      shot.status = "queued";
      shot.progress = 0;
      shot.stage = undefined;
    }
  }
  for (const [key, controller] of rt.controllers) {
    if (key.startsWith(`${job.id}:`)) controller.abort();
  }
  persist(job);
  return job;
}

/** Removes all saved job files for a film (used when the studio starts a fresh plan). */
export async function clearFinishedJobs(): Promise<void> {
  ensureJobs();
  const rt = runtime();
  for (const job of [...rt.jobs.values()]) {
    if (job.status === "done" || job.status === "error" || job.status === "cancelled") {
      rt.jobs.delete(job.id);
      const names = await readdir(jobsDir()).catch(() => [] as string[]);
      for (const name of names) {
        if (name.startsWith(job.id)) await rm(path.join(jobsDir(), name), { force: true }).catch(() => undefined);
      }
      for (const shot of job.shots) {
        if (!shot.clipId) continue;
        await rm(path.join(clipsDir(), `${shot.clipId}.mp4`), { force: true }).catch(() => undefined);
        await rm(path.join(clipsDir(), `${shot.clipId}.json`), { force: true }).catch(() => undefined);
      }
    }
  }
}

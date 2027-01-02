"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  Check,
  Clapperboard,
  Clock,
  Download,
  Film,
  History,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { TRANSITION_SECONDS } from "@/lib/models";
import {
  DURATION_STEP,
  MAX_DURATION,
  MIN_DURATION,
  isValidDuration,
  sceneDurations,
} from "@/lib/schedule";
import type { AnimStyle, Aspect, FilmPlan, FilmScene, PlanResponse, Quality } from "@/lib/types";

type Phase = "idle" | "planning" | "planned" | "generating" | "stitching" | "complete";
type SceneStatus = "idle" | "keyframe" | "filming" | "done" | "error";
interface SceneState extends FilmScene {
  status: SceneStatus;
  keyframeUrl?: string;
  videoId?: string;
  clipUrl?: string;
  progress?: number | null;
  error?: string;
}

interface AppStatus {
  ready: boolean;
  engine: string;
  brain: string;
  painter: string;
  motion: string;
  rig?: string;
  fps: number;
  cores?: number;
  fast1080p?: boolean;
  recommendedQuality?: Quality;
  /** How many shots the render machine can handle at the same time. */
  renderConcurrency?: number;
}

interface ReferenceState {
  url: string;
  name: string;
  file: File | null;
  isSample: boolean;
}

interface HistoryScene {
  id?: number;
  title: string;
  duration: number;
  shotType?: string;
}

interface FinalVideo {
  id: string;
  url: string;
  downloadUrl: string;
  totalSeconds: number;
  title: string;
  width?: number;
  height?: number;
  scenes?: HistoryScene[];
}

interface HistoryItem {
  id: string;
  title: string;
  url: string;
  downloadUrl: string;
  totalSeconds: number;
  bytes: number;
  width: number;
  height: number;
  aspect: string;
  quality: string;
  style?: string;
  genre?: string;
  scenes: HistoryScene[];
  createdAt: string;
}

interface JobShotView {
  id: number;
  status: "queued" | "keyframe" | "rendering" | "done" | "error";
  progress: number;
  stage?: string;
  error?: string;
  clipId?: string;
  keyframe: boolean;
  attempts: number;
}

interface JobView {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: "queued" | "running" | "stitching" | "done" | "error" | "cancelled";
  error?: string;
  plan: FilmPlan;
  aspect: Aspect;
  quality: Quality;
  shots: JobShotView[];
  renderId?: string;
  finalVideo?: {
    id: string;
    url: string;
    downloadUrl: string;
    totalSeconds: number;
    title: string;
    width: number;
    height: number;
    scenes?: HistoryScene[];
  };
}

const INITIAL_REFERENCE: ReferenceState = {
  url: "/reference.jpg",
  name: "Moonlit rooftop · sample art",
  file: null,
  isSample: true,
};

const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_REFERENCE_BYTES = 10 * 1024 * 1024;
/** How often the page asks the server for the job state. */
const JOB_POLL_MS = 600;
/** Give up polling after this many failed requests in a row (the server keeps rendering). */
const JOB_POLL_MAX_FAILURES = 40;
/** After a failed poll, wait this long before trying again, so a restart or wake-up does not stop the follow-up. */
const JOB_POLL_RETRY_MS = 4000;
/** How long the page waits for the director brain before it shows a real error with Retry. */
const PLAN_TIMEOUT_MS = 25_000;

function sceneStatusFromShot(status: JobShotView["status"]): SceneStatus {
  switch (status) {
    case "keyframe":
      return "keyframe";
    case "rendering":
      return "filming";
    case "done":
      return "done";
    case "error":
      return "error";
    default:
      return "idle";
  }
}

const ACTION_LABEL: Record<string, string> = {
  idle: "Standing",
  walk: "Walking",
  run: "Running",
  dash: "Dash",
  jump: "Jump",
  strike: "Strike",
  block: "Block",
  power: "Power up",
  cheer: "Cheer",
  wave: "Wave",
  fall: "Knocked down",
  talk: "Talking",
  point: "Pointing",
  interact: "Interacting",
  fight: "Fight combo",
  punch: "Punch",
  kick: "Kick",
  door: "Walk to the door",
  dodge: "Dodge",
  hit: "Hit reaction",
  getup: "Getting up",
  victory: "Victory",
};

const TRANSITION_LABEL: Record<string, string> = {
  cut: "Cut",
  fade: "Short fade (time change)",
  slide: "Cut",
  wipe: "Cut",
  zoom: "Cut",
  circle: "Cut",
};

const STYLE_LABEL: Record<AnimStyle, string> = {
  anime: "Anime",
  cartoon: "Cartoon",
  chibi: "Chibi",
  stick: "Stick figures",
  blocky: "Blocky",
  fight: "Fight scene",
  kids: "Kids cartoon",
};

const IDEAS = [
  {
    label: "Rooftop wanderer",
    prompt:
      "A quiet rooftop dreamer follows a mysterious light across the moonlit city and discovers the courage to leap.",
  },
  {
    label: "Rain chase",
    prompt:
      "In a rain-soaked neon city, a delivery girl and her small robot race to return a lost star before sunrise.",
  },
  {
    label: "Mecha farewell",
    prompt:
      "A young pilot shares one last quiet morning with her aging mecha before a final flight above the clouds.",
  },
  {
    label: "Stickman duel",
    prompt:
      "Two stickman fighters meet in a sunny meadow for a fast kung fu duel of punches, kicks and blocks.",
  },
  {
    label: "Kids cartoon",
    prompt:
      "A cheerful kids cartoon about a little puppy and a kitten who race a paper boat down a sunny river.",
  },
];

const SCENE_STATUS_LABEL: Record<SceneStatus, string> = {
  idle: "Queued",
  keyframe: "Painting frame",
  filming: "Rendering",
  done: "Shot ready",
  error: "Needs retry",
};

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "saved";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) +
    " " +
    date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}

/** 720p or 1080p, judged by the short side of the frame (works for 9:16 too). */
function resLabel(width?: number, height?: number): string {
  if (!width || !height) return "MP4";
  return Math.min(width, height) >= 1080 ? "1080p" : "720p";
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Something went wrong. Try again.";
}

async function readError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data.error === "string" && data.error) return data.error;
  } catch {
    // Fall through to the generic message.
  }
  return `The request failed (${response.status}). Try again.`;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(new DOMException("Aborted", "AbortError"));
    };
    function cleanup() {
      window.clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export default function Studio() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [prompt, setPrompt] = useState(IDEAS[0].prompt);
  const [duration, setDuration] = useState(24);
  const [aspect, setAspect] = useState<Aspect>("16:9");
  const [quality, setQuality] = useState<Quality>("standard");
  const [styleChoice, setStyleChoice] = useState<"auto" | "fight" | "kids" | "anime" | "chibi" | "cartoon" | "blocky" | "stick">("auto");
  const [talk, setTalk] = useState(true);
  const [reference, setReference] = useState<ReferenceState>(INITIAL_REFERENCE);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [plan, setPlan] = useState<FilmPlan | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [scenes, setScenes] = useState<SceneState[]>([]);
  const [finalVideo, setFinalVideo] = useState<FinalVideo | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [focusedSceneId, setFocusedSceneId] = useState<number | null>(null);

  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyOpen, setHistoryOpen] = useState<HistoryItem | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);

  const scenesRef = useRef<SceneState[]>([]);
  const planAbortRef = useRef<AbortController | null>(null);
  const jobIdRef = useRef<string | null>(null);
  const runIdRef = useRef(0);
  const variationRef = useRef(0);
  const planPromptRef = useRef<string>("");
  const planDurationRef = useRef<number>(0);
  const planStyleRef = useRef<string>("auto");
  const runAbortRef = useRef<AbortController | null>(null);
  const generatedUrlsRef = useRef<Set<string>>(new Set());
  const uploadedRefUrlRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const storyboardRef = useRef<HTMLElement | null>(null);
  const summaryRef = useRef<HTMLDivElement | null>(null);
  const topRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastAppliedJobRef = useRef<string | null>(null);
  const resumingRef = useRef(false);

  const refreshStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/status", { cache: "no-store" });
      if (!response.ok) return;
      setStatus((await response.json()) as AppStatus);
    } catch {
      // The banner stays hidden if status cannot be read.
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const response = await fetch("/api/renders", { cache: "no-store" });
      if (response.ok) {
        const data = (await response.json()) as { renders?: HistoryItem[] };
        if (Array.isArray(data.renders)) setHistory(data.renders);
      }
    } catch {
      // The list stays as it was when it cannot be read.
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    void refreshHistory();
    void resumeJob();
    // Stop any polling started by this mount when it unmounts, so a remount
    // (for example in development StrictMode) cannot leave two poll loops running.
    return () => {
      runAbortRef.current?.abort();
    };
    // resumeJob only uses stable setters and refs, so it needs no dependency here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshStatus, refreshHistory]);

  useEffect(() => {
    if (focusedSceneId === null && historyOpen === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFocusedSceneId(null);
        setHistoryOpen(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusedSceneId, historyOpen]);

  useEffect(() => {
    return () => {
      runAbortRef.current?.abort();
      generatedUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      generatedUrlsRef.current.clear();
      if (uploadedRefUrlRef.current) URL.revokeObjectURL(uploadedRefUrlRef.current);
    };
  }, []);

  const durations = useMemo(() => sceneDurations(duration), [duration]);

  const busy = phase === "planning" || phase === "generating" || phase === "stitching";
  const doneCount = scenes.filter((scene) => scene.status === "done").length;
  const failedCount = scenes.filter((scene) => scene.status === "error").length;
  const allDone = scenes.length > 0 && doneCount === scenes.length;
  const progress =
    scenes.length === 0 || phase === "idle"
      ? 0
      : phase === "complete"
        ? 1
        : Math.min(
            1,
            scenes.reduce((total, scene) => {
              if (scene.status === "done") return total + 1;
              if (scene.status === "error") return total;
              // Real per-shot progress (0..99), so the bar moves while a shot renders.
              return total + Math.max(0, Math.min(0.99, (scene.progress ?? 0) / 100));
            }, 0) / scenes.length,
          );
  const progressPct = Math.round(progress * 100);
  // Rough render time for this film on the free server, shown before and during the render.
  const fightFilm = styleChoice === "fight" || plan?.style === "fight";
  const estimateMinutes = useMemo(() => {
    const speed = quality === "cinematic" ? 2.2 : 1;
    let seconds = 0;
    for (const d of durations) {
      seconds += (22 + d * 9) * speed;
      if (talk) {
        const linesInShot = fightFilm ? (d >= 8 ? 1 : 0) : d >= 12 ? 4 : d >= 8 ? 3 : 1;
        seconds += linesInShot * 82;
      }
    }
    seconds += 45 + duration * 0.6;
    return Math.max(1, Math.round(seconds / 60));
  }, [durations, quality, talk, fightFilm, duration]);
  const timeLeftMin = phase === "stitching" ? 1 : Math.max(1, Math.ceil(estimateMinutes * (1 - progress)));
  const activeScenes = scenes.filter(
    (scene) => scene.status === "filming" || scene.status === "keyframe",
  );
  const focusedScene =
    focusedSceneId === null ? null : scenes.find((scene) => scene.id === focusedSceneId) ?? null;

  function revokeGeneratedUrls() {
    generatedUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    generatedUrlsRef.current.clear();
  }

  function patchScene(index: number, patch: Partial<SceneState>) {
    const next = scenesRef.current.map((scene, sceneIndex) =>
      sceneIndex === index ? { ...scene, ...patch } : scene,
    );
    scenesRef.current = next;
    setScenes(next);
  }

  function beginRun(): number {
    runAbortRef.current?.abort();
    const controller = new AbortController();
    runAbortRef.current = controller;
    runIdRef.current += 1;
    return runIdRef.current;
  }

  async function getReferenceFile(): Promise<File> {
    if (reference.file) return reference.file;
    const response = await fetch("/reference.jpg");
    if (!response.ok) throw new Error("Could not load the sample reference frame.");
    const blob = await response.blob();
    return new File([blob], "moonlit-rooftop.jpg", { type: blob.type || "image/jpeg" });
  }

  function handleReferenceUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setUploadError("Use a PNG, JPG or WebP image.");
      return;
    }
    if (file.size > MAX_REFERENCE_BYTES) {
      setUploadError("This image is over 10 MB. Choose a smaller file.");
      return;
    }
    if (uploadedRefUrlRef.current) URL.revokeObjectURL(uploadedRefUrlRef.current);
    const url = URL.createObjectURL(file);
    uploadedRefUrlRef.current = url;
    setReference({ url, name: file.name, file, isSample: false });
    setUploadError(null);
    setError(null);
  }

  function useSampleReference() {
    if (uploadedRefUrlRef.current) {
      URL.revokeObjectURL(uploadedRefUrlRef.current);
      uploadedRefUrlRef.current = null;
    }
    setReference(INITIAL_REFERENCE);
    setUploadError(null);
  }

  async function handlePlan() {
    const trimmed = prompt.trim();
    if (trimmed.length < 8) {
      setError("Tell the director your story in at least a few words.");
      return;
    }
    const previousPhase = phase === "planning" ? "idle" : phase;
    setError(null);
    setPlanError(null);
    setActionError(null);
    // A new plan must never be taken over by an old job that is still resuming or polling.
    runIdRef.current += 1;
    runAbortRef.current?.abort();
    jobIdRef.current = null;
    lastAppliedJobRef.current = null;
    setPhase("planning");

    // The plan step always ends: it returns a plan, an error, or a timeout.
    // The timeout is separate from the request, so a request that never settles cannot freeze the page.
    planAbortRef.current?.abort();
    const controller = new AbortController();
    planAbortRef.current = controller;
    let timedOut = false;
    let timer = 0;
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
        reject(new Error("The director brain took too long to answer."));
      }, PLAN_TIMEOUT_MS);
    });
    timeout.catch(() => undefined);
    const request = (async () => {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: trimmed,
          duration,
          ...(styleChoice === "auto" ? {} : { style: styleChoice }),
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(await readError(response));
      return (await response.json().catch(() => null)) as PlanResponse | null;
    })();
    request.catch(() => undefined);

    try {
      const data = await Promise.race([request, timeout]);
      if (!data || !data.plan || !Array.isArray(data.plan.scenes) || data.plan.scenes.length === 0) {
        throw new Error("The director brain sent an empty plan. Press Retry to plan the film again.");
      }

      runIdRef.current += 1;
      runAbortRef.current?.abort();
      jobIdRef.current = null;
      lastAppliedJobRef.current = null;
      revokeGeneratedUrls();

      const nextScenes: SceneState[] = data.plan.scenes.map((scene) => ({
        ...scene,
        status: "idle",
      }));
      scenesRef.current = nextScenes;
      setScenes(nextScenes);
      setPlan(data.plan);
      planPromptRef.current = trimmed;
      planDurationRef.current = duration;
      planStyleRef.current = styleChoice;
      setFinalVideo(null);
      setFocusedSceneId(null);
      setNotice(null);
      variationRef.current = 0;
      setIsPlaying(false);
      setCurrentTime(0);
      setVideoDuration(0);
      setPhase("planned");
      // Do not auto-scroll: on a phone this jumps the whole page out of place.
    } catch (caught) {
      // A newer plan or a reset cancelled this request: no message needed.
      if (controller.signal.aborted && !timedOut) return;
      const message = timedOut
        ? "The local director brain took too long to answer. Press Retry to plan the film again."
        : caught instanceof TypeError
          ? "Could not reach the local studio over the network. Press Retry to plan the film again."
          : errorMessage(caught);
      setError(message);
      setPlanError(message);
      setPhase(previousPhase);
    } finally {
      window.clearTimeout(timer);
      if (planAbortRef.current === controller) planAbortRef.current = null;
    }
  }

  /** Shows one server job snapshot on screen: shot states, progress, errors and the final cut. */
  function applyJob(job: JobView) {
    // Skip a snapshot that is identical to the last one applied, so polling does
    // not re-render the whole page when nothing changed.
    const snapshot = JSON.stringify(job);
    if (lastAppliedJobRef.current === snapshot) return;
    lastAppliedJobRef.current = snapshot;
    if (job.status !== "done") setFinalVideo(null);
    const livePlan = job.plan;
    const next: SceneState[] = livePlan.scenes.map((scene, index) => {
      const shot = job.shots[index];
      const status: SceneStatus = shot ? sceneStatusFromShot(shot.status) : "idle";
      const clipId = shot?.clipId;
      return {
        ...scene,
        status,
        progress: shot ? Math.max(0, Math.min(100, Math.round(shot.progress))) : 0,
        error: shot?.error,
        videoId: clipId,
        clipUrl: clipId ? `/api/clips/${encodeURIComponent(clipId)}/content` : undefined,
        keyframeUrl: shot?.keyframe
          ? `/api/jobs/${job.id}/keyframe/${scene.id}?a=${shot.attempts}`
          : undefined,
      };
    });
    scenesRef.current = next;
    setScenes(next);
    setPlan(livePlan);
    setPlanError(null);

    if (job.status === "queued" || job.status === "running") {
      setActionError(null);
      setPhase("generating");
      return;
    }
    if (job.status === "stitching") {
      setActionError(null);
      setPhase("stitching");
      return;
    }
    if (job.status === "done" && job.finalVideo) {
      setError(null);
      setActionError(null);
      setNotice(null);
      setFinalVideo({
        id: job.finalVideo.id,
        url: job.finalVideo.url,
        downloadUrl: job.finalVideo.downloadUrl || `${job.finalVideo.url}?download=1`,
        totalSeconds: job.finalVideo.totalSeconds,
        title: job.finalVideo.title,
        width: job.finalVideo.width,
        height: job.finalVideo.height,
        scenes: job.finalVideo.scenes as HistoryScene[] | undefined,
      });
      setIsPlaying(false);
      setCurrentTime(0);
      setVideoDuration(job.finalVideo.totalSeconds);
      setPhase("complete");
      void refreshHistory();
      // Do not auto-scroll: on a phone this jumps the whole page out of place.
      return;
    }
    if (job.status === "cancelled") {
      setPhase("planned");
      setNotice("Render cancelled. Finished shots are kept, so you can continue or retry later.");
      return;
    }
    // "error": always tell the owner what went wrong.
    setPhase("planned");
    setActionError(job.error || "The render stopped. Press Retry to queue it again.");
  }

  /** Follows the server job until it finishes or stops. The render does not depend on this page. */
  async function pollJob(jobId: string, runId: number) {
    const signal = runAbortRef.current?.signal;
    let failures = 0;
    for (;;) {
      if (runIdRef.current !== runId) return;
      try {
        await sleep(JOB_POLL_MS, signal);
      } catch {
        return;
      }
      if (runIdRef.current !== runId || jobIdRef.current !== jobId) return;

      let response: Response;
      try {
        response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { cache: "no-store", signal });
      } catch {
        if (runIdRef.current !== runId || signal?.aborted) return;
        failures += 1;
        if (failures >= JOB_POLL_MAX_FAILURES) {
          setActionError(
            "Lost contact with the local studio. The render keeps running on this machine. Reload the page to check it.",
          );
          setPhase("planned");
          return;
        }
        try {
          await sleep(JOB_POLL_RETRY_MS, signal);
        } catch {
          return;
        }
        continue;
      }
      if (runIdRef.current !== runId || jobIdRef.current !== jobId) return;
      if (!response.ok) {
        failures += 1;
        if (failures >= JOB_POLL_MAX_FAILURES) {
          setActionError(await readError(response));
          setPhase("planned");
          return;
        }
        try {
          await sleep(JOB_POLL_RETRY_MS, signal);
        } catch {
          return;
        }
        continue;
      }
      failures = 0;

      const data = (await response.json().catch(() => null)) as { job?: JobView } | null;
      if (!data?.job) continue;
      applyJob(data.job);
      if (data.job.status === "done" || data.job.status === "error" || data.job.status === "cancelled") return;
    }
  }

  /** Sends the plan to the server queue. The server worker starts rendering on its own. */
  async function startJob(regenerate = false) {
    if (!plan) return;
    const runId = beginRun();
    jobIdRef.current = null;
    lastAppliedJobRef.current = null;
    setError(null);
    setActionError(null);
    setNotice(null);
    setFinalVideo(null);
    setFocusedSceneId(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setPhase("generating");

    let activePlan = plan;
    const promptChanged =
      planPromptRef.current !== prompt.trim() ||
      planDurationRef.current !== duration ||
      planStyleRef.current !== styleChoice;
    // Regenerate, or an edited prompt/duration, always asks the director brain for a brand new story first.
    if (regenerate || promptChanged) {
      if (regenerate) variationRef.current += 1;
      try {
        const planResponse = await fetch("/api/plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: prompt.trim(),
            duration,
            variation: variationRef.current + Date.now(),
            ...(styleChoice === "auto" ? {} : { style: styleChoice }),
          }),
          cache: "no-store",
          signal: runAbortRef.current?.signal,
        });
        if (!planResponse.ok) throw new Error(await readError(planResponse));
        const planData = (await planResponse.json().catch(() => null)) as PlanResponse | null;
        if (!planData || !planData.plan || !Array.isArray(planData.plan.scenes) || planData.plan.scenes.length === 0) {
          throw new Error("The director brain sent an empty plan. Press the button to try again.");
        }
        activePlan = planData.plan;
        planPromptRef.current = prompt.trim();
        planDurationRef.current = duration;
        planStyleRef.current = styleChoice;
        const freshScenes: SceneState[] = planData.plan.scenes.map((scene) => ({ ...scene, status: "idle" }));
        scenesRef.current = freshScenes;
        setScenes(freshScenes);
        setPlan(planData.plan);
        setFinalVideo(null);
      } catch (caught) {
        if (runIdRef.current !== runId || runAbortRef.current?.signal.aborted) return;
        setActionError(errorMessage(caught));
        setPhase("planned");
        return;
      }
      if (runIdRef.current !== runId) return;
    }

    let refFile: File;
    try {
      refFile = await getReferenceFile();
    } catch (caught) {
      if (runIdRef.current === runId) {
        setActionError(errorMessage(caught));
        setPhase("planned");
      }
      return;
    }
    if (runIdRef.current !== runId) return;

    // Silent mode: drop every spoken line so no voices are made and mouths stay shut.
    const jobPlan = talk
      ? activePlan
      : {
          ...activePlan,
          scenes: activePlan.scenes.map((scene) => ({ ...scene, dialogue: "", lines: [] })),
        };
    // Show the storyboard right away; the first poll replaces it with the server's real state.
    const queuedView: SceneState[] = jobPlan.scenes.map((scene) => ({
      ...scene,
      status: "idle",
      progress: 0,
      error: undefined,
      videoId: undefined,
      clipUrl: undefined,
      keyframeUrl: undefined,
    }));
    scenesRef.current = queuedView;
    setScenes(queuedView);

    const form = new FormData();
    form.append("plan", JSON.stringify(jobPlan));
    form.append("aspect", aspect);
    form.append("quality", quality);
    form.append("reference", refFile, refFile.name);

    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        body: form,
        signal: runAbortRef.current?.signal,
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { job?: JobView };
      if (!data.job) throw new Error("The local studio did not answer with a job. Press the button to try again.");
      if (runIdRef.current !== runId) return;
      jobIdRef.current = data.job.id;
      applyJob(data.job);
      void pollJob(data.job.id, runId);
    } catch (caught) {
      if (runIdRef.current !== runId || runAbortRef.current?.signal.aborted) return;
      setActionError(errorMessage(caught));
      setPhase("planned");
    }
  }

  /** Retries failed shots, resumes a cancelled job, or joins the final cut again. */
  async function retryCurrentJob() {
    setError(null);
    setActionError(null);
    setNotice(null);
    const jobId = jobIdRef.current;
    if (!jobId) {
      await startJob(false);
      return;
    }
    const runId = beginRun();
    setPhase("generating");
    try {
      const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
        method: "POST",
        cache: "no-store",
        signal: runAbortRef.current?.signal,
      });
      if (!response.ok) throw new Error(await readError(response));
      const data = (await response.json()) as { job?: JobView };
      if (!data.job) throw new Error("The local studio did not answer. Press the button to try again.");
      if (runIdRef.current !== runId) return;
      applyJob(data.job);
      if (data.job.status !== "done" && data.job.status !== "error" && data.job.status !== "cancelled") {
        void pollJob(jobId, runId);
      }
    } catch (caught) {
      if (runIdRef.current !== runId || runAbortRef.current?.signal.aborted) return;
      setActionError(errorMessage(caught));
      setPhase("planned");
    }
  }

  /** Stops the server job. Finished shots stay, so the user can continue later. */
  function cancelRun() {
    const wasBusy = phase === "generating" || phase === "stitching";
    const jobId = jobIdRef.current;
    runAbortRef.current?.abort();
    runIdRef.current += 1;
    setIsPlaying(false);
    setPhase(plan ? "planned" : "idle");
    if (wasBusy) setNotice("Render cancelled. Finished shots are kept, so you can continue or retry later.");
    if (jobId) {
      void fetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST", cache: "no-store" })
        .then(async (response) => (response.ok ? ((await response.json()) as { job?: JobView }) : null))
        .then((data) => {
          if (!data?.job || jobIdRef.current !== jobId) return;
          applyJob(data.job);
        })
        .catch(() => undefined);
    }
  }

  /** Restores the newest unfinished job after a reload, so leaving the page loses nothing. */
  async function resumeJob() {
    if (resumingRef.current) return;
    resumingRef.current = true;
    try {
      const response = await fetch("/api/jobs", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { jobs?: JobView[] };
      // Only a render that is still active can be resumed. Old failed or cancelled jobs must never appear as a new result.
      const job =
        data.jobs?.find((item) => item.status === "queued" || item.status === "running" || item.status === "stitching") ?? null;
      if (!job) return;
      if (jobIdRef.current !== null || runIdRef.current !== 0) return;
      const runId = beginRun();
      jobIdRef.current = job.id;
      variationRef.current = 0;
      applyJob(job);
      if (job.status === "queued" || job.status === "running" || job.status === "stitching") {
        void pollJob(job.id, runId);
      }
    } catch {
      // Nothing to resume.
    } finally {
      resumingRef.current = false;
    }
  }

  function regenerateFilm() {
    if (busy || !plan) return;
    setActionError(null);
    void startJob(true);
  }

  /** Downloads a finished film as an MP4. Uses a fetch so mobile browsers save the file instead of opening it. */
  async function downloadVideo(url: string, filename: string) {
    setDownloading(true);
    setActionError(null);
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`Download failed (${response.status}).`);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = filename.endsWith(".mp4") ? filename : `${filename}.mp4`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      setNotice("Download started.");
    } catch (error) {
      // Fall back to a normal browser download if the fetch cannot be completed.
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = filename.endsWith(".mp4") ? filename : `${filename}.mp4`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setNotice("Download started.");
      } catch {
        setActionError(error instanceof Error ? error.message : "Download failed. Try again.");
      }
    } finally {
      setDownloading(false);
    }
  }

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => undefined);
    else video.pause();
  }

  function seekTo(seconds: number) {
    const video = videoRef.current;
    if (!video) return;
    const max = video.duration && Number.isFinite(video.duration) ? video.duration : seconds;
    const target = Math.max(0, Math.min(max, seconds));
    video.currentTime = target;
    setCurrentTime(target);
    if (video.paused) void video.play().catch(() => undefined);
  }

  function resetFilm() {
    planAbortRef.current?.abort();
    runAbortRef.current?.abort();
    runIdRef.current += 1;
    jobIdRef.current = null;
    lastAppliedJobRef.current = null;
    setPlanError(null);
    revokeGeneratedUrls();
    if (uploadedRefUrlRef.current) {
      URL.revokeObjectURL(uploadedRefUrlRef.current);
      uploadedRefUrlRef.current = null;
    }
    scenesRef.current = [];
    setScenes([]);
    setPlan(null);
    setFinalVideo(null);
    setError(null);
    setActionError(null);
    setNotice(null);
    setFocusedSceneId(null);
    setHistoryOpen(null);
    setUploadError(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setVideoDuration(0);
    variationRef.current = 0;
    planPromptRef.current = "";
    planDurationRef.current = 0;
    planStyleRef.current = "auto";
    setPhase("idle");
    setReference(INITIAL_REFERENCE);
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function handlePrimary() {
    if (phase === "idle" || !plan) {
      void handlePlan();
      return;
    }
    if (phase !== "planned") return;
    if (allDone || failedCount > 0 || jobIdRef.current) {
      // Resume the same job: retry failed shots, continue cancelled ones, or join the final cut.
      void retryCurrentJob();
      return;
    }
    void startJob(false);
  }

  function openScene(scene: SceneState) {
    if (scene.keyframeUrl) setFocusedSceneId(scene.id);
  }

  function renderStage(): ReactNode {
    const vertical = aspect === "9:16" ? "vertical" : "";

    if (phase === "complete" && finalVideo) {
      const poster =
        scenes.find((scene) => scene.keyframeUrl)?.keyframeUrl || "/reference.jpg";
      const timeline =
        finalVideo.scenes && finalVideo.scenes.length > 0
          ? finalVideo.scenes
          : scenes.map((scene) => ({ id: scene.id, title: scene.title, duration: scene.duration }));
      const total = videoDuration || finalVideo.totalSeconds || 1;
      const clampedTime = Math.min(currentTime, total);
      const fillPct = Math.max(0, Math.min(100, (clampedTime / total) * 100));
      const starts: number[] = [];
      let acc = 0;
      for (const shot of timeline) {
        starts.push(acc);
        acc += shot.duration || 0;
      }
      return (
        <div className="final-block">
          <div className={`stage-wrap ${vertical}`}>
            <div className="stage">
              <video
                key={finalVideo.id}
                ref={videoRef}
                className="final-video"
                src={finalVideo.url}
                poster={poster}
                playsInline
                preload="metadata"
                onClick={togglePlay}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onEnded={() => setIsPlaying(false)}
                onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
                onLoadedMetadata={(event) => {
                  const d = event.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) setVideoDuration(d);
                }}
              />
              <div className="stage-top-row">
                <span className="pill">
                  <span className="pill-dot lime" />
                  Final cut
                </span>
                <span className="pill ghost">
                  {finalVideo.totalSeconds}s · {resLabel(finalVideo.width, finalVideo.height)}
                </span>
              </div>
              <div className="player-bar">
                <button
                  type="button"
                  className="player-btn"
                  onClick={togglePlay}
                  aria-label={isPlaying ? "Pause film" : "Play film"}
                >
                  {isPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
                </button>
                <span className="player-time">
                  {formatClock(clampedTime)} / {formatClock(total)}
                </span>
                <input
                  className="player-range"
                  type="range"
                  min={0}
                  max={total}
                  step={0.05}
                  value={clampedTime}
                  aria-label="Seek in the final film"
                  style={{ "--fill": `${fillPct}%` } as CSSProperties}
                  onChange={(event) => seekTo(Number(event.target.value))}
                />
                <span className="player-res">{resLabel(finalVideo.width, finalVideo.height)}</span>
              </div>
            </div>
          </div>
          {timeline.length > 1 ? (
            <div className="timeline" role="group" aria-label="Shot timeline">
              {timeline.map((shot, index) => {
                const active = clampedTime >= starts[index] && (index === timeline.length - 1 || clampedTime < starts[index] + (shot.duration || 0));
                return (
                  <button
                    key={`${shot.id ?? index}-${index}`}
                    type="button"
                    className={`tl-shot ${active ? "active" : ""}`}
                    style={{ flexGrow: Math.max(1, shot.duration || 1) }}
                    onClick={() => seekTo(starts[index])}
                    title={`Jump to shot ${index + 1}: ${shot.title}`}
                  >
                    <span className="tl-fill" style={{ width: active ? `${Math.max(0, Math.min(100, ((clampedTime - starts[index]) / Math.max(0.1, shot.duration || 1)) * 100))}%` : "0%" }} />
                    <span className="tl-num">{pad(index + 1)}</span>
                    <span className="tl-title">{shot.title}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      );
    }

    if (planError) {
      return (
        <div className={`stage-wrap ${vertical}`}>
          <div className="stage">
            <img className="stage-bg blurred" src={reference.url} alt="" />
            <div className="stage-shade" />
            <div className="stage-center" role="alert">
              <span className="empty-icon">
                <AlertCircle size={26} />
              </span>
              <span className="stage-kicker">Director brain stopped</span>
              <h2>No film plan yet.</h2>
              <p>{planError}</p>
              <button
                type="button"
                className="btn btn-primary btn-small"
                style={{ marginTop: 12 }}
                onClick={() => void handlePlan()}
              >
                <RefreshCw size={15} />
                Retry plan
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (phase === "planning") {
      return (
        <div className={`stage-wrap ${vertical}`}>
          <div className="stage">
            <img className="stage-bg blurred" src={reference.url} alt="" />
            <div className="stage-shade" />
            <div className="stage-center">
              <span className="loader-ring" aria-hidden="true" />
              <span className="stage-kicker">Local director brain</span>
              <h2>Writing your film…</h2>
              <p>Building the story, shot list, camera moves, palettes and sound cues on this machine.</p>
            </div>
          </div>
        </div>
      );
    }

    if (phase === "stitching") {
      const backdrop =
        [...scenes].reverse().find((scene) => scene.keyframeUrl)?.keyframeUrl ||
        reference.url;
      return (
        <div className={`stage-wrap ${vertical}`}>
          <div className="stage">
            <img className="stage-bg blurred" src={backdrop} alt="" />
            <div className="stage-shade" />
            <div className="stage-center">
              <span className="loader-ring" aria-hidden="true" />
              <span className="stage-kicker">Final assembly</span>
              <h2>Joining your final cut…</h2>
              <p>
                Joining {scenes.length} shots, voicing the dialogue and mixing the score locally. You can close this tab.
              </p>
            </div>
          </div>
        </div>
      );
    }

    if (phase === "generating") {
      const scene = activeScenes[0] ?? scenes[0];
      const background = scene?.keyframeUrl || reference.url;
      const hasFrame = Boolean(scene?.keyframeUrl);
      const stageStatus =
        !scene || scene.status === "idle"
          ? "Starting shot"
          : scene.status === "keyframe"
            ? "Painting keyframe"
            : scene.status === "filming"
              ? "Rendering"
              : scene.status === "done"
                ? "Shot ready"
                : "Needs retry";
      return (
        <div className={`stage-wrap ${vertical}`}>
          <div className="stage">
            <img className={`stage-bg ${hasFrame ? "" : "blurred"}`} src={background} alt="" />
            <div className="stage-shade" />
            <div className="stage-top-row">
              <span className="pill">
                <span className="pill-dot lime pulsing" />
                Rendering
              </span>
              <span className="pill ghost">
                {doneCount}/{scenes.length} shots done
              </span>
            </div>
            <div className="stage-caption">
              <span className="stage-kicker">
                Shot {pad(scene?.id ?? Math.min(doneCount + 1, scenes.length || 1))} · {stageStatus}
              </span>
              <h2>{scene?.title ?? "Rolling…"}</h2>
              <p>{scene?.storyBeat}</p>
              <div className="render-meter">
                <div className="render-meter-top">
                  <span>
                    {activeScenes.length > 1
                      ? `${activeScenes.length} shots in parallel`
                      : "Runs on this machine, even if you close the tab"}
                  </span>
                  <span>
                    {progressPct}% · about {timeLeftMin} min left
                  </span>
                </div>
                <div className="bar">
                  <span style={{ width: `${Math.max(3, progressPct)}%` }} />
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-small stage-cancel" onClick={cancelRun}>
                <X size={14} />
                Cancel render
              </button>
            </div>
          </div>
        </div>
      );
    }

    const planned = Boolean(plan) && phase === "planned";

    return (
      <div className={`stage-wrap ${vertical}`}>
        <div className="stage">
          <img className="stage-bg" src={reference.url} alt="" />
          <div className="stage-shade" />
          <div className="stage-top-row">
            <span className="pill">
              <span className="pill-dot lime" />
              {planned ? "Storyboard ready" : "Reference frame"}
            </span>
            <span className="pill ghost">
              {planned && plan
                ? `${scenes.length} shots`
                : `${aspect} · 2D anime`}
            </span>
          </div>
          <div className="stage-caption">
            {planned && plan ? (
              <>
                <span className="stage-kicker">Up next</span>
                <h2>{plan.title}</h2>
                <p>{plan.logline}</p>
              </>
            ) : (
              <>
                <span className="stage-kicker">Style anchor</span>
                <h2>Every frame starts here.</h2>
                <p>
                  This frame locks the face, mood and 2D anime look. Upload your own
                  character, or keep this moonlit sample.
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  const statusHeading =
    phase === "generating"
      ? `Rendering ${doneCount}/${scenes.length || 0}`
      : phase === "stitching"
        ? "Joining final cut"
        : phase === "complete"
          ? "All shots rendered"
          : phase === "planning"
            ? "Writing storyboard"
            : !plan
              ? "Waiting for a story"
              : allDone
                ? "Ready to join"
                : failedCount > 0
                  ? "Some shots need retry"
                  : "Ready to render";

  const primaryDisabled =
    phase === "planning" || phase === "generating" || phase === "stitching";
  const primaryLabel =
    phase === "planning"
      ? "Writing storyboard…"
      : phase === "generating"
        ? `Rendering shots · ${doneCount}/${scenes.length}`
        : phase === "stitching"
          ? "Joining final cut…"
          : phase === "complete"
            ? "Start a new film"
            : !plan
              ? "Plan my film"
              : allDone
                ? "Join final cut"
                : failedCount > 0
                  ? "Retry failed shots"
                  : "Generate film";
  const durationFill = ((duration - MIN_DURATION) / (MAX_DURATION - MIN_DURATION)) * 100;
  const sliderStyle = { "--fill": `${durationFill}%` } as CSSProperties;

  return (
    <div className="site" ref={topRef} id="top">
      <div className="grain" aria-hidden="true" />

      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="#top" aria-label="KAGE home">
            <span className="brand-mark">
              <Moon size={19} strokeWidth={2.4} />
            </span>
            <span className="brand-text">
              KAGE<span className="brand-dot">.</span>
            </span>
          </a>
          <nav className="site-nav" aria-label="Page sections">
            <a href="#studio">Studio</a>
            <a href="#how">How it works</a>
          </nav>
          <div className="header-actions">
            <span className="api-pill ready">
              <span className="pulse-dot" />
              {status === null ? "Starting local studio" : "Local studio"}
            </span>
          </div>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow hero-eyebrow">
              <Sparkles size={13} />
              Local AI anime film studio
            </span>
            <h1>
              Type a story.
              <br />
              Watch it become <span className="hero-accent">anime.</span>
            </h1>
            <p>
              One idea becomes a full 2D anime short — written, painted, animated and
              scored on this machine. No API keys. No cloud.
            </p>
          </div>
          <div className="hero-proof" aria-label="Studio facts">
            <div>
              <strong>120s</strong>
              <span>max film length</span>
            </div>
            <div>
              <strong>0</strong>
              <span>API keys, accounts or cloud</span>
            </div>
            <div>
              <strong>2D</strong>
              <span>hand-drawn anime look</span>
            </div>
          </div>
        </section>

        <section className="studio" id="studio" aria-label="Film studio">
          <aside className="desk">
            <div className="desk-head">
              <div>
                <span className="step-tag">01 / Director desk</span>
                <h2>Make your film</h2>
              </div>
              {plan ? (
                phase === "generating" || phase === "stitching" ? (
                  <button type="button" className="text-btn" onClick={cancelRun}>
                    <X size={14} />
                    Cancel render
                  </button>
                ) : (
                  <button type="button" className="text-btn" onClick={resetFilm}>
                    <RotateCcw size={14} />
                    New film
                  </button>
                )
              ) : null}
            </div>

            <fieldset className="desk-fieldset" disabled={busy}>
              <div className="field-block">
                <label className="field-label" htmlFor="story-idea">
                  <span>Story idea</span>
                  <span className="field-count">{prompt.length}/1200</span>
                </label>
                <textarea
                  id="story-idea"
                  className="story-input"
                  value={prompt}
                  onChange={(event) => {
                    setPrompt(event.target.value.slice(0, 1200));
                    if (error) setError(null);
                    if (planError) setPlanError(null);
                  }}
                  maxLength={1200}
                  rows={5}
                  placeholder="A lone swordswoman crosses a moonlit city to return a stolen memory…"
                />
                <div className="idea-chips">
                  <span className="chips-label">Try an idea</span>
                  {IDEAS.map((idea) => (
                    <button
                      key={idea.label}
                      type="button"
                      className="idea-chip"
                      onClick={() => {
                        setPrompt(idea.prompt);
                        setError(null);
                      }}
                    >
                      {idea.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-block">
                <span className="field-label">
                  <span>Reference frame</span>
                  <span className="field-count">PNG · JPG · WebP · 10 MB</span>
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={handleReferenceUpload}
                  tabIndex={-1}
                />
                <button
                  type="button"
                  className="reference-box"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <span className="reference-thumb">
                    <img src={reference.url} alt="" />
                  </span>
                  <span className="reference-text">
                    <strong>{reference.name}</strong>
                    <small>Click to replace with your character or art</small>
                  </span>
                  <span className="reference-icon">
                    <Upload size={17} />
                  </span>
                </button>
                {!reference.isSample ? (
                  <button type="button" className="inline-link" onClick={useSampleReference}>
                    <RotateCcw size={13} />
                    Use the sample frame
                  </button>
                ) : null}
                {uploadError ? (
                  <p className="inline-error">
                    <AlertCircle size={14} />
                    {uploadError}
                  </p>
                ) : null}
              </div>

              <div className="field-block">
                <div className="duration-head">
                  <span className="field-label">Film length</span>
                  <span className="duration-value">
                    {duration}
                    <small>s</small>
                  </span>
                </div>
                <input
                  className="duration-slider"
                  type="range"
                  min={MIN_DURATION}
                  max={MAX_DURATION}
                  step={DURATION_STEP}
                  value={duration}
                  style={sliderStyle}
                  aria-label="Film length in seconds"
                  aria-valuetext={`${duration} seconds`}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (isValidDuration(value)) setDuration(value);
                  }}
                />
                <div className="duration-quick" role="group" aria-label="Quick lengths">
                  {[16, 32, 60, 120].map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={duration === value ? "active" : ""}
                      onClick={() => setDuration(value)}
                    >
                      {value}s
                    </button>
                  ))}
                </div>
                <p className="shot-schedule">
                  <Clock size={13} />
                  <span>
                    {durations.length} {durations.length === 1 ? "shot" : "shots"} ·{" "}
                    {durations.join(" + ")}s
                  </span>
                </p>
              </div>

              <div className="field-block">
                <span className="field-label">Frame</span>
                <div className="segmented" role="group" aria-label="Aspect ratio">
                  <button
                    type="button"
                    className={`seg-btn ${aspect === "16:9" ? "active" : ""}`}
                    onClick={() => setAspect("16:9")}
                    aria-pressed={aspect === "16:9"}
                  >
                    <span className="ratio-icon landscape" aria-hidden="true" />
                    <span>
                      <strong>16:9</strong>
                      <small>Landscape</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${aspect === "9:16" ? "active" : ""}`}
                    onClick={() => setAspect("9:16")}
                    aria-pressed={aspect === "9:16"}
                  >
                    <span className="ratio-icon portrait" aria-hidden="true" />
                    <span>
                      <strong>9:16</strong>
                      <small>Vertical</small>
                    </span>
                  </button>
                </div>
              </div>

              <div className="field-block">
                <span className="field-label">Cartoon style</span>
                <div className="segmented" role="group" aria-label="Cartoon style">
                  {([
                    ["auto", "Auto"],
                    ["fight", "Fight scene"],
                    ["kids", "Kids cartoon"],
                    ["anime", "Anime"],
                    ["chibi", "Chibi"],
                    ["cartoon", "Cartoon"],
                    ["blocky", "Blocky"],
                    ["stick", "Stick figures"],
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      className={`seg-btn ${styleChoice === value ? "active" : ""}`}
                      onClick={() => setStyleChoice(value)}
                      aria-pressed={styleChoice === value}
                    >
                      <span>
                        <strong>{label}</strong>
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-block">
                <span className="field-label">Character voices</span>
                <div className="segmented" role="group" aria-label="Character voices">
                  <button
                    type="button"
                    className={`seg-btn ${talk ? "active" : ""}`}
                    onClick={() => setTalk(true)}
                    aria-pressed={talk}
                  >
                    <span>
                      <strong>Talk</strong>
                      <small>Voices on</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${!talk ? "active" : ""}`}
                    onClick={() => setTalk(false)}
                    aria-pressed={!talk}
                  >
                    <span>
                      <strong>Silent</strong>
                      <small>Music only</small>
                    </span>
                  </button>
                </div>
              </div>

              <div className="field-block">
                <span className="field-label">Render quality</span>
                <div className="segmented" role="group" aria-label="Render quality">
                  <button
                    type="button"
                    className={`seg-btn quality ${quality === "standard" ? "active" : ""}`}
                    onClick={() => setQuality("standard")}
                    aria-pressed={quality === "standard"}
                  >
                    <span>
                      <strong>Standard</strong>
                      <small>720p · faster</small>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`seg-btn quality ${quality === "cinematic" ? "active" : ""}`}
                    onClick={() => setQuality("cinematic")}
                    aria-pressed={quality === "cinematic"}
                  >
                    <span>
                      <strong>Cinematic</strong>
                      <small>1080p · sharper</small>
                    </span>
                  </button>
                </div>
              </div>
            </fieldset>

            <div className="estimate-row">
              <div>
                <span>Local render engine</span>
                <small>
                  {status?.motion || "KAGE Motion Engine"} · {status?.fps || 24} fps ·{" "}
                  {aspect} {quality === "cinematic" ? "1080p" : "720p"}
                </small>
              </div>
              <span className="estimate-tag">Local</span>
            </div>

            <button
              type="button"
              className="btn btn-primary cta"
              onClick={phase === "complete" ? resetFilm : handlePrimary}
              disabled={primaryDisabled}
            >
              {primaryDisabled ? (
                <Loader2 size={18} className="spin" />
              ) : phase === "complete" ? (
                <RotateCcw size={18} />
              ) : allDone && plan ? (
                <Clapperboard size={18} />
              ) : failedCount > 0 && plan ? (
                <RefreshCw size={18} />
              ) : (
                <Sparkles size={18} />
              )}
              {primaryLabel}
            </button>

            {error ? (
              <div className="inline-error desk-error" role="alert">
                <AlertCircle size={15} />
                <span>{error}</span>
                {planError ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    style={{ marginLeft: "auto", flex: "none" }}
                    onClick={() => void handlePlan()}
                  >
                    <RefreshCw size={14} />
                    Retry
                  </button>
                ) : null}
              </div>
            ) : null}

            <p className="cta-note">
              Everything runs on this machine. No API keys, no accounts and no uploads to a
              cloud. Estimated render time: about {estimateMinutes} min for this {duration}-second film
              {talk ? "" : " (silent is faster)"}.
            </p>
          </aside>

          <div className="stage-col">
            <div className="stage-head">
              <span className="eyebrow">Preview stage</span>
              <span className="stage-spec">
                {aspect} · {quality === "cinematic" ? "1080p" : "720p"} ·{" "}
                {status?.motion || "KAGE Motion Engine"}
              </span>
            </div>

            {renderStage()}

            {plan && phase !== "planning" ? (
              <div className={`film-summary ${finalVideo ? "has-final" : ""}`} ref={summaryRef}>
                <div className="summary-top">
                  <div className="summary-copy">
                    <span className={`eyebrow ${finalVideo ? "lime" : ""}`}>
                      {finalVideo ? "Final cut ready" : "Storyboard locked"}
                    </span>
                    <h2>{plan.title}</h2>
                    <p>{plan.logline}</p>
                  </div>
                  {finalVideo ? (
                    <div className="summary-actions">
                      <button
                        type="button"
                        className="btn btn-lime btn-small"
                        disabled={downloading}
                        onClick={() => void downloadVideo(finalVideo.downloadUrl, `${finalVideo.title || "kage-film"}.mp4`)}
                      >
                        <Download size={16} />
                        {downloading ? "Downloading..." : "Download MP4"}
                      </button>
                      {finalVideo.width && finalVideo.height && Math.min(finalVideo.width, finalVideo.height) < 1080 ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-small"
                          disabled={downloading}
                          onClick={() =>
                            void downloadVideo(`${finalVideo.url}?download=1&res=1080`, `${finalVideo.title || "kage-film"}-1080p.mp4`)
                          }
                        >
                          <Download size={15} />
                          Export 1080p
                        </button>
                      ) : null}
                      {finalVideo.width && finalVideo.height && Math.min(finalVideo.width, finalVideo.height) > 720 ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-small"
                          disabled={downloading}
                          onClick={() =>
                            void downloadVideo(`${finalVideo.url}?download=1&res=720`, `${finalVideo.title || "kage-film"}-720p.mp4`)
                          }
                        >
                          <Download size={15} />
                          Export 720p
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        onClick={regenerateFilm}
                      >
                        <RefreshCw size={15} />
                        Regenerate
                      </button>
                      <button type="button" className="btn btn-ghost btn-small" onClick={resetFilm}>
                        <RotateCcw size={15} />
                        New film
                      </button>
                    </div>
                  ) : (
                    <div className="summary-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-small"
                        onClick={handlePrimary}
                        disabled={primaryDisabled}
                      >
                        {primaryDisabled ? (
                          <Loader2 size={15} className="spin" />
                        ) : allDone || failedCount > 0 ? (
                          <RefreshCw size={15} />
                        ) : (
                          <Sparkles size={15} />
                        )}
                        {primaryDisabled
                          ? phase === "stitching"
                            ? "Joining final cut…"
                            : "Rendering…"
                          : allDone
                            ? "Join final cut"
                            : failedCount > 0
                              ? "Retry failed shots"
                              : "Generate film"}
                      </button>
                    </div>
                  )}
                </div>
                <div className="summary-chips">
                  <span>
                    <Clock size={13} />
                    {scenes.reduce((sum, scene) => sum + scene.duration, 0)}s film
                  </span>
                  <span>
                    <Film size={13} />
                    {scenes.length} shots
                  </span>
                  <span>
                    <Sparkles size={13} />
                    {aspect} · {quality === "cinematic" ? "1080p" : "720p"}
                  </span>
                  {plan.style ? (
                    <span>
                      <Sparkles size={13} />
                      {STYLE_LABEL[plan.style] || plan.style} · {plan.genre}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}

            <section className="storyboard" ref={storyboardRef} aria-live="polite">
              <div className="storyboard-head">
                <div>
                  <span className="eyebrow">Shot list</span>
                  <h2>{plan && phase !== "planning" ? "The shot list" : "Your storyboard"}</h2>
                </div>
                {scenes.length > 0 && phase !== "planning" ? (
                  <div className="board-progress">
                    <div className="board-progress-top">
                      <span>{statusHeading}</span>
                      <strong>{progressPct}%</strong>
                    </div>
                    <div className="bar">
                      <span style={{ width: `${progressPct}%` }} />
                    </div>
                  </div>
                ) : null}
              </div>

              {notice ? (
                <div className="notice info" role="status">
                  <Info size={18} />
                  <div>
                    <strong>Render stopped</strong>
                    <p>{notice}</p>
                  </div>
                  <button
                    type="button"
                    className="notice-close"
                    onClick={() => setNotice(null)}
                    aria-label="Dismiss message"
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : null}

              {actionError ? (
                <div className="notice error" role="alert">
                  <AlertCircle size={18} />
                  <div>
                    <strong>We hit a snag.</strong>
                    <p>{actionError}</p>
                  </div>
                  {plan && phase === "planned" ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-small"
                      style={{ marginLeft: "auto", flex: "none" }}
                      onClick={() => void retryCurrentJob()}
                    >
                      <RefreshCw size={14} />
                      Retry
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="notice-close"
                    onClick={() => setActionError(null)}
                    aria-label="Dismiss error"
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : null}

              {phase === "planning" ? (
                <div className="scene-grid" aria-hidden="true">
                  {[0, 1, 2, 3].map((item) => (
                    <div className="scene-card skeleton-card" key={item}>
                      <div className="sk-thumb shimmer" />
                      <div className="sk-body">
                        <div className="sk-line w40 shimmer" />
                        <div className="sk-line w90 shimmer" />
                        <div className="sk-line w70 shimmer" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : scenes.length === 0 ? (
                <div className="empty-board">
                  <span className="empty-icon">
                    <Clapperboard size={26} />
                  </span>
                  <h3>Your shot list will appear here</h3>
                  <p>
                    Describe a story on the left. The local director brain breaks it into
                    shots, camera moves, palettes, weather and sound cues.
                  </p>
                  <div className="empty-tags" aria-hidden="true">
                    <span>01 · Establishing</span>
                    <span>02 · Turn</span>
                    <span>03 · Payoff</span>
                  </div>
                </div>
              ) : (
                <div className="scene-grid">
                  {scenes.map((scene, index) => {
                    const cardBusy =
                      scene.status === "keyframe" || scene.status === "filming";
                    return (
                      <article
                        className={`scene-card status-${scene.status}`}
                        key={scene.id}
                      >
                        <button
                          type="button"
                          className="scene-thumb"
                          onClick={() => openScene(scene)}
                          disabled={!scene.keyframeUrl}
                          aria-label={
                            scene.keyframeUrl
                              ? `Open preview for shot ${scene.id}: ${scene.title}`
                              : `Shot ${scene.id}: ${scene.title}`
                          }
                        >
                          {scene.keyframeUrl ? (
                            <img src={scene.keyframeUrl} alt={`${scene.title} keyframe`} />
                          ) : (
                            <span className="thumb-placeholder">
                              <span className="placeholder-number" aria-hidden="true">
                                {pad(scene.id)}
                              </span>
                              <Film size={22} />
                              <span>{scene.shotType}</span>
                            </span>
                          )}
                          <span className="thumb-chips">
                            <span className="shot-chip">Shot {pad(scene.id)}</span>
                            <span className="dur-chip">{scene.duration}s</span>
                          </span>
                          {scene.status === "done" ? (
                            <span className="thumb-play">
                              <Play size={18} fill="currentColor" />
                            </span>
                          ) : null}
                          {cardBusy ? (
                            <span className="thumb-state">
                              <Loader2 size={13} className="spin" />
                              {scene.status === "keyframe"
                                ? "Painting keyframe"
                                : scene.progress
                                  ? `Rendering · ${Math.round(scene.progress)}%`
                                  : "Rendering"}
                            </span>
                          ) : null}
                          {scene.status === "error" ? (
                            <span className="thumb-state bad">
                              <AlertCircle size={13} />
                              Needs retry
                            </span>
                          ) : null}
                          {scene.status === "filming" ? (
                            <span className="thumb-progress">
                              <span
                                style={{
                                  width: `${Math.max(4, Math.min(100, scene.progress ?? 0))}%`,
                                }}
                              />
                            </span>
                          ) : null}
                        </button>

                        <div className="scene-body">
                          <h3>{scene.title}</h3>
                          <span className="scene-shot">
                            {scene.shotType} · {scene.cameraMove}
                          </span>
                          <p>{scene.storyBeat}</p>
                          {scene.actors && scene.actors.length > 0 ? (
                            <div className="scene-tech">
                              {scene.actors.map((actor) => (
                                <span className="tech-chip" key={actor.char}>
                                  {plan?.cast?.[actor.char]?.name || `Lead ${actor.char + 1}`} ·{" "}
                                  {ACTION_LABEL[actor.action] || actor.action}
                                </span>
                              ))}
                              {scene.id > 1 ? (
                                <span className="tech-chip ghost">
                                  {TRANSITION_LABEL[scene.transition] || scene.transition}
                                </span>
                              ) : null}
                            </div>
                          ) : scene.id > 1 ? (
                            <div className="scene-tech">
                              <span className="tech-chip ghost">
                                {TRANSITION_LABEL[scene.transition] || scene.transition}
                              </span>
                            </div>
                          ) : null}
                          {scene.lines && scene.lines.length > 0 ? (
                            <div className="scene-lines">
                              {scene.lines.map((line, lineIndex) => (
                                <p className="scene-line" key={`${scene.id}-line-${lineIndex}`}>
                                  <span className="scene-line-who">
                                    {plan?.cast?.[line.char]?.name || `Lead ${line.char + 1}`}
                                  </span>
                                  <span>{line.text}</span>
                                </p>
                              ))}
                            </div>
                          ) : scene.dialogue ? (
                            <p className="scene-dialogue">“{scene.dialogue}”</p>
                          ) : null}
                          {scene.error ? (
                            <p className="scene-error">
                              <AlertCircle size={13} />
                              {scene.error}
                            </p>
                          ) : null}
                          <div className="scene-foot">
                            <span className={`scene-status ${scene.status}`}>
                              <span className="dot" />
                              {SCENE_STATUS_LABEL[scene.status]}
                            </span>
                            <span className="scene-index">
                              {pad(index + 1)} / {pad(scenes.length)}
                            </span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {plan && phase !== "planning" ? (
                <div className="bible-grid">
                  {plan.cast && plan.cast.length > 0 ? (
                    <div className="bible-card cast-card">
                      <span className="eyebrow">Cast · locked across every shot</span>
                      <div className="cast-list">
                        {plan.cast.map((member) => (
                          <span className="cast-chip" key={member.name}>
                            <span className="cast-swatches" aria-hidden="true">
                              <i style={{ background: member.hair }} />
                              <i style={{ background: member.top }} />
                              <i style={{ background: member.accent }} />
                            </span>
                            <span className="cast-text">
                              <strong>{member.name}</strong>
                              <small>
                                {member.role} · {member.hairStyle} hair ·{" "}
                                {member.accessory === "none" ? "no prop" : member.accessory}
                                {member.fromReference ? " · colors from reference" : ""}
                              </small>
                              {member.personality ? <small className="cast-persona">{member.personality}</small> : null}
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                  <div className="bible-card">
                    <span className="eyebrow">Lead continuity</span>
                    <p>{plan.characterSheet}</p>
                  </div>
                  <div className="bible-card">
                    <span className="eyebrow">Style bible</span>
                    <p>{plan.styleBible}</p>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="history" aria-label="Video history">
              <div className="history-head">
                <div>
                  <span className="eyebrow">
                    <History size={12} /> Saved on this machine
                  </span>
                  <h2>Video history</h2>
                </div>
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => void refreshHistory()}
                  disabled={historyLoading}
                >
                  <RefreshCw size={14} className={historyLoading ? "spin" : ""} />
                  Refresh
                </button>
              </div>
              {history.length === 0 ? (
                <p className="history-empty">
                  {historyLoading
                    ? "Loading saved films…"
                    : "Finished films are saved here automatically. Render your first film and it will appear in this list."}
                </p>
              ) : (
                <div className="history-grid">
                  {history.map((item) => (
                    <article className="history-card" key={item.id}>
                      <button
                        type="button"
                        className="history-thumb"
                        onClick={() => setHistoryOpen(item)}
                        aria-label={`Play ${item.title}`}
                      >
                        <video
                          src={`${item.url}#t=0.3`}
                          preload="metadata"
                          muted
                          playsInline
                          tabIndex={-1}
                        />
                        <span className="history-play">
                          <Play size={18} fill="currentColor" />
                        </span>
                        <span className="history-dur">{formatClock(item.totalSeconds)}</span>
                      </button>
                      <div className="history-meta">
                        <h3>{item.title}</h3>
                        <span className="history-sub">
                          {resLabel(item.width, item.height)} · {item.aspect} ·{" "}
                          {formatBytes(item.bytes)} · {formatDate(item.createdAt)}
                        </span>
                        <div className="history-actions">
                          <button
                            type="button"
                            className="btn btn-lime btn-small"
                            onClick={() => setHistoryOpen(item)}
                          >
                            <Play size={14} fill="currentColor" />
                            Play
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-small"
                            disabled={downloading}
                            onClick={() => void downloadVideo(item.downloadUrl, `${item.title || "kage-film"}.mp4`)}
                          >
                            <Download size={14} />
                            MP4
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        </section>

        <section className="how" id="how">
          <div className="how-inner">
            <div className="how-head">
              <div>
                <span className="eyebrow">Inside the brain</span>
                <h2>
                  One idea in.
                  <br />
                  A whole film out.
                </h2>
              </div>
              <p>
                KAGE runs its own director brain, frame painter, 2D character rig, motion
                renderer and music maker on this machine. No accounts, no API keys and no
                cloud. The rig animates the cast over a painted backdrop, then every shot is
                joined with transitions into one film.
              </p>
            </div>

            <div className="how-grid">
              <article className="how-card">
                <span className="how-number">01</span>
                <span className="how-icon">
                  <Clapperboard size={21} />
                </span>
                <h3>The local brain writes the film</h3>
                <p>
                  The director brain reads your idea and builds a title, shot list, cast,
                  character actions, camera moves, color palettes, weather, transitions and
                  sound cues. Pick Fight scene for stick-fighter fight choreography, or
                  Kids cartoon for bright flat cartoon characters. On Auto it reads your
                  words and picks fight scene, kids cartoon, anime or another look. Every
                  shot keeps the same locked cast.
                </p>
              </article>
              <article className="how-card">
                <span className="how-number">02</span>
                <span className="how-icon">
                  <ImageIcon size={21} />
                </span>
                <h3>The painter sets the scene. The rig animates the cast</h3>
                <p>
                  The painter builds a deep-focus backdrop from your reference, with light
                  shafts, sky paint, weather and color grades. On top of it, the 2D character
                  rig draws articulated figures frame by frame. The lead takes its colors from
                  your reference, so faces, outfits and hair stay consistent across shots.
                </p>
              </article>
              <article className="how-card">
                <span className="how-number">03</span>
                <span className="how-icon">
                  <Sparkles size={21} />
                </span>
                <h3>Characters walk, run, jump and fight</h3>
                <p>
                  Each shot plays real character clips: walks, runs, dashes, jumps, strikes,
                  blocks, power-ups, cheers and knock-downs. Camera moves, rain, snow, petals
                  or embers, film grain and fades finish the frame. KAGE then joins the shots
                  with cross-fades and an original local score into one MP4 up to 120 seconds.
                </p>
              </article>
            </div>

            <ul className="spec-strip">
              <li>
                <Check size={15} /> Films from 8 to 120 seconds
              </li>
              <li>
                <Check size={15} /> Shots of 4, 8 or 12 seconds
              </li>
              <li>
                <Check size={15} /> No API keys or cloud services
              </li>
              <li>
                <Check size={15} /> Animated characters with locked designs
              </li>
              <li>
                <Check size={15} /> One MP4 with an original score and transitions
              </li>
            </ul>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <span className="brand-mark small">
              <Moon size={15} strokeWidth={2.4} />
            </span>
            <span>
              <strong>KAGE</strong>
              <small>2D anime films, rendered on this machine.</small>
            </span>
          </div>
          <p>KAGE local brain · local frame painter · local motion engine · ffmpeg</p>
        </div>
      </footer>

      {historyOpen ? (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`Play saved film: ${historyOpen.title}`}
          onClick={() => setHistoryOpen(null)}
        >
          <div className="lightbox-panel" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setHistoryOpen(null)}
              aria-label="Close video"
            >
              <X size={18} />
            </button>
            <video
              className="lightbox-media"
              src={historyOpen.url}
              controls
              autoPlay
              playsInline
            />
            <div className="lightbox-meta">
              <span className="eyebrow">
                Saved film · {formatClock(historyOpen.totalSeconds)} ·{" "}
                {resLabel(historyOpen.width, historyOpen.height)}
              </span>
              <h3>{historyOpen.title}</h3>
              <p>
                {historyOpen.genre ? `${historyOpen.genre} · ` : ""}
                {historyOpen.scenes.length} {historyOpen.scenes.length === 1 ? "shot" : "shots"} · saved{" "}
                {formatDate(historyOpen.createdAt)}
              </p>
              <div className="lightbox-actions">
                <button
                  type="button"
                  className="btn btn-lime btn-small"
                  disabled={downloading}
                  onClick={() => void downloadVideo(historyOpen.downloadUrl, `${historyOpen.title || "kage-film"}.mp4`)}
                >
                  <Download size={15} />
                  Download MP4
                </button>
                {Math.min(historyOpen.width, historyOpen.height) < 1080 ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={downloading}
                    onClick={() => void downloadVideo(`${historyOpen.url}?download=1&res=1080`, `${historyOpen.title || "kage-film"}-1080p.mp4`)}
                  >
                    <Download size={15} />
                    Export 1080p
                  </button>
                ) : null}
                {Math.min(historyOpen.width, historyOpen.height) > 720 ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    disabled={downloading}
                    onClick={() => void downloadVideo(`${historyOpen.url}?download=1&res=720`, `${historyOpen.title || "kage-film"}-720p.mp4`)}
                  >
                    <Download size={15} />
                    Export 720p
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {focusedScene ? (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`Shot ${focusedScene.id}: ${focusedScene.title}`}
          onClick={() => setFocusedSceneId(null)}
        >
          <div className="lightbox-panel" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="lightbox-close"
              onClick={() => setFocusedSceneId(null)}
              aria-label="Close preview"
            >
              <X size={18} />
            </button>
            {focusedScene.clipUrl ? (
              <video
                className="lightbox-media"
                src={focusedScene.clipUrl}
                poster={focusedScene.keyframeUrl}
                controls
                autoPlay
                playsInline
              />
            ) : (
              <img
                className="lightbox-media"
                src={focusedScene.keyframeUrl}
                alt={`${focusedScene.title} keyframe`}
              />
            )}
            <div className="lightbox-meta">
              <span className="eyebrow">
                Shot {pad(focusedScene.id)} · {focusedScene.duration}s ·{" "}
                {SCENE_STATUS_LABEL[focusedScene.status]}
              </span>
              <h3>{focusedScene.title}</h3>
              <p>{focusedScene.storyBeat}</p>
            </div>
          </div>
        </div>
      ) : null}

      <div className="sr-only" aria-live="polite">
        {phase === "generating"
          ? `${doneCount} of ${scenes.length} shots are done.`
          : phase === "stitching"
            ? "Joining the final cut."
            : phase === "complete"
              ? "Final cut is ready."
              : ""}
      </div>
    </div>
  );
}

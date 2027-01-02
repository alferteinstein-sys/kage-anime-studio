import { AppError } from "../errors";
import { isPaletteKey } from "../style";
import type {
  Accessory,
  ActorSlot,
  AnimalKind,
  AnimAction,
  AnimStyle,
  CameraKey,
  CharacterSpec,
  CharacterVoice,
  DialogueLine,
  ElementKey,
  EnvironmentKey,
  FilmScene,
  HairStyle,
  PaletteKey,
  SceneActor,
  SceneDuration,
  ShotKey,
  TransitionKey,
  WeaponKind,
  WeatherKey,
} from "../types";

/** Fantasy weapons and elements a stick fighter can carry. */
const WEAPON_KEYS: WeaponKind[] = ["sword", "blade", "staff", "hammer", "axe", "spear", "scythe"];
const ELEMENT_KEYS: ElementKey[] = ["fire", "ice", "lightning", "wind", "earth"];

export const SHOT_KEYS: ShotKey[] = [
  "wide",
  "finale",
  "medium",
  "closeup",
  "detail",
  "action",
  "silhouette",
  "sky",
];

export const CAMERA_KEYS: CameraKey[] = [
  "pushIn",
  "pullOut",
  "panLeft",
  "panRight",
  "tiltUp",
  "tiltDown",
  "whip",
  "drift",
];

export const WEATHER_KEYS: WeatherKey[] = [
  "clear",
  "rain",
  "snow",
  "petals",
  "embers",
  "wind",
];

export const DURATIONS: SceneDuration[] = [4, 8, 12];

export const ANIM_ACTIONS: AnimAction[] = [
  "idle",
  "walk",
  "run",
  "dash",
  "jump",
  "strike",
  "block",
  "power",
  "cheer",
  "wave",
  "fall",
  "talk",
  "point",
  "interact",
  "door",
  "fight",
  "punch",
  "kick",
  "dodge",
  "hit",
  "getup",
  "victory",
  "pickup",
  "sit",
  "throw",
];

export const TRANSITION_KEYS: TransitionKey[] = ["cut", "fade"];
const ENTRANCE_KEYS = ["none", "left", "right", "door"] as const;

export const ANIM_STYLES: AnimStyle[] = ["anime", "cartoon", "chibi", "stick", "blocky", "fight", "kids"];

export const HAIR_STYLES: HairStyle[] = ["short", "long", "ponytail", "spiky", "bob", "bun", "curly"];

export const ACCESSORIES: Accessory[] = [
  "none",
  "scarf",
  "headband",
  "cape",
  "sword",
  "staff",
  "antenna",
  "glasses",
  "hat",
  "bow",
];

export const ENVIRONMENTS: EnvironmentKey[] = [
  "stormCity",
  "neonStreet",
  "snowVillage",
  "fireValley",
  "sakuraSchool",
  "moonRooftop",
  "skyHarbor",
  "forest",
  "spaceStation",
  "desertRuins",
  "trainingDojo",
  "meadowHill",
  "bridge",
  "sunnyPark",
  "arena",
  "arenaIce",
  "arenaFire",
  "arenaStorm",
  "arenaSky",
  "arenaJungle",
  "arenaCrystal",
  "arenaMoon",
  "arenaDesert",
  "bambooGrove",
  "starlitLake",
];

export const ROLES: Array<CharacterSpec["role"]> = ["hero", "ally", "rival", "friend", "mentor"];

const SLOTS: ActorSlot[] = ["farLeft", "left", "center", "right", "farRight"];
const MAX_CAST = 5;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function color(value: unknown, fallback: string): string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function pick<T>(value: unknown, list: T[], fallback: T): T {
  return (list as unknown[]).includes(value) ? (value as T) : fallback;
}

export function isShotKey(value: unknown): value is ShotKey {
  return typeof value === "string" && (SHOT_KEYS as string[]).includes(value);
}

export function isCameraKey(value: unknown): value is CameraKey {
  return typeof value === "string" && (CAMERA_KEYS as string[]).includes(value);
}

export function isWeatherKey(value: unknown): value is WeatherKey {
  return typeof value === "string" && (WEATHER_KEYS as string[]).includes(value);
}

export function isEnvKey(value: unknown): value is EnvironmentKey {
  return typeof value === "string" && (ENVIRONMENTS as string[]).includes(value);
}

export function isSceneDuration(value: unknown): value is SceneDuration {
  return typeof value === "number" && (DURATIONS as number[]).includes(value);
}

function parseActors(raw: unknown): SceneActor[] {
  if (!Array.isArray(raw)) return [];
  const actors: SceneActor[] = [];
  for (const item of raw.slice(0, MAX_CAST)) {
    if (!item || typeof item !== "object") continue;
    const actor = item as Record<string, unknown>;
    const char = typeof actor.char === "number" && Number.isInteger(actor.char) ? actor.char : 0;
    if (char < 0 || char >= MAX_CAST) continue;
    actors.push({
      char,
      action: pick(actor.action, ANIM_ACTIONS, "idle"),
      slot: pick(actor.slot, SLOTS, "center"),
      facing: actor.facing === "left" ? "left" : "right",
      enter: pick(actor.enter, ENTRANCE_KEYS as unknown as string[], "none") as SceneActor["enter"],
      leave: pick(actor.leave, ENTRANCE_KEYS as unknown as string[], "none") as SceneActor["leave"],
    });
  }
  return actors;
}

function parseLines(raw: unknown, duration: number): DialogueLine[] {
  if (!Array.isArray(raw)) return [];
  const lines: DialogueLine[] = [];
  for (const item of raw.slice(0, 16)) {
    if (!item || typeof item !== "object") continue;
    const line = item as Record<string, unknown>;
    const char = typeof line.char === "number" && Number.isInteger(line.char) ? line.char : 0;
    const content = text(line.text, 240);
    if (!content || char < 0 || char >= MAX_CAST) continue;
    const startRaw = typeof line.start === "number" && Number.isFinite(line.start) ? line.start : 0.6;
    const endRaw = typeof line.end === "number" && Number.isFinite(line.end) ? line.end : startRaw + 1.8;
    const start = Math.min(duration - 0.3, Math.max(0.1, startRaw));
    const end = Math.min(duration - 0.1, Math.max(start + 0.35, endRaw));
    lines.push({ char, text: content, start: Number(start.toFixed(2)), end: Number(end.toFixed(2)) });
  }
  return lines.sort((a, b) => a.start - b.start);
}

/** Validates the scene JSON sent from the browser before it reaches the local painter or renderer. */
export function parseScene(raw: unknown): FilmScene {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new AppError(400, "This shot is not valid. Plan the film again.");
    }
  }
  if (!value || typeof value !== "object") {
    throw new AppError(400, "This shot is missing from the request.");
  }
  const scene = value as Record<string, unknown>;

  if (!isShotKey(scene.shotKey)) throw new AppError(400, "This shot has an unknown frame style.");
  if (!isCameraKey(scene.cameraKey)) throw new AppError(400, "This shot has an unknown camera move.");
  if (!isPaletteKey(scene.palette)) throw new AppError(400, "This shot has an unknown color palette.");
  if (!isWeatherKey(scene.weather)) throw new AppError(400, "This shot has an unknown weather effect.");
  if (!isSceneDuration(scene.duration)) throw new AppError(400, "Shot length must be 4, 8 or 12 seconds.");

  const id = typeof scene.id === "number" && Number.isInteger(scene.id) ? scene.id : 0;
  if (id < 1 || id > 10) throw new AppError(400, "This shot has an invalid number.");

  const amount = typeof scene.weatherAmount === "number" && Number.isFinite(scene.weatherAmount)
    ? Math.min(1.4, Math.max(0, scene.weatherAmount))
    : 0.8;
  const seed =
    typeof scene.seed === "number" && Number.isFinite(scene.seed)
      ? Math.abs(Math.floor(scene.seed)) % 1000000
      : id * 7919;

  const actors = parseActors(scene.actors);
  const duration = scene.duration;
  let lines = parseLines(scene.lines, duration);
  const dialogue = text(scene.dialogue, 900);
  if (lines.length === 0 && dialogue) {
    // Older saved jobs have plain dialogue text. Keep it audible and lip-synced.
    lines = [
      {
        char: actors[0]?.char ?? 0,
        text: dialogue.slice(0, 180),
        start: 0.6,
        end: Math.min(duration - 0.2, 0.6 + Math.min(2.6, 0.5 + dialogue.split(/\s+/).length * 0.22)),
      },
    ];
  }
  const fallbackEnvironment: EnvironmentKey = scene.palette === "rainTeal" ? "neonStreet" : scene.palette === "frost" ? "snowVillage" : scene.palette === "ember" ? "fireValley" : scene.palette === "sakura" ? "sakuraSchool" : scene.palette === "skyAzure" ? "skyHarbor" : "moonRooftop";

  return {
    id,
    duration,
    title: text(scene.title, 100) || `Shot ${id}`,
    storyBeat: text(scene.storyBeat, 400),
    shotType: text(scene.shotType, 100),
    cameraMove: text(scene.cameraMove, 100),
    keyframePrompt: text(scene.keyframePrompt, 400),
    motionPrompt: text(scene.motionPrompt, 400),
    dialogue,
    lines,
    soundDesign: text(scene.soundDesign, 240),
    environment: isEnvKey(scene.environment) ? scene.environment : fallbackEnvironment,
    entrance: Boolean(scene.entrance),
    shotKey: scene.shotKey,
    cameraKey: scene.cameraKey,
    palette: scene.palette as PaletteKey,
    weather: scene.weather,
    weatherAmount: amount,
    speedLines: Boolean(scene.speedLines),
    mirror: Boolean(scene.mirror),
    actors,
    // Old plans used slide, wipe, zoom and circle; films now use a hard cut (or a fade for a time change).
    transition: scene.transition === "fade" ? "fade" : "cut",
    seed,
    finale: scene.finale === undefined ? true : Boolean(scene.finale),
  };
}

const ROLE_FALLBACK: Record<CharacterSpec["role"], CharacterSpec> = {
  hero: {
    name: "Hero",
    role: "hero",
    fromReference: true,
    personality: "Bold and warm-hearted. Acts first when friends are in danger.",
    voice: { variant: "en-us+m3", pitch: 44, speed: 158 },
    skin: "#f2d6bc",
    hair: "#2b2440",
    top: "#3b5bd9",
    bottom: "#1c2140",
    accent: "#3ddcff",
    eye: "#2b4a8f",
    hairStyle: "long",
    accessory: "scarf",
    build: 1,
  },
  ally: {
    name: "Ally",
    role: "ally",
    fromReference: false,
    personality: "Sharp-tongued and loyal. Notices what others miss.",
    voice: { variant: "en-us+f3", pitch: 58, speed: 166 },
    skin: "#f6dcc4",
    hair: "#e9c46a",
    top: "#e07a5f",
    bottom: "#3d405b",
    accent: "#ffd166",
    eye: "#2b6a5f",
    hairStyle: "bob",
    accessory: "none",
    build: 0.94,
  },
  rival: {
    name: "Rival",
    role: "rival",
    fromReference: false,
    personality: "Proud and competitive. Respects strength and keeps every promise.",
    voice: { variant: "en-us+m7", pitch: 26, speed: 138 },
    skin: "#e8c4a6",
    hair: "#1b1830",
    top: "#5a2e8c",
    bottom: "#16132a",
    accent: "#ff5c8a",
    eye: "#c83b5e",
    hairStyle: "spiky",
    accessory: "cape",
    build: 1.06,
  },
  friend: {
    name: "Pip",
    role: "friend",
    fromReference: false,
    personality: "Curious and funny. Breaks the tension with a joke and a snack.",
    voice: { variant: "en-us+f1", pitch: 72, speed: 178 },
    skin: "#b97a56",
    hair: "#f4d06f",
    top: "#2f8f83",
    bottom: "#40345f",
    accent: "#ffb347",
    eye: "#3f6b2f",
    hairStyle: "curly",
    accessory: "glasses",
    build: 0.9,
  },
  mentor: {
    name: "Master Gen",
    role: "mentor",
    fromReference: false,
    personality: "Calm and wise. Gives the advice that turns the whole story.",
    voice: { variant: "en-us+m5", pitch: 18, speed: 132 },
    skin: "#d9a77f",
    hair: "#d8d3e6",
    top: "#3f5f4a",
    bottom: "#2a2438",
    accent: "#c8a24a",
    eye: "#4a5a73",
    hairStyle: "bun",
    accessory: "staff",
    build: 0.95,
  },
};

function parseVoice(raw: unknown, fallback: CharacterVoice): CharacterVoice {
  if (!raw || typeof raw !== "object") return { ...fallback };
  const v = raw as Record<string, unknown>;
  const variant =
    typeof v.variant === "string" && (/^en-[a-z]{2}\+[mf][1-7]$/.test(v.variant) || /^[ab][fm]_[a-z]+$/.test(v.variant))
      ? v.variant
      : fallback.variant;
  const pitch = typeof v.pitch === "number" && Number.isFinite(v.pitch) ? Math.min(99, Math.max(0, Math.round(v.pitch))) : fallback.pitch;
  const speed = typeof v.speed === "number" && Number.isFinite(v.speed) ? Math.min(240, Math.max(100, Math.round(v.speed))) : fallback.speed;
  return { variant, pitch, speed };
}

function parseOneCharacter(raw: unknown, index: number): CharacterSpec {
  const rawRole = raw && typeof raw === "object" ? (raw as Record<string, unknown>).role : undefined;
  const role: CharacterSpec["role"] = (ROLES as unknown[]).includes(rawRole)
    ? (rawRole as CharacterSpec["role"])
    : index === 0
      ? "hero"
      : "ally";
  const base = ROLE_FALLBACK[role];
  if (!raw || typeof raw !== "object") return { ...base, fromReference: role === "hero" && index === 0 };
  const c = raw as Record<string, unknown>;
  const build =
    typeof c.build === "number" && Number.isFinite(c.build) ? Math.min(1.15, Math.max(0.85, c.build)) : base.build;
  // Fight gear must survive validation: the rig needs it to draw the weapon and element.
  const weapon = (WEAPON_KEYS as unknown[]).includes(c.weapon) ? (c.weapon as WeaponKind) : undefined;
  const element = (ELEMENT_KEYS as unknown[]).includes(c.element) ? (c.element as ElementKey) : undefined;
  const gear = weapon && element ? { weapon, element } : {};
  const monster = c.monster === "dragon" ? { monster: "dragon" as const } : {};
  const mountKeys = ["horse", "polarBear", "armoredWolf", "armoredStag"] as const;
  const mount = (mountKeys as readonly unknown[]).includes(c.mount)
    ? { mount: c.mount as (typeof mountKeys)[number] }
    : {};
  // Animal characters must survive validation too, so the rig draws an animal body, not a person.
  const animalKeys: readonly AnimalKind[] = [
    "dog", "cat", "fox", "rabbit", "horse", "wolf", "bear", "dragon", "lion", "tiger", "panda", "mouse", "bird",
  ];
  const animal = (animalKeys as readonly unknown[]).includes(c.animal)
    ? { animal: c.animal as AnimalKind }
    : {};
  // Fight looks must survive validation: armor tint, armor style and signature move.
  const armor = typeof c.armor === "string" && /^#[0-9a-f]{6}$/i.test(c.armor) ? { armor: c.armor } : {};
  const armorStyles = ["plate", "scale", "rune", "crystal"] as const;
  const armorStyle = (armorStyles as readonly unknown[]).includes(c.armorStyle)
    ? { armorStyle: c.armorStyle as (typeof armorStyles)[number] }
    : {};
  const abilityText = text(c.ability, 60);
  const ability = abilityText ? { ability: abilityText } : {};
  // Fight shields must survive validation so the rig draws the carried shield on the off arm.
  const shield: { shield?: "kite" | "round" } = c.shield === "kite" || c.shield === "round" ? { shield: c.shield } : {};
  return {
    name: text(c.name, 24) || base.name,
    role,
    fromReference: Boolean(c.fromReference),
    personality: text(c.personality, 180) || base.personality,
    voice: parseVoice(c.voice, base.voice),
    skin: color(c.skin, base.skin),
    hair: color(c.hair, base.hair),
    top: color(c.top, base.top),
    bottom: color(c.bottom, base.bottom),
    accent: color(c.accent, base.accent),
    eye: color(c.eye, base.eye),
    hairStyle: pick(c.hairStyle, HAIR_STYLES, base.hairStyle),
    accessory: pick(c.accessory, ACCESSORIES, base.accessory),
    build,
    ...gear,
    ...animal,
    ...monster,
    ...mount,
    ...armor,
    ...armorStyle,
    ...ability,
    ...shield,
  };
}

/** Validates the cast JSON sent with a clip request. */
export function parseCast(raw: unknown): CharacterSpec[] {
  if (typeof raw === "string" && raw.trim()) {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_CAST).map((item, index) => parseOneCharacter(item, index));
}

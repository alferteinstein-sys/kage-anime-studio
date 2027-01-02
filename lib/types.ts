export type Aspect = "16:9" | "9:16";
export type Quality = "standard" | "cinematic";
export type SceneDuration = 4 | 8 | 12;

export type ShotKey =
  | "wide"
  | "finale"
  | "medium"
  | "closeup"
  | "detail"
  | "action"
  | "silhouette"
  | "sky";

export type CameraKey =
  | "pushIn"
  | "pullOut"
  | "panLeft"
  | "panRight"
  | "tiltUp"
  | "tiltDown"
  | "whip"
  | "drift";

export type PaletteKey =
  | "moonBlue"
  | "rainTeal"
  | "ember"
  | "sakura"
  | "frost"
  | "skyAzure"
  | "goldDawn"
  | "stormViolet";

export type WeatherKey = "clear" | "rain" | "snow" | "petals" | "embers" | "wind";

/** Painted world for one scene. Each scene gets its own environment. */
export type EnvironmentKey =
  | "stormCity"
  | "neonStreet"
  | "snowVillage"
  | "fireValley"
  | "sakuraSchool"
  | "moonRooftop"
  | "skyHarbor"
  | "forest"
  | "spaceStation"
  | "desertRuins"
  | "trainingDojo"
  | "meadowHill"
  | "bridge"
  | "sunnyPark"
  | "arena"
  | "arenaIce"
  | "arenaFire"
  | "arenaStorm"
  | "arenaSky"
  | "arenaJungle"
  | "arenaCrystal"
  | "arenaMoon"
  | "arenaDesert"
  | "bambooGrove"
  | "starlitLake";

/** Look of the animated characters. */
export type AnimStyle = "anime" | "cartoon" | "chibi" | "stick" | "blocky" | "fight" | "kids";

/** Fantasy weapon carried by a stick fighter. */
export type WeaponKind = "sword" | "blade" | "staff" | "hammer" | "axe" | "spear" | "scythe";

/** Elemental power of a fighter and their weapon. */
export type ElementKey = "fire" | "ice" | "lightning" | "wind" | "earth";

/** Character animation clips played by the local 2D rig. */
export type AnimAction =
  | "idle"
  | "walk"
  | "run"
  | "dash"
  | "jump"
  | "strike"
  | "block"
  | "power"
  | "cheer"
  | "wave"
  | "fall"
  | "talk"
  | "point"
  | "interact"
  | "door"
  | "fight"
  | "punch"
  | "kick"
  | "dodge"
  | "hit"
  | "getup"
  | "victory"
  | "pickup"
  | "sit"
  | "throw";

/** Scene-to-scene transition used when the shots are joined. Films cut; a short fade is kept only for a time-of-day change. */
export type TransitionKey = "cut" | "fade";

/** How a character comes into the frame or leaves it. */
export type EntranceKey = "none" | "left" | "right" | "door";

export type ActorSlot = "farLeft" | "left" | "center" | "right" | "farRight";

export type HairStyle = "short" | "long" | "ponytail" | "spiky" | "bob" | "bun" | "curly";

export type Accessory =
  | "none"
  | "scarf"
  | "headband"
  | "cape"
  | "sword"
  | "staff"
  | "antenna"
  | "glasses"
  | "hat"
  | "bow";

/** Synthesized speaking voice for one character (Kokoro voice id or eSpeak variant, pitch and speed). */
export interface CharacterVoice {
  /** eSpeak voice, for example en-us+m3 or en-us+f2. */
  variant: string;
  /** 0..99, low is deep and high is bright. */
  pitch: number;
  /** words per minute, 120..220. */
  speed: number;
}

/** Animals a story character can be drawn as, instead of a human. */
export type AnimalKind =
  | "dog"
  | "cat"
  | "fox"
  | "rabbit"
  | "horse"
  | "wolf"
  | "bear"
  | "dragon"
  | "lion"
  | "tiger"
  | "panda"
  | "mouse"
  | "bird";

/** A locked character design. The same colors, voice and traits are reused in every shot. */
export interface CharacterSpec {
  name: string;
  role: "hero" | "ally" | "rival" | "friend" | "mentor";
  /** True when colors should come from the supplied reference image. */
  fromReference: boolean;
  personality: string;
  voice: CharacterVoice;
  skin: string;
  hair: string;
  top: string;
  bottom: string;
  accent: string;
  eye: string;
  hairStyle: HairStyle;
  accessory: Accessory;
  build: number;
  /** Fight scenes: fantasy weapon and element carried by this fighter. */
  weapon?: WeaponKind;
  element?: ElementKey;
  /** Set when this character is an animal, so the rig draws an animal body, not a human. */
  animal?: AnimalKind;
  /** Fight scenes: set when this fighter is a monster, such as a dragon, instead of a stick fighter. */
  monster?: "dragon";
  /** Fight scenes: armored mount this fighter rides into battle. */
  mount?: "horse" | "polarBear" | "armoredWolf" | "armoredStag";
  /** Fight scenes: armor plate color, taken from the prompt words or seeded for this plan. */
  armor?: string;
  /** Fight scenes: armor silhouette style (plate, scale, rune, crystal). */
  armorStyle?: "plate" | "scale" | "rune" | "crystal";
  /** Fight scenes: signature move name, for example "Fire Lance Charge". */
  ability?: string;
  /** Fight scenes: carried shield on the off arm, with a one-hand weapon in the main hand. */
  shield?: "kite" | "round";
}

/** One character that appears in a shot, with the clip it plays. */
export interface SceneActor {
  char: number;
  action: AnimAction;
  slot: ActorSlot;
  facing: "left" | "right";
  /** Walk in from this side / through the door at the start of the shot. */
  enter?: EntranceKey;
  /** Walk out of this side / through the door at the end of the shot. */
  leave?: EntranceKey;
}

/** One spoken sentence in a shot, timed in seconds from the start of the shot. */
export interface DialogueLine {
  char: number;
  text: string;
  start: number;
  end: number;
}

export interface PlannedScene {
  title: string;
  storyBeat: string;
  shotType: string;
  cameraMove: string;
  keyframePrompt: string;
  motionPrompt: string;
  /** Readable script for the shot, one line per spoken sentence. */
  dialogue: string;
  soundDesign: string;
  /** Painted world used by the background engine. Same place for every shot of one film. */
  environment: EnvironmentKey;
  /** True when the place has a house, school or dojo front with a door the cast can use. */
  entrance: boolean;
  /** Timed, speaker-assigned dialogue. Drives voices and mouth movement. */
  lines: DialogueLine[];
  /** Local engine controls: how the frame is painted and how the shot moves. */
  shotKey: ShotKey;
  cameraKey: CameraKey;
  palette: PaletteKey;
  weather: WeatherKey;
  weatherAmount: number;
  speedLines: boolean;
  mirror: boolean;
  /** Local 2D rig controls. */
  actors: SceneActor[];
  transition: TransitionKey;
  seed: number;
  /** Fight films: true on the last shot, where the big closing blow and victory happen. */
  finale?: boolean;
}

export interface FilmScene extends PlannedScene {
  id: number;
  duration: SceneDuration;
}

export interface FilmPlan {
  title: string;
  logline: string;
  styleBible: string;
  characterSheet: string;
  /** Main palette and music mood for the film. */
  mood: PaletteKey;
  /** Animation style picked from the story idea. */
  style: AnimStyle;
  genre: string;
  cast: CharacterSpec[];
  scenes: FilmScene[];
}

export interface PlanResponse {
  plan: FilmPlan;
  source: "local";
  totalSeconds: number;
}

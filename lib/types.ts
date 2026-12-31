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
  | "bridge";

export type AnimStyle = "anime" | "cartoon" | "chibi" | "stick" | "blocky";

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
  | "interact";

export type TransitionKey = "fade" | "slide" | "wipe" | "zoom" | "circle";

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

export interface CharacterVoice {
  variant: string;
  pitch: number;
  speed: number;
}

export interface CharacterSpec {
  name: string;
  role: "hero" | "ally" | "rival" | "friend" | "mentor";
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
}

export interface SceneActor {
  char: number;
  action: AnimAction;
  slot: ActorSlot;
  facing: "left" | "right";
}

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
  dialogue: string;
  soundDesign: string;
  environment: EnvironmentKey;
  lines: DialogueLine[];
  shotKey: ShotKey;
  cameraKey: CameraKey;
  palette: PaletteKey;
  weather: WeatherKey;
  weatherAmount: number;
  speedLines: boolean;
  mirror: boolean;
  actors: SceneActor[];
  transition: TransitionKey;
  seed: number;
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
  mood: PaletteKey;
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

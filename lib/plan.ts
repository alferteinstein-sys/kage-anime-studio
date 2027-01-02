import { makeRng } from "./local/random";
import { sceneDurations } from "./schedule";
import { PALETTES } from "./style";
import type {
  Accessory,
  ActorSlot,
  AnimAction,
  AnimalKind,
  AnimStyle,
  CameraKey,
  CharacterSpec,
  CharacterVoice,
  DialogueLine,
  ElementKey,
  EntranceKey,
  EnvironmentKey,
  FilmPlan,
  FilmScene,
  HairStyle,
  PaletteKey,
  PlanResponse,
  SceneActor,
  SceneDuration,
  ShotKey,
  TransitionKey,
  WeatherKey,
  WeaponKind,
} from "./types";

type GenreKey = "fight" | "comedy" | "adventure" | "gentle";
type Role = CharacterSpec["role"];
type BeatKind =
  | "setup"
  | "discovery"
  | "decision"
  | "journey"
  | "obstacle"
  | "bond"
  | "confront"
  | "climax"
  | "dawn"
  | "finale";

const STYLE_LABEL: Record<AnimStyle, string> = {
  anime: "Anime",
  cartoon: "Cartoon",
  chibi: "Chibi",
  stick: "Stick figures",
  blocky: "Blocky",
  fight: "Fight scene",
  kids: "Kids cartoon",
};

const GENRE_LABEL: Record<GenreKey, string> = {
  fight: "Fight",
  comedy: "Comedy",
  adventure: "Action adventure",
  gentle: "Gentle drama",
};

const ENV_LABEL: Record<EnvironmentKey, string> = {
  stormCity: "storm-lit city avenue",
  neonStreet: "neon street with glowing signs",
  snowVillage: "snowy mountain village",
  fireValley: "volcanic valley with a lava river",
  sakuraSchool: "cherry blossom schoolyard",
  moonRooftop: "moonlit rooftop above the city",
  skyHarbor: "sky harbor with a runway and planes",
  forest: "deep forest path with glowing mushrooms",
  spaceStation: "space station deck above a ringed planet",
  desertRuins: "desert ruins with tall obelisks",
  trainingDojo: "mountain dojo courtyard with lanterns",
  meadowHill: "green meadow hills with a windmill",
  bridge: "suspension bridge over a river city",
  sunnyPark: "sunny green park with round trees, a bench and a winding path",
  arena: "grand stone battle arena with tiered stands, banners, burning braziers and a sand fighting floor",
  arenaIce: "frozen ice battle arena with blue ice stands, hanging icicles and a snow fighting floor",
  arenaFire: "volcanic battle arena with dark red stone stands, lava cracks, burning braziers and embers",
  arenaStorm: "storm battle arena with purple stone stands and lightning bolts in a violet night sky",
  arenaSky: "floating sky battle arena with white marble stands, clouds and a golden fighting floor",
  arenaJungle: "jungle temple battle arena with mossy stone stands, hanging vines and a mossy stone floor",
  arenaCrystal: "crystal cave battle arena with glowing gem stands, crystal pillars and a sparkling stone floor",
  arenaMoon: "moonlit night battle arena with silver stone stands, torches and a pale moonlit fighting floor",
  arenaDesert: "desert battle arena with sandstone stands, tall obelisks, dunes and a warm sand fighting floor",
  bambooGrove: "quiet bamboo grove with tall green stalks, a stone path and soft sunbeams",
  starlitLake: "calm mountain lake at night with stars, a wooden dock and glowing water",
};

const ENV_TITLE: Record<EnvironmentKey, string> = {
  stormCity: "Storm City",
  neonStreet: "Neon City",
  snowVillage: "Snow Village",
  fireValley: "Ember Valley",
  sakuraSchool: "Sakura Garden",
  moonRooftop: "Moonlit Rooftop",
  skyHarbor: "Sky Harbor",
  forest: "Deep Forest",
  spaceStation: "Star Station",
  desertRuins: "Desert Ruins",
  trainingDojo: "Mountain Dojo",
  meadowHill: "Meadow Hills",
  bridge: "River Bridge",
  sunnyPark: "Sunny Park",
  arena: "Battle Arena",
  arenaIce: "Ice Arena",
  arenaFire: "Fire Arena",
  arenaStorm: "Storm Arena",
  arenaSky: "Sky Arena",
  arenaJungle: "Jungle Arena",
  arenaCrystal: "Crystal Arena",
  arenaMoon: "Moon Arena",
  arenaDesert: "Desert Arena",
  bambooGrove: "Bamboo Grove",
  starlitLake: "Starlit Lake",
};

const ENV_CUES: Record<EnvironmentKey, RegExp> = {
  stormCity: /\b(storm|stormy|thunder|thunderstorm|lightning|tempest|hurricane|typhoon)\b/i,
  neonStreet: /\b(neon|cyber|cyberpunk|street|alley|subway|downtown|city street|rain-soaked|rainy city)\b/i,
  snowVillage: /\b(snow|snowy|winter|ice|icy|frozen|frost|blizzard|glacier|snowfall)\b/i,
  fireValley: /\b(fire|flame|flames|ember|embers|volcano|volcanic|lava|inferno|dragon|burning)\b/i,
  sakuraSchool: /\b(sakura|blossom|blossoms|petal|petals|school|classroom|schoolyard|spring|campus)\b/i,
  moonRooftop: /\b(moon|moonlit|moonlight|rooftop|night|midnight|starry|stars|skyline|city lights|twilight)\b/i,
  skyHarbor: /\b(sky|clouds|cloud|harbor|airport|runway|plane|airplane|glider|flight|flying|wings|above the clouds|pilot|dock)\b/i,
  forest: /\b(forest|woods|woodland|tree|trees|mushroom|mushrooms|jungle)\b/i,
  spaceStation: /\b(space|station|galaxy|planet|orbit|asteroid|comet|starship|spaceship|astronaut|cosmos|universe)\b/i,
  desertRuins: /\b(desert|sand|sandy|ruins|temple|pyramid|obelisk|dune|oasis)\b/i,
  trainingDojo: /\b(dojo|martial|training|monk|temple|shrine|master|sensei|kung|karate|samurai|ninja)\b/i,
  meadowHill: /\b(meadow|hill|hills|field|grass|grassland|windmill|countryside|farm|garden|valley|house|home|cottage|cabin|inside|indoors|yard|backyard|front yard)\b/i,
  bridge: /\b(bridge|river|canyon|crossing|overpass|viaduct)\b/i,
  sunnyPark: /\b(park|parks|playground|picnic|lawn|bench|benches)\b/i,
  arena: /\b(arena|arenas|colosseum|coliseum|stadium|fighting ring|battle ring)\b/i,
  arenaIce: /\b(ice arena|frozen arena|ice colosseum|frozen colosseum|frost arena|snow arena)\b/i,
  arenaFire: /\b(fire arena|lava arena|volcano arena|volcanic arena|fire colosseum|magma arena)\b/i,
  arenaStorm: /\b(storm arena|thunder arena|lightning arena|storm colosseum|stormy arena)\b/i,
  arenaSky: /\b(sky arena|cloud arena|floating arena|sky colosseum|heaven arena)\b/i,
  arenaJungle: /\b(jungle arena|forest arena|temple arena|mossy arena|wild arena)\b/i,
  arenaCrystal: /\b(crystal arena|gem arena|crystal cave|crystal colosseum|crystal cavern)\b/i,
  arenaMoon: /\b(moon arena|night arena|moonlit arena|moon colosseum|silver arena)\b/i,
  arenaDesert: /\b(desert arena|sand arena|sphinx arena|desert colosseum|dune arena)\b/i,
  bambooGrove: /\b(bamboo|bamboo grove|bamboo forest|bamboo path)\b/i,
  starlitLake: /\b(lake|lakeside|lagoon|pond|starlit lake|moon lake)\b/i,
};

const PALETTE_CUES: Record<PaletteKey, RegExp> = {
  stormViolet: /\b(storm|thunder|lightning|tempest|hurricane|typhoon|violet|purple)\b/i,
  rainTeal: /\b(neon|cyber|cyberpunk|rain|rainy|rain-soaked|teal|streetlights|hacker|detective|android)\b/i,
  ember: /\b(fire|flame|flames|ember|embers|volcano|lava|inferno|burning|red|war|battle|dragon)\b/i,
  frost: /\b(snow|snowy|winter|ice|icy|frozen|frost|blizzard|glacier|cold|silver)\b/i,
  sakura: /\b(sakura|blossom|blossoms|petal|petals|spring|love|romance|gentle|goodbye|farewell|letter|memory)\b/i,
  skyAzure: /\b(sky|cloud|clouds|flight|flying|wings|ocean|sea|day|sunny|harbor|plane|airplane)\b/i,
  goldDawn: /\b(dawn|sunrise|sunset|golden|gold|amber|evening)\b/i,
  moonBlue: /\b(moon|moonlit|moonlight|night|midnight|star|stars|starry|dream|shadow|skyline|rooftop)\b/i,
};

const ENV_PALETTE: Record<EnvironmentKey, PaletteKey> = {
  stormCity: "stormViolet",
  neonStreet: "rainTeal",
  snowVillage: "frost",
  fireValley: "ember",
  sakuraSchool: "sakura",
  moonRooftop: "moonBlue",
  skyHarbor: "skyAzure",
  forest: "skyAzure",
  spaceStation: "moonBlue",
  desertRuins: "goldDawn",
  trainingDojo: "goldDawn",
  meadowHill: "skyAzure",
  bridge: "skyAzure",
  sunnyPark: "skyAzure",
  arena: "skyAzure",
  arenaIce: "frost",
  arenaFire: "ember",
  arenaStorm: "stormViolet",
  arenaSky: "skyAzure",
  arenaJungle: "skyAzure",
  arenaCrystal: "stormViolet",
  arenaMoon: "moonBlue",
  arenaDesert: "goldDawn",
  bambooGrove: "skyAzure",
  starlitLake: "moonBlue",
};

const ENV_WEATHER: Record<EnvironmentKey, WeatherKey> = {
  stormCity: "rain",
  neonStreet: "rain",
  snowVillage: "snow",
  fireValley: "embers",
  sakuraSchool: "petals",
  moonRooftop: "wind",
  skyHarbor: "wind",
  forest: "wind",
  spaceStation: "clear",
  desertRuins: "wind",
  trainingDojo: "petals",
  meadowHill: "petals",
  bridge: "wind",
  sunnyPark: "clear",
  arena: "clear",
  arenaIce: "snow",
  arenaFire: "embers",
  arenaStorm: "clear",
  arenaSky: "clear",
  arenaJungle: "clear",
  arenaCrystal: "snow",
  arenaMoon: "embers",
  arenaDesert: "wind",
  bambooGrove: "petals",
  starlitLake: "wind",
};

const ALL_ENVS = Object.keys(ENV_LABEL) as EnvironmentKey[];
const ARENA_PLACES: EnvironmentKey[] = ["arena", "arenaIce", "arenaFire", "arenaStorm", "arenaSky", "arenaJungle", "arenaCrystal", "arenaMoon", "arenaDesert"];

const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "with", "without", "into", "onto", "from", "for", "of",
  "to", "in", "on", "at", "by", "as", "is", "are", "was", "were", "be", "been", "being", "it",
  "its", "this", "that", "these", "those", "their", "there", "they", "them", "he", "she", "his",
  "her", "him", "we", "us", "our", "you", "your", "i", "my", "me", "who", "what", "when", "where",
  "why", "how", "which", "while", "before", "after", "during", "through", "across", "over", "under",
  "above", "below", "between", "behind", "near", "far", "up", "down", "out", "off", "again", "once",
  "then", "than", "so", "if", "because", "until", "about", "against", "among", "around", "very",
  "just", "too", "also", "not", "no", "yes", "one", "two", "three", "four", "five", "new", "old",
  "young", "little", "big", "small", "last", "first", "final", "quiet", "quietly", "lively", "few",
  "some", "any", "all", "every", "each", "more", "most", "own", "same", "other", "another", "make",
  "makes", "made", "get", "gets", "got", "go", "goes", "going", "come", "comes", "came", "take",
  "takes", "took", "see", "sees", "saw", "know", "knows", "knew", "think", "thinks", "want",
  "wants", "wanted", "need", "needs", "needed", "can", "could", "will", "would", "shall", "should",
  "may", "might", "must", "have", "has", "had", "do", "does", "did", "story", "film", "video",
  "anime", "scene", "short", "about", "character", "characters",
]);

const SUBJECT_NOUNS = [
  "girl", "boy", "woman", "man", "pilot", "detective", "robot", "android", "mecha", "samurai",
  "ninja", "knight", "witch", "wizard", "princess", "prince", "king", "queen", "warrior",
  "swordsman", "swordswoman", "swordswoman", "student", "teacher", "singer", "dancer", "cat", "dog",
  "fox", "dragon", "spirit", "ghost", "astronaut", "traveler", "wanderer", "dreamer", "hero",
  "thief", "hunter", "farmer", "baker", "chef", "artist", "writer", "scientist", "inventor",
  "captain", "sailor", "runner", "messenger", "delivery", "mage", "archer", "ranger", "guard",
  "monk", "child", "kid", "sister", "brother", "mother", "father", "friend", "couple", "band",
];

const OBJECT_NOUNS = [
  "star", "light", "robot", "mecha", "sword", "blade", "katana", "letter", "memory", "memories",
  "promise", "secret", "key", "door", "map", "treasure", "song", "melody", "flower", "petal",
  "lantern", "book", "mirror", "ring", "crown", "crystal", "gem", "stone", "artifact", "compass",
  "clock", "watch", "train", "ship", "boat", "rocket", "plane", "glider", "bicycle", "car",
  "cat", "dog", "fox", "bird", "dragon", "spirit", "ghost", "monster", "shadow", "storm",
  "rain", "snow", "sun", "moon", "planet", "comet", "ocean", "sea", "river", "mountain", "forest",
  "city", "village", "school", "home", "house", "castle", "tower", "bridge", "garden", "sky",
  "cloud", "wind", "fire", "flame", "dream", "wish", "hope", "courage", "fear", "heart", "smile",
  "tear", "tears", "voice", "sound", "music", "signal", "message", "warning", "path", "road",
  "doorway", "gate", "world", "future", "past", "friend", "family", "sister", "brother", "child",
];

const ADJECTIVE_POOL = [
  "Last", "Hidden", "Silent", "Golden", "Broken", "Distant", "Midnight", "Crimson", "Frozen",
  "Burning", "Forgotten", "Endless", "Stolen", "Crystal", "Wandering", "Rising",
];

const NAME_POOL = [
  "Aiko", "Akira", "Aya", "Chiyo", "Daichi", "Emi", "Eri", "Fumi", "Goro", "Hana", "Haru", "Isao",
  "Jin", "Jiro", "Kazu", "Keiko", "Kira", "Koko", "Lena", "Lumi", "Luna", "Mika", "Mio", "Mira",
  "Nao", "Nori", "Nova", "Osamu", "Pia", "Pip", "Quinn", "Rei", "Riku", "Rin", "Rosa", "Sato",
  "Shin", "Sora", "Suki", "Tama", "Taro", "Tessa", "Tomo", "Umi", "Vik", "Wren", "Xia", "Yara",
  "Yori", "Yuki", "Zane", "Zuri",
];

const ROBOT_NAMES = ["Unit 7", "Bolt", "Echo", "Pixel", "Nova", "Circuit", "Gizmo", "K-9"];

const HAIR_COLORS = ["#2b2440", "#e8b45a", "#8b4a3a", "#5b3a8c", "#e07a90", "#3f8f7a", "#1b1830", "#d9e6f5", "#b4653a"];
const TOP_COLORS = ["#e07a5f", "#2f8f83", "#d9a441", "#4c6fbf", "#a64d79", "#3b5bd9", "#8f3f5a", "#4f7a4a"];
const BOTTOM_COLORS = ["#3d405b", "#1c2140", "#40345f", "#16132a", "#1d1418", "#2a2438"];
const HAIR_STYLES: HairStyle[] = ["short", "long", "ponytail", "spiky", "bob", "bun", "curly"];
const ACCESSORIES: Accessory[] = ["none", "scarf", "headband", "cape", "hat", "bow", "glasses"];
const VOICES: Array<{ variant: string; pitch: number; speed: number }> = [
  { variant: "am_adam", pitch: 44, speed: 158 },
  { variant: "am_michael", pitch: 38, speed: 152 },
  { variant: "af_bella", pitch: 58, speed: 166 },
  { variant: "af_sky", pitch: 72, speed: 178 },
  { variant: "am_fenrir", pitch: 26, speed: 138 },
  { variant: "af_nova", pitch: 64, speed: 162 },
];
const ACTION_POOL: AnimAction[] = [
  "walk", "run", "dash", "jump", "strike", "block", "power", "cheer", "wave", "fall", "talk", "point", "interact",
  "pickup", "sit", "throw",
];

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function cap(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => (word.length > 2 ? cap(word) : word))
    .join(" ");
}

function pick<T>(rng: () => number, list: T[]): T {
  return list[Math.floor(rng() * list.length) % list.length];
}

function shuffle<T>(rng: () => number, list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function shortIdea(idea: string, maxWords: number): string {
  const words = idea.replace(/\s+/g, " ").trim().split(" ");
  const cut = words.slice(0, maxWords).join(" ").replace(/[.,;:!?]+$/, "");
  return words.length > maxWords ? `${cut}…` : cut;
}

function weatherText(weather: WeatherKey, amount: number): string {
  if (weather === "clear" || amount <= 0) return "clear air and open light";
  const strength = amount > 0.95 ? "heavy" : amount > 0.55 ? "steady" : "light";
  switch (weather) {
    case "rain":
      return `${strength} rain streaks and wet reflections`;
    case "snow":
      return `${strength} drifting snow and cold haze`;
    case "petals":
      return `${strength} blossom petals on the wind`;
    case "embers":
      return `${strength} glowing embers rising through the air`;
    case "wind":
      return "wind-blown leaves and long air streaks";
    default:
      return "atmosphere";
  }
}

function pickStyle(idea: string): AnimStyle {
  if (/\b(roblox|blocky|blocks|noob|obby|voxel)\b/i.test(idea)) return "blocky";
  if (/\b(stick ?man|stick ?men|stick ?figure|stick ?figures|stickman)\b/i.test(idea)) return "fight";
  if (/\b(fight|fights|fighting|battle|battles|duel|duels|versus|vs|box|boxes|boxing|punch|punches|punching|kick|kicks|kung ?fu|karate|brawl|clash|clashes|showdown|sparring|sword|swords|swordfight|weapon|weapons|blade|blades|saber|sabers|katana|katanas|axe|axes|spear|spears|scythe|scythes|fighters?|warriors?|dragons?|wyverns?|drakes?|monsters?|beasts?|serpents?|trolls?|ogres?|demons?|horses?|steeds?|polar bears?|ice bears?|horsemen?|mounted|wolves?|direwolves?|hounds?|stags?|elks?|deer|reindeers?)\b/i.test(idea)) return "fight";
  if (/\b(kids?|child|children|cartoon|chibi|kawaii|cute|funny|silly|comedy|puppy|kitten|fairy ?tale|preschool)\b/i.test(idea)) return "kids";
  return "anime";
}

/** True for the two bright, flat cartoon looks (fight scene and kids cartoon). */
export function isBrightStyle(style: AnimStyle | undefined): boolean {
  return style === "fight" || style === "kids";
}

function pickGenre(idea: string): GenreKey {
  if (/\b(fight|fights|fighting|battle|battles|duel|duels|versus|vs|combat|punch|punching|kick|kicks|sword|swords|swordfight|weapon|weapons|blade|blades|saber|katana|ninja|samurai|kung|box|boxes|boxing|clash|clashes|war|brawl|beat|enemy|monster|monsters|boss|axe|axes|spear|spears|scythe|scythes|fighters?|warriors?|dragons?|wyverns?|drakes?|beasts?|serpents?|trolls?|ogres?|demons?|horses?|steeds?|polar bears?|ice bears?|horsemen?|mounted|wolves?|direwolves?|hounds?|stags?|elks?|deer|reindeers?)\b/i.test(idea)) {
    return "fight";
  }
  if (/\b(comedy|funny|silly|prank|joke|chaos|dance|party|meme|goofy|laugh|hilarious|festival)\b/i.test(idea)) {
    return "comedy";
  }
  if (/\b(love|romance|goodbye|farewell|letter|gentle|quiet|memory|memories|friendship|peaceful|sad|tears|home|dream)\b/i.test(idea)) {
    return "gentle";
  }
  return "adventure";
}

function scorePatterns<K extends string>(idea: string, cues: Record<K, RegExp>): Array<{ key: K; score: number }> {
  return (Object.keys(cues) as K[]).map((key) => {
    const matches = idea.match(new RegExp(cues[key].source, "gi"));
    return { key, score: matches ? matches.length : 0 };
  });
}

function rankEnvironments(idea: string, rng: () => number): EnvironmentKey[] {
  const scored = scorePatterns<EnvironmentKey>(idea, ENV_CUES);
  const matched = scored
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || rng() - 0.5)
    .map((item) => item.key);
  const primary = matched[0] ?? ALL_ENVS[Math.floor(rng() * ALL_ENVS.length)];
  const preferredPalette = pickPalette(idea, primary, rng);
  const preferredWeather = pickWeather(idea, primary);
  // Drop direct conflicts such as a volcanic valley inside a snow story.
  const compatibleMatched = matched.filter((env) => {
    if (preferredWeather === "snow" && env === "fireValley") return false;
    if (preferredWeather === "embers" && env === "snowVillage") return false;
    return true;
  });
  const safeMatched = compatibleMatched.length > 0 ? compatibleMatched : [primary];
  const compatibility = (env: EnvironmentKey): number => {
    let score = rng() * 0.05;
    if (ENV_PALETTE[env] === preferredPalette) score += 2;
    if (ENV_WEATHER[env] === preferredWeather) score += 1;
    if (preferredWeather === "snow" && env === "fireValley") score -= 4;
    if (preferredWeather === "embers" && env === "snowVillage") score -= 4;
    if (preferredWeather === "snow" && env === "desertRuins") score -= 2;
    if (preferredWeather === "rain" && env === "desertRuins") score -= 2;
    return score;
  };
  const rest = shuffle(rng, ALL_ENVS.filter((env) => !safeMatched.includes(env))).sort((a, b) => compatibility(b) - compatibility(a));
  return [...safeMatched, ...rest];
}

function pickPalette(idea: string, env: EnvironmentKey, rng: () => number): PaletteKey {
  const scored = scorePatterns<PaletteKey>(idea, PALETTE_CUES);
  const best = scored.sort((a, b) => b.score - a.score || rng() - 0.5)[0];
  if (best && best.score > 0) return best.key;
  return ENV_PALETTE[env] ?? "moonBlue";
}

function pickWeather(idea: string, env: EnvironmentKey): WeatherKey {
  if (/\b(snow|snowy|winter|ice|icy|frozen|frost|blizzard|glacier|snowfall)\b/i.test(idea)) return "snow";
  if (/\b(rain|rainy|rain-soaked|storm|stormy|thunder|monsoon)\b/i.test(idea)) return "rain";
  if (/\b(sakura|blossom|blossoms|petal|petals|spring)\b/i.test(idea)) return "petals";
  if (/\b(fire|flame|flames|ember|embers|volcano|lava|inferno|burning|dragon)\b/i.test(idea)) return "embers";
  if (/\b(clear|sunny|blue sky|calm)\b/i.test(idea) && !/\b(wind|fly|flight|cloud|sail)\b/i.test(idea)) return "clear";
  return ENV_WEATHER[env] ?? "wind";
}

function extractNames(idea: string): string[] {
  const names: string[] = [];
  const add = (raw: string) => {
    const name = raw.replace(/[^A-Za-z'-]/g, "");
    if (name.length < 3) return;
    if (STOPWORDS.has(name.toLowerCase())) return;
    if (!names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
  };
  const named = /\b(?:named|called)\s+([A-Z][a-zA-Z]{2,})/g;
  for (let m = named.exec(idea); m; m = named.exec(idea)) add(m[1]);
  const tokens = idea.split(/\s+/);
  for (let i = 0; i < tokens.length; i += 1) {
    const raw = tokens[i];
    const word = raw.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
    if (!/^[A-Z][a-z]{2,}$/.test(word)) continue;
    if (i === 0) continue;
    const prevRaw = tokens[i - 1] ?? "";
    if (/[.!?]$/.test(prevRaw) || /^["'(]/.test(raw) === false && /[.!?]$/.test(prevRaw)) continue;
    add(word);
  }
  return names;
}

function normalizeVerb(verb: string): string {
  const lower = verb.toLowerCase();
  const irregular: Record<string, string> = {
    flies: "fly", flying: "fly", runs: "run", ran: "run", finds: "find", found: "find",
    fights: "fight", fought: "fight", catches: "catch", caught: "catch", brings: "bring",
    brought: "bring", saves: "save", races: "race", chases: "chase", carries: "carry",
    tries: "try", flies_: "fly",
  };
  if (irregular[lower]) return irregular[lower];
  if (lower.endsWith("ies")) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith("es") && /(sh|ch|x|z|s)es$/.test(lower)) return lower.slice(0, -2);
  if (lower.endsWith("s") && !lower.endsWith("ss")) return lower.slice(0, -1);
  return lower;
}

interface Facts {
  subject: string;
  object: string;
  objectPhrase: string;
  goal: string;
  keywords: string[];
  env: EnvironmentKey;
  placePhrase: string;
  title: string;
}

function analyzePrompt(idea: string, rng: () => number, envRank: EnvironmentKey[]): Facts {
  const lower = idea.toLowerCase();
  const tokens = lower.match(/[a-z][a-z'-]{1,}/g) ?? [];
  const keywords = [...new Set(tokens.filter((w) => w.length >= 3 && !STOPWORDS.has(w)))].slice(0, 16);

  // Subject: the first character noun in the prompt, with a leading descriptor when present.
  let subject = "";
  for (let i = 0; i < tokens.length; i += 1) {
    if (!SUBJECT_NOUNS.includes(tokens[i])) continue;
    const prev = tokens[i - 1];
    const usePrev = prev && prev.length >= 3 && !STOPWORDS.has(prev) && /^[a-z]+$/.test(prev) && !SUBJECT_NOUNS.includes(prev);
    subject = usePrev ? `${prev} ${tokens[i]}` : tokens[i];
    break;
  }
  if (!subject) subject = "wanderer";

  // Goal: the verb phrase that follows the main action verb in the prompt.
  let goal = "";
  let goalText = "";
  const goalMatch = /\b(find|finds|follow|follows|race|races|return|returns|rescue|rescues|escape|escapes|protect|protects|discover|discovers|defeat|defeats|save|saves|deliver|delivers|reach|reaches|catch|catches|bring|brings|share|shares|explore|explores|fight|fights|cross|crosses|climb|climbs|search|searches|seek|seeks|guard|guards|help|helps|free|frees|wake|wakes|repair|repairs|rebuild|rebuilds|win|wins|earn|earns|choose|chooses|chase|chases|carry|carries|guide|guides|meet|meets)\b\s+([^.,;!?]{3,70})/i.exec(idea);
  if (goalMatch) {
    const rest = goalMatch[2]
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\s+(and|but|so|because|while|when)\b[\s\S]*$/i, "")
      .trim();
    goalText = rest;
    let phrase = `${normalizeVerb(goalMatch[1])} ${rest}`;
    if (phrase.length > 64) {
      const cut = phrase.slice(0, 64);
      phrase = cut.includes(" ") ? cut.slice(0, cut.lastIndexOf(" ")) : cut;
    }
    goal = phrase;
  }

  // Object: the story noun in the goal phrase first, then any story noun in the prompt.
  let object = "";
  const envWords = new Set(envRank[0].replace(/([A-Z])/g, " $1").toLowerCase().split(/\s+/));
  const goalWords = new Set((goalText.toLowerCase().match(/[a-z'-]+/g) ?? []));
  for (const requireGoal of [true, false]) {
    for (let i = 0; i < tokens.length && !object; i += 1) {
      const word = tokens[i];
      if (!OBJECT_NOUNS.includes(word)) continue;
      if (subject.includes(word)) continue;
      if (requireGoal && !goalWords.has(word)) continue;
      if (!requireGoal && envWords.has(word) && OBJECT_NOUNS.indexOf(word) > 25) continue;
      const prev = tokens[i - 1];
      const usePrev =
        prev &&
        prev.length >= 3 &&
        !STOPWORDS.has(prev) &&
        /^[a-z]+$/.test(prev) &&
        !OBJECT_NOUNS.includes(prev) &&
        !SUBJECT_NOUNS.includes(prev);
      object = usePrev ? `${prev} ${word}` : word;
    }
    if (object) break;
  }
  if (!object) {
    object = pick(rng, ["light", "promise", "memory", "secret", "dream", "song", "star", "path"]);
  }
  const objectPhrase = /^the\b/i.test(object) ? object : `the ${object}`;
  if (!goal || goal.length < 5) goal = `find ${objectPhrase}`;

  const env = envRank[0];
  const placePhrase = `the ${ENV_LABEL[env]}`;
  const titleEnv = ENV_TITLE[env];
  const objectTitle = titleCase(object);
  const objectLower = object.toLowerCase();
  const adjectives = keywords.filter(
    (w) => !objectLower.includes(w) && /(ed|ful|ous|ing|en|al|ic|y|less|ive|ant|ent)$/.test(w) && w.length >= 4,
  );
  const knownAdj = keywords.find((w) =>
    !objectLower.includes(w) &&
    ["lost", "quiet", "mysterious", "stolen", "last", "neon", "moonlit", "frozen", "burning", "ancient", "hidden", "secret", "silent", "distant", "broken", "golden", "crystal", "shattered", "endless", "forgotten"].includes(w),
  );
  const fallbackAdj = pick(rng, ADJECTIVE_POOL.filter((a) => !objectLower.includes(a.toLowerCase())));
  const adjWord = knownAdj
    ? cap(knownAdj)
    : adjectives.length > 0
      ? cap(adjectives[0])
      : fallbackAdj;
  const verbWord = goal.split(/\s+/)[0] || "find";
  const adjConflicts =
    objectLower.includes(adjWord.toLowerCase()) || titleEnv.toLowerCase().includes(adjWord.toLowerCase());
  const titleEnvWords = new Set(titleEnv.toLowerCase().split(/\s+/));
  const sharesTitleWord = objectLower
    .split(/\s+/)
    .some((word) => word.length > 3 && titleEnvWords.has(word));
  const titleTemplates = [
    ...(adjConflicts ? [] : [`${adjWord} ${objectTitle}`, `The ${adjWord} ${objectTitle}`, `${adjWord} ${titleEnv}`]),
    `The ${objectTitle}`,
    ...(sharesTitleWord ? [] : [`The ${objectTitle} of ${titleEnv}`, `${objectTitle} in ${titleEnv}`]),
    `${cap(verbWord)} the ${objectTitle}`,
  ].filter((value, index, list) => list.indexOf(value) === index);
  const title = pick(rng, titleTemplates).slice(0, 90);

  return {
    subject,
    object,
    objectPhrase,
    goal,
    keywords,
    env,
    placePhrase,
    title,
  };
}

function voiceFrom(rng: () => number): CharacterVoice {
  const v = pick(rng, VOICES);
  return { variant: v.variant, pitch: v.pitch, speed: v.speed };
}

interface CastCues {
  robot: boolean;
  sword: boolean;
  magic: boolean;
  winter: boolean;
  school: boolean;
  mentor: boolean;
  rival: boolean;
  group: boolean;
  five: boolean;
}

function castCues(idea: string): CastCues {
  return {
    robot: /\b(robot|bot|android|mecha|machine|drone|cyborg)\b/i.test(idea),
    sword: /\b(sword|swords|katana|blade|saber|samurai|ninja|duel|knight|warrior|battle|fight)\b/i.test(idea),
    magic: /\b(witch|wizard|mage|magic|spell|sorcerer|sorceress|spirit|dragon|rune)\b/i.test(idea),
    winter: /\b(snow|snowy|winter|ice|icy|frozen|frost|blizzard)\b/i.test(idea),
    school: /\b(school|classroom|student|teacher|sakura|uniform|campus)\b/i.test(idea),
    mentor: /\b(teacher|mentor|master|coach|grandma|grandpa|professor|sensei|wise old|captain)\b/i.test(idea),
    rival: /\b(rival|enemy|villain|monster|dragon|thief|king|queen|shadow|dark lord|boss|army|guard)\b/i.test(idea),
    group: /\b(team|crew|squad|group|friends|family|village|school|class|party|festival|band|everyone|whole town|five|four)\b/i.test(idea),
    five: /\b(five|5|squad|whole town|everyone|family|band|crew|team)\b/i.test(idea),
  };
}

/* ---------- animal characters ---------- */

/** Animal words in a prompt, each mapped to the animal the rig draws. */
const ANIMAL_CUES: Array<{ kind: AnimalKind; re: RegExp }> = [
  { kind: "dog", re: /\b(puppy|puppies|pup|pups|dogs?|hound|hounds)\b/i },
  { kind: "cat", re: /\b(kitten|kittens|cats?|kitty)\b/i },
  { kind: "fox", re: /\b(fox|foxes|vixen)\b/i },
  { kind: "rabbit", re: /\b(rabbit|rabbits|bunny|bunnies|hare)\b/i },
  { kind: "horse", re: /\b(horse|horses|pony|ponies|foal|foals|stallion|mare|mustang)\b/i },
  { kind: "wolf", re: /\b(wolf|wolves|direwolf|direwolves)\b/i },
  { kind: "bear", re: /\b(bear|bears|cub|cubs)\b/i },
  { kind: "dragon", re: /\b(dragon|dragons|wyvern|wyverns|drake|drakes)\b/i },
  { kind: "lion", re: /\b(lion|lions|lioness)\b/i },
  { kind: "tiger", re: /\b(tiger|tigers)\b/i },
  { kind: "panda", re: /\b(panda|pandas)\b/i },
  { kind: "mouse", re: /\b(mouse|mice)\b/i },
  { kind: "bird", re: /\b(owl|owls|bird|birds|sparrow|sparrows|eagle|eagles|parrot)\b/i },
];

const YOUNG_ANIMAL_WORD = /^(puppy|puppies|pup|pups|kitten|kittens|bunny|bunnies|pony|ponies|foal|foals|cub|cubs)$/i;

/** Finds animal characters in the prompt (and in names like "Biscuit the puppy"), in the order they appear. */
function animalCues(idea: string, explicitNames: string[]): Array<{ kind: AnimalKind; young: boolean; idx: number }> {
  const found: Array<{ kind: AnimalKind; young: boolean; idx: number }> = [];
  for (const cue of ANIMAL_CUES) {
    const re = new RegExp(cue.re.source, `${cue.re.flags.replace("g", "")}g`);
    let m: RegExpExecArray | null;
    while ((m = re.exec(idea))) {
      const before = idea.slice(Math.max(0, m.index - 16), m.index);
      const young = YOUNG_ANIMAL_WORD.test(m[1]) || /\b(little|baby|tiny|small|young)\s+$/i.test(before);
      if (!found.some((f) => f.kind === cue.kind)) found.push({ kind: cue.kind, young, idx: m.index });
    }
  }
  for (const name of explicitNames) {
    for (const cue of ANIMAL_CUES) {
      if (found.some((f) => f.kind === cue.kind)) continue;
      const m = name.match(cue.re);
      if (m) found.push({ kind: cue.kind, young: YOUNG_ANIMAL_WORD.test(m[1]), idx: idea.length + 1 });
    }
  }
  found.sort((a, b) => a.idx - b.idx);
  return found;
}

/** True when the prompt clearly talks about people, not only animals. "Kids cartoon" is a style, not a person. */
function hasHumanCharacter(idea: string): boolean {
  const text = idea.replace(/\b(kids?|children'?s?)\s+(cartoon|story|stories|show|film|movie|animation|anime|book|tale)\b/gi, " ");
  return /\b(girl|girls|boy|boys|kid|kids|child|children|baby|man|men|woman|women|person|people|human|humans|prince|princess|king|queen|knight|knights|warrior|warriors|wizard|witch|sailor|pilot|astronaut|student|students|teacher|mother|father|mom|dad|sister|brother|grandma|grandpa|hero|heroine|villager|villagers|farmer|doctor|detective)\b/i.test(text);
}

/* ---------- fantasy weapons and elements for stick-fighter plans ---------- */

/** Element words in a prompt, each with its default weapon when no weapon is named. */
const ELEMENT_CUES: Array<{ key: ElementKey; weapon: WeaponKind; re: RegExp }> = [
  { key: "fire", weapon: "sword", re: /\b(fire|fires|flame|flames|flaming|burning|ember|embers|blaze|inferno|lava|magma)\b/i },
  { key: "ice", weapon: "blade", re: /\b(ice|icy|frost|frozen|freeze|freezing|snow|snowy|cold|glacier|blizzard|crystal)\b/i },
  { key: "lightning", weapon: "staff", re: /\b(lightning|thunder|storm|storms|electric|electricity|volt|shock|zap)\b/i },
  { key: "wind", weapon: "blade", re: /\b(wind|windy|gale|air|breeze|tornado|cyclone|tempest)\b/i },
  { key: "earth", weapon: "hammer", re: /\b(earth|rock|rocks|stone|stones|ground|quake|mountain|boulder|mud)\b/i },
];

/** Picks a weapon and an element for each of the two fighters from the prompt words. */
function fighterGear(idea: string): Array<{ element: ElementKey; weapon: WeaponKind }> {
  const elements: ElementKey[] = [];
  for (const cue of ELEMENT_CUES) if (cue.re.test(idea) && !elements.includes(cue.key)) elements.push(cue.key);
  const weaponCues: Array<{ key: WeaponKind; re: RegExp }> = [
    { key: "sword", re: /\b(sword|swords|saber|sabers|katana|katanas|rapier|excalibur)\b/i },
    { key: "blade", re: /\b(blade|blades|dagger|daggers|knife|knives|scimitar)\b/i },
    { key: "staff", re: /\b(staff|staffs|staves|wand|wands|rod|rods|scepter)\b/i },
    { key: "hammer", re: /\b(hammer|hammers|mace|maces|maul|mauls|club|clubs)\b/i },
    { key: "axe", re: /\b(axe|axes|ax|hatchet|hatchets|tomahawk|battleaxe|battle-axe)\b/i },
    { key: "spear", re: /\b(spear|spears|lance|lances|pike|pikes|trident|tridents|javelin|javelins|halberd|halberds)\b/i },
    { key: "scythe", re: /\b(scythe|scythes|sickle|sickles|reaper|reapers)\b/i },
  ];
  // Weapons and elements are ordered by where they appear in the prompt, so the first fighter named
  // gets the first gear named.
  const weaponHits: Array<{ key: WeaponKind; idx: number }> = [];
  for (const w of weaponCues) {
    const m = w.re.exec(idea);
    if (m && !weaponHits.some((h) => h.key === w.key)) weaponHits.push({ key: w.key, idx: m.index });
  }
  weaponHits.sort((a, b) => a.idx - b.idx);
  const weapons = weaponHits.map((w) => w.key);
  const elementHits: Array<{ key: ElementKey; idx: number }> = [];
  for (const cue of ELEMENT_CUES) {
    if (!elements.includes(cue.key)) continue;
    const m = cue.re.exec(idea);
    elementHits.push({ key: cue.key, idx: m ? m.index : 0 });
  }
  elementHits.sort((a, b) => a.idx - b.idx);
  const defaultWeapon = (e: ElementKey): WeaponKind => ELEMENT_CUES.find((c) => c.key === e)?.weapon ?? "sword";
  const fallback: ElementKey[] = ["fire", "ice", "lightning", "wind", "earth"];
  const picks: Array<ElementKey | undefined> = [undefined, undefined];
  if (weaponHits.length === 2) {
    // Each element goes to the weapon named nearest to it ("lightning axe knight" keeps its lightning).
    for (const eh of elementHits) {
      const slot = Math.abs(weaponHits[0].idx - eh.idx) <= Math.abs(weaponHits[1].idx - eh.idx) ? 0 : 1;
      if (!picks[slot]) picks[slot] = eh.key;
    }
  }
  for (const eh of elementHits) {
    if (picks.includes(eh.key)) continue;
    if (!picks[0]) picks[0] = eh.key;
    else if (!picks[1]) picks[1] = eh.key;
  }
  for (const e of [...elements, ...fallback]) {
    for (let i = 0; i < 2; i += 1) {
      if (!picks[i] && !picks.includes(e)) picks[i] = e;
    }
  }
  return [0, 1].map((i) => {
    const element = picks[i] as ElementKey;
    const weapon =
      weapons.length === 0 ? defaultWeapon(element) : weapons.length === 1 ? weapons[0] : weapons[i % weapons.length];
    return { element, weapon };
  });
}

/* ---------- prompt-driven looks: armor color, hair color, armor style and signature move ---------- */

const LOOK_COLORS: Array<{ name: string; re: RegExp; hex: string }> = [
  { name: "red", re: /\b(red|crimson|scarlet|ruby)\b/i, hex: "#b8323a" },
  { name: "green", re: /\b(green|emerald|jade)\b/i, hex: "#2f8a52" },
  { name: "blue", re: /\b(blue|azure|sapphire|cobalt|navy)\b/i, hex: "#2f63c4" },
  { name: "gold", re: /\b(gold|golden|yellow|amber)\b/i, hex: "#d4a02f" },
  { name: "black", re: /\b(black|obsidian|ebony|onyx)\b/i, hex: "#2b2d3f" },
  { name: "white", re: /\b(white|ivory|pearl)\b/i, hex: "#e6ecf5" },
  { name: "silver", re: /\b(silver|steel|chrome|platinum)\b/i, hex: "#b9c6d8" },
  { name: "purple", re: /\b(purple|violet|amethyst)\b/i, hex: "#7443b5" },
  { name: "bronze", re: /\b(bronze|copper|orange|rust)\b/i, hex: "#b26a34" },
  { name: "teal", re: /\b(teal|turquoise|cyan)\b/i, hex: "#2c9c94" },
  { name: "pink", re: /\b(pink|rose|magenta)\b/i, hex: "#d45f95" },
  { name: "brown", re: /\b(brown|leather|tan)\b/i, hex: "#7a5232" },
];

const ARMOR_STYLES: Array<{ key: NonNullable<CharacterSpec["armorStyle"]>; re: RegExp; weak?: boolean }> = [
  { key: "plate", re: /\b(plate|plated|cuirass|chainmail|chain[- ]mail|breastplate|full[- ]plate)\b/i },
  { key: "plate", re: /\b(knights?|paladins?|armored|armoured|squire)\b/i, weak: true },
  { key: "scale", re: /\b(scales?|scaled|dragonscale|dragon-scale|serpent[- ]scale)\b/i },
  { key: "crystal", re: /\b(crystals?|glacial|frost[- ]armor|ice[- ]armor|icy[- ]armor)\b/i },
  { key: "rune", re: /\b(runes?|runic|enchanted|arcane|spell[- ]forged|magic[- ]armor)\b/i },
];

const ARMOR_POOL = ["#3b6fc9", "#c7d7ea", "#2f8a52", "#b63c44", "#d4a02f", "#7443b5", "#b26a34", "#2c9c94", "#4a4f6a", "#d9dde6"];
const ARMOR_STYLE_POOL: Array<NonNullable<CharacterSpec["armorStyle"]>> = ["plate", "scale", "rune", "crystal"];
const FIGHTER_HAIR_POOL = ["#b8323a", "#d4a02f", "#2b2440", "#5b3a8c", "#c7d7ea", "#2f8a52", "#e8e4ff", "#d45f95", "#2f63c4"];
const ABILITY_MOVES: Record<WeaponKind, string> = {
  sword: "Blade Storm",
  blade: "Twin Fang",
  staff: "Star Surge",
  hammer: "Quake Smash",
  axe: "Cleaving Fury",
  spear: "Lance Charge",
  scythe: "Reap Cyclone",
};

type LookMention = { hex: string; idx: number; rival: boolean; weak?: boolean };

/** Finds color words used for armor or hair, and marks which side of "vs" they sit on. */
function lookMentions(idea: string): { armor: LookMention[]; hair: LookMention[] } {
  const vs = idea.search(/\b(vs\.?|versus|against|fights?|fighting|battles?|battling|duels?|clashes?|clash)\b/i);
  const armor: LookMention[] = [];
  const hair: LookMention[] = [];
  for (const c of LOOK_COLORS) {
    const word = c.re.source.replace(/^\\b\(|\)\\b$/g, "");
    const add = (list: LookMention[], idx: number, weak = false) => list.push({ hex: c.hex, idx, rival: vs > 0 && idx > vs, weak });
    const armorRe = new RegExp(`\\b(${word})[\\s-]+(plate|armor|armour|mail|helm|helmet|cuirass|greaves|pauldrons|armored|armoured|clad)\\b`, "gi");
    let m: RegExpExecArray | null;
    while ((m = armorRe.exec(idea))) add(armor, m.index);
    // Weak match: color before a class word, as in "silver bear knight" or "purple rune mage".
    const classRe = new RegExp(`\\b(${word})\\b[\\s\\w-]{0,22}?\\b(knight|knights|paladin|warrior|mage|wizard|sorcerer|witch|archer|rogue|assassin|rider|monk|druid|berserker|champion|fighter|guardian|guard|bear|dragon)\\b`, "gi");
    while ((m = classRe.exec(idea))) add(armor, m.index, true);
    const hairBefore = new RegExp(`\\b(${word})[\\s-]+hair(ed)?\\b`, "gi");
    while ((m = hairBefore.exec(idea))) add(hair, m.index);
    const hairAfter = new RegExp(`\\bhair\\s+(is\\s+|of\\s+|in\\s+)?(${word})\\b`, "gi");
    while ((m = hairAfter.exec(idea))) add(hair, m.index);
  }
  const byIdx = (a: LookMention, b: LookMention) => a.idx - b.idx;
  return { armor: armor.sort(byIdx), hair: hair.sort(byIdx) };
}

interface FighterLook {
  armor: string;
  armorStyle: NonNullable<CharacterSpec["armorStyle"]>;
  hair: string;
}

/** Builds two distinct fighter looks. Prompt words win; missing parts come from seeded pools. */
function fighterLooks(idea: string, rng: () => number): [FighterLook, FighterLook] {
  const mentions = lookMentions(idea);
  const styleMentions: Array<{ key: NonNullable<CharacterSpec["armorStyle"]>; idx: number; rival: boolean; weak?: boolean }> = [];
  const vs = idea.search(/\b(vs\.?|versus|against|fights?|fighting|battles?|battling|duels?|clashes?|clash)\b/i);
  for (const s of ARMOR_STYLES) {
    const m = s.re.exec(idea);
    if (m) styleMentions.push({ key: s.key, idx: m.index, rival: vs > 0 && m.index > vs, weak: s.weak });
  }
  styleMentions.sort((a, b) => a.idx - b.idx);
  const pickSide = <T extends { rival: boolean; weak?: boolean }>(list: T[]): [T | undefined, T | undefined] => {
    const strong = list.filter((x) => !x.weak);
    return [strong.find((x) => !x.rival) ?? list.find((x) => !x.rival), strong.find((x) => x.rival) ?? list.find((x) => x.rival)];
  };
  const [armorHero, armorRival] = pickSide(mentions.armor);
  const [hairHero, hairRival] = pickSide(mentions.hair);
  const [styleHero, styleRival] = pickSide(styleMentions);
  const randomFrom = <T,>(pool: T[], avoid?: T): T => {
    const options = pool.filter((p) => p !== avoid);
    return options[Math.floor(rng() * options.length) % options.length];
  };
  const heroArmor = armorHero?.hex ?? randomFrom(ARMOR_POOL);
  const rivalArmor = armorRival?.hex ?? randomFrom(ARMOR_POOL, heroArmor);
  const heroStyle = styleHero?.key ?? randomFrom(ARMOR_STYLE_POOL);
  const rivalStyle = styleRival?.key ?? randomFrom(ARMOR_STYLE_POOL, heroStyle);
  const heroHair = hairHero?.hex ?? randomFrom(FIGHTER_HAIR_POOL);
  const rivalHair = hairRival?.hex ?? randomFrom(FIGHTER_HAIR_POOL, heroHair);
  return [
    { armor: heroArmor, armorStyle: heroStyle, hair: heroHair },
    { armor: rivalArmor, armorStyle: rivalStyle, hair: rivalHair },
  ];
}

/** Signature move name for a fighter, for example "Fire Lance Charge". */
function abilityFor(spec: CharacterSpec): string | undefined {
  if (!spec.weapon || !spec.element) return undefined;
  return `${cap(spec.element)} ${ABILITY_MOVES[spec.weapon]}`;
}

/** Short readable armor description, for example "green scale armor". */
function armorLabel(spec: CharacterSpec): string {
  if (!spec.armor) return "";
  const name = LOOK_COLORS.find((c) => c.hex.toLowerCase() === spec.armor?.toLowerCase())?.name ?? "bright";
  return `${name} ${spec.armorStyle ?? "plate"} armor`;
}

/** Two-hand weapons that need both hands, so their fighters never carry a shield. */
const TWO_HAND_WEAPONS: WeaponKind[] = ["staff", "scythe"];

/** Finds shield words in the prompt, which side of the duel wants one, and the shape when named. */
function shieldMentions(idea: string): { hero: boolean; rival: boolean; shape: NonNullable<CharacterSpec["shield"]> | null } {
  const vs = idea.search(/\b(vs\.?|versus|against|fights?|fighting|battles?|battling|duels?|clashes?|clash)\b/i);
  let hero = false;
  let rival = false;
  const re = /\bshield\w*\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(idea))) {
    if (vs > 0 && m.index > vs) rival = true;
    else hero = true;
  }
  // "two shield knights" with no versus word gives both fighters a shield.
  if (hero && vs < 0 && /\b(two|both|pair of)\b/i.test(idea)) rival = true;
  const shape: NonNullable<CharacterSpec["shield"]> | null = /\bround\s+shields?\b/i.test(idea)
    ? "round"
    : /\bkite\s+shields?\b/i.test(idea)
      ? "kite"
      : null;
  return { hero, rival, shape };
}

/** Gives a fighter a shield when the prompt asks for one, or now and then from the seeded roll. */
function shieldFor(spec: CharacterSpec, asked: boolean, shape: NonNullable<CharacterSpec["shield"]> | null, rng: () => number): void {
  if (!spec.weapon || TWO_HAND_WEAPONS.includes(spec.weapon)) return;
  if (!asked && rng() >= 0.45) return;
  spec.shield = shape ?? (rng() < 0.5 ? "kite" : "round");
}

/** Readable weapon label for prompts, for example "fire sword". */
function gearLabel(spec: CharacterSpec): string {
  if (!spec.weapon || !spec.element) return "";
  return `${spec.element} ${spec.weapon}`;
}

/** Adds a or an in front of a weapon label. */
function withArticle(label: string): string {
  return `${/^[aeiou]/i.test(label) ? "an" : "a"} ${label}`;
}

/** Fight-scene beats: every scene is a real exchange of blows, never standing around. */
const FIGHT_BEATS: Array<{ title: string; role: string; sound: string }> = [
  { title: "First Clash", role: "The two stick fighters rush in and trade their first big blows.", sound: "Fast drums, weapon whoosh, sharp cartoon impact" },
  { title: "Blade Against Blade", role: "The fighters clash weapon on weapon and sparks of both elements fly.", sound: "Metal clang, element burst, driving drums" },
  { title: "No Give", role: "Blow after blow lands as each fighter dodges, blocks and strikes back.", sound: "Snapping punches, quick footsteps, rising strings" },
  { title: "Leap of Fury", role: "The fighters leap high through the air and slam down with thunderous strikes.", sound: "Whoosh, rising drum roll, heavy landing boom" },
  { title: "Backflip Blitz", role: "Lightning-fast backflips, spins and counters as both fighters attack at once.", sound: "Whirling wind, quick slashes, rapid drums" },
  { title: "Element Surge", role: "Both fighters charge their element and swing with everything they have.", sound: "Elemental roar, big impact, cymbal crash" },
  { title: "Storm of Steel", role: "A relentless rush of weapon combos, blocks and kicks sends sparks across the arena.", sound: "Fast clangs, snare rolls, roaring crowd" },
  { title: "Wall Breaker", role: "A huge blow sends a shockwave across the arena floor and the crowd jumps up.", sound: "Deep boom, cracking stone, huge cheer" },
  { title: "Double Strike", role: "Quick double hits and counters trade back and forth, faster and faster.", sound: "Double impact, quick footsteps, stabbing brass" },
  { title: "Sky Drop", role: "Both fighters jump and collide in mid-air above the arena.", sound: "Air rush, bright clash, crashing cymbal" },
  { title: "Final Strike", role: "One last exchange of weapon swings decides the duel in a huge finishing blow.", sound: "Huge cartoon impact, bright chord, held drum" },
];

/** Short cartoon duel lines for fight scenes: one for the hero, one for the rival. No gore. */
const FIGHT_HERO_LINES: string[] = [
  "My {hgear} is ready, {rival}! Let us go!",
  "Too slow, {rival}! Try again!",
  "Nice block! Now block this one!",
  "My {hgear} is shining bright today!",
  "Here comes my big swing, {rival}!",
  "En garde, {rival}! Here I come!",
  "Ha! Is that all you have got?",
  "Hold still, {rival}! I am just warming up!",
];
const FIGHT_RIVAL_LINES: string[] = [
  "Cool off, {hero}! My {rgear} says no!",
  "Is that all you have got, {hero}?",
  "You swing wide, {hero}! I will not miss!",
  "My {rgear} is just warming up!",
  "Nice try, {hero}! Watch this!",
  "Clang! Again, {hero}! Let us dance!",
  "Not bad! But I am faster!",
  "My turn, {hero}! Dodge this!",
];

/** Builds a fresh locked cast for this prompt. Names, looks, voices and traits come from the prompt and a per-plan seed. */
function buildCast(
  idea: string,
  facts: Facts,
  style: AnimStyle,
  duration: number,
  genre: GenreKey,
  rng: () => number,
  explicitNames: string[],
): CharacterSpec[] {
  const cues = castCues(idea);
  const animals = animalCues(idea, explicitNames);
  const humanStory = hasHumanCharacter(idea);
  let count = cues.five || cues.mentor || duration >= 48 ? 5 : cues.group || duration >= 32 ? 4 : 3;
  // An all-animal story only casts the animals the prompt names (a puppy and a kitten = two pets).
  if (animals.length && !humanStory) count = Math.max(1, Math.min(count, animals.length));
  const nameBag = shuffle(rng, NAME_POOL);
  const robotBag = shuffle(rng, ROBOT_NAMES);
  const used = new Set<string>();
  const nextName = (preferredPool: string[] = []): string => {
    for (const name of explicitNames) {
      if (!used.has(name.toLowerCase())) {
        used.add(name.toLowerCase());
        return name;
      }
    }
    for (const name of [...preferredPool, ...nameBag, ...robotBag]) {
      if (!used.has(name.toLowerCase())) {
        used.add(name.toLowerCase());
        return name;
      }
    }
    return `Hero ${used.size + 1}`;
  };

  const hairStyleFor = (fallback: HairStyle): HairStyle => {
    if (/\blong hair\b/i.test(idea)) return "long";
    if (/\bponytail\b/i.test(idea)) return "ponytail";
    if (/\bspiky hair\b/i.test(idea)) return "spiky";
    if (/\bcurly hair\b/i.test(idea)) return "curly";
    if (/\bbob cut\b/i.test(idea)) return "bob";
    return fallback;
  };

  const accessoryFor = (role: Role, fallback: Accessory): Accessory => {
    if (role === "mentor") return "staff";
    if (cues.sword && (role === "hero" || role === "rival")) return "sword";
    if (cues.magic) return "staff";
    if (cues.winter && role !== "rival") return "scarf";
    if (cues.school && role !== "rival") return "bow";
    return fallback;
  };

  const personalityFor = (role: Role): string => {
    if (role === "hero") {
      if (genre === "fight") return `A fearless ${facts.subject} who will ${facts.goal} no matter the cost.`;
      if (genre === "comedy") return `A chaotic ${facts.subject} who turns every step toward "${facts.goal}" into a joke.`;
      if (genre === "gentle") return `A quiet ${facts.subject} who cares deeply and will ${facts.goal} for the people they love.`;
      return `A bold ${facts.subject} who takes the lead and will ${facts.goal} for everyone.`;
    }
    if (role === "ally") {
      return `Loyal and sharp. Stays beside the lead and helps ${facts.goal}.`;
    }
    if (role === "rival") {
      return cues.rival
        ? `Proud and dangerous. Stands in the way of anyone who tries to ${facts.goal}.`
        : `Proud and competitive. Pushes the lead to do better and keep their promise.`;
    }
    if (role === "friend") {
      return `Curious and funny. Eases the tension and reminds the group why they must ${facts.goal}.`;
    }
    return `Calm and wise. Gives the advice that turns the whole story toward ${facts.goal}.`;
  };

  const heroHair = cues.winter ? "#d9e6f5" : pick(rng, HAIR_COLORS);
  const heroTop = pick(rng, TOP_COLORS);
  const hero: CharacterSpec = {
    name: nextName(),
    role: "hero",
    fromReference: true,
    personality: personalityFor("hero"),
    voice: voiceFrom(rng),
    skin: pick(rng, ["#f2d0b8", "#f6dcc4", "#e8c4a6", "#d9a77f", "#b97a56"]),
    hair: heroHair,
    top: heroTop,
    bottom: pick(rng, BOTTOM_COLORS),
    accent: pick(rng, ["#3ddcff", "#ffd166", "#ff7a2f", "#ff9cc2", "#9fe9ff", "#b89cff"]),
    eye: pick(rng, ["#35507f", "#2b6a5f", "#3f6b2f", "#7a3f6f", "#5a3f22"]),
    hairStyle: hairStyleFor(pick(rng, HAIR_STYLES)),
    accessory: accessoryFor("hero", pick(rng, ACCESSORIES)),
    build: 1,
  };

  const allyRobot = cues.robot && (style !== "stick" || GenrePrefersRobot(idea));
  const allyHair = pick(rng, HAIR_COLORS);
  const ally: CharacterSpec = {
    name: nextName(allyRobot ? robotBag : []),
    role: "ally",
    fromReference: false,
    personality: personalityFor("ally"),
    voice: allyRobot ? { variant: "am_echo", pitch: 34, speed: 150 } : voiceFrom(rng),
    skin: allyRobot ? "#cfd8e6" : pick(rng, ["#f6dcc4", "#f2d0b8", "#e8c4a6", "#d9a77f"]),
    hair: allyRobot ? "#7f8ea8" : style === "stick" ? "#ffffff" : allyHair,
    top: pick(rng, TOP_COLORS),
    bottom: pick(rng, BOTTOM_COLORS),
    accent: allyRobot ? "#3ddcff" : pick(rng, ["#ffd166", "#ff9cc2", "#9fe9ff", "#ffb347", "#7fffd4"]),
    eye: pick(rng, ["#2b6a5f", "#35507f", "#7a3f6f"]),
    hairStyle: allyRobot ? "short" : hairStyleFor(pick(rng, ["bob", "ponytail", "bun", "long"] as HairStyle[])),
    accessory: allyRobot ? "antenna" : accessoryFor("ally", pick(rng, ["none", "bow", "scarf", "headband", "glasses"])),
    build: allyRobot ? 0.96 : 0.92,
  };

  const rival: CharacterSpec = {
    name: nextName(cues.rival ? ["Raiden", "Kage", "Vex", "Kuro"] : []),
    role: "rival",
    fromReference: false,
    personality: personalityFor("rival"),
    voice: pick(rng, VOICES.filter((v) => v.pitch <= 44)),
    skin: pick(rng, ["#e8c4a6", "#d9a77f", "#f2d0b8"]),
    hair: style === "stick" ? "#ffffff" : pick(rng, ["#1b1830", "#2a1a22", "#3a2b4a", "#5b3a8c", "#7a2e3a"]),
    top: pick(rng, ["#5a2e8c", "#8f3f5a", "#2b3f6f", "#4a2f2f", "#1f3f4a"]),
    bottom: pick(rng, ["#16132a", "#1c2140", "#241a2e"]),
    accent: pick(rng, ["#ff5c8a", "#b89cff", "#ffb347", "#3ddcff"]),
    eye: pick(rng, ["#c83b5e", "#ffb347", "#9f3bff", "#3b8fc8"]),
    hairStyle: pick(rng, ["spiky", "long", "short", "ponytail"] as HairStyle[]),
    accessory: accessoryFor("rival", pick(rng, ["cape", "sword", "headband", "none"] as Accessory[])),
    build: 1.06,
  };

  const friend: CharacterSpec = {
    name: nextName(),
    role: "friend",
    fromReference: false,
    personality: personalityFor("friend"),
    voice: voiceFrom(rng),
    skin: pick(rng, ["#b97a56", "#d9a77f", "#f2d0b8", "#e8c4a6"]),
    hair: pick(rng, HAIR_COLORS),
    top: pick(rng, TOP_COLORS),
    bottom: pick(rng, BOTTOM_COLORS),
    accent: pick(rng, ["#ffb347", "#ffd166", "#7fffd4", "#ff9cc2"]),
    eye: pick(rng, ["#3f6b2f", "#35507f", "#5a3f22"]),
    hairStyle: pick(rng, ["curly", "bob", "short", "bun"] as HairStyle[]),
    accessory: pick(rng, ["glasses", "none", "bow", "headband", "hat"] as Accessory[]),
    build: 0.88,
  };

  const mentor: CharacterSpec = {
    name: nextName(),
    role: "mentor",
    fromReference: false,
    personality: personalityFor("mentor"),
    voice: pick(rng, VOICES.filter((v) => v.pitch <= 44)),
    skin: pick(rng, ["#d9a77f", "#e8c4a6", "#b97a56"]),
    hair: pick(rng, ["#d8d3e6", "#e8e4ff", "#b8b0c8"]),
    top: pick(rng, ["#3f5f4a", "#4f4a6f", "#6f4a3f"]),
    bottom: pick(rng, BOTTOM_COLORS),
    accent: pick(rng, ["#c8a24a", "#9fc4ff", "#ffb347"]),
    eye: pick(rng, ["#4a5a73", "#35507f"]),
    hairStyle: pick(rng, ["bun", "short", "long"] as HairStyle[]),
    accessory: "staff",
    build: 0.95,
  };

  // Fight plans are always exactly two fighters, each with a fantasy weapon and element.
  // If the prompt asks for a dragon or another monster, the rival becomes that monster.
  // Story prompts that name hair colors ("red-haired girl") keep them on the cast too.
  if (style !== "stick" && style !== "fight") {
    const mentions = lookMentions(idea);
    const heroHair = mentions.hair.find((m) => !m.rival);
    const rivalHair = mentions.hair.find((m) => m.rival);
    if (heroHair) hero.hair = heroHair.hex;
    if (rivalHair) rival.hair = rivalHair.hex;
    const heroArmor = mentions.armor.find((m) => !m.rival);
    const rivalArmor = mentions.armor.find((m) => m.rival);
    if (heroArmor) hero.armor = heroArmor.hex;
    if (rivalArmor) rival.armor = rivalArmor.hex;
  }
  if (style === "fight") {
    const gear = fighterGear(idea);
    // Prompt words set armor colors, hair colors and armor styles; the rest comes from seeded pools,
    // so every new prompt gives two new looks and never repeats the last one.
    const looks = fighterLooks(idea, rng);
    hero.armor = looks[0].armor;
    hero.armorStyle = looks[0].armorStyle;
    hero.hair = looks[0].hair;
    rival.armor = looks[1].armor;
    rival.armorStyle = looks[1].armorStyle;
    rival.hair = looks[1].hair;
    // Proportions differ per prompt too: one tall heavy fighter, one lean quick fighter.
    const bulky = rng() < 0.5;
    hero.build = bulky ? 1.08 : 0.95;
    rival.build = bulky ? 0.96 : 1.09;
    // Armored mounts: a horse or a polar bear the fighters ride into battle.
    const mountCues: Array<{ key: NonNullable<CharacterSpec["mount"]>; idx: number; plural: boolean }> = [];
    const horseMatch = idea.match(/\b(horses?|steeds?|stallions?|ponies|pony|mustangs?|mares?|horsemen?|horseman|mounted)\b/i);
    if (horseMatch) {
      mountCues.push({ key: "horse", idx: horseMatch.index ?? 0, plural: /^(horses|steeds|stallions|ponies|horsemen|mounted)$/i.test(horseMatch[1]) });
    }
    const bearMatch = idea.match(/\b(polar bears?|ice bears?|white bears?|arctic bears?|bears?)\b/i);
    if (bearMatch) {
      mountCues.push({ key: "polarBear", idx: bearMatch.index ?? 0, plural: /^(polar bears|ice bears|white bears|arctic bears|bears)$/i.test(bearMatch[1]) });
    }
    const wolfMatch = idea.match(/\b(wolves|wolf|direwolves?|dire wolf|hounds?)\b/i);
    if (wolfMatch) {
      mountCues.push({ key: "armoredWolf", idx: wolfMatch.index ?? 0, plural: /^(wolves|direwolves|hounds)$/i.test(wolfMatch[1]) });
    }
    const stagMatch = idea.match(/\b(stags?|elks?|deer|reindeers?|antlers?|moose)\b/i);
    if (stagMatch) {
      mountCues.push({ key: "armoredStag", idx: stagMatch.index ?? 0, plural: /^(stags|reindeers|antlers)$/i.test(stagMatch[1]) });
    }
    // Named animals (polar bear, wolf, stag) come before a plain horse or "mounted".
    mountCues.sort((a, b) => (a.key === "horse" ? 1 : 0) - (b.key === "horse" ? 1 : 0) || a.idx - b.idx);
    if (mountCues.length) {
      hero.mount = mountCues[0].key;
      if (mountCues[0].plural) rival.mount = mountCues[0].key;
      if (mountCues.length > 1) rival.mount = mountCues[1].key;
    }
    const monsterWord = idea.match(/\b(dragon|dragons|wyvern|wyverns|drake|drakes|monster|monsters|beast|beasts|serpent|serpents|troll|trolls|demon|demons|ogre|ogres)\b/i);
    if (monsterWord) {
      const kind = monsterWord[1].toLowerCase();
      const isDragon = /dragon|wyvern|drake|serpent/.test(kind);
      // The monster's element is the element word closest to the monster word ("ice dragon", "fire dragon"),
      // with fire as the default.
      const mIdx = monsterWord.index ?? 0;
      let nearEl: ElementKey | null = null;
      let nearDist = 999;
      for (const cue of ELEMENT_CUES) {
        const re = new RegExp(cue.re.source, "gi");
        let hit: RegExpExecArray | null = re.exec(idea);
        while (hit) {
          const dist = Math.abs(hit.index - mIdx);
          if (dist < nearDist) {
            nearDist = dist;
            nearEl = cue.key;
          }
          hit = re.exec(idea);
        }
      }
      const mElement: ElementKey = nearEl ?? "fire";
      // When the monster is named first ("a crimson dragon battles a silver bear knight"),
      // the human side of the prompt supplies the hero look.
      const battleIdx = idea.search(/\b(vs\.?|versus|against|fights?|fighting|battles?|battling|duels?|clashes?|clash)\b/i);
      if (mIdx < battleIdx) {
        hero.armor = looks[1].armor;
        hero.armorStyle = looks[1].armorStyle;
        hero.hair = looks[1].hair;
      }
      // The hero brings the element that best counters the monster, or the other element named in the prompt.
      const counter: Record<ElementKey, ElementKey> = { fire: "ice", ice: "lightning", lightning: "earth", earth: "wind", wind: "fire" };
      const otherGear = gear.find((g) => g.element !== mElement);
      const hElement: ElementKey = otherGear ? otherGear.element : counter[mElement];
      const monsterColors: Record<ElementKey, { top: string; bottom: string; accent: string }> = {
        fire: { top: "#b83b2b", bottom: "#f2b134", accent: "#ff7a1f" },
        ice: { top: "#3d7fc1", bottom: "#bfe6ff", accent: "#7fe0ff" },
        lightning: { top: "#5a3fa0", bottom: "#d8c4ff", accent: "#ffe066" },
        earth: { top: "#6f5a3f", bottom: "#c2a878", accent: "#8fe06f" },
        wind: { top: "#3f8f7a", bottom: "#d0f2e2", accent: "#bff7ff" },
      };
      const mc = { ...monsterColors[mElement] };
      // A color word right next to the monster ("black dragon", "crimson dragon") tints its hide.
      let nearColor: { hex: string; dist: number } | null = null;
      for (const c of LOOK_COLORS) {
        const re = new RegExp(c.re.source, "gi");
        let hit: RegExpExecArray | null = re.exec(idea);
        while (hit) {
          const dist = Math.abs(hit.index - mIdx);
          if (dist < 30 && (!nearColor || dist < nearColor.dist)) nearColor = { hex: c.hex, dist };
          hit = re.exec(idea);
        }
      }
      if (nearColor) mc.top = nearColor.hex;
      hero.element = hElement;
      hero.weapon = gear[0].weapon;
      const heroShieldAsk = shieldMentions(idea);
      if (!hero.mount) shieldFor(hero, heroShieldAsk.hero, heroShieldAsk.shape, rng);
      rival.monster = "dragon";
      rival.mount = undefined;
      rival.element = mElement;
      rival.weapon = undefined;
      rival.top = mc.top;
      rival.bottom = mc.bottom;
      rival.accent = mc.accent;
      rival.hair = mc.accent;
      rival.eye = mc.accent;
      // The dragon is a monster, not an armored knight: clear the knight look so prompts stay true.
      rival.armor = nearColor?.hex;
      rival.armorStyle = undefined;
      rival.name = `${mElement[0].toUpperCase()}${mElement.slice(1)} ${isDragon ? "Dragon" : "Beast"}`;
      rival.build = 1.12;
      hero.build = 0.98;
      hero.ability = abilityFor(hero);
      rival.ability = `${cap(mElement)} ${isDragon ? "Sky Roar" : "Wild Fury"}`;
      hero.personality = `A brave knight in ${armorLabel(hero)} who fights the ${rival.name} with ${withArticle(gearLabel(hero))}${hero.shield ? ` and a ${hero.shield} shield` : ""}${hero.ability ? ` and the ${hero.ability} move` : ""}.`;
      rival.personality = `A huge ${mElement} ${isDragon ? "dragon" : "beast"} with horns, wings and fiery breath.`;
      return [hero, rival];
    }
    // Animal fighters: "a puppy with a sword fights a kitten" draws a dog and a cat, not two kids.
    // Mounted riders and armored monster fights stay human.
    if (!mountCues.length && !rival.monster && animals.length) {
      hero.animal = animals[0].kind;
      if (animals[0].young) hero.build = Math.min(hero.build, 0.86);
      const second = animals[1] ?? animals[0];
      rival.animal = second.kind;
      if (second.young) rival.build = Math.min(rival.build, 0.9);
    }
    hero.weapon = gear[0].weapon;
    hero.element = gear[0].element;
    rival.weapon = gear[1].weapon;
    rival.element = gear[1].element;
    // Carried shields: prompt words win, otherwise the seeded roll gives some fighters a shield.
    // Staffs and scythes need both hands, so those fighters keep the glowing guard block.
    const shieldAsk = shieldMentions(idea);
    if (!hero.mount) shieldFor(hero, shieldAsk.hero, shieldAsk.shape, rng);
    if (!rival.mount) shieldFor(rival, shieldAsk.rival, shieldAsk.shape, rng);
    hero.ability = abilityFor(hero);
    rival.ability = abilityFor(rival);
    hero.personality = `A brave ${facts.subject} in ${armorLabel(hero)} who fights with ${withArticle(gearLabel(hero))}${hero.shield ? ` and a ${hero.shield} shield` : ""}${hero.ability ? ` and the ${hero.ability} move` : ""}.`;
    rival.personality = `A proud rival in ${armorLabel(rival)} who fights with ${withArticle(gearLabel(rival))}${rival.shield ? ` and a ${rival.shield} shield` : ""}${rival.ability ? ` and the ${rival.ability} move` : ""}.`;
    return [hero, rival];
  }

  // Animal characters: an animal story gives every cast member an animal body; a human story
  // with a pet in it keeps the people and turns the side characters into those animals.
  if (animals.length) {
    const members = [hero, ally, rival, friend, mentor].slice(0, count);
    if (!humanStory) {
      members.forEach((member, i) => {
        const a = animals[i % animals.length];
        member.animal = a.kind;
        if (a.young) member.build = Math.min(member.build, 0.8);
        if (a.kind === "dragon") {
          member.monster = "dragon";
          member.top = "#4fae6a";
          member.bottom = "#d8ef9a";
          member.accent = "#ffd34d";
        }
      });
    } else {
      [ally, rival, friend, mentor].forEach((member, i) => {
        const a = animals[i];
        if (!a) return;
        member.animal = a.kind;
        if (a.young) member.build = Math.min(member.build, 0.82);
      });
    }
  }

  const cast: CharacterSpec[] = [hero, ally, rival];
  if (count >= 4) cast.push(friend);
  if (count >= 5) cast.push(mentor);
  return cast.slice(0, count);
}

function GenrePrefersRobot(idea: string): boolean {
  return /\b(pilot|mecha|spaceship|starship|android|cyborg|drone|machine|space)\b/i.test(idea);
}

function roleIndex(cast: CharacterSpec[], role: Role): number {
  return cast.findIndex((c) => c.role === role);
}

function slotList(count: number): ActorSlot[] {
  if (count <= 1) return ["center"];
  if (count === 2) return ["left", "right"];
  if (count === 3) return ["left", "center", "right"];
  if (count === 4) return ["farLeft", "left", "right", "farRight"];
  return ["farLeft", "left", "center", "right", "farRight"];
}

const SLOT_X: Record<ActorSlot, number> = {
  farLeft: 0.12,
  left: 0.29,
  center: 0.5,
  right: 0.71,
  farRight: 0.88,
};

interface BeatSpec {
  kind: BeatKind;
  role: string;
  title: string[];
  shots: ShotKey[];
  cameras: CameraKey[];
  hero: AnimAction[];
  others: AnimAction[];
  transitions: TransitionKey[];
  sounds: string[];
  weather: "calm" | "light" | "main" | "heavy";
  speedLines?: boolean;
}

const BEATS: Record<BeatKind, BeatSpec> = {
  setup: {
    kind: "setup",
    role: "An opening scene shows the lead and the world around them.",
    title: ["A Quiet Start", "Before the {obj}", "The First Sign", "Morning in {place}", "Where It Begins"],
    shots: ["wide", "medium", "sky", "detail"],
    cameras: ["pushIn", "panRight", "drift", "tiltUp"],
    hero: ["wave", "walk", "idle", "talk", "point"],
    others: ["idle", "talk", "wave", "interact", "walk"],
    transitions: ["cut"],
    sounds: ["Air, distant ambience, one soft piano note", "Morning birds, light footsteps, soft pad", "A gentle breeze, a single chime, low strings"],
    weather: "main",
  },
  discovery: {
    kind: "discovery",
    role: "A small detail hints at the goal and the group notices it together.",
    title: ["The Sign of {obj}", "A Clue in {place}", "Something Moves", "The First Clue", "Eyes on {obj}"],
    shots: ["detail", "closeup", "medium", "wide"],
    cameras: ["panLeft", "pushIn", "drift", "tiltDown"],
    hero: ["walk", "point", "interact", "talk"],
    others: ["talk", "point", "idle", "walk", "interact"],
    transitions: ["cut"],
    sounds: ["A single chime, a quiet pulse, rising strings", "Soft footsteps, a sharp gasp, light bell", "A low hum, distant thunder of drums"],
    weather: "light",
  },
  decision: {
    kind: "decision",
    role: "A close conversation shows the decision forming behind the lead's eyes.",
    title: ["The Choice", "We Must {goal}", "A Promise", "No Turning Back", "The Plan"],
    shots: ["closeup", "medium", "silhouette", "detail"],
    cameras: ["pushIn", "drift", "panRight", "tiltDown"],
    hero: ["talk", "point", "interact", "block"],
    others: ["talk", "idle", "point", "interact", "wave"],
    transitions: ["cut"],
    sounds: ["Muted ambience, heartbeat under the music", "A warm piano phrase, soft air", "Quiet voices, one steady drum"],
    weather: "light",
  },
  journey: {
    kind: "journey",
    role: "The group commits and moves toward the goal together.",
    title: ["On the Way to {obj}", "The Road Through {place}", "Keep Moving", "Into the Unknown", "Following {obj}"],
    shots: ["action", "wide", "medium", "sky"],
    cameras: ["panRight", "tiltUp", "whip", "drift"],
    hero: ["run", "dash", "walk", "jump"],
    others: ["run", "dash", "walk", "point", "talk"],
    transitions: ["cut"],
    sounds: ["Footsteps, fabric snap, wind rush", "Fast drums, running feet, rising wind", "Wheels and wings, a bright chord"],
    weather: "main",
    speedLines: true,
  },
  obstacle: {
    kind: "obstacle",
    role: "The world pushes back and blocks the way toward the goal.",
    title: ["The Obstacle", "Trouble in {place}", "The Shadow Between", "Blocked Path", "The Hard Part"],
    shots: ["action", "wide", "silhouette", "medium"],
    cameras: ["whip", "panLeft", "pushIn", "tiltDown"],
    hero: ["block", "dash", "run", "strike"],
    others: ["block", "run", "dash", "point", "idle"],
    transitions: ["cut"],
    sounds: ["Driving drums, howling wind, rising strings", "Low cello swell, distant rumble", "Heavy impacts, sharp breaths"],
    weather: "heavy",
    speedLines: true,
  },
  bond: {
    kind: "bond",
    role: "A quiet pause reveals what the group is fighting for.",
    title: ["A Memory of {obj}", "What We Fight For", "The Quiet Between", "Beside You", "A Shared Smile"],
    shots: ["medium", "closeup", "detail", "wide"],
    cameras: ["drift", "pushIn", "panRight", "pullOut"],
    hero: ["talk", "walk", "interact", "wave", "idle"],
    others: ["talk", "wave", "interact", "idle", "cheer"],
    transitions: ["cut"],
    sounds: ["A warm piano phrase, soft air", "Soft strings, one bell, gentle rain", "A quiet laugh, warm pad"],
    weather: "light",
  },
  confront: {
    kind: "confront",
    role: "The obstacle shows its full shape and stands in the way.",
    title: ["Face to Face", "The Challenge", "No Way Around", "Stand Your Ground", "The Rival"],
    shots: ["silhouette", "action", "closeup", "medium"],
    cameras: ["panLeft", "tiltUp", "pushIn", "whip"],
    hero: ["point", "walk", "block", "talk", "strike"],
    others: ["block", "point", "talk", "power", "run"],
    transitions: ["cut"],
    sounds: ["Low cello swell, distant rumble", "Tense strings, sharp wind", "A single drum, quiet breath"],
    weather: "main",
  },
  climax: {
    kind: "climax",
    role: "The group turns fear into one clean, decisive act.",
    title: ["Break Through", "The Leap", "Now or Never", "One Last Push", "The Turning Point"],
    shots: ["action", "silhouette", "wide", "closeup"],
    cameras: ["whip", "pushIn", "tiltUp", "panRight"],
    hero: ["strike", "power", "dash", "jump"],
    others: ["power", "cheer", "block", "run", "strike"],
    transitions: ["cut"],
    sounds: ["Sharp whoosh, bright chord, big drum hit", "Rising strings, impact, bright cymbal", "Fast drums, a shout, rushing wind"],
    weather: "heavy",
    speedLines: true,
  },
  dawn: {
    kind: "dawn",
    role: "The way opens and the group walks toward a new dawn.",
    title: ["Into the Light", "After the Storm", "The Sky Opens", "A New Morning", "The Way Forward"],
    shots: ["sky", "wide", "medium", "finale"],
    cameras: ["tiltUp", "pullOut", "drift", "panRight"],
    hero: ["walk", "wave", "cheer", "jump"],
    others: ["wave", "walk", "cheer", "jump", "talk"],
    transitions: ["cut"],
    sounds: ["Warm strings, open choir pad, rising wind", "A bright chord, soft air, distant bells", "Gentle piano, ocean wind"],
    weather: "calm",
  },
  finale: {
    kind: "finale",
    role: "The group stands changed while the world settles into a new calm.",
    title: ["Where We Belong", "Together at the End", "New Dawn", "Home", "The Promise Kept"],
    shots: ["finale", "wide", "sky", "medium"],
    cameras: ["pullOut", "drift", "tiltUp", "panLeft"],
    hero: ["cheer", "wave", "talk", "walk"],
    others: ["cheer", "wave", "jump", "talk", "idle"],
    transitions: ["cut"],
    sounds: ["Main theme resolves, soft air, one final bell", "Warm strings fade, gentle wind", "Soft piano, one last chime"],
    weather: "calm",
  },
};

const BEAT_START: BeatKind[] = ["setup", "discovery"];
const BEAT_MIDDLE: BeatKind[] = ["decision", "journey", "obstacle", "bond", "confront", "climax"];
const BEAT_END: BeatKind[] = ["dawn", "finale"];

function beatSequence(count: number, genre: GenreKey, rng: () => number): BeatKind[] {
  if (count <= 1) return ["finale"];
  if (count === 2) return [pick(rng, BEAT_START), pick(rng, BEAT_END)];
  const start = pick(rng, BEAT_START);
  const end = pick(rng, BEAT_END);
  const middle: BeatKind[] = [];
  // Every middle scene gets a beat kind, never the same kind twice in a row when avoidable.
  const pools: BeatKind[] = genre === "fight"
    ? ["confront", "obstacle", "journey", "climax", "bond", "decision", "obstacle"]
    : genre === "gentle"
      ? ["bond", "decision", "journey", "obstacle", "confront", "bond", "climax"]
      : genre === "comedy"
        ? ["journey", "obstacle", "bond", "decision", "confront", "journey", "climax"]
        : ["decision", "journey", "bond", "obstacle", "confront", "journey", "climax"];
  const bag = shuffle(rng, pools);
  for (let i = 0; i < count - 2; i += 1) {
    let next = bag[i % bag.length];
    if (middle.length > 0 && next === middle[middle.length - 1]) {
      next = bag[(i + 1) % bag.length] === next ? bag[(i + 2) % bag.length] : bag[(i + 1) % bag.length];
    }
    middle.push(next);
  }
  // The scene before the ending should build toward the climax.
  if ((genre === "fight" || genre === "adventure") && middle.length > 0 && count >= 4) {
    middle[middle.length - 1] = "climax";
  }
  return [start, ...middle, end];
}

const SHOT_LABEL: Record<ShotKey, string> = {
  wide: "Wide establishing shot",
  finale: "Wide final shot",
  medium: "Medium portrait",
  closeup: "Close-up portrait",
  detail: "Detail insert",
  action: "Dynamic action shot",
  silhouette: "Low-angle silhouette shot",
  sky: "Wide sky shot",
};

const CAMERA_LABEL: Record<CameraKey, string> = {
  pushIn: "Slow push-in",
  pullOut: "Slow pull-out",
  panLeft: "Lateral pan left",
  panRight: "Lateral pan right",
  tiltUp: "Rising tilt up",
  tiltDown: "Descending tilt down",
  whip: "Whip pan",
  drift: "Slow drifting move",
};

interface LineSeed {
  role: Role | "any";
  text: string;
}

/** Short spoken lines. Placeholders become cast names and prompt details, so each story hears its own words. */
const LINE_TEMPLATES: Record<BeatKind, LineSeed[]> = {
  setup: [
    { role: "hero", text: "So this is {place}." },
    { role: "ally", text: "I have never seen a place like this." },
    { role: "hero", text: "We are finally here, {ally}." },
    { role: "rival", text: "Stay alert. Something feels close." },
    { role: "ally", text: "Look at {obj}. It is real." },
    { role: "hero", text: "Today we start looking for {obj}." },
    { role: "any", text: "Then let us move. We must {goal}." },
    { role: "any", text: "The air feels different here." },
  ],
  discovery: [
    { role: "ally", text: "Wait. Did you see that glow near {obj}?" },
    { role: "hero", text: "That is our sign. We must {goal}." },
    { role: "rival", text: "Move fast. It will not wait for us." },
    { role: "hero", text: "Look there. That is {obj}." },
    { role: "ally", text: "This is what we came to {place} for." },
    { role: "any", text: "We follow it. Quickly!" },
    { role: "hero", text: "So the stories were true." },
    { role: "ally", text: "It is closer than I thought." },
  ],
  decision: [
    { role: "hero", text: "I will {goal}. I have decided." },
    { role: "ally", text: "{hero}, you will not face this alone." },
    { role: "rival", text: "Save the speeches. Make a choice." },
    { role: "hero", text: "If I back down now, I will regret it." },
    { role: "ally", text: "Whatever you choose, we are ready." },
    { role: "rival", text: "Then we move before it is too late." },
    { role: "hero", text: "We came here for {obj}. Let us finish it." },
    { role: "any", text: "Together, or not at all." },
  ],
  journey: [
    { role: "hero", text: "This way. Keep up with me!" },
    { role: "ally", text: "The path to {obj} is right ahead." },
    { role: "rival", text: "Do not slow down now." },
    { role: "hero", text: "Every step brings us closer to {obj}." },
    { role: "ally", text: "Wait for me, {hero}!" },
    { role: "any", text: "We must {goal}. Keep moving!" },
    { role: "hero", text: "Look out. The ground is moving." },
    { role: "ally", text: "I can see the end of {place}." },
  ],
  obstacle: [
    { role: "rival", text: "The way is blocked. Fall back!" },
    { role: "hero", text: "No. We push harder!" },
    { role: "ally", text: "Stay close to me, {hero}!" },
    { role: "hero", text: "We still have to {goal}!" },
    { role: "rival", text: "This is where the path ends." },
    { role: "hero", text: "Then we make our own path." },
    { role: "any", text: "Watch out! On your left!" },
    { role: "ally", text: "We cannot stop here." },
  ],
  bond: [
    { role: "ally", text: "Do you remember why we started?" },
    { role: "hero", text: "For {obj}. For everyone waiting." },
    { role: "rival", text: "I remember too. I have not forgotten." },
    { role: "hero", text: "We can rest when this is over." },
    { role: "ally", text: "You are not alone, {hero}." },
    { role: "any", text: "We will {goal}. I promise." },
    { role: "hero", text: "Look how calm {place} is now." },
    { role: "ally", text: "Stay like this a little longer." },
  ],
  confront: [
    { role: "rival", text: "You will not get past me." },
    { role: "hero", text: "We will see about that." },
    { role: "ally", text: "Careful. This one is strong." },
    { role: "rival", text: "Show me your resolve." },
    { role: "hero", text: "I am here for {obj}. Move." },
    { role: "ally", text: "We stand together, {hero}." },
    { role: "any", text: "We have come too far to stop." },
    { role: "rival", text: "Then prove it." },
  ],
  climax: [
    { role: "hero", text: "Now! Break through!" },
    { role: "ally", text: "I have your back, {hero}!" },
    { role: "rival", text: "Not bad. Not bad at all." },
    { role: "hero", text: "One strike. Everything I have!" },
    { role: "ally", text: "Go! I will cover you!" },
    { role: "any", text: "Push together! Now!" },
    { role: "hero", text: "For {obj}! Let us finish this!" },
    { role: "rival", text: "Impossible!" },
  ],
  dawn: [
    { role: "ally", text: "We did it. The sky is opening." },
    { role: "hero", text: "We made it because of you." },
    { role: "rival", text: "Do not celebrate yet. Walk with me." },
    { role: "hero", text: "Look at that sunrise." },
    { role: "ally", text: "{place} feels different now." },
    { role: "any", text: "We actually managed to {goal}." },
    { role: "any", text: "That was incredible!" },
    { role: "hero", text: "Thank you. All of you." },
  ],
  finale: [
    { role: "hero", text: "Thank you for staying with me." },
    { role: "ally", text: "Where else would I be?" },
    { role: "rival", text: "Same time tomorrow?" },
    { role: "any", text: "Let us go home together." },
    { role: "hero", text: "We did it. {obj} is safe." },
    { role: "ally", text: "What do we do next?" },
    { role: "rival", text: "Somewhere with fewer storms, I hope." },
    { role: "any", text: "Let us go home." },
  ],
};

function resolveText(
  text: string,
  cast: CharacterSpec[],
  facts: Facts,
  sceneIndex: number,
): string {
  const names: Record<string, string> = {};
  for (const c of cast) names[c.role] = c.name;
  const fallback = cast[0]?.name ?? "Lead";
  const ally = cast.find((c) => c.role === "ally")?.name ?? fallback;
  const rival = cast.find((c) => c.role === "rival")?.name ?? fallback;
  const gearOf = (role: CharacterSpec["role"]) => {
    const c = cast.find((x) => x.role === role);
    return c?.weapon && c?.element ? `${c.element} ${c.weapon}` : "weapon";
  };
  const values: Record<string, string> = {
    hero: names.hero ?? fallback,
    ally,
    rival,
    hgear: gearOf("hero"),
    rgear: gearOf("rival"),
    friend: names.friend ?? ally,
    mentor: names.mentor ?? rival,
    obj: facts.objectPhrase,
    place: facts.placePhrase,
    goal: facts.goal,
    subject: facts.subject,
    topic: facts.keywords[(sceneIndex + 2) % Math.max(1, facts.keywords.length)] ?? facts.object,
  };
  return text
    .replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match)
    .replace(/([.!?]\s+)([a-z])/g, (_m, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);
}

/**
 * Picks the action for each cast member. The lead acts from the beat pool; the
 * others get their own actions. Positions rotate between scenes so no two shots
 * look the same.
 */
function composeActors(
  beat: BeatSpec,
  cast: CharacterSpec[],
  genre: GenreKey,
  sceneIndex: number,
  sceneCount: number,
  entrance: boolean,
  previousHeroAction: AnimAction | null,
  rng: () => number,
  style?: AnimStyle,
  idea = "",
): { actors: SceneActor[]; heroAction: AnimAction } {
  const count = cast.length;

  // Fight scenes: hero and rival share the frame, face each other and play the fight clip.
  if (genre === "fight" || style === "fight") {
    const fightSlots: ActorSlot[] =
      count <= 2
        ? ["left", "right"]
        : count === 3
          ? ["left", "right", "farLeft"]
          : count === 4
            ? ["left", "right", "farLeft", "farRight"]
            : ["left", "right", "farLeft", "farRight", "center"];
    // Fight scenes put exactly the two fighters in frame, facing each other.
    const heroIdx = cast.findIndex((c) => c.role === "hero");
    const rivalIdx = cast.findIndex((c) => c.role === "rival");
    const hIdx = heroIdx >= 0 ? heroIdx : 0;
    const rIdx = rivalIdx >= 0 ? rivalIdx : cast.findIndex((_, i) => i !== hIdx);
    const actors: SceneActor[] = [{ char: hIdx, action: "fight", slot: fightSlots[0], facing: "right" }];
    if (rIdx >= 0) actors.push({ char: rIdx, action: "fight", slot: fightSlots[1], facing: "left" });
    return { actors, heroAction: "fight" };
  }

  const slots = shuffle(rng, slotList(count));
  const centerSlot = (count - 1) / 2;

  let heroChoices = beat.hero;
  if (genre === "comedy") {
    heroChoices = beat.kind === "climax" || beat.kind === "obstacle"
      ? ["jump", "dash", "fall", "power", "cheer"]
      : beat.kind === "journey"
        ? ["run", "jump", "dash", "walk"]
        : beat.hero;
  } else if (genre === "gentle") {
    heroChoices = beat.kind === "obstacle" || beat.kind === "climax"
      ? ["run", "power", "block", "cheer"]
      : beat.kind === "journey"
        ? ["walk", "run", "interact"]
        : beat.hero;
  }
  // Actions named plainly in the prompt (pick up, throw, sit) take the lead role in the shot.
  const asked: AnimAction[] = [];
  if (/\b(pick(s|ed|ing)?\s+up|pickup|lift(s|ing)?|grab(s|bing)?|bend(s|ing)?\s+down)\b/i.test(idea)) asked.push("pickup");
  if (/\b(throw(s|ing)?|threw|toss(es|ing)?|hurl(s|ing)?|launch(es|ing)?)\b/i.test(idea)) asked.push("throw");
  if (/\b(sit(s|ting)?(\s+down)?|seated|rest(s|ing)?\s+on\s+the\s+ground)\b/i.test(idea)) asked.push("sit");
  const filteredHero = heroChoices.filter((a) => a !== previousHeroAction);
  let heroAction = pick(rng, filteredHero.length > 0 ? filteredHero : heroChoices);
  if (asked.length > 0 && rng() < 0.75) heroAction = pick(rng, asked);

  const actors: SceneActor[] = cast.map((c, i) => {
    const slot = slots[i] ?? "center";
    const rel = SLOT_X[slot] - 0.5;
    const facing: "left" | "right" = rel < 0 ? "right" : rel > 0 ? "left" : sceneIndex % 2 === 0 ? "right" : "left";
    let action: AnimAction;
    if (c.role === "hero") {
      action = heroAction;
    } else {
      const otherPool = beat.others.filter((a) => a !== heroAction);
      const roleBias: AnimAction[] =
        c.role === "rival" && (beat.kind === "confront" || beat.kind === "obstacle")
          ? ["block", "strike", "power", "run"]
          : c.role === "ally" && beat.kind === "journey"
            ? ["run", "dash", "walk", "jump"]
            : [];
      const pool = roleBias.length > 0 ? [...roleBias, ...otherPool] : otherPool.length > 0 ? otherPool : beat.others;
      action = pick(rng, pool);
    }
    return { char: i, action, slot, facing };
  });

  // Every scene has at least one moving character, never a still group.
  if (actors.every((a) => a === undefined || a.action === "idle" || a.action === "talk")) {
    const hero = actors.find((a) => cast[a.char]?.role === "hero") ?? actors[0];
    if (hero) hero.action = sceneIndex % 2 === 0 ? "walk" : "point";
  }

  // The cast walks in and out of the frame, so nobody pops in or out. In a place with a
  // house, school or dojo front the lead walks to the door and goes in, then comes back out.
  const isFirst = sceneIndex === 0;
  const isLast = sceneIndex === sceneCount - 1;
  for (const actor of actors) {
    const leftSide = (SLOT_X[actor.slot] ?? 0.5) <= 0.5;
    const edge: EntranceKey = leftSide ? "left" : "right";
    const isLead = cast[actor.char]?.role === "hero";
    if (isFirst && isLast) {
      actor.enter = edge;
      if (entrance && isLead) {
        actor.leave = "door";
        actor.action = "door";
      } else {
        actor.leave = edge;
      }
    } else if (isFirst) {
      actor.enter = edge;
    } else if (isLast) {
      if (entrance && isLead) {
        actor.leave = "door";
        actor.action = "door";
      } else {
        actor.leave = edge;
      }
    } else if (entrance && isLead) {
      // Odd shots: the lead reaches the door and goes inside. Even shots: the lead comes back out.
      if (sceneIndex % 2 === 1) {
        actor.leave = "door";
        actor.action = "door";
      } else {
        actor.enter = "door";
      }
    } else if (sceneIndex % 2 === 1) {
      actor.leave = edge;
    } else {
      actor.enter = edge;
    }
  }
  return { actors, heroAction };
}

function buildLines(
  beat: BeatSpec,
  cast: CharacterSpec[],
  actors: SceneActor[],
  facts: Facts,
  duration: SceneDuration,
  sceneIndex: number,
  usedLines: Set<string>,
  rng: () => number,
  fight = false,
  fightLong = false,
): DialogueLine[] {
  const inShot = actors.map((a) => a.char);
  const usedSpeakers: number[] = [];
  const lines: DialogueLine[] = [];
  if (fight) {
    // Fight scenes get short cartoon duel lines: one for the hero and one for the rival.
    const heroIdx = cast.findIndex((c) => c.role === "hero");
    const rivalIdx = cast.findIndex((c) => c.role === "rival");
    const hIdx = heroIdx >= 0 ? heroIdx : inShot[0] ?? 0;
    const rIdx = rivalIdx >= 0 ? rivalIdx : inShot.find((c) => c !== hIdx) ?? hIdx;
    // Fight shots get a short duel line from each fighter; long fight films keep two lines per shot.
    const count = fightLong ? 2 : duration >= 8 ? 3 : 2;
    const speakers = count === 2 ? [hIdx, rIdx] : [sceneIndex % 2 === 0 ? hIdx : rIdx];
    const slot = (duration - 0.9) / count;
    for (let i = 0; i < count; i += 1) {
      const speaker = speakers[i] ?? hIdx;
      const bank = speaker === hIdx ? FIGHT_HERO_LINES : FIGHT_RIVAL_LINES;
      let chosenText: string | null = null;
      for (const seed of shuffle(rng, bank)) {
        const text = resolveText(seed, cast, facts, sceneIndex + i).slice(0, 120);
        const key = text.toLowerCase();
        if (usedLines.has(key)) continue;
        chosenText = text;
        usedLines.add(key);
        break;
      }
      if (!chosenText) continue;
      const words = chosenText.split(/\s+/).filter(Boolean).length;
      const start = Number((0.55 + i * slot).toFixed(2));
      const windowEnd = Math.min(duration - 0.35, 0.55 + i * slot + slot * 0.9);
      const speech = Math.min(windowEnd - start, 0.38 + words * 0.33);
      lines.push({
        char: speaker,
        text: chosenText,
        start,
        end: Number((start + Math.max(0.55, speech)).toFixed(2)),
      });
    }
    return lines;
  }
  const bank = LINE_TEMPLATES[beat.kind] ?? LINE_TEMPLATES.setup;
  const count = duration >= 12 ? 5 : duration >= 8 ? 4 : 2;
  const slot = (duration - 0.9) / count;
  const candidates = shuffle(rng, bank);

  for (let i = 0; i < count; i += 1) {
    let chosen: { speaker: number; text: string } | null = null;
    for (let attempt = 0; attempt < candidates.length && !chosen; attempt += 1) {
      const seed = candidates[(i + attempt) % candidates.length];
      const text = resolveText(seed.text, cast, facts, sceneIndex + i).slice(0, 120);
      const key = text.toLowerCase();
      if (usedLines.has(key)) continue;
      let speaker = seed.role === "any" ? -1 : roleIndex(cast, seed.role);
      if (speaker < 0 || !inShot.includes(speaker)) {
        const speakerChoices = inShot.filter((c) => c !== usedSpeakers[usedSpeakers.length - 1]);
        speaker = speakerChoices.length > 0
          ? speakerChoices[(i + sceneIndex + attempt) % speakerChoices.length]
          : inShot[0] ?? 0;
      }
      if (speaker === usedSpeakers[usedSpeakers.length - 1] && inShot.length > 1) {
        const alt = inShot.find((c) => c !== speaker && !usedSpeakers.includes(c)) ?? inShot.find((c) => c !== speaker);
        if (alt !== undefined) speaker = alt;
      }
      chosen = { speaker, text };
      usedLines.add(key);
    }
    if (!chosen) continue;
    usedSpeakers.push(chosen.speaker);
    const words = chosen.text.split(/\s+/).filter(Boolean).length;
    const start = Number((0.55 + i * slot).toFixed(2));
    const windowEnd = Math.min(duration - 0.35, 0.55 + i * slot + slot * 0.9);
    const speech = Math.min(windowEnd - start, 0.38 + words * 0.33);
    lines.push({
      char: chosen.speaker,
      text: chosen.text,
      start,
      end: Number((start + Math.max(0.55, speech)).toFixed(2)),
    });
  }
  return lines;
}

function fillTitle(template: string, facts: Facts, cast: CharacterSpec[]): string {
  const names: Record<string, string> = {};
  for (const c of cast) names[c.role] = c.name;
  return template
    .replace(/\{obj\}/g, titleCase(facts.object))
    .replace(/\{place\}/g, ENV_TITLE[facts.env])
    .replace(/\{goal\}/g, cap(facts.goal))
    .replace(/\{hero\}/g, names.hero ?? "Hero")
    .slice(0, 70);
}

function buildPlan(idea: string, durations: SceneDuration[], variation: number, styleOverride: AnimStyle | null = null): FilmPlan {
  // A fresh seed per plan request means a new prompt (or a Regenerate press) never reuses the last story.
  const nonce = `${Date.now()}|${Math.random()}|${variation}`;
  const seedText = `${idea}|${durations.join(",")}|${nonce}`;
  const baseHash = hashString(seedText);
  const rng = makeRng(baseHash);

  const style = styleOverride ?? pickStyle(idea);
  const genre = pickGenre(idea);
  const bright = isBrightStyle(style);
  const fightPlan = style === "fight";
  const rawEnvRank = rankEnvironments(idea, rng);
  // Bright cartoon looks: the place named in the prompt comes first, then sunny simple places.
  const BRIGHT_ENVS: EnvironmentKey[] = [
    "sunnyPark",
    "meadowHill",
    "sakuraSchool",
    "bambooGrove",
    "trainingDojo",
    "bridge",
    "forest",
    "skyHarbor",
    "desertRuins",
    "snowVillage",
    "neonStreet",
  ];
  // Element words in a fight prompt ("fire sword") describe weapons, not the place or the weather.
  const placeIdea = idea.replace(
    /\b(fire|fires|flame|flames|flaming|burning|ember|embers|blaze|inferno|lava|magma|ice|icy|frost|frozen|freeze|freezing|snow|snowy|cold|glacier|blizzard|crystal|lightning|thunder|storm|storms|electric|electricity|volt|shock|zap|wind|windy|gale|breeze|tornado|cyclone|tempest|earth|rock|rocks|stone|stones|quake|boulder|mud)\b/gi,
    " ",
  );
  const promptEnvs = bright
    ? scorePatterns<EnvironmentKey>(placeIdea, ENV_CUES)
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((s) => s.key)
    : [];
  const envRank = bright
    ? [
        ...promptEnvs,
        ...BRIGHT_ENVS.filter((e) => !promptEnvs.includes(e)),
        ...rawEnvRank.filter((e) => !promptEnvs.includes(e) && !BRIGHT_ENVS.includes(e)),
      ]
    : rawEnvRank;
  const facts = analyzePrompt(idea, rng, envRank);
  const explicitNames = extractNames(idea);
  let primaryPalette = pickPalette(idea, facts.env, rng);
  // Bright cartoon looks follow the prompt mood: sunny day by default, warm dusk or a moonlit night when asked.
  if (bright) {
    primaryPalette = /\b(sunset|sunrise|dawn|dusk|golden|gold|evening)\b/i.test(placeIdea)
      ? "goldDawn"
      : /\b(night|midnight|moon|moonlit|starry)\b/i.test(placeIdea)
        ? "moonBlue"
        : "skyAzure";
  }
  let weatherKey = pickWeather(idea, facts.env);
  if (bright) {
    weatherKey = /\b(rain|rainy|stormy|monsoon)\b/i.test(placeIdea)
      ? "rain"
      : /\b(snow|winter|blizzard|snowfall)\b/i.test(placeIdea)
        ? "snow"
        : facts.env === "sakuraSchool" || /\b(sakura|blossom|petals?|spring)\b/i.test(idea)
          ? "petals"
          : "clear";
  }

  const snippet = shortIdea(idea, 12);
  const totalSeconds = durations.reduce((sum, d) => sum + d, 0);
  const cast = buildCast(idea, facts, style, totalSeconds, genre, rng, explicitNames);
  const beats = beatSequence(durations.length, genre, rng);
  // Fight plans use fight beats in every shot: the first shot always opens with the clash.
  const fightBeatBag = fightPlan ? shuffle(rng, FIGHT_BEATS.slice(1, -1)) : [];
  const fightBeatAt = (index: number): { title: string; role: string; sound: string } | null => {
    if (!fightPlan) return null;
    if (index === 0) return FIGHT_BEATS[0];
    if (index === durations.length - 1) return FIGHT_BEATS[FIGHT_BEATS.length - 1];
    return fightBeatBag[(index - 1) % fightBeatBag.length] ?? FIGHT_BEATS[1];
  };

  // One place for the whole film: every shot uses the same environment, palette and weather,
  // and only the camera angle and the spot inside that place change.
  // Fight films always take place in a proper battle arena. The arena style follows the prompt:
  // an ice, fire, storm, sky or jungle arena when those words are there, else a random one of the six.
  const ARENA_ALL: EnvironmentKey[] = ARENA_PLACES;
  const arenaChoices: EnvironmentKey[] = [];
  if (/\b(ice|icy|frost|frozen|freeze|freezing|snow|snowy|cold|glacier|blizzard)\b/i.test(idea)) arenaChoices.push("arenaIce");
  if (/\b(fire|flame|flames|flaming|burning|ember|embers|blaze|inferno|lava|magma|volcano|volcanic|dragon)\b/i.test(idea)) arenaChoices.push("arenaFire");
  if (/\b(lightning|thunder|storm|storms|electric|electricity|volt|shock|zap)\b/i.test(idea)) arenaChoices.push("arenaStorm");
  if (/\b(wind|windy|gale|breeze|tornado|cyclone|tempest|sky|cloud|clouds|heaven)\b/i.test(idea)) arenaChoices.push("arenaSky");
  if (/\b(earth|rock|rocks|stone|stones|quake|jungle|forest|woods|tree|trees|moss|ruins|temple|bamboo|grove)\b/i.test(idea)) arenaChoices.push("arenaJungle");
  if (/\b(crystal|crystals|gem|gems|diamond)\b/i.test(idea)) arenaChoices.push("arenaCrystal");
  if (/\b(moon|moonlit|night|midnight|stars|starry)\b/i.test(idea)) arenaChoices.push("arenaMoon");
  if (/\b(desert|sand|sandstorm|dune|dunes|pyramid|obelisk)\b/i.test(idea)) arenaChoices.push("arenaDesert");
  const fightArena: EnvironmentKey =
    arenaChoices.length > 0 ? arenaChoices[Math.floor(rng() * arenaChoices.length)] : ARENA_ALL[Math.floor(rng() * ARENA_ALL.length)];
  const environment: EnvironmentKey = fightPlan ? fightArena : envRank[0] ?? "meadowHill";
  if (fightPlan) primaryPalette = ENV_PALETTE[environment];
  // Each arena style brings its own weather (snow in the ice arena, embers in the fire arena).
  if (fightPlan) weatherKey = ENV_WEATHER[environment];
  const paletteKey: PaletteKey = primaryPalette;
  const palette = PALETTES[paletteKey];
  // Places with a house, school or dojo front get a simple cartoon house with a door the cast can use.
  const HOUSE_ENVS: EnvironmentKey[] = ["meadowHill", "sakuraSchool", "trainingDojo", "snowVillage", "neonStreet"];
  const entrance =
    !fightPlan &&
    (HOUSE_ENVS.includes(environment) ||
      /\b(house|home|cottage|cabin|school|dojo|classroom|building|room|inside|indoors|door|doorway|village|town|neighborhood)\b/i.test(placeIdea));

  const usedTitles = new Set<string>();
  const usedLines = new Set<string>();
  const sceneSeeds = new Set<number>();
  let previousHeroAction: AnimAction | null = null;

  const scenes: FilmScene[] = durations.map((duration, index) => {
    const beatKind = beats[index] ?? (index === durations.length - 1 ? "finale" : "journey");
    const beat = BEATS[beatKind];
    const fightBeat = fightBeatAt(index);
    const sceneRole = fightBeat?.role ?? beat.role;

    let weather: WeatherKey = beat.weather === "calm" ? (weatherKey === "rain" || weatherKey === "snow" ? weatherKey : "clear") : weatherKey;
    let weatherAmount: number;
    const baseAmount = weather === "clear" ? 0 : weatherKey === "rain" ? 1.0 : weatherKey === "snow" ? 1.05 : 0.85;
    weatherAmount = beat.weather === "calm" ? (weatherKey === "clear" ? 0 : 0.35) : beat.weather === "light" ? baseAmount * 0.55 : beat.weather === "heavy" ? Math.min(1.35, baseAmount * 1.15) : baseAmount * 0.85;
    if (bright) {
      weather = weatherKey;
      weatherAmount = weather === "clear" ? 0 : 0.45;
    }

    // Bright fight/cartoon scenes cut between wide, medium and close views in the renderer; keep the base shot wide.
    const shotKey: ShotKey = bright && (beat.kind === "climax" || beat.kind === "confront") ? "action" : pick(rng, beat.shots);
    const cameraKey = pick(rng, beat.cameras);
    // Shots are joined with a plain cut. A short fade is kept only if the time of day (palette) changes.
    const transition: TransitionKey = index === 0 || paletteKey === primaryPalette ? "cut" : "fade";
    const { actors, heroAction } = composeActors(beat, cast, genre, index, durations.length, entrance, previousHeroAction, rng, style, idea);
    previousHeroAction = heroAction;
    const lines = buildLines(beat, cast, actors, facts, duration, index, usedLines, rng, fightPlan, fightPlan && totalSeconds >= 40);
    const dialogue = lines.map((line) => `${cast[line.char]?.name ?? "Lead"}: ${line.text}`).join(" ");

    let title = fillTitle(pick(rng, fightBeat ? [fightBeat.title] : beat.title), facts, cast);
    if (usedTitles.has(title.toLowerCase())) title = `${title} ${index + 1}`;
    usedTitles.add(title.toLowerCase());

    const castNames = actors
      .map((a) => {
        const spec = cast[a.char];
        const gear = spec ? gearLabel(spec) : "";
        return `${spec?.name ?? "Lead"} (${spec?.role ?? "cast"}, ${a.action}${gear ? `, ${gear}` : ""})`;
      })
      .join(", ");
    const soundDesign = fightBeat?.sound ?? pick(rng, beat.sounds);
    const shotType = SHOT_LABEL[shotKey];
    const cameraMove = CAMERA_LABEL[cameraKey];

    const keyframePrompt = `2D ${STYLE_LABEL[style].toLowerCase()} animation keyframe, ${shotType.toLowerCase()}${index % 2 === 1 ? ", mirrored camera angle" : ""}. ${sceneRole} Painted background: ${ENV_LABEL[environment]}, ${palette.description}${entrance ? ", with a simple cartoon house and front door on the left" : ""}. Weather: ${weatherText(weather, weatherAmount)}. Characters: ${castNames}. Script: ${dialogue}`.slice(0, 390);
    const motionPrompt = `${cameraMove} across the painted ${ENV_LABEL[environment]} while ${castNames || "the cast"} animates, speaks and reacts as ${weatherText(weather, weatherAmount)} moves through the scene. Hold the emotion of "${title}". Story: "${snippet}".`.slice(0, 390);

    let seed = (baseHash + index * 131 + beatKind.length * 977 + environment.length * 43 + Math.floor(rng() * 900000)) % 1000000;
    while (sceneSeeds.has(seed)) seed = (seed + 7919) % 1000000;
    sceneSeeds.add(seed);

    return {
      id: index + 1,
      duration,
      title,
      storyBeat: `${sceneRole} In your story: ${snippet}.`.slice(0, 390),
      shotType,
      cameraMove,
      keyframePrompt,
      motionPrompt,
      dialogue,
      lines,
      environment,
      entrance,
      soundDesign,
      shotKey,
      cameraKey,
      palette: paletteKey,
      weather,
      weatherAmount: Number(weatherAmount.toFixed(2)),
      speedLines: Boolean(beat.speedLines),
      // In a place with a house front the camera angle changes without flipping the house side.
      mirror: index % 2 === 1 && !entrance,
      actors,
      transition,
      seed,
      finale: fightPlan ? index === durations.length - 1 : false,
    };
  });

  const castLine = cast
    .map((c) => {
      const gear = gearLabel(c);
      const look = [c.armor ? armorLabel(c) : "", c.shield ? `${c.shield} shield` : "", c.ability ? `move ${c.ability}` : ""].filter(Boolean).join(", ");
      return c.role === "hero"
        ? `${c.name} (lead, colors and face locked from the reference image, ${c.hairStyle} hair${look ? `, ${look}` : ""}, ${c.accessory === "none" ? "no prop" : c.accessory}${gear ? `, wields ${withArticle(gear)}` : ""}, voice ${c.voice.variant})`
        : `${c.name} (${c.role}, ${c.personality} ${c.hairStyle} hair${look ? `, ${look}` : ""}, ${c.accessory === "none" ? "no prop" : c.accessory}${gear ? `, wields ${withArticle(gear)}` : ""}, voice ${c.voice.variant})`;
    })
    .join("; ");

  const mainPalette = PALETTES[primaryPalette];
  const lookLine =
    style === "fight"
      ? "Stick-fighter fight scene: exactly two bold ink-outlined stick fighters, big and centred, feet on the ground and faces to camera, with bright flat kid-cartoon backgrounds and thick outlines. Slow wind-ups and fast snapping weapon swings, punches, kicks, blocks, dodges, knockdowns and get-ups, with glowing elemental weapon trails, hit sparks of each fighter's element, speed lines, screen shake and quick flashes. Cartoon action only: no blood, no gore, no dead bodies, safe for kids. The camera cuts between wide, medium and close views inside each shot."
      : style === "kids"
        ? "Bright flat kids-cartoon look: light blue skies, green grass, simple houses and props, thick clean outlines and big clear characters with simple readable faces. The camera cuts between wide, medium and close views inside each shot."
        : `${STYLE_LABEL[style]} look with clean outlines, cel shading and painted light.`;
  const fightTitle = !fightPlan
    ? facts.title
    : cast[0]?.element && cast[0]?.weapon && cast[1]?.element && cast[1]?.weapon
      ? `${cap(cast[0].element)} ${cap(cast[0].weapon)} vs ${cap(cast[1].element)} ${cap(cast[1].weapon)}`
      : `${cast[0]?.name ?? "Hero"} vs ${cast[1]?.name ?? "Rival"}`;
  return {
    title: fightTitle,
    logline: idea.length > 300 ? `${idea.slice(0, 297)}…` : idea,
    styleBible: `${lookLine} ${mainPalette.description}. The whole film stays in one place, ${ENV_TITLE[environment]}: every shot paints the same world in the same light, and only the camera angle and the spot inside it change, joined with plain cuts. Characters walk in and out of the frame${entrance ? ", and use the front door of the house" : ""}. The local 2D rig animates the cast frame by frame on top with timed dialogue, voices and sound effects. Story focus: ${facts.goal}.`,
    characterSheet: `Cast locked (${cast.length} characters): ${castLine}. Colors, hair, outfit, voice and build stay identical in every shot.`,
    mood: primaryPalette,
    style,
    genre: GENRE_LABEL[genre],
    cast,
    scenes,
  };
}

/**
 * Local director brain. Reads the story idea, then writes a new title, cast,
 * scene sequence, environments, camera moves, actions, dialogue and
 * transitions for this request. No external model is called.
 */
export async function createFilmPlan(input: {
  prompt: string;
  duration: number;
  variation?: number;
  /** Explicit style choice from the picker: "fight" or "kids". Empty means auto. */
  style?: string;
}): Promise<PlanResponse> {
  const durations = sceneDurations(input.duration);
  const idea = input.prompt.replace(/\s+/g, " ").trim();
  const variation = typeof input.variation === "number" && Number.isFinite(input.variation) ? Math.floor(input.variation) : 0;
  const styleInputs: AnimStyle[] = ["fight", "kids", "anime", "cartoon", "chibi", "stick", "blocky"];
  const styleOverride =
    typeof input.style === "string" && (styleInputs as string[]).includes(input.style)
      ? (input.style as AnimStyle)
      : null;
  return {
    plan: buildPlan(idea, durations, variation, styleOverride),
    source: "local",
    totalSeconds: input.duration,
  };
}

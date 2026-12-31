import { sceneDurations } from "./schedule";
import { PALETTES } from "./style";
import type {
  Accessory,
  ActorSlot,
  AnimAction,
  AnimStyle,
  CameraKey,
  CharacterSpec,
  CharacterVoice,
  DialogueLine,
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
} from "./types";

interface Theme {
  key: string;
  title: string;
  palette: PaletteKey;
  weather: WeatherKey;
  heavyAmount: number;
  lightAmount: number;
  calmWeather: WeatherKey;
  calmAmount: number;
  heroName: string;
  allyName: string;
  rivalName: string;
  hairStyle: HairStyle;
  accessory: Accessory;
  heroHair: string;
  heroTop: string;
  heroBottom: string;
  pattern: RegExp;
  envs: EnvironmentKey[];
}

const THEMES: Theme[] = [
  {
    key: "storm",
    title: "Storm Heart",
    palette: "stormViolet",
    weather: "rain",
    heavyAmount: 1.1,
    lightAmount: 0.55,
    calmWeather: "clear",
    calmAmount: 0,
    heroName: "Kaito",
    allyName: "Mio",
    rivalName: "Raiden",
    hairStyle: "spiky",
    accessory: "headband",
    heroHair: "#e8e4ff",
    heroTop: "#3b2f8f",
    heroBottom: "#14122b",
    pattern: /\b(storm|thunder|thunderstorm|lightning|tempest|hurricane|typhoon)\b/i,
    envs: ["stormCity", "bridge", "moonRooftop", "bridge", "stormCity", "moonRooftop", "stormCity", "bridge", "moonRooftop", "meadowHill"],
  },
  {
    key: "mecha",
    title: "Last Flight",
    palette: "skyAzure",
    weather: "wind",
    heavyAmount: 0.9,
    lightAmount: 0.5,
    calmWeather: "wind",
    calmAmount: 0.5,
    heroName: "Aya",
    allyName: "Unit 7",
    rivalName: "Vex",
    hairStyle: "ponytail",
    accessory: "scarf",
    heroHair: "#b4653a",
    heroTop: "#e9eef7",
    heroBottom: "#35405c",
    pattern: /\b(mecha|pilot|starfighter|spaceship|airplane|glider|flight|flying|wings|robot)\b/i,
    envs: ["skyHarbor", "spaceStation", "bridge", "skyHarbor", "spaceStation", "moonRooftop", "spaceStation", "skyHarbor", "skyHarbor", "meadowHill"],
  },
  {
    key: "snow",
    title: "Silent Snow",
    palette: "frost",
    weather: "snow",
    heavyAmount: 1.1,
    lightAmount: 0.55,
    calmWeather: "snow",
    calmAmount: 0.5,
    heroName: "Yuki",
    allyName: "Tomo",
    rivalName: "Frost",
    hairStyle: "bob",
    accessory: "scarf",
    heroHair: "#d9e6f5",
    heroTop: "#4a6a8f",
    heroBottom: "#1c2a3d",
    pattern: /\b(snow|snowy|winter|ice|icy|frozen|frost|blizzard|glacier)\b/i,
    envs: ["snowVillage", "forest", "snowVillage", "moonRooftop", "snowVillage", "forest", "trainingDojo", "snowVillage", "snowVillage", "meadowHill"],
  },
  {
    key: "fire",
    title: "Ember Blade",
    palette: "ember",
    weather: "embers",
    heavyAmount: 1.15,
    lightAmount: 0.55,
    calmWeather: "embers",
    calmAmount: 0.4,
    heroName: "Ren",
    allyName: "Kohaku",
    rivalName: "Kuro",
    hairStyle: "spiky",
    accessory: "sword",
    heroHair: "#2a1a22",
    heroTop: "#b83b2a",
    heroBottom: "#1d1418",
    pattern: /\b(fire|flame|flames|ember|embers|dragon|battle|war|blade|sword|fight|volcano|inferno|burning|samurai|ninja|duel|boxing|kung)\b/i,
    envs: ["fireValley", "trainingDojo", "fireValley", "bridge", "fireValley", "forest", "trainingDojo", "fireValley", "bridge", "meadowHill"],
  },
  {
    key: "sakura",
    title: "Paper Petals",
    palette: "sakura",
    weather: "petals",
    heavyAmount: 1.15,
    lightAmount: 0.55,
    calmWeather: "petals",
    calmAmount: 0.55,
    heroName: "Hana",
    allyName: "Sora",
    rivalName: "Rei",
    hairStyle: "long",
    accessory: "scarf",
    heroHair: "#3a2b4a",
    heroTop: "#f2e6f0",
    heroBottom: "#7a4a7d",
    pattern: /\b(sakura|blossom|blossoms|petal|petals|spring|love|letter|goodbye|farewell|gentle|memory|memories|school|classroom)\b/i,
    envs: ["sakuraSchool", "meadowHill", "sakuraSchool", "forest", "sakuraSchool", "moonRooftop", "bridge", "sakuraSchool", "moonRooftop", "meadowHill"],
  },
  {
    key: "rain",
    title: "Neon Rain",
    palette: "rainTeal",
    weather: "rain",
    heavyAmount: 0.95,
    lightAmount: 0.45,
    calmWeather: "clear",
    calmAmount: 0,
    heroName: "Rei",
    allyName: "Pixel",
    rivalName: "Shade",
    hairStyle: "bob",
    accessory: "headband",
    heroHair: "#2fc9c4",
    heroTop: "#1f3f5c",
    heroBottom: "#101a2b",
    pattern: /\b(rain|rainy|rain-soaked|neon|cyber|cyberpunk|street|streetlights|detective|android|delivery|hacker|alley|subway)\b/i,
    envs: ["neonStreet", "moonRooftop", "neonStreet", "bridge", "neonStreet", "spaceStation", "bridge", "neonStreet", "neonStreet", "meadowHill"],
  },
  {
    key: "moon",
    title: "Moonlit Rooftop",
    palette: "moonBlue",
    weather: "wind",
    heavyAmount: 0.95,
    lightAmount: 0.45,
    calmWeather: "wind",
    calmAmount: 0.4,
    heroName: "Sora",
    allyName: "Momo",
    rivalName: "Kage",
    hairStyle: "long",
    accessory: "scarf",
    heroHair: "#2b2440",
    heroTop: "#3b5bd9",
    heroBottom: "#1c2140",
    pattern: /\b(moon|moonlit|moonlight|night|midnight|rooftop|star|stars|starry|dream|dreamer|shadow|shadows|skyline|city|lights|twilight)\b/i,
    envs: ["moonRooftop", "neonStreet", "moonRooftop", "bridge", "moonRooftop", "forest", "moonRooftop", "moonRooftop", "bridge", "meadowHill"],
  },
];

interface ArcSpec {
  title: string;
  role: string;
  shotType: string;
  cameraMove: string;
  shotKey: ShotKey;
  cameraKey: CameraKey;
  weatherLevel: "calm" | "light" | "main" | "heavy";
  speedLines?: boolean;
  mirror?: boolean;
  finalPalette?: boolean;
  soundDesign: string;
  transition: TransitionKey;
  hero: AnimAction;
  ally?: AnimAction;
  rival?: AnimAction;
  friend?: AnimAction;
  mentor?: AnimAction;
}

const ARC: ArcSpec[] = [
  {
    title: "The Still Before",
    role: "A lively opening shows the lead and the people around them inside their world.",
    shotType: "Wide establishing shot",
    cameraMove: "Slow push-in",
    shotKey: "wide",
    cameraKey: "pushIn",
    weatherLevel: "main",
    soundDesign: "Air, distant ambience, one soft piano note",
    transition: "fade",
    hero: "wave",
    ally: "idle",
    rival: "idle",
    friend: "talk",
    mentor: "idle",
  },
  {
    title: "A Sign of Change",
    role: "A small detail hints that the world is about to shift, and the group notices it together.",
    shotType: "Detail insert",
    cameraMove: "Lateral pan",
    shotKey: "detail",
    cameraKey: "panRight",
    weatherLevel: "light",
    mirror: true,
    soundDesign: "A single chime, a quiet pulse",
    transition: "wipe",
    hero: "walk",
    ally: "point",
    rival: "walk",
    friend: "talk",
    mentor: "idle",
  },
  {
    title: "The Weight of It",
    role: "A close conversation shows the decision forming behind the lead's eyes.",
    shotType: "Close-up conversation",
    cameraMove: "Slow push-in",
    shotKey: "closeup",
    cameraKey: "pushIn",
    weatherLevel: "light",
    soundDesign: "Muted ambience, heartbeat under the music",
    transition: "fade",
    hero: "talk",
    ally: "talk",
    rival: "idle",
    friend: "idle",
    mentor: "point",
  },
  {
    title: "The Leap",
    role: "The group commits and moves into the unknown together.",
    shotType: "Dynamic action shot",
    cameraMove: "Low tilt up",
    shotKey: "action",
    cameraKey: "tiltUp",
    weatherLevel: "main",
    speedLines: true,
    soundDesign: "Footsteps, fabric snap, wind rush, drum hit",
    transition: "slide",
    hero: "jump",
    ally: "run",
    rival: "block",
    friend: "dash",
    mentor: "wave",
  },
  {
    title: "Through the Storm",
    role: "The world pushes back as the group fights forward.",
    shotType: "Wide action shot",
    cameraMove: "Whip pan",
    shotKey: "action",
    cameraKey: "whip",
    weatherLevel: "heavy",
    speedLines: true,
    soundDesign: "Driving drums, howling wind, rising strings",
    transition: "zoom",
    hero: "dash",
    ally: "run",
    rival: "run",
    friend: "dash",
    mentor: "block",
  },
  {
    title: "A Memory in the Glass",
    role: "A quiet pause reveals what the group is fighting for.",
    shotType: "Medium portrait",
    cameraMove: "Slow drift",
    shotKey: "medium",
    cameraKey: "drift",
    weatherLevel: "light",
    mirror: true,
    soundDesign: "A warm piano phrase, soft air",
    transition: "fade",
    hero: "walk",
    ally: "talk",
    rival: "idle",
    friend: "wave",
    mentor: "point",
  },
  {
    title: "The Shadow Between",
    role: "The obstacle shows its full shape and blocks the path.",
    shotType: "Low-angle confrontation",
    cameraMove: "Slow lateral pan",
    shotKey: "silhouette",
    cameraKey: "panLeft",
    weatherLevel: "main",
    soundDesign: "Low cello swell, distant rumble",
    transition: "circle",
    hero: "walk",
    ally: "walk",
    rival: "power",
    friend: "block",
    mentor: "point",
  },
  {
    title: "Break Through",
    role: "The group turns fear into one clean, decisive act.",
    shotType: "Impact action shot",
    cameraMove: "Fast push-in",
    shotKey: "action",
    cameraKey: "pushIn",
    weatherLevel: "heavy",
    speedLines: true,
    mirror: true,
    soundDesign: "Sharp whoosh, bright chord, big drum hit",
    transition: "wipe",
    hero: "strike",
    ally: "power",
    rival: "block",
    friend: "cheer",
    mentor: "block",
  },
  {
    title: "Into the Light",
    role: "The way opens and the group walks toward a new dawn.",
    shotType: "Wide sky shot",
    cameraMove: "Rising crane move",
    shotKey: "sky",
    cameraKey: "tiltUp",
    weatherLevel: "calm",
    finalPalette: true,
    soundDesign: "Warm strings, open choir pad, rising wind",
    transition: "fade",
    hero: "walk",
    ally: "wave",
    rival: "walk",
    friend: "jump",
    mentor: "idle",
  },
  {
    title: "After the Light",
    role: "The group stands changed while the world settles into a new calm.",
    shotType: "Wide final shot",
    cameraMove: "Slow pull-out",
    shotKey: "finale",
    cameraKey: "pullOut",
    weatherLevel: "calm",
    finalPalette: true,
    soundDesign: "Main theme resolves, soft air, one final bell",
    transition: "fade",
    hero: "cheer",
    ally: "cheer",
    rival: "wave",
    friend: "jump",
    mentor: "wave",
  },
];

const ARC_PICKS: Record<number, number[]> = {
  1: [0],
  2: [0, 9],
  3: [0, 4, 9],
  4: [0, 3, 7, 9],
  5: [0, 2, 4, 7, 9],
  6: [0, 1, 3, 4, 7, 9],
  7: [0, 1, 2, 4, 6, 7, 9],
  8: [0, 1, 2, 3, 4, 5, 7, 9],
  9: [0, 1, 2, 3, 4, 5, 6, 7, 9],
  10: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
};

type GenreKey = "fight" | "comedy" | "adventure" | "gentle";
type Role = CharacterSpec["role"];

const GENRE_LABEL: Record<GenreKey, string> = {
  fight: "Fight",
  comedy: "Comedy",
  adventure: "Action adventure",
  gentle: "Gentle drama",
};

const STYLE_LABEL: Record<AnimStyle, string> = {
  anime: "Anime",
  cartoon: "Cartoon",
  chibi: "Chibi",
  stick: "Stick figures",
  blocky: "Blocky",
};

interface LineSeed {
  role: Role | "any";
  text: string;
}

const DIALOGUE: Record<GenreKey, LineSeed[][]> = {
  adventure: [
    [
      { role: "hero", text: "We made it. Look at this place." },
      { role: "ally", text: "It's even bigger than I dreamed." },
      { role: "rival", text: "Keep your guard up. We're not alone." },
      { role: "any", text: "I'm right behind you both." },
    ],
    [
      { role: "ally", text: "Wait. Did you see that light?" },
      { role: "hero", text: "It's a sign. Something is changing." },
      { role: "rival", text: "Then we move before it fades." },
      { role: "any", text: "Let's follow it. Quickly!" },
    ],
    [
      { role: "hero", text: "If I back down now, I'll regret it." },
      { role: "ally", text: "You won't face this alone." },
      { role: "rival", text: "Save the speeches. Make a choice." },
      { role: "any", text: "Whatever you choose, we're ready." },
    ],
    [
      { role: "hero", text: "Ready?" },
      { role: "ally", text: "Ready. Let's go!" },
      { role: "rival", text: "Try to keep up." },
      { role: "any", text: "One... two... three!" },
    ],
    [
      { role: "rival", text: "The storm is pushing us back!" },
      { role: "hero", text: "Then we push harder!" },
      { role: "ally", text: "Stay close to me!" },
      { role: "any", text: "Don't let go of each other!" },
    ],
    [
      { role: "ally", text: "Remember why we started this." },
      { role: "hero", text: "For home. For everyone waiting." },
      { role: "rival", text: "I remember too." },
      { role: "any", text: "We can rest when this is over." },
    ],
    [
      { role: "rival", text: "This is where the path ends." },
      { role: "hero", text: "No. We make our own path." },
      { role: "ally", text: "Together, then." },
      { role: "any", text: "We've come too far to stop." },
    ],
    [
      { role: "hero", text: "Now! Break through!" },
      { role: "ally", text: "I've got your back!" },
      { role: "rival", text: "Not bad. Not bad at all." },
      { role: "any", text: "Push together! Now!" },
    ],
    [
      { role: "ally", text: "We did it. The sky is opening." },
      { role: "hero", text: "We made it because of you." },
      { role: "rival", text: "Don't celebrate yet. Walk with me." },
      { role: "any", text: "Look at that sunrise." },
    ],
    [
      { role: "hero", text: "Thank you. All of you." },
      { role: "ally", text: "Where do we go next?" },
      { role: "rival", text: "Somewhere with fewer storms, I hope." },
      { role: "any", text: "Let's go home together." },
    ],
  ],
  fight: [
    [
      { role: "hero", text: "Stay behind me." },
      { role: "ally", text: "No way. We fight together." },
      { role: "rival", text: "Then come and prove it." },
      { role: "any", text: "Try and get past us." },
    ],
    [
      { role: "ally", text: "That glow means a challenge." },
      { role: "hero", text: "Good. I was getting bored." },
      { role: "rival", text: "Careful. This one bites." },
      { role: "any", text: "Then let's answer it." },
    ],
    [
      { role: "hero", text: "My hands are shaking." },
      { role: "ally", text: "That's not fear. That's ready." },
      { role: "rival", text: "Enough talk. Face me." },
      { role: "any", text: "We're with you. Always." },
    ],
    [
      { role: "hero", text: "Let's end this!" },
      { role: "ally", text: "Go! I'll cover you!" },
      { role: "rival", text: "Earn every step." },
      { role: "any", text: "Don't stop moving!" },
    ],
    [
      { role: "rival", text: "Too slow!" },
      { role: "hero", text: "I'm just warming up!" },
      { role: "ally", text: "Watch your left!" },
      { role: "any", text: "Keep your guard up!" },
    ],
    [
      { role: "ally", text: "You're hurt. Let me help." },
      { role: "hero", text: "I'm fine. I must finish this." },
      { role: "rival", text: "Show me your resolve." },
      { role: "any", text: "Lean on me. I've got you." },
    ],
    [
      { role: "rival", text: "Kneel. This is my mountain." },
      { role: "hero", text: "I don't kneel. Not to you." },
      { role: "ally", text: "We climb together." },
      { role: "any", text: "Together. On three." },
    ],
    [
      { role: "hero", text: "One strike. Everything I have!" },
      { role: "ally", text: "Now! Hit him!" },
      { role: "rival", text: "Impossible!" },
      { role: "any", text: "That's it! Keep going!" },
    ],
    [
      { role: "ally", text: "You actually did it!" },
      { role: "hero", text: "We did it. Together." },
      { role: "rival", text: "Heh. You earned my respect." },
      { role: "any", text: "That was incredible!" },
    ],
    [
      { role: "hero", text: "Good fight. Truly." },
      { role: "ally", text: "Next time, I'm fighting too." },
      { role: "rival", text: "Next time, bring a challenge." },
      { role: "any", text: "Same time tomorrow?" },
    ],
  ],
  comedy: [
    [
      { role: "hero", text: "Okay. Nobody panic." },
      { role: "ally", text: "I'm not panicking. You are." },
      { role: "rival", text: "Why is the ground moving?" },
      { role: "any", text: "Who moved the floor?" },
    ],
    [
      { role: "ally", text: "That sign just winked at me." },
      { role: "hero", text: "Signs don't wink." },
      { role: "rival", text: "It definitely winked." },
      { role: "any", text: "Should we run now?" },
    ],
    [
      { role: "hero", text: "I have a plan." },
      { role: "ally", text: "Is it a good plan?" },
      { role: "rival", text: "We're doomed." },
      { role: "any", text: "That's not reassuring." },
    ],
    [
      { role: "hero", text: "Jump on three!" },
      { role: "ally", text: "One... two..." },
      { role: "rival", text: "Why are you counting? Jump!" },
      { role: "any", text: "Three! Jump! Jump!" },
    ],
    [
      { role: "rival", text: "This is the worst shortcut ever!" },
      { role: "hero", text: "Shortcut? I said scenic route!" },
      { role: "ally", text: "We're going in circles!" },
      { role: "any", text: "I think I saw that rock before." },
    ],
    [
      { role: "ally", text: "I think we lost them." },
      { role: "hero", text: "We lost ourselves three turns ago." },
      { role: "rival", text: "I'm keeping the map." },
      { role: "any", text: "Give me the map." },
    ],
    [
      { role: "rival", text: "Aha! The bridge is out!" },
      { role: "hero", text: "No problem. We'll improvise." },
      { role: "ally", text: "Please don't improvise." },
      { role: "any", text: "Please, no more ideas." },
    ],
    [
      { role: "hero", text: "Ta-da! A secret path!" },
      { role: "ally", text: "It's a slide!" },
      { role: "rival", text: "I hate all of you." },
      { role: "any", text: "Wheee! Again!" },
    ],
    [
      { role: "ally", text: "We made it!" },
      { role: "hero", text: "See? Totally part of the plan." },
      { role: "rival", text: "I need a nap. For a week." },
      { role: "any", text: "I'm never walking again." },
    ],
    [
      { role: "hero", text: "Same time next week?" },
      { role: "ally", text: "Only if there's snacks." },
      { role: "rival", text: "I'm bringing the map." },
      { role: "any", text: "Bring extra snacks!" },
    ],
  ],
  gentle: [
    [
      { role: "hero", text: "The light is beautiful tonight." },
      { role: "ally", text: "You always notice the small things." },
      { role: "rival", text: "That's why you miss the big ones." },
      { role: "any", text: "Let's stay a little longer." },
    ],
    [
      { role: "ally", text: "Look. A single light in the window." },
      { role: "hero", text: "Someone is waiting for us." },
      { role: "rival", text: "Or warning us. Let's hurry." },
      { role: "any", text: "We should hurry. Come on." },
    ],
    [
      { role: "hero", text: "I don't know if I can do this." },
      { role: "ally", text: "You don't have to be brave alone." },
      { role: "rival", text: "Being scared means it matters." },
      { role: "any", text: "We're here. Take your time." },
    ],
    [
      { role: "hero", text: "Walk with me?" },
      { role: "ally", text: "Always." },
      { role: "rival", text: "Don't walk so fast. I'm not losing you." },
      { role: "any", text: "I'm right here." },
    ],
    [
      { role: "rival", text: "The rain is getting heavier." },
      { role: "hero", text: "Let it rain. We're almost there." },
      { role: "ally", text: "Here. Share my scarf." },
      { role: "any", text: "Stay close. The path is slippery." },
    ],
    [
      { role: "ally", text: "Do you remember this song?" },
      { role: "hero", text: "You hummed it when we first met." },
      { role: "rival", text: "You two are hopeless. Keep humming." },
      { role: "any", text: "You remember it too, don't you?" },
    ],
    [
      { role: "rival", text: "This is the hard part." },
      { role: "hero", text: "I know. Hold my hand." },
      { role: "ally", text: "We're right beside you." },
      { role: "any", text: "One step at a time." },
    ],
    [
      { role: "hero", text: "I'm not giving up!" },
      { role: "ally", text: "And we're not leaving!" },
      { role: "rival", text: "Then let's finish this together!" },
      { role: "any", text: "We finish this together." },
    ],
    [
      { role: "ally", text: "The sky is turning gold." },
      { role: "hero", text: "We made it through the night." },
      { role: "rival", text: "I knew you would. Both of you." },
      { role: "any", text: "It's beautiful." },
    ],
    [
      { role: "hero", text: "Thank you for staying." },
      { role: "ally", text: "Where else would I be?" },
      { role: "rival", text: "Same time tomorrow?" },
      { role: "any", text: "Let's go home." },
    ],
  ],
};

function pickStyle(idea: string): AnimStyle {
  if (/\b(roblox|blocky|blocks|noob|obby|voxel)\b/i.test(idea)) return "blocky";
  if (/\b(stick ?man|stick ?figure|stick ?figures|stickman|火柴)\b/i.test(idea)) return "stick";
  if (/\b(chibi|kawaii)\b/i.test(idea)) return "chibi";
  if (/\b(cartoon|comedy|funny|silly|meme|prank|slice of life)\b/i.test(idea)) return "cartoon";
  return "anime";
}

function pickGenre(idea: string): GenreKey {
  if (/\b(fight|fights|fighting|battle|duel|versus|vs|combat|punch|punching|kick|kicks|sword|swords|saber|katana|ninja|samurai|kung|boxing|clash|war|brawl|beat)\b/i.test(idea)) {
    return "fight";
  }
  if (/\b(comedy|funny|silly|prank|joke|chaos|dance|party|meme|goofy|laugh|hilarious)\b/i.test(idea)) {
    return "comedy";
  }
  if (/\b(love|romance|goodbye|farewell|letter|gentle|quiet|memory|memories|friendship|peaceful|sad|tears|home)\b/i.test(idea)) {
    return "gentle";
  }
  return "adventure";
}

function pickTheme(idea: string): Theme {
  return THEMES.find((theme) => theme.pattern.test(idea)) ?? THEMES[THEMES.length - 1];
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 1000000;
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

function voice(variant: string, pitch: number, speed: number): CharacterVoice {
  return { variant, pitch, speed };
}

function buildCast(idea: string, theme: Theme, style: AnimStyle, duration: number): CharacterSpec[] {
  const palette = PALETTES[theme.palette];
  const hash = hashString(idea);
  const genre = pickGenre(idea);
  const groupCue = /\b(team|crew|squad|group|friends|family|village|school|class|party|festival|band|everyone|whole town|five|four)\b/i.test(idea);
  const fiveCue = /\b(five|5|squad|whole town|everyone|family|band|crew)\b/i.test(idea);
  const mentorCue = /\b(teacher|mentor|master|coach|grandma|grandpa|professor|sensei|wise old)\b/i.test(idea);
  const count = fiveCue || mentorCue || duration >= 48 ? 5 : groupCue || duration >= 32 ? 4 : 3;

  const hero: CharacterSpec = {
    name: theme.heroName,
    role: "hero",
    fromReference: true,
    personality:
      genre === "fight"
        ? "Brave and stubborn. Never leaves a friend behind."
        : genre === "comedy"
          ? "Cheerful and chaotic. Turns every problem into a joke."
          : genre === "gentle"
            ? "Quiet and kind. Notices what other people miss."
            : "Bold and warm-hearted. Acts first when friends are in danger.",
    voice: voice("am_adam", 44, 158),
    skin: "#f2d0b8",
    hair: theme.heroHair,
    top: theme.heroTop,
    bottom: theme.heroBottom,
    accent: palette.accent,
    eye: "#35507f",
    hairStyle: theme.hairStyle,
    accessory: theme.accessory,
    build: 1,
  };

  const mentionsRobot = /\b(robot|bot|android|mecha|machine)\b/i.test(idea);
  const allyRobot = mentionsRobot && theme.key === "mecha";
  const hairChoices = ["#e8b45a", "#8b4a3a", "#5b3a8c", "#e07a90", "#3f8f7a"];
  const topChoices = ["#e07a5f", "#2f8f83", "#d9a441", "#4c6fbf", "#a64d79"];
  const ally: CharacterSpec = {
    name: allyRobot ? theme.allyName : theme.allyName && style !== "stick" ? theme.allyName : ["Momo", "Tama", "Pip", "Lumi", "Koko"][hash % 5],
    role: "ally",
    fromReference: false,
    personality: allyRobot
      ? "Logical and loyal. Says the plan out loud so nobody gets lost."
      : "Sharp-tongued and loyal. Notices what others miss.",
    voice: allyRobot ? voice("am_echo", 34, 150) : voice("af_bella", 58, 166),
    skin: allyRobot ? "#cfd8e6" : "#f6dcc4",
    hair: allyRobot ? "#7f8ea8" : style === "stick" ? "#ffffff" : hairChoices[hash % hairChoices.length],
    top: allyRobot ? "#8fa3c4" : topChoices[hash % topChoices.length],
    bottom: "#3d405b",
    accent: allyRobot ? "#3ddcff" : "#ffd166",
    eye: "#2b6a5f",
    hairStyle: allyRobot ? "short" : (["bob", "ponytail", "bun", "long"] as HairStyle[])[hash % 4],
    accessory: allyRobot ? "antenna" : (["none", "bow", "scarf", "headband"] as Accessory[])[hash % 4],
    build: allyRobot ? 0.96 : 0.92,
  };

  const rival: CharacterSpec = {
    name: theme.rivalName,
    role: "rival",
    fromReference: false,
    personality: "Proud and competitive. Respects strength and keeps every promise.",
    voice: voice("am_fenrir", 26, 138),
    skin: "#e8c4a6",
    hair: style === "stick" ? "#ffffff" : "#1b1830",
    top: "#5a2e8c",
    bottom: "#16132a",
    accent: palette.accent === "#b89cff" ? "#ff5c8a" : "#b89cff",
    eye: "#c83b5e",
    hairStyle: "spiky",
    accessory: "cape",
    build: 1.06,
  };

  const friend: CharacterSpec = {
    name: ["Pip", "Lumi", "Tavi", "Nori", "Bex"][hash % 5],
    role: "friend",
    fromReference: false,
    personality: "Curious and funny. Breaks the tension with a joke and a snack.",
    voice: voice("af_sky", 72, 178),
    skin: "#b97a56",
    hair: "#f4d06f",
    top: "#2f8f83",
    bottom: "#40345f",
    accent: "#ffb347",
    eye: "#3f6b2f",
    hairStyle: "curly",
    accessory: "glasses",
    build: 0.88,
  };

  const mentor: CharacterSpec = {
    name: ["Master Gen", "Madam Umi", "Old Taro", "Sister Aoi", "Captain Ren"][hash % 5],
    role: "mentor",
    fromReference: false,
    personality: "Calm and wise. Gives the advice that turns the whole story.",
    voice: voice("bm_daniel", 18, 132),
    skin: "#d9a77f",
    hair: "#d8d3e6",
    top: "#3f5f4a",
    bottom: "#2a2438",
    accent: "#c8a24a",
    eye: "#4a5a73",
    hairStyle: "bun",
    accessory: "staff",
    build: 0.95,
  };

  const cast: CharacterSpec[] = [hero, ally, rival];
  if (count >= 4) cast.push(friend);
  if (count >= 5) cast.push(mentor);
  return cast;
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

function actionFor(spec: ArcSpec, cast: CharacterSpec[], index: number, genre: GenreKey): AnimAction[] {
  const actions: AnimAction[] = cast.map((c) => {
    switch (c.role) {
      case "hero":
        return spec.hero;
      case "ally":
        return spec.ally ?? "idle";
      case "rival":
        return spec.rival ?? "idle";
      case "friend":
        return spec.friend ?? "idle";
      case "mentor":
        return spec.mentor ?? "idle";
      default:
        return "idle";
    }
  });
  const heroIdx = 0;
  const allyIdx = roleIndex(cast, "ally");
  const rivalIdx = roleIndex(cast, "rival");
  const friendIdx = roleIndex(cast, "friend");
  const mentorIdx = roleIndex(cast, "mentor");
  const set = (i: number, action: AnimAction) => {
    if (i >= 0 && i < actions.length) actions[i] = action;
  };

  if (genre === "fight") {
    if (index === 3) { set(heroIdx, "jump"); set(rivalIdx, "block"); set(allyIdx, "run"); }
    else if (index === 4) { set(heroIdx, "dash"); set(rivalIdx, "run"); set(allyIdx, "run"); }
    else if (index === 5) { set(heroIdx, "talk"); set(rivalIdx, "block"); set(allyIdx, "talk"); }
    else if (index === 6) { set(heroIdx, "walk"); set(rivalIdx, "power"); set(mentorIdx, "point"); }
    else if (index === 7) { set(heroIdx, "strike"); set(rivalIdx, "fall"); set(allyIdx, "power"); set(friendIdx, "cheer"); }
    else if (index === 9) { set(rivalIdx, "idle"); set(heroIdx, "cheer"); set(allyIdx, "wave"); }
  } else if (genre === "comedy") {
    if (index === 3) { set(heroIdx, "jump"); set(allyIdx, "jump"); set(rivalIdx, "fall"); }
    else if (index === 4) { set(heroIdx, "dash"); set(allyIdx, "run"); set(rivalIdx, "run"); }
    else if (index === 5) { set(heroIdx, "cheer"); set(allyIdx, "wave"); set(rivalIdx, "talk"); }
    else if (index === 7) { set(heroIdx, "power"); set(allyIdx, "cheer"); set(rivalIdx, "fall"); }
    else if (index === 9) { set(heroIdx, "cheer"); set(allyIdx, "jump"); set(rivalIdx, "wave"); }
  } else if (genre === "gentle") {
    if (index === 3) { set(heroIdx, "walk"); set(allyIdx, "walk"); set(rivalIdx, "walk"); }
    else if (index === 4) { set(heroIdx, "run"); set(allyIdx, "run"); set(rivalIdx, "run"); }
    else if (index === 5) { set(heroIdx, "wave"); set(allyIdx, "wave"); set(rivalIdx, "talk"); }
    else if (index === 7) { set(heroIdx, "power"); set(allyIdx, "power"); set(rivalIdx, "block"); }
    else if (index === 9) { set(heroIdx, "wave"); set(allyIdx, "cheer"); set(rivalIdx, "cheer"); }
  }
  if (actions.every((a) => a === "idle" || a === "talk")) {
    set(heroIdx, index % 2 === 0 ? "walk" : "point");
  }
  return actions;
}

function composeActors(spec: ArcSpec, cast: CharacterSpec[], genre: GenreKey, index: number): SceneActor[] {
  const participants = cast.map((_, i) => i);
  const slots = slotList(participants.length);
  const actions = actionFor(spec, cast, index, genre);
  const centerSlot = (participants.length - 1) / 2;
  return participants.map((charIndex, i) => {
    const rel = i - centerSlot;
    const facing = rel < 0 ? "right" : rel > 0 ? "left" : index % 2 === 0 ? "right" : "left";
    return {
      char: charIndex,
      action: actions[charIndex] ?? "idle",
      slot: slots[i],
      facing,
    };
  });
}

function resolvePlaceholders(text: string, cast: CharacterSpec[]): string {
  const names: Record<string, string> = {};
  for (const c of cast) names[c.role] = c.name;
  return text.replace(/\{(\w+)\}/g, (match, key: string) => names[key] ?? match);
}

function buildLines(
  beat: number,
  cast: CharacterSpec[],
  actors: SceneActor[],
  genre: GenreKey,
  duration: SceneDuration,
): DialogueLine[] {
  const bank = DIALOGUE[genre][beat] ?? DIALOGUE.adventure[0];
  const count = duration >= 12 ? 4 : duration >= 8 ? 3 : 1;
  const inShot = new Set(actors.map((a) => a.char));
  const used: number[] = [];
  const lines: DialogueLine[] = [];
  const slot = (duration - 0.9) / count;
  for (let i = 0; i < count; i += 1) {
    const seed = bank[i % bank.length];
    let speaker = seed.role === "any" ? -1 : roleIndex(cast, seed.role);
    if (speaker < 0 || !inShot.has(speaker)) {
      const candidates = actors.map((a) => a.char).filter((c) => c !== used[used.length - 1]);
      speaker = candidates.length > 0 ? candidates[(i - 1 + candidates.length) % candidates.length] : actors[0]?.char ?? 0;
    }
    if (speaker === used[used.length - 1] && actors.length > 1) {
      const alt = actors.map((a) => a.char).find((c) => c !== speaker && inShot.has(c));
      if (alt !== undefined) speaker = alt;
    }
    used.push(speaker);
    const text = resolvePlaceholders(seed.text, cast);
    const words = text.split(/\s+/).filter(Boolean).length;
    const start = Number((0.55 + i * slot).toFixed(2));
    const windowEnd = Math.min(duration - 0.35, 0.55 + i * slot + slot * 0.9);
    const speech = Math.min(windowEnd - start, 0.38 + words * 0.33);
    lines.push({ char: speaker, text, start, end: Number((start + Math.max(0.55, speech)).toFixed(2)) });
  }
  return lines;
}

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
};

function buildPlan(idea: string, durations: SceneDuration[]): FilmPlan {
  const theme = pickTheme(idea);
  const style = pickStyle(idea);
  const genre = pickGenre(idea);
  const mainPalette = PALETTES[theme.palette];
  const picks = ARC_PICKS[durations.length] ?? ARC_PICKS[10];
  const snippet = shortIdea(idea, 12);
  const cast = buildCast(idea, theme, style, durations.reduce((sum, d) => sum + d, 0));
  const baseSeed = hashString(`${idea}|${durations.join(",")}|${style}`);
  const usedEnvironments = new Set<EnvironmentKey>();

  const scenes: FilmScene[] = durations.map((duration, index) => {
    const beat = picks[index] ?? 0;
    const spec = ARC[beat] ?? ARC[0];
    const paletteKey: PaletteKey = spec.finalPalette ? "goldDawn" : theme.palette;
    const palette = PALETTES[paletteKey];
    let weather: WeatherKey = theme.weather;
    let weatherAmount = theme.heavyAmount * 0.82;
    if (spec.weatherLevel === "calm") {
      weather = theme.calmWeather;
      weatherAmount = theme.calmAmount;
    } else if (spec.weatherLevel === "light") {
      weatherAmount = theme.lightAmount;
    } else if (spec.weatherLevel === "heavy") {
      weatherAmount = theme.heavyAmount * 1.12;
    }

    const actors = composeActors(spec, cast, genre, index);
    const lines = buildLines(beat, cast, actors, genre, duration);
    const dialogue = lines.map((line) => `${cast[line.char]?.name ?? "Lead"}: ${line.text}`).join(" ");
    let environment: EnvironmentKey = spec.finalPalette ? "meadowHill" : theme.envs[beat] ?? theme.envs[0];
    if (usedEnvironments.has(environment)) {
      environment = theme.envs.find((e) => !usedEnvironments.has(e)) ?? (environment === "bridge" ? "moonRooftop" : "bridge");
    }
    usedEnvironments.add(environment);
    const castNames = actors
      .map((a) => `${cast[a.char]?.name ?? "Lead"} (${cast[a.char]?.role ?? "cast"}, ${a.action})`)
      .join(", ");

    const keyframePrompt = `2D ${STYLE_LABEL[style].toLowerCase()} animation keyframe, ${spec.shotType.toLowerCase()}. ${spec.role} Painted background: ${ENV_LABEL[environment]}, ${palette.description}. Weather: ${weatherText(weather, weatherAmount)}. Characters: ${castNames}. Script: ${dialogue}`.slice(0, 390);
    const motionPrompt = `${spec.cameraMove} across the painted ${ENV_LABEL[environment]} while ${castNames || "the cast"} animates, speaks and reacts as ${weatherText(weather, weatherAmount)} moves through the scene. Hold the emotion of "${spec.title}". Story: "${snippet}".`.slice(0, 390);

    return {
      id: index + 1,
      duration,
      title: spec.title,
      storyBeat: `${spec.role} In your story: ${snippet}.`.slice(0, 390),
      shotType: spec.shotType,
      cameraMove: spec.cameraMove,
      keyframePrompt,
      motionPrompt,
      dialogue,
      lines,
      environment,
      soundDesign: spec.soundDesign,
      shotKey: spec.shotKey,
      cameraKey: spec.cameraKey,
      palette: paletteKey,
      weather,
      weatherAmount: Number(weatherAmount.toFixed(2)),
      speedLines: Boolean(spec.speedLines),
      mirror: Boolean(spec.mirror),
      actors,
      transition: index === 0 ? "fade" : spec.transition,
      seed: baseSeed + index * 131 + beat * 977 + environment.length * 43,
    };
  });

  const castLine = cast
    .map((c) =>
      c.role === "hero"
        ? `${c.name} (lead, colors and face locked from the reference image, ${c.hairStyle} hair, ${c.accessory === "none" ? "no prop" : c.accessory}, voice ${c.voice.variant})`
        : `${c.name} (${c.role}, ${c.personality} ${c.hairStyle} hair, ${c.accessory === "none" ? "no prop" : c.accessory}, voice ${c.voice.variant})`,
    )
    .join("; ");

  return {
    title: theme.title,
    logline: idea.length > 300 ? `${idea.slice(0, 297)}…` : idea,
    styleBible: `${STYLE_LABEL[style]} look with clean outlines, cel shading and painted light. ${mainPalette.description}; the final shots turn toward ${PALETTES.goldDawn.description}. Every scene paints its own background from scratch, then the local 2D rig animates the cast on top with timed dialogue, voices and sound effects.`,
    characterSheet: `Cast locked (${cast.length} characters): ${castLine}. Colors, hair, outfit, voice and build stay identical in every shot.`,
    mood: theme.palette,
    style,
    genre: GENRE_LABEL[genre],
    cast,
    scenes,
  };
}

export async function createFilmPlan(input: {
  prompt: string;
  duration: number;
}): Promise<PlanResponse> {
  const durations = sceneDurations(input.duration);
  const idea = input.prompt.replace(/\s+/g, " ").trim();
  return {
    plan: buildPlan(idea, durations),
    source: "local",
    totalSeconds: input.duration,
  };
}

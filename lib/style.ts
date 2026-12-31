import type { PaletteKey } from "./types";

export interface Palette {
  name: string;
  description: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  glow: string;
  accent: string;
  cloud: string;
  highlight: string;
  shadow: string;
  brightness: number;
  saturation: number;
  contrast: number;
}

export const PALETTES: Record<PaletteKey, Palette> = {
  moonBlue: {
    name: "Midnight Moon",
    description: "deep ultramarine night, moon-white glow and small amber lights",
    skyTop: "#040a24",
    skyMid: "#0b2560",
    skyBottom: "#1b4a99",
    glow: "#f5efd9",
    accent: "#9fc4ff",
    cloud: "#6486e8",
    highlight: "#f7eed6",
    shadow: "#02050e",
    brightness: 0.98,
    saturation: 1.12,
    contrast: 1.05,
  },
  rainTeal: {
    name: "Neon Rain",
    description: "teal rain haze, electric cyan light and hot pink accents",
    skyTop: "#021018",
    skyMid: "#063844",
    skyBottom: "#0e6472",
    glow: "#c8fff7",
    accent: "#ff6aa8",
    cloud: "#438c9f",
    highlight: "#d9f4ff",
    shadow: "#01070b",
    brightness: 0.93,
    saturation: 1.16,
    contrast: 1.06,
  },
  ember: {
    name: "Ember Storm",
    description: "black-red smoke, furnace orange and bright sparks",
    skyTop: "#170606",
    skyMid: "#4a1210",
    skyBottom: "#b3401a",
    glow: "#ffd27a",
    accent: "#ff7a2f",
    cloud: "#7d2b22",
    highlight: "#ffd391",
    shadow: "#0c0303",
    brightness: 0.97,
    saturation: 1.18,
    contrast: 1.06,
  },
  sakura: {
    name: "Paper Petals",
    description: "soft plum dusk, pale blossom pink and cream light",
    skyTop: "#1b102c",
    skyMid: "#56346e",
    skyBottom: "#d58aab",
    glow: "#ffe6ef",
    accent: "#ff9cc2",
    cloud: "#e4b4d3",
    highlight: "#fff0f5",
    shadow: "#12081c",
    brightness: 1.04,
    saturation: 1.08,
    contrast: 1.03,
  },
  frost: {
    name: "Silver Frost",
    description: "icy steel blue, white mist and cold silver light",
    skyTop: "#071626",
    skyMid: "#1c3f5c",
    skyBottom: "#7da9c4",
    glow: "#f0fbff",
    accent: "#9fe9ff",
    cloud: "#a6c6df",
    highlight: "#ffffff",
    shadow: "#030c15",
    brightness: 1.01,
    saturation: 0.95,
    contrast: 1.03,
  },
  skyAzure: {
    name: "High Sky",
    description: "clear cobalt sky, sunlit clouds and warm gold light",
    skyTop: "#06224f",
    skyMid: "#206da9",
    skyBottom: "#8cd2ef",
    glow: "#fff3c4",
    accent: "#ffd36b",
    cloud: "#d6efff",
    highlight: "#ffffff",
    shadow: "#041227",
    brightness: 1.03,
    saturation: 1.1,
    contrast: 1.04,
  },
  goldDawn: {
    name: "Gold Dawn",
    description: "violet sunrise, amber horizon and warm cream light",
    skyTop: "#1d123a",
    skyMid: "#7d3a60",
    skyBottom: "#ffb45e",
    glow: "#fff1c2",
    accent: "#ffd36b",
    cloud: "#f4b59a",
    highlight: "#fff6dd",
    shadow: "#150b22",
    brightness: 1.05,
    saturation: 1.12,
    contrast: 1.04,
  },
  stormViolet: {
    name: "Violet Storm",
    description: "near-black indigo, violet lightning and pale lavender glow",
    skyTop: "#090618",
    skyMid: "#2b1d57",
    skyBottom: "#6443a3",
    glow: "#dcd5ff",
    accent: "#b89cff",
    cloud: "#7c65c4",
    highlight: "#f0eaff",
    shadow: "#04030c",
    brightness: 0.92,
    saturation: 1.08,
    contrast: 1.07,
  },
};

export const PALETTE_KEYS = Object.keys(PALETTES) as PaletteKey[];

export function isPaletteKey(value: unknown): value is PaletteKey {
  return typeof value === "string" && value in PALETTES;
}

import sharp, { type OverlayOptions } from "sharp";
import { PALETTES, type Palette } from "../style";
import type { EnvironmentKey, FilmScene, WeatherKey } from "../types";
import { makeRng } from "./random";


export interface PaintSize {
  width: number;
  height: number;
}

const VIEW_W = 1280;
const f = (v: number) => Number(v.toFixed(2));
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Darkens or lightens a hex color by a factor. */
function shade(hex: string, k: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const fv = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `#${[fv(r), fv(g), fv(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function mix(a: string, b: string, k: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return a;
  const ch = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  const out = [1, 3, 5].map((i) => Math.round(ch(a, i) * (1 - k) + ch(b, i) * k));
  return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

interface Ctx {
  W: number;
  H: number;
  horizon: number;
  p: Palette;
  rng: () => number;
}

function cloud(cx: number, cy: number, s: number, color: string, opacity: number): string {
  const blobs: Array<[number, number, number, number]> = [
    [-1.1, 0.15, 0.8, 0.3],
    [-0.45, -0.08, 1.05, 0.42],
    [0.25, -0.18, 0.95, 0.4],
    [0.95, 0.05, 0.85, 0.32],
    [0, 0.16, 1.6, 0.3],
  ];
  return `<g fill="${color}" opacity="${f(opacity)}">${blobs
    .map(([dx, dy, rx, ry]) => `<ellipse cx="${f(cx + dx * s)}" cy="${f(cy + dy * s)}" rx="${f(rx * s)}" ry="${f(ry * s)}"/>`)
    .join("")}</g>`;
}

function stars(c: Ctx, maxY: number, count: number): string {
  const parts: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const big = c.rng() > 0.9;
    parts.push(
      `<circle cx="${f(c.rng() * c.W)}" cy="${f(c.rng() * maxY)}" r="${f(big ? 2 + c.rng() * 1.3 : 0.6 + c.rng() * 1.1)}" fill="${c.p.highlight}" fill-opacity="${f(0.25 + c.rng() * 0.65)}"/>`,
    );
  }
  return parts.join("");
}

function sunOrMoon(c: Ctx, cx: number, cy: number, r: number, moon: boolean): string {
  const p = c.p;
  return (
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 3.4)}" fill="url(#halo)"/>` +
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${moon ? p.glow : shade(p.glow, 1.08)}"/>` +
    (moon
      ? `<circle cx="${f(cx - r * 0.3)}" cy="${f(cy - r * 0.2)}" r="${f(r * 0.2)}" fill="${p.shadow}" fill-opacity=".08"/>` +
        `<circle cx="${f(cx + r * 0.33)}" cy="${f(cy + r * 0.22)}" r="${f(r * 0.27)}" fill="${p.shadow}" fill-opacity=".07"/>` +
        `<circle cx="${f(cx - r * 0.02)}" cy="${f(cy + r * 0.4)}" r="${f(r * 0.13)}" fill="${p.shadow}" fill-opacity=".07"/>`
      : `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 1.25)}" fill="${p.glow}" fill-opacity=".2"/>`)
  );
}

function ridge(c: Ctx, baseY: number, height: number, color: string, peaks: number): string {
  const W = c.W;
  const pts: Array<[number, number]> = [[0, baseY]];
  const step = W / peaks;
  for (let i = 0; i < peaks; i += 1) {
    const px = i * step + step * (0.35 + c.rng() * 0.3);
    const py = baseY - height * (0.5 + c.rng() * 0.5);
    pts.push([px, py]);
    pts.push([px + step * (0.32 + c.rng() * 0.2), baseY - height * (0.12 + c.rng() * 0.24)]);
  }
  pts.push([W, baseY], [W, c.H], [0, c.H]);
  return `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="${color}"/>`;
}

function mountains(c: Ctx, baseY: number, height: number, body: string, cap: string | null, peaks: number): string {
  const W = c.W;
  const shapes: string[] = [];
  const caps: string[] = [];
  for (let i = 0; i < peaks; i += 1) {
    const x0 = (i / peaks) * W - W / peaks * 0.25;
    const x1 = x0 + (W / peaks) * 1.5;
    const px = (x0 + x1) / 2 + (c.rng() - 0.5) * W * 0.04;
    const py = baseY - height * (0.62 + c.rng() * 0.38);
    shapes.push(`M ${f(x0)} ${f(baseY)} L ${f(px)} ${f(py)} L ${f(x1)} ${f(baseY)} Z`);
    if (cap) {
      const t = 0.24 + c.rng() * 0.1;
      const lx = px + (x0 - px) * t;
      const rx = px + (x1 - px) * t;
      const sy = py + (baseY - py) * t;
      const lz = sy + (baseY - py) * 0.08;
      const rz = sy + (baseY - py) * 0.05;
      const my = sy + (baseY - py) * 0.02;
      caps.push(`M ${f(px)} ${f(py)} L ${f(rx)} ${f(sy)} L ${f(px + (rx - px) * 0.45)} ${f(rz + 4)} L ${f(px + (rx - px) * 0.15)} ${f(my + 8)} L ${f(px - (px - lx) * 0.3)} ${f(lz)} L ${f(lx)} ${f(sy)} Z`);
    }
  }
  return (
    `<path d="${shapes.join(" ")}" fill="${body}"/>` +
    (cap ? `<path d="${caps.join(" ")}" fill="${cap}" fill-opacity=".88"/>` : "")
  );
}

function skyline(
  c: Ctx,
  baseY: number,
  minH: number,
  maxH: number,
  body: string,
  windowColor: string,
  count: number,
  litChance: number,
): string {
  const parts: string[] = [];
  const W = c.W;
  let x = -W * 0.03;
  const bw = (W * 1.06) / count;
  for (let i = 0; i < count; i += 1) {
    const w = bw * (0.72 + c.rng() * 0.4);
    const h = minH + c.rng() * (maxH - minH);
    const top = baseY - h;
    const tone = shade(body, 0.9 + c.rng() * 0.22);
    const roofRoll = c.rng();
    parts.push(`<rect x="${f(x)}" y="${f(top)}" width="${f(w)}" height="${f(h + 4)}" fill="${tone}"/>`);
    if (roofRoll > 0.72) {
      parts.push(`<polygon points="${f(x)},${f(top)} ${f(x + w / 2)},${f(top - Math.min(46, h * 0.2))} ${f(x + w)},${f(top)}" fill="${shade(tone, 0.88)}"/>`);
    } else if (roofRoll > 0.48) {
      parts.push(`<rect x="${f(x + w * 0.16)}" y="${f(top - Math.min(26, h * 0.12))}" width="${f(w * 0.4)}" height="${f(Math.min(26, h * 0.12))}" fill="${shade(tone, 1.08)}"/>`);
    }
    if (roofRoll > 0.8) {
      parts.push(`<line x1="${f(x + w * 0.5)}" y1="${f(top)}" x2="${f(x + w * 0.5)}" y2="${f(top - 34)}" stroke="${shade(tone, 0.9)}" stroke-width="2"/><circle cx="${f(x + w * 0.5)}" cy="${f(top - 35)}" r="2.4" fill="${windowColor}" fill-opacity=".7"/>`);
    }
    const cols = Math.max(1, Math.floor(w / 22));
    const rows = Math.max(2, Math.floor(h / 26));
    const cw = w / (cols + 1);
    const rh = h / (rows + 1);
    for (let r = 0; r < rows; r += 1) {
      for (let col = 0; col < cols; col += 1) {
        const lit = c.rng() < litChance;
        if (!lit && c.rng() > 0.45) continue;
        parts.push(
          `<rect x="${f(x + cw * (col + 0.5))}" y="${f(top + rh * (r + 0.55))}" width="${f(cw * 0.48)}" height="${f(rh * 0.42)}" fill="${lit ? windowColor : shade(tone, 0.7)}" fill-opacity="${lit ? f(0.5 + c.rng() * 0.45) : 0.55}"/>`,
        );
      }
    }
    x += w + bw * (c.rng() * 0.08);
    if (x > W) break;
  }
  return parts.join("");
}

function leafyTree(c: Ctx, x: number, ground: number, size: number, trunk: string, leafA: string, leafB: string): string {
  const parts: string[] = [];
  parts.push(`<path d="M ${f(x - size * 0.07)} ${f(ground)} Q ${f(x - size * 0.02)} ${f(ground - size * 0.35)} ${f(x - size * 0.05)} ${f(ground - size * 0.62)} L ${f(x + size * 0.05)} ${f(ground - size * 0.62)} Q ${f(x + size * 0.03)} ${f(ground - size * 0.3)} ${f(x + size * 0.08)} ${f(ground)} Z" fill="${trunk}"/>`);
  const cy = ground - size * 0.68;
  for (let i = 0; i < 10; i += 1) {
    const a = c.rng() * Math.PI * 2;
    const rr = size * (0.16 + c.rng() * 0.16);
    parts.push(
      `<circle cx="${f(x + Math.cos(a) * size * 0.3)}" cy="${f(cy + Math.sin(a) * size * 0.2)}" r="${f(rr)}" fill="${i % 2 ? leafA : leafB}" fill-opacity="${f(0.82 + c.rng() * 0.18)}"/>`,
    );
  }
  parts.push(`<circle cx="${f(x)}" cy="${f(cy - size * 0.08)}" r="${f(size * 0.27)}" fill="${leafA}" fill-opacity=".92"/>`);
  return parts.join("");
}

function pineTree(c: Ctx, x: number, ground: number, size: number, trunk: string, leaf: string, snow: string | null): string {
  const parts: string[] = [`<rect x="${f(x - size * 0.035)}" y="${f(ground - size * 0.34)}" width="${f(size * 0.07)}" height="${f(size * 0.36)}" fill="${trunk}"/>`];
  for (let i = 0; i < 4; i += 1) {
    const t = i / 4;
    const w = size * (0.36 - t * 0.19);
    const y0 = ground - size * (0.26 + t * 0.5);
    const top = y0 - size * 0.32;
    parts.push(`<polygon points="${f(x)},${f(top)} ${f(x + w)},${f(y0)} ${f(x - w)},${f(y0)}" fill="${shade(leaf, 0.92 + t * 0.18)}"/>`);
    if (snow) {
      parts.push(`<polygon points="${f(x)},${f(top)} ${f(x + w * 0.42)},${f(y0 - size * 0.1)} ${f(x + w * 0.12)},${f(y0 - size * 0.14)} ${f(x - w * 0.08)},${f(y0 - size * 0.08)} ${f(x - w * 0.4)},${f(y0 - size * 0.11)}" fill="${snow}" fill-opacity=".88"/>`);
    }
  }
  return parts.join("");
}

function lamp(c: Ctx, x: number, ground: number, h: number, color: string, glow: string): string {
  return (
    `<rect x="${f(x - 3)}" y="${f(ground - h)}" width="6" height="${f(h)}" fill="${shade(color, 0.55)}"/>` +
    `<path d="M ${f(x)} ${f(ground - h)} Q ${f(x)} ${f(ground - h - 22)} ${f(x + 26)} ${f(ground - h - 18)}" fill="none" stroke="${shade(color, 0.55)}" stroke-width="5" stroke-linecap="round"/>` +
    `<ellipse cx="${f(x + 28)}" cy="${f(ground - h - 15)}" rx="11" ry="6" fill="${glow}"/>` +
    `<circle cx="${f(x + 28)}" cy="${f(ground - h - 15)}" r="42" fill="url(#lampGlow)"/>`
  );
}

function windowRow(x: number, y: number, w: number, h: number, cols: number, rows: number, color: string, lit: number, rng: () => number): string {
  const parts: string[] = [];
  const cw = w / cols;
  const rh = h / rows;
  for (let r = 0; r < rows; r += 1) {
    for (let col = 0; col < cols; col += 1) {
      const on = rng() < lit;
      parts.push(
        `<rect x="${f(x + col * cw + cw * 0.16)}" y="${f(y + r * rh + rh * 0.16)}" width="${f(cw * 0.68)}" height="${f(rh * 0.68)}" rx="2" fill="${on ? color : shade(color, 0.35)}" fill-opacity="${on ? f(0.7 + rng() * 0.25) : 0.38}"/>`,
      );
    }
  }
  return parts.join("");
}

function ground(c: Ctx, top: string, bottom: string): string {
  return `<rect x="0" y="${f(c.horizon)}" width="${c.W}" height="${f(c.H - c.horizon)}" fill="url(#ground)"/><rect x="0" y="${f(c.horizon - 2)}" width="${c.W}" height="5" fill="${top}" fill-opacity=".35"/>`;
}

function puddle(c: Ctx, x: number, y: number, w: number, color: string): string {
  return `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(w)}" ry="${f(w * 0.14)}" fill="${color}" fill-opacity=".28"/><ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(w * 0.7)}" ry="${f(w * 0.07)}" fill="${c.p.highlight}" fill-opacity=".22"/>`;
}

/* ---------- painted environments ---------- */

function paintStormCity(c: Ctx): string { /* ... many ... */ return ""; }

import sharp, { type OverlayOptions } from "sharp";
import { PALETTES, type Palette } from "../style";
import type { EnvironmentKey, FilmScene, PaletteKey, WeatherKey } from "../types";
import { fetchPollinationsImage } from "./aiImage";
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
  // Both darken and lighten by scaling the channels, so colors stay saturated instead of turning grey.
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
  if (moon) {
    // Detailed moon: soft halo, limb shading, bright rim and shaded craters with lit edges.
    const craters: Array<[number, number, number]> = [
      [-0.38, -0.3, 0.2], [0.26, -0.36, 0.15], [0.36, 0.28, 0.22], [-0.24, 0.36, 0.16],
      [0.04, -0.04, 0.12], [-0.55, 0.12, 0.09], [0.54, -0.06, 0.08], [0.02, 0.62, 0.08],
    ];
    let g =
      `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 3.8)}" fill="url(#halo)"/>` +
      `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 1.35)}" fill="${p.glow}" fill-opacity=".14"/>` +
      `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${shade(p.glow, 0.97)}"/>`;
    for (const [ux, uy, ur] of craters) {
      g += `<circle cx="${f(cx + ux * r)}" cy="${f(cy + uy * r)}" r="${f(ur * r)}" fill="${p.shadow}" fill-opacity=".1"/>`;
      g += `<circle cx="${f(cx + ux * r - ur * r * 0.14)}" cy="${f(cy + uy * r - ur * r * 0.14)}" r="${f(ur * r * 0.72)}" fill="${p.shadow}" fill-opacity=".05"/>`;
      g += `<path d="M ${f(cx + (ux - ur) * r)} ${f(cy + uy * r)} A ${f(ur * r)} ${f(ur * r)} 0 0 1 ${f(cx + ux * r)} ${f(cy + (uy - ur) * r)}" fill="none" stroke="#ffffff" stroke-width="${f(Math.max(1.5, ur * r * 0.1))}" stroke-linecap="round" opacity=".55"/>`;
    }
    g += `<path d="M ${f(cx - r * 0.94)} ${f(cy - r * 0.1)} A ${f(r * 0.95)} ${f(r * 0.95)} 0 0 1 ${f(cx - r * 0.1)} ${f(cy - r * 0.94)}" fill="none" stroke="#ffffff" stroke-width="${f(r * 0.05)}" stroke-linecap="round" opacity=".7"/>`;
    g += `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="none" stroke="${shade(p.glow, 1.15)}" stroke-width="${f(r * 0.05)}" opacity=".8"/>`;
    return g;
  }
  // Bright sun: layered glow, warm inner disc, soft surface bands and a hot white core.
  let g =
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 3.8)}" fill="url(#halo)"/>` +
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 1.6)}" fill="${p.glow}" fill-opacity=".22"/>` +
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 1.22)}" fill="${shade(p.glow, 1.02)}" fill-opacity=".55"/>` +
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${shade(p.glow, 1.08)}"/>` +
    `<path d="M ${f(cx - r * 0.62)} ${f(cy - r * 0.32)} Q ${f(cx)} ${f(cy - r * 0.62)} ${f(cx + r * 0.62)} ${f(cy - r * 0.32)} Q ${f(cx)} ${f(cy - r * 0.46)} ${f(cx - r * 0.62)} ${f(cy - r * 0.32)} Z" fill="${p.shadow}" fill-opacity=".1"/>` +
    `<path d="M ${f(cx - r * 0.5)} ${f(cy + r * 0.38)} Q ${f(cx)} ${f(cy + r * 0.58)} ${f(cx + r * 0.5)} ${f(cy + r * 0.38)} Q ${f(cx)} ${f(cy + r * 0.46)} ${f(cx - r * 0.5)} ${f(cy + r * 0.38)} Z" fill="${p.shadow}" fill-opacity=".08"/>` +
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r * 0.55)}" fill="#ffffff" fill-opacity=".5"/>`;
  return g;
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

function paintStormCity(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.76, horizon * 0.3, W * 0.05, true));
  parts.push(skyline(c, horizon, horizon * 0.36, horizon * 0.66, mix(p.skyMid, p.skyBottom, 0.35), p.highlight, 18, 0.32));
  parts.push(skyline(c, horizon + 12, horizon * 0.22, horizon * 0.52, mix(p.shadow, p.skyBottom, 0.45), p.accent, 11, 0.46));
  // Lightning forks.
  for (let b = 0; b < 2; b += 1) {
    let x = W * (0.16 + b * 0.58 + c.rng() * 0.08);
    let y = horizon * 0.05;
    const seg: string[] = [`M ${f(x)} ${f(y)}`];
    for (let i = 0; i < 6; i += 1) {
      x += (c.rng() - 0.5) * 70;
      y += horizon * 0.09;
      seg.push(`L ${f(x)} ${f(y)}`);
    }
    parts.push(`<path d="${seg.join(" ")}" fill="none" stroke="${p.highlight}" stroke-opacity=".22" stroke-width="12" stroke-linejoin="round"/><path d="${seg.join(" ")}" fill="none" stroke="#ffffff" stroke-opacity=".88" stroke-width="3" stroke-linejoin="round"/>`);
  }
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Wet avenue and bridge rail.
  parts.push(`<polygon points="${f(W * 0.36)},${f(horizon)} ${f(W * 0.64)},${f(horizon)} ${f(W * 0.92)},${f(H)} ${f(W * 0.08)},${f(H)}" fill="${shade(p.skyMid, 1.15)}" fill-opacity=".55"/>`);
  for (let i = 0; i < 9; i += 1) {
    const t = (i + 1) / 9;
    const y = horizon + (H - horizon) * t * t;
    const half = W * (0.05 + 0.32 * t * t);
    parts.push(`<line x1="${f(W * 0.5 - half)}" y1="${f(y)}" x2="${f(W * 0.5 + half)}" y2="${f(y)}" stroke="${p.accent}" stroke-opacity=".18" stroke-width="${f(1 + t * 3)}"/>`);
    if (i % 2 === 0) parts.push(`<line x1="${f(W * 0.5)}" y1="${f(y)}" x2="${f(W * 0.5)}" y2="${f(y + (H - horizon) * 0.06 * t)}" stroke="${p.highlight}" stroke-opacity=".4" stroke-width="${f(2 + t * 4)}"/>`);
  }
  for (let i = 0; i < 5; i += 1) {
    const y = horizon + (H - horizon) * (0.25 + c.rng() * 0.65);
    parts.push(puddle(c, c.rng() * W, y, W * (0.05 + c.rng() * 0.08), p.accent));
  }
  parts.push(lamp(c, W * 0.12, H * 0.94, H * 0.4, p.accent, p.glow));
  parts.push(lamp(c, W * 0.88, H * 0.94, H * 0.4, p.accent, p.glow));
  return parts.join("");
}

function paintNeonStreet(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(skyline(c, horizon, horizon * 0.34, horizon * 0.62, mix(p.skyTop, p.skyMid, 0.5), p.highlight, 16, 0.3));
  const shopTop = horizon - H * 0.24;
  parts.push(`<rect x="0" y="${f(shopTop)}" width="${f(W)}" height="${f(H * 0.24 + 2)}" fill="${mix(p.shadow, p.skyMid, 0.5)}"/>`);
  const colors = [p.accent, p.highlight, "#ff5c8a", "#5ce1e6", "#ffd36b"];
  let x = -20;
  let idx = 0;
  while (x < W) {
    const w = 130 + c.rng() * 120;
    parts.push(`<rect x="${f(x)}" y="${f(shopTop + 8)}" width="${f(w - 8)}" height="${f(H * 0.24 - 8)}" fill="${shade(p.skyMid, 0.62 + c.rng() * 0.2)}"/>`);
    parts.push(`<rect x="${f(x + 10)}" y="${f(shopTop + H * 0.1)}" width="${f(w - 28)}" height="${f(H * 0.14)}" fill="${colors[idx % colors.length]}" fill-opacity=".22"/>`);
    parts.push(`<rect x="${f(x + 10)}" y="${f(shopTop + H * 0.1)}" width="${f(w - 28)}" height="${f(H * 0.14)}" fill="none" stroke="${colors[idx % colors.length]}" stroke-width="4" stroke-opacity=".72"/>`);
    // Neon sign: bright frame and glyph-like bars.
    const sx = x + w * 0.34;
    const sy = shopTop - 92;
    const neon = colors[idx % colors.length];
    parts.push(`<rect x="${f(sx)}" y="${f(sy)}" width="46" height="120" rx="8" fill="${shade(p.shadow, 1.2)}" stroke="${neon}" stroke-width="4"/><circle cx="${f(sx + 23)}" cy="${f(sy + 120)}" r="68" fill="${neon}" fill-opacity=".1"/>`);
    for (let g = 0; g < 4; g += 1) {
      parts.push(`<line x1="${f(sx + 11)}" y1="${f(sy + 18 + g * 25)}" x2="${f(sx + 35)}" y2="${f(sy + 18 + g * 25)}" stroke="${neon}" stroke-width="6" stroke-linecap="round" stroke-opacity=".9"/>`);
      parts.push(`<line x1="${f(sx + 23)}" y1="${f(sy + 8 + g * 25)}" x2="${f(sx + 23)}" y2="${f(sy + 28 + g * 25)}" stroke="${neon}" stroke-width="4" stroke-linecap="round" stroke-opacity=".6"/>`);
    }
    x += w;
    idx += 1;
  }
  parts.push(ground(c, p.skyBottom, p.shadow));
  parts.push(`<polygon points="${f(W * 0.41)},${f(horizon)} ${f(W * 0.59)},${f(horizon)} ${f(W * 0.95)},${f(H)} ${f(W * 0.05)},${f(H)}" fill="${shade(p.skyMid, 1.05)}" fill-opacity=".5"/>`);
  for (let i = 0; i < 7; i += 1) {
    const t = (i + 1) / 7;
    const y = horizon + (H - horizon) * t * t;
    const w = W * (0.04 + 0.14 * t * t);
    for (let k = -2; k <= 2; k += 1) {
      parts.push(`<polygon points="${f(W * 0.5 + k * w * 2 - w * 0.45)},${f(y)} ${f(W * 0.5 + k * w * 2 + w * 0.45)},${f(y)} ${f(W * 0.5 + k * w * 2 + w * 0.6)},${f(y + (H - horizon) * 0.05 * t)} ${f(W * 0.5 + k * w * 2 - w * 0.6)},${f(y + (H - horizon) * 0.05 * t)}" fill="${p.highlight}" fill-opacity="${f(0.1 + 0.06 * t)}"/>`);
    }
  }
  for (let i = 0; i < 6; i += 1) {
    parts.push(puddle(c, c.rng() * W, horizon + (H - horizon) * (0.3 + c.rng() * 0.55), W * (0.04 + c.rng() * 0.07), colors[i % colors.length]));
  }
  parts.push(lamp(c, W * 0.16, H * 0.94, H * 0.38, p.accent, p.glow));
  parts.push(lamp(c, W * 0.84, H * 0.94, H * 0.38, p.accent, p.glow));
  return parts.join("");
}

function paintSnowVillage(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.74, horizon * 0.24, W * 0.05, true));
  parts.push(mountains(c, horizon + 4, horizon * 0.7, mix(p.skyMid, p.skyBottom, 0.4), p.highlight, 5));
  parts.push(mountains(c, horizon + 10, horizon * 0.36, shade(p.skyMid, 1.25), p.highlight, 7));
  parts.push(ground(c, p.highlight, p.skyMid));
  // Frozen pond.
  parts.push(`<ellipse cx="${f(W * 0.5)}" cy="${f(horizon + (H - horizon) * 0.48)}" rx="${f(W * 0.33)}" ry="${f((H - horizon) * 0.14)}" fill="${p.skyBottom}" fill-opacity=".55"/>`);
  parts.push(`<ellipse cx="${f(W * 0.5)}" cy="${f(horizon + (H - horizon) * 0.47)}" rx="${f(W * 0.24)}" ry="${f((H - horizon) * 0.06)}" fill="${p.highlight}" fill-opacity=".28"/>`);
  // Cottages.
  for (const [cx, s] of [[W * 0.19, 1.05], [W * 0.81, 0.9]] as Array<[number, number]>) {
    const bw = W * 0.16 * s;
    const bh = H * 0.2 * s;
    const bottom = horizon + (H - horizon) * 0.2;
    parts.push(`<rect x="${f(cx - bw / 2)}" y="${f(bottom - bh)}" width="${f(bw)}" height="${f(bh)}" fill="${shade(p.skyBottom, 0.62)}" stroke="${shade(p.shadow, 1.6)}" stroke-width="3"/>`);
    parts.push(`<polygon points="${f(cx - bw * 0.62)},${f(bottom - bh)} ${f(cx)},${f(bottom - bh * 1.55)} ${f(cx + bw * 0.62)},${f(bottom - bh)}" fill="${shade(p.skyMid, 0.82)}" stroke="${shade(p.shadow, 1.6)}" stroke-width="3"/>`);
    parts.push(`<polygon points="${f(cx - bw * 0.5)},${f(bottom - bh - 2)} ${f(cx)},${f(bottom - bh * 1.45)} ${f(cx + bw * 0.5)},${f(bottom - bh - 2)}" fill="${p.highlight}" fill-opacity=".86"/>`);
    parts.push(`<rect x="${f(cx - bw * 0.22)}" y="${f(bottom - bh * 0.62)}" width="${f(bw * 0.2)}" height="${f(bh * 0.28)}" fill="${p.glow}" fill-opacity=".9"/><rect x="${f(cx + bw * 0.08)}" y="${f(bottom - bh * 0.62)}" width="${f(bw * 0.2)}" height="${f(bh * 0.28)}" fill="${p.glow}" fill-opacity=".75"/>`);
    parts.push(`<rect x="${f(cx + bw * 0.26)}" y="${f(bottom - bh * 1.5)}" width="${f(bw * 0.1)}" height="${f(bh * 0.42)}" fill="${shade(p.shadow, 1.5)}"/>`);
    for (let s2 = 0; s2 < 3; s2 += 1) {
      parts.push(`<circle cx="${f(cx + bw * 0.34 + s2 * 15)}" cy="${f(bottom - bh * 1.68 - s2 * 22)}" r="${f(12 + s2 * 7)}" fill="${p.highlight}" fill-opacity="${f(0.18 - s2 * 0.04)}"/>`);
    }
  }
  for (let i = 0; i < 11; i += 1) {
    const x = c.rng() * W;
    const y = horizon + (H - horizon) * (0.06 + c.rng() * 0.16);
    const s = H * (0.18 + c.rng() * 0.16);
    parts.push(pineTree(c, x, y, s, shade(p.shadow, 1.5), mix(p.skyMid, "#1d5a58", 0.6), p.highlight));
  }
  for (let i = 0; i < 5; i += 1) {
    parts.push(pineTree(c, W * (0.05 + i * 0.225 + c.rng() * 0.04), H * 0.97, H * (0.38 + c.rng() * 0.1), shade(p.shadow, 1.4), mix(p.skyMid, "#1d5a58", 0.55), p.highlight));
  }
  parts.push(`<ellipse cx="${f(W * 0.5)}" cy="${f(H * 0.965)}" rx="${f(W * 0.07)}" ry="${f(H * 0.045)}" fill="${p.highlight}"/><circle cx="${f(W * 0.5)}" cy="${f(H * 0.905)}" r="${f(H * 0.028)}" fill="${p.highlight}"/><path d="M ${f(W * 0.48)} ${f(H * 0.902)} L ${f(W * 0.5)} ${f(H * 0.897)} L ${f(W * 0.52)} ${f(H * 0.902)}" fill="none" stroke="${p.accent}" stroke-width="5"/>`);
  return parts.join("");
}

function paintFireValley(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(skyline(c, horizon, horizon * 0.16, horizon * 0.34, mix(p.skyMid, p.shadow, 0.5), p.glow, 9, 0.2));
  // Volcano.
  const vx = W * 0.68;
  const vTop = horizon * 0.18;
  parts.push(`<polygon points="${f(vx - W * 0.32)},${f(horizon + 6)} ${f(vx - W * 0.07)},${f(vTop)} ${f(vx + W * 0.07)},${f(vTop + 8)} ${f(vx + W * 0.36)},${f(horizon + 6)}" fill="${shade(p.shadow, 1.6)}"/>`);
  parts.push(`<ellipse cx="${f(vx)}" cy="${f(vTop + 6)}" rx="${f(W * 0.075)}" ry="${f(H * 0.026)}" fill="${p.glow}"/><ellipse cx="${f(vx)}" cy="${f(vTop)}" rx="${f(W * 0.15)}" ry="${f(H * 0.07)}" fill="url(#halo)" opacity=".9"/>`);
  for (let i = 0; i < 4; i += 1) {
    let x = vx + (c.rng() - 0.5) * W * 0.08;
    let y = vTop + 10;
    const path = [`M ${f(x)} ${f(y)}`];
    for (let k = 0; k < 5; k += 1) {
      x += (x < vx ? -1 : 1) * (20 + c.rng() * 36);
      y += (horizon - vTop) * 0.15;
      path.push(`L ${f(x)} ${f(y)}`);
    }
    parts.push(`<path d="${path.join(" ")}" fill="none" stroke="${p.accent}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" opacity=".82"/><path d="${path.join(" ")}" fill="none" stroke="${p.glow}" stroke-width="3" stroke-linecap="round" opacity=".9"/>`);
  }
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Lava river winding to the foreground.
  const lava = `M ${f(W * 0.56)} ${f(horizon)} C ${f(W * 0.38)} ${f(horizon + H * 0.1)} ${f(W * 0.7)} ${f(horizon + H * 0.16)} ${f(W * 0.52)} ${f(horizon + H * 0.25)} S ${f(W * 0.28)} ${f(H * 0.9)} ${f(W * 0.34)} ${f(H)} L ${f(W * 0.66)} ${f(H)} C ${f(W * 0.58)} ${f(H * 0.88)} ${f(W * 0.72)} ${f(H * 0.76)} ${f(W * 0.64)} ${f(horizon + H * 0.25)} S ${f(W * 0.75)} ${f(horizon + H * 0.07)} ${f(W * 0.66)} ${f(horizon)} Z`;
  parts.push(`<path d="${lava}" fill="${p.accent}" fill-opacity=".85"/><path d="${lava}" fill="none" stroke="${p.glow}" stroke-width="4" stroke-opacity=".75"/>`);
  // Rock spires.
  for (let i = 0; i < 6; i += 1) {
    const x = W * (i < 3 ? 0.05 + i * 0.13 : 0.76 + (i - 3) * 0.1);
    const base = horizon + (H - horizon) * (0.22 + c.rng() * 0.2);
    const h = H * (0.16 + c.rng() * 0.18);
    parts.push(`<polygon points="${f(x - 28)},${f(base)} ${f(x - 8)},${f(base - h)} ${f(x + 14)},${f(base - h * 0.88)} ${f(x + 34)},${f(base)}" fill="${shade(p.shadow, 1.45)}" stroke="${shade(p.shadow, 0.8)}" stroke-width="3"/>`);
  }
  // Torii gate on the left.
  const gx = W * 0.2;
  const gy = horizon + (H - horizon) * 0.22;
  parts.push(`<rect x="${f(gx - 78)}" y="${f(gy - H * 0.3)}" width="16" height="${f(H * 0.34)}" fill="${shade(p.accent, 0.62)}"/><rect x="${f(gx + 62)}" y="${f(gy - H * 0.3)}" width="16" height="${f(H * 0.34)}" fill="${shade(p.accent, 0.62)}"/><path d="M ${f(gx - 118)} ${f(gy - H * 0.31)} Q ${f(gx)} ${f(gy - H * 0.35)} ${f(gx + 118)} ${f(gy - H * 0.31)} L ${f(gx + 110)} ${f(gy - H * 0.275)} Q ${f(gx)} ${f(gy - H * 0.305)} ${f(gx - 110)} ${f(gy - H * 0.275)} Z" fill="${p.accent}"/><rect x="${f(gx - 88)}" y="${f(gy - H * 0.24)}" width="176" height="12" fill="${shade(p.accent, 0.72)}"/>`);
  for (let i = 0; i < 24; i += 1) {
    parts.push(`<circle cx="${f(c.rng() * W)}" cy="${f(horizon * (0.35 + c.rng() * 0.6))}" r="${f(1 + c.rng() * 2.2)}" fill="${p.glow}" fill-opacity="${f(0.3 + c.rng() * 0.55)}"/>`);
  }
  return parts.join("");
}

function paintSakuraSchool(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.8, horizon * 0.25, W * 0.045, false));
  parts.push(ridge(c, horizon + 6, horizon * 0.28, mix(p.skyMid, p.skyBottom, 0.58), 5));
  parts.push(ground(c, p.skyBottom, p.skyMid));
  // School building.
  const bx = W * 0.26;
  const bw = W * 0.52;
  const bh = H * 0.36;
  const bottom = horizon + (H - horizon) * 0.16;
  const wall = shade(p.highlight, 0.86);
  parts.push(`<rect x="${f(bx)}" y="${f(bottom - bh)}" width="${f(bw)}" height="${f(bh)}" fill="${wall}" stroke="${shade(p.shadow, 1.4)}" stroke-width="4"/>`);
  parts.push(`<polygon points="${f(bx - 26)},${f(bottom - bh)} ${f(bx + bw * 0.1)},${f(bottom - bh * 1.15)} ${f(bx + bw * 0.9)},${f(bottom - bh * 1.15)} ${f(bx + bw + 26)},${f(bottom - bh)}" fill="${shade(p.skyMid, 0.7)}" stroke="${shade(p.shadow, 1.4)}" stroke-width="4"/>`);
  parts.push(windowRow(bx + bw * 0.05, bottom - bh * 0.9, bw * 0.9, bh * 0.7, 9, 3, p.skyMid, 0.34, c.rng));
  // Clock and entrance.
  parts.push(`<circle cx="${f(bx + bw / 2)}" cy="${f(bottom - bh * 0.96)}" r="${f(H * 0.032)}" fill="${p.highlight}" stroke="${shade(p.shadow, 1.4)}" stroke-width="4"/><line x1="${f(bx + bw / 2)}" y1="${f(bottom - bh * 0.96)}" x2="${f(bx + bw / 2)}" y2="${f(bottom - bh * 0.985)}" stroke="${p.shadow}" stroke-width="3"/><line x1="${f(bx + bw / 2)}" y1="${f(bottom - bh * 0.96)}" x2="${f(bx + bw / 2 + 14)}" y2="${f(bottom - bh * 0.95)}" stroke="${p.shadow}" stroke-width="3"/>`);
  parts.push(`<rect x="${f(bx + bw * 0.43)}" y="${f(bottom - bh * 0.3)}" width="${f(bw * 0.14)}" height="${f(bh * 0.3)}" fill="${shade(p.skyMid, 0.6)}"/><rect x="${f(bx + bw * 0.43)}" y="${f(bottom - bh * 0.34)}" width="${f(bw * 0.14)}" height="10" fill="${p.accent}"/>`);
  // Path to the gate.
  parts.push(`<polygon points="${f(W * 0.47)},${f(bottom)} ${f(W * 0.55)},${f(bottom)} ${f(W * 0.72)},${f(H)} ${f(W * 0.24)},${f(H)}" fill="${shade(p.highlight, 0.72)}" fill-opacity=".86"/>`);
  for (let i = 0; i < 6; i += 1) {
    const t = (i + 0.5) / 6;
    parts.push(`<line x1="${f(W * (0.47 - 0.12 * t))}" y1="${f(bottom + (H - bottom) * t)}" x2="${f(W * (0.56 + 0.12 * t))}" y2="${f(bottom + (H - bottom) * t)}" stroke="${shade(p.shadow, 1.4)}" stroke-opacity=".22" stroke-width="3"/>`);
  }
  // Cherry trees on both sides.
  for (const [tx, s] of [[W * 0.1, 1.1], [W * 0.2, 0.82], [W * 0.9, 1.12], [W * 0.8, 0.86]] as Array<[number, number]>) {
    parts.push(leafyTree(c, tx, H * (0.9 + s * 0.03), H * 0.5 * s, shade(p.shadow, 1.6), "#ffb3d1", "#ffdbe8"));
  }
  // Fence.
  parts.push(`<line x1="0" y1="${f(H * 0.84)}" x2="${f(W)}" y2="${f(H * 0.84)}" stroke="${shade(p.highlight, 0.72)}" stroke-width="6" opacity=".75"/><line x1="0" y1="${f(H * 0.9)}" x2="${f(W)}" y2="${f(H * 0.9)}" stroke="${shade(p.highlight, 0.72)}" stroke-width="6" opacity=".75"/>`);
  return parts.join("");
}

function paintMoonRooftop(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.74, horizon * 0.32, W * 0.1, true));
  parts.push(skyline(c, horizon, horizon * 0.12, horizon * 0.46, mix(p.skyMid, p.shadow, 0.45), p.highlight, 20, 0.42));
  parts.push(skyline(c, horizon + 12, horizon * 0.06, horizon * 0.24, mix(p.skyMid, p.skyBottom, 0.24), p.accent, 14, 0.36));
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Rooftop deck and rail.
  const deck = horizon + (H - horizon) * 0.2;
  parts.push(`<rect x="0" y="${f(deck)}" width="${f(W)}" height="${f(H - deck)}" fill="${shade(p.skyMid, 0.42)}"/><rect x="0" y="${f(deck)}" width="${f(W)}" height="8" fill="${shade(p.skyMid, 0.8)}"/>`);
  for (let i = 0; i < 8; i += 1) {
    const t = (i + 0.6) / 8;
    parts.push(`<line x1="0" y1="${f(deck + (H - deck) * t * t)}" x2="${f(W)}" y2="${f(deck + (H - deck) * t * t)}" stroke="${p.highlight}" stroke-opacity=".08" stroke-width="3"/>`);
  }
  for (let i = 0; i <= 12; i += 1) {
    const x = W * (i / 12);
    parts.push(`<line x1="${f(x)}" y1="${f(deck - H * 0.1)}" x2="${f(x)}" y2="${f(deck)}" stroke="${shade(p.highlight, 0.7)}" stroke-width="4" opacity=".7"/>`);
  }
  parts.push(`<line x1="0" y1="${f(deck - H * 0.1)}" x2="${f(W)}" y2="${f(deck - H * 0.1)}" stroke="${shade(p.highlight, 0.82)}" stroke-width="7" opacity=".85"/><line x1="0" y1="${f(deck - H * 0.055)}" x2="${f(W)}" y2="${f(deck - H * 0.055)}" stroke="${shade(p.highlight, 0.7)}" stroke-width="3" opacity=".6"/>`);
  // Water tower.
  const tx = W * 0.12;
  const ty = deck - H * 0.34;
  parts.push(`<line x1="${f(tx - 44)}" y1="${f(deck)}" x2="${f(tx - 30)}" y2="${f(ty + H * 0.12)}" stroke="${shade(p.shadow, 1.8)}" stroke-width="9"/><line x1="${f(tx + 44)}" y1="${f(deck)}" x2="${f(tx + 30)}" y2="${f(ty + H * 0.12)}" stroke="${shade(p.shadow, 1.8)}" stroke-width="9"/><line x1="${f(tx - 38)}" y1="${f(deck - H * 0.08)}" x2="${f(tx + 30)}" y2="${f(ty + H * 0.18)}" stroke="${shade(p.shadow, 1.8)}" stroke-width="5"/>`);
  parts.push(`<rect x="${f(tx - 52)}" y="${f(ty)}" width="104" height="${f(H * 0.13)}" rx="8" fill="${shade(p.skyMid, 0.62)}" stroke="${shade(p.shadow, 1.5)}" stroke-width="4"/><polygon points="${f(tx - 62)},${f(ty)} ${f(tx)},${f(ty - H * 0.065)} ${f(tx + 62)},${f(ty)}" fill="${shade(p.skyBottom, 0.72)}" stroke="${shade(p.shadow, 1.5)}" stroke-width="4"/><rect x="${f(tx - 52)}" y="${f(ty + H * 0.07)}" width="104" height="6" fill="${shade(p.shadow, 1.8)}"/>`);
  // AC boxes and antenna on the right.
  parts.push(`<rect x="${f(W * 0.82)}" y="${f(deck - H * 0.1)}" width="${f(W * 0.09)}" height="${f(H * 0.1)}" fill="${shade(p.skyMid, 0.7)}" stroke="${shade(p.shadow, 1.6)}" stroke-width="4"/><circle cx="${f(W * 0.865)}" cy="${f(deck - H * 0.05)}" r="${f(H * 0.032)}" fill="none" stroke="${shade(p.shadow, 1.6)}" stroke-width="5"/>`);
  parts.push(`<line x1="${f(W * 0.95)}" y1="${f(deck - H * 0.08)}" x2="${f(W * 0.95)}" y2="${f(deck - H * 0.5)}" stroke="${shade(p.shadow, 1.8)}" stroke-width="5"/><line x1="${f(W * 0.93)}" y1="${f(deck - H * 0.42)}" x2="${f(W * 0.97)}" y2="${f(deck - H * 0.42)}" stroke="${shade(p.shadow, 1.8)}" stroke-width="4"/><line x1="${f(W * 0.935)}" y1="${f(deck - H * 0.36)}" x2="${f(W * 0.965)}" y2="${f(deck - H * 0.36)}" stroke="${shade(p.shadow, 1.8)}" stroke-width="4"/>`);
  // String lights.
  parts.push(`<path d="M ${f(W * 0.2)} ${f(deck - H * 0.3)} Q ${f(W * 0.5)} ${f(deck + H * 0.02)} ${f(W * 0.8)} ${f(deck - H * 0.28)}" fill="none" stroke="${shade(p.shadow, 1.8)}" stroke-width="3"/>`);
  for (let i = 1; i < 12; i += 1) {
    const t = i / 12;
    const x = lerp(W * 0.2, W * 0.8, t);
    const y = lerp(deck - H * 0.3, deck - H * 0.28, t) + Math.sin(Math.PI * t) * H * 0.12;
    parts.push(`<circle cx="${f(x)}" cy="${f(y + 8)}" r="15" fill="${p.glow}" fill-opacity=".16"/><circle cx="${f(x)}" cy="${f(y + 8)}" r="5" fill="${i % 2 ? p.accent : p.glow}"/>`);
  }
  return parts.join("");
}

function paintSkyHarbor(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.78, horizon * 0.26, W * 0.055, false));
  parts.push(ridge(c, horizon - 8, horizon * 0.18, mix(p.skyMid, p.skyBottom, 0.45), 4));
  // Sea band.
  parts.push(`<rect x="0" y="${f(horizon - 4)}" width="${f(W)}" height="${f(H * 0.2)}" fill="${mix(p.skyMid, p.skyBottom, 0.4)}"/>`);
  for (let i = 0; i < 14; i += 1) {
    const y = horizon + 4 + c.rng() * H * 0.17;
    const x = c.rng() * W;
    parts.push(`<path d="M ${f(x)} ${f(y)} q 30 -7 60 0 t 60 0" fill="none" stroke="${p.highlight}" stroke-opacity="${f(0.18 + c.rng() * 0.25)}" stroke-width="3" stroke-linecap="round"/>`);
  }
  parts.push(ground(c, p.skyBottom, p.shadow));
  const deckTop = horizon + (H - horizon) * 0.34;
  // Runway / pier.
  parts.push(`<polygon points="${f(W * 0.38)},${f(horizon + H * 0.12)} ${f(W * 0.56)},${f(horizon + H * 0.12)} ${f(W * 0.96)},${f(H)} ${f(W * 0.04)},${f(H)}" fill="${shade(p.skyBottom, 0.52)}" stroke="${p.highlight}" stroke-opacity=".18" stroke-width="3"/>`);
  for (let i = 0; i < 7; i += 1) {
    const t = (i + 0.5) / 7;
    const y = lerp(horizon + H * 0.13, H * 0.98, t * t);
    const half = W * (0.006 + 0.016 * t);
    parts.push(`<rect x="${f(W * 0.5 - half)}" y="${f(y)}" width="${f(half * 2)}" height="${f(H * 0.025 * (0.4 + t))}" fill="${p.highlight}" fill-opacity="${f(0.55 + t * 0.3)}"/>`);
  }
  // Terminal + control tower.
  const tx = W * 0.1;
  const tb = horizon + (H - horizon) * 0.23;
  parts.push(`<rect x="${f(tx)}" y="${f(tb - H * 0.14)}" width="${f(W * 0.25)}" height="${f(H * 0.14)}" fill="${shade(p.skyMid, 0.72)}" stroke="${shade(p.shadow, 1.5)}" stroke-width="4"/><polygon points="${f(tx - 10)},${f(tb - H * 0.14)} ${f(tx + W * 0.25 + 10)},${f(tb - H * 0.14)} ${f(tx + W * 0.22)},${f(tb - H * 0.19)} ${f(tx + W * 0.02)},${f(tb - H * 0.19)}" fill="${p.skyBottom}"/>`);
  parts.push(windowRow(tx + 14, tb - H * 0.115, W * 0.22, H * 0.08, 8, 1, p.glow, 0.8, c.rng));
  const cx = W * 0.78;
  parts.push(`<rect x="${f(cx - 16)}" y="${f(tb - H * 0.33)}" width="32" height="${f(H * 0.33)}" fill="${shade(p.skyMid, 0.86)}" stroke="${shade(p.shadow, 1.5)}" stroke-width="4"/><rect x="${f(cx - 58)}" y="${f(tb - H * 0.42)}" width="116" height="${f(H * 0.1)}" rx="8" fill="${shade(p.skyBottom, 0.92)}" stroke="${shade(p.shadow, 1.5)}" stroke-width="4"/><rect x="${f(cx - 48)}" y="${f(tb - H * 0.4)}" width="96" height="${f(H * 0.05)}" fill="${p.glow}" fill-opacity=".82"/><line x1="${f(cx)}" y1="${f(tb - H * 0.42)}" x2="${f(cx)}" y2="${f(tb - H * 0.52)}" stroke="${p.highlight}" stroke-width="4"/><circle cx="${f(cx)}" cy="${f(tb - H * 0.525)}" r="6" fill="${p.accent}"/>`);
  // Plane in the sky.
  const px = W * 0.36;
  const py = horizon * 0.36;
  parts.push(`<g transform="translate(${f(px)} ${f(py)}) rotate(-8)"><ellipse cx="0" cy="0" rx="${f(W * 0.075)}" ry="${f(H * 0.02)}" fill="${p.highlight}" fill-opacity=".9"/><polygon points="-8,-4 24,-46 44,-46 26,-2" fill="${shade(p.highlight, 0.88)}"/><polygon points="-8,4 24,46 44,46 26,2" fill="${shade(p.highlight, 0.8)}"/><polygon points="${f(-W * 0.068)},-2 ${f(-W * 0.09)},${f(-H * 0.055)} ${f(-W * 0.058)},${f(-H * 0.015)}" fill="${p.accent}"/><circle cx="${f(W * 0.035)}" cy="-4" r="5" fill="${p.skyMid}"/></g>`);
  parts.push(lamp(c, W * 0.07, H * 0.97, H * 0.32, p.accent, p.glow));
  parts.push(lamp(c, W * 0.93, H * 0.97, H * 0.32, p.accent, p.glow));
  return parts.join("");
}

function paintForest(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.68, horizon * 0.26, W * 0.055, false));
  // Far trunks.
  for (let i = 0; i < 12; i += 1) {
    const x = c.rng() * W;
    parts.push(`<rect x="${f(x)}" y="${f(horizon * 0.3)}" width="${f(14 + c.rng() * 22)}" height="${f(horizon * 0.9)}" fill="${shade(p.skyMid, 0.68)}" fill-opacity=".7"/>`);
  }
  parts.push(ridge(c, horizon + 4, horizon * 0.2, mix(p.skyMid, "#1f5a45", 0.56), 4));
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Winding path.
  parts.push(`<path d="M ${f(W * 0.43)} ${f(horizon + 2)} C ${f(W * 0.36)} ${f(horizon + (H - horizon) * 0.3)} ${f(W * 0.62)} ${f(horizon + (H - horizon) * 0.5)} ${f(W * 0.5)} ${f(H)} L ${f(W * 0.78)} ${f(H)} C ${f(W * 0.68)} ${f(horizon + (H - horizon) * 0.48)} ${f(W * 0.56)} ${f(horizon + (H - horizon) * 0.25)} ${f(W * 0.55)} ${f(horizon + 2)} Z" fill="${shade(p.skyBottom, 1.5)}" fill-opacity=".62"/>`);
  const trees: Array<[number, number, number]> = [
    [0.06, 1.15, 0.72], [0.2, 1.02, 0.55], [0.84, 1.1, 0.7], [0.72, 0.92, 0.5], [0.34, 0.9, 0.4], [0.64, 0.88, 0.38],
  ];
  for (const [fx, gy, s] of trees) {
    const x = W * fx;
    const base = H * gy;
    const size = H * s;
    parts.push(`<path d="M ${f(x - size * 0.055)} ${f(base)} Q ${f(x - size * 0.02)} ${f(base - size * 0.4)} ${f(x - size * 0.045)} ${f(base - size)} L ${f(x + size * 0.045)} ${f(base - size)} Q ${f(x + size * 0.03)} ${f(base - size * 0.4)} ${f(x + size * 0.06)} ${f(base)} Z" fill="${shade(p.shadow, 1.65)}"/>`);
    for (let k = 0; k < 7; k += 1) {
      parts.push(`<circle cx="${f(x + (c.rng() - 0.5) * size * 0.85)}" cy="${f(base - size * (0.8 + c.rng() * 0.22))}" r="${f(size * (0.18 + c.rng() * 0.14))}" fill="${k % 2 ? mix(p.skyMid, "#2e8b57", 0.55) : mix(p.skyBottom, "#3fa36b", 0.5)}" fill-opacity=".92"/>`);
    }
  }
  // Ferns and glowing mushrooms.
  for (let i = 0; i < 18; i += 1) {
    const x = c.rng() * W;
    const y = horizon + (H - horizon) * (0.28 + c.rng() * 0.68);
    parts.push(`<path d="M ${f(x)} ${f(y)} q -18 -20 -32 -12 M ${f(x)} ${f(y)} q -8 -28 -22 -30 M ${f(x)} ${f(y)} q 12 -24 28 -24 M ${f(x)} ${f(y)} q 18 -14 32 -6" fill="none" stroke="${mix(p.skyMid, "#2e8b57", 0.5)}" stroke-width="4" stroke-linecap="round" opacity=".8"/>`);
  }
  for (let i = 0; i < 12; i += 1) {
    const x = W * (0.08 + c.rng() * 0.86);
    const y = H * (0.62 + c.rng() * 0.3);
    parts.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(22 + c.rng() * 20)}" fill="${p.glow}" fill-opacity=".07"/><rect x="${f(x - 3)}" y="${f(y)}" width="6" height="16" fill="${p.highlight}" fill-opacity=".6"/><ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(12 + c.rng() * 9)}" ry="${f(7 + c.rng() * 4)}" fill="${p.glow}" fill-opacity=".86"/>`);
  }
  return parts.join("");
}

function paintSpaceStation(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(stars(c, H, 170));
  // Ringed planet.
  const px = W * 0.72;
  const py = horizon * 0.36;
  const pr = W * 0.13;
  parts.push(`<ellipse cx="${f(px)}" cy="${f(py)}" rx="${f(pr * 1.9)}" ry="${f(pr * 0.42)}" fill="none" stroke="${p.accent}" stroke-opacity=".45" stroke-width="12" transform="rotate(-18 ${f(px)} ${f(py)})"/>`);
  parts.push(`<circle cx="${f(px)}" cy="${f(py)}" r="${f(pr)}" fill="${mix(p.skyBottom, p.accent, 0.4)}"/><circle cx="${f(px)}" cy="${f(py)}" r="${f(pr)}" fill="url(#planetShade)"/>`);
  for (let i = 0; i < 5; i += 1) {
    const yy = py - pr * 0.65 + i * pr * 0.3;
    parts.push(`<path d="M ${f(px - pr * 0.94)} ${f(yy)} Q ${f(px)} ${f(yy + 26)} ${f(px + pr * 0.94)} ${f(yy)}" fill="none" stroke="${p.highlight}" stroke-opacity=".22" stroke-width="${f(pr * 0.07)}"/>`);
  }
  parts.push(`<ellipse cx="${f(px)}" cy="${f(py)}" rx="${f(pr * 1.9)}" ry="${f(pr * 0.42)}" fill="none" stroke="${p.highlight}" stroke-opacity=".6" stroke-width="6" stroke-dasharray="${f(pr * 1.6)} ${f(pr * 2.1)}" transform="rotate(-18 ${f(px)} ${f(py)})"/>`);
  // Distant station arches.
  parts.push(`<path d="M ${f(-W * 0.08)} ${f(horizon * 0.58)} Q ${f(W * 0.2)} ${f(horizon * 0.3)} ${f(W * 0.42)} ${f(horizon * 0.5)}" fill="none" stroke="${shade(p.skyMid, 2.2)}" stroke-width="${f(H * 0.032)}" opacity=".8"/><path d="M ${f(W * 0.58)} ${f(horizon * 0.5)} Q ${f(W * 0.84)} ${f(horizon * 0.32)} ${f(W * 1.08)} ${f(horizon * 0.58)}" fill="none" stroke="${shade(p.skyMid, 2.2)}" stroke-width="${f(H * 0.026)}" opacity=".6"/>`);
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Deck.
  parts.push(`<polygon points="${f(W * 0.18)},${f(horizon + H * 0.06)} ${f(W * 0.82)},${f(horizon + H * 0.06)} ${f(W * 0.96)},${f(H)} ${f(W * 0.04)},${f(H)}" fill="${shade(p.skyMid, 0.42)}" stroke="${p.accent}" stroke-opacity=".35" stroke-width="4"/>`);
  for (let i = 1; i < 8; i += 1) {
    const t = i / 8;
    parts.push(`<line x1="${f(W * (0.18 - 0.14 * t))}" y1="${f(horizon + H * 0.06 + (H - horizon - H * 0.06) * t)}" x2="${f(W * (0.82 + 0.14 * t))}" y2="${f(horizon + H * 0.06 + (H - horizon - H * 0.06) * t)}" stroke="${p.accent}" stroke-opacity=".22" stroke-width="3"/>`);
  }
  for (let i = 0; i <= 6; i += 1) {
    const t = i / 6;
    parts.push(`<line x1="${f(lerp(W * 0.5, W * 0.18, Math.abs(t * 2 - 1)))}" y1="${f(horizon + H * 0.06)}" x2="${f(lerp(W * 0.5, W * 0.04, Math.abs(t * 2 - 1)))}" y2="${f(H)}" stroke="${p.accent}" stroke-opacity=".24" stroke-width="3"/>`);
  }
  // Railing and holographic pillars.
  parts.push(`<line x1="${f(W * 0.18)}" y1="${f(horizon + H * 0.06 - H * 0.07)}" x2="${f(W * 0.82)}" y2="${f(horizon + H * 0.06 - H * 0.07)}" stroke="${p.highlight}" stroke-opacity=".55" stroke-width="5"/>`);
  for (const x of [W * 0.18, W * 0.32, W * 0.68, W * 0.82]) {
    parts.push(`<rect x="${f(x - 5)}" y="${f(horizon + H * 0.06 - H * 0.1)}" width="10" height="${f(H * 0.1)}" fill="${shade(p.skyMid, 1.8)}"/><circle cx="${f(x)}" cy="${f(horizon + H * 0.06 - H * 0.1)}" r="7" fill="${p.glow}"/>`);
  }
  return parts.join("");
}

function paintDesertRuins(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.72, horizon * 0.38, W * 0.085, false));
  parts.push(ridge(c, horizon + 6, horizon * 0.22, mix(p.skyMid, p.skyBottom, 0.35), 4));
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Dunes.
  parts.push(`<path d="M 0 ${f(horizon + H * 0.1)} Q ${f(W * 0.24)} ${f(horizon - H * 0.02)} ${f(W * 0.5)} ${f(horizon + H * 0.12)} T ${f(W)} ${f(horizon + H * 0.07)} L ${f(W)} ${f(H)} L 0 ${f(H)} Z" fill="${shade(p.skyBottom, 0.76)}"/>`);
  parts.push(`<path d="M 0 ${f(H * 0.8)} Q ${f(W * 0.3)} ${f(H * 0.68)} ${f(W * 0.56)} ${f(H * 0.84)} T ${f(W)} ${f(H * 0.78)} L ${f(W)} ${f(H)} L 0 ${f(H)} Z" fill="${shade(p.shadow, 1.55)}"/>`);
  // Ruined arch and columns.
  const ax = W * 0.3;
  const ab = horizon + (H - horizon) * 0.28;
  const ah = H * 0.3;
  parts.push(`<rect x="${f(ax - 90)}" y="${f(ab - ah)}" width="42" height="${f(ah)}" fill="${shade(p.skyBottom, 0.58)}" stroke="${shade(p.shadow, 0.9)}" stroke-width="4"/><rect x="${f(ax + 52)}" y="${f(ab - ah)}" width="42" height="${f(ah)}" fill="${shade(p.skyBottom, 0.58)}" stroke="${shade(p.shadow, 0.9)}" stroke-width="4"/>`);
  parts.push(`<path d="M ${f(ax - 98)} ${f(ab - ah)} Q ${f(ax + 2)} ${f(ab - ah - 96)} ${f(ax + 102)} ${f(ab - ah)} L ${f(ax + 102)} ${f(ab - ah - 34)} Q ${f(ax + 2)} ${f(ab - ah - 130)} ${f(ax - 98)} ${f(ab - ah - 34)} Z" fill="${shade(p.skyBottom, 0.66)}" stroke="${shade(p.shadow, 0.9)}" stroke-width="4"/>`);
  for (let i = 0; i < 5; i += 1) {
    parts.push(`<line x1="${f(ax - 70 + i * 34)}" y1="${f(ab - ah)}" x2="${f(ax - 70 + i * 34)}" y2="${f(ab - ah * 0.25)}" stroke="${shade(p.shadow, 1.2)}" stroke-opacity=".4" stroke-width="3"/>`);
  }
  // Obelisks.
  for (const [fx, s] of [[0.66, 1], [0.82, 0.68], [0.1, 0.72]] as Array<[number, number]>) {
    const x = W * fx;
    const base = horizon + (H - horizon) * 0.25;
    const h = H * 0.34 * s;
    parts.push(`<polygon points="${f(x - 26 * s)},${f(base)} ${f(x - 14 * s)},${f(base - h)} ${f(x)},${f(base - h - 24 * s)} ${f(x + 14 * s)},${f(base - h)} ${f(x + 26 * s)},${f(base)}" fill="${shade(p.skyBottom, 0.62)}" stroke="${shade(p.shadow, 0.9)}" stroke-width="4"/><line x1="${f(x)}" y1="${f(base - h * 0.86)}" x2="${f(x)}" y2="${f(base - h * 0.2)}" stroke="${p.glow}" stroke-opacity=".5" stroke-width="3"/>`);
  }
  // Sand ripples.
  for (let i = 0; i < 10; i += 1) {
    const y = H * (0.72 + c.rng() * 0.24);
    const x = c.rng() * W;
    parts.push(`<path d="M ${f(x)} ${f(y)} q 40 -10 80 0 t 80 0" fill="none" stroke="${p.highlight}" stroke-opacity=".12" stroke-width="3"/>`);
  }
  return parts.join("");
}

function paintTrainingDojo(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(mountains(c, horizon + 8, horizon * 0.6, mix(p.skyMid, p.shadow, 0.35), p.highlight, 5));
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Dojo hall.
  const bx = W * 0.28;
  const bw = W * 0.44;
  const base = horizon + (H - horizon) * 0.14;
  const bh = H * 0.32;
  parts.push(`<rect x="${f(bx)}" y="${f(base - bh)}" width="${f(bw)}" height="${f(bh)}" fill="${shade(p.accent, 0.6)}" stroke="${shade(p.shadow, 0.9)}" stroke-width="5"/>`);
  parts.push(`<polygon points="${f(bx - 68)},${f(base - bh)} ${f(bx + bw * 0.08)},${f(base - bh * 1.26)} ${f(bx + bw * 0.92)},${f(base - bh * 1.26)} ${f(bx + bw + 68)},${f(base - bh)}" fill="${shade(p.shadow, 1.7)}" stroke="${shade(p.shadow, 0.8)}" stroke-width="5"/><polygon points="${f(bx - 30)},${f(base - bh - 2)} ${f(bx + bw * 0.12)},${f(base - bh * 1.18)} ${f(bx + bw * 0.88)},${f(base - bh * 1.18)} ${f(bx + bw + 30)},${f(base - bh - 2)}" fill="${shade(p.accent, 0.8)}"/>`);
  for (let i = 0; i < 4; i += 1) {
    const px = bx + bw * (i / 3.2 + 0.05);
    parts.push(`<rect x="${f(px)}" y="${f(base - bh)}" width="${f(bw * 0.035)}" height="${f(bh)}" fill="${shade(p.shadow, 0.85)}" opacity=".75"/>`);
  }
  parts.push(`<rect x="${f(bx + bw * 0.3)}" y="${f(base - bh * 0.74)}" width="${f(bw * 0.4)}" height="${f(bh * 0.46)}" fill="${p.glow}" fill-opacity=".74"/>`);
  for (let i = 1; i < 4; i += 1) parts.push(`<line x1="${f(bx + bw * (0.3 + i * 0.1))}" y1="${f(base - bh * 0.74)}" x2="${f(bx + bw * (0.3 + i * 0.1))}" y2="${f(base - bh * 0.28)}" stroke="${shade(p.shadow, 0.9)}" stroke-width="5"/>`);
  parts.push(`<rect x="${f(bx + bw * 0.44)}" y="${f(base - bh * 0.25)}" width="${f(bw * 0.12)}" height="${f(bh * 0.25)}" fill="${shade(p.shadow, 1.1)}"/>`);
  // Banner and lanterns.
  parts.push(`<rect x="${f(bx + bw * 0.5 - 22)}" y="${f(base - bh * 1.07)}" width="44" height="${f(H * 0.15)}" fill="${p.accent}" stroke="${shade(p.shadow, 0.9)}" stroke-width="4"/><circle cx="${f(bx + bw * 0.5)}" cy="${f(base - bh * 1.02)}" r="${f(H * 0.024)}" fill="none" stroke="${p.glow}" stroke-width="5"/>`);
  for (const lx of [bx + bw * 0.14, bx + bw * 0.86]) {
    parts.push(`<line x1="${f(lx)}" y1="${f(base - bh * 1.06)}" x2="${f(lx)}" y2="${f(base - bh * 0.88)}" stroke="${shade(p.shadow, 0.9)}" stroke-width="3"/><ellipse cx="${f(lx)}" cy="${f(base - bh * 0.84)}" rx="${f(H * 0.022)}" ry="${f(H * 0.032)}" fill="${p.glow}"/><circle cx="${f(lx)}" cy="${f(base - bh * 0.84)}" r="${f(H * 0.08)}" fill="${p.glow}" fill-opacity=".12"/>`);
  }
  // Courtyard stones and bamboo.
  for (let i = 0; i < 8; i += 1) {
    const t = (i + 0.5) / 8;
    const y = base + (H - base) * t * t;
    parts.push(`<line x1="${f(W * (0.2 - 0.16 * t))}" y1="${f(y)}" x2="${f(W * (0.8 + 0.16 * t))}" y2="${f(y)}" stroke="${p.highlight}" stroke-opacity=".12" stroke-width="4"/>`);
  }
  for (let i = 0; i < 6; i += 1) {
    const x = W * (i < 3 ? 0.05 + i * 0.045 : 0.86 + (i - 3) * 0.04);
    const h = H * (0.42 + c.rng() * 0.26);
    parts.push(`<line x1="${f(x)}" y1="${f(H * 0.95)}" x2="${f(x + 14)}" y2="${f(H * 0.95 - h)}" stroke="#5f8f4e" stroke-width="8" stroke-linecap="round"/><line x1="${f(x + 2)}" y1="${f(H * 0.95 - h * 0.4)}" x2="${f(x + 10)}" y2="${f(H * 0.95 - h * 0.4)}" stroke="${p.highlight}" stroke-opacity=".4" stroke-width="3"/>`);
  }
  return parts.join("");
}

function paintMeadowHill(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.76, horizon * 0.3, W * 0.06, false));
  parts.push(ridge(c, horizon + 8, horizon * 0.34, mix(p.skyMid, p.skyBottom, 0.62), 4));
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Rolling hills.
  parts.push(`<path d="M 0 ${f(horizon + H * 0.12)} Q ${f(W * 0.25)} ${f(horizon - H * 0.04)} ${f(W * 0.52)} ${f(horizon + H * 0.14)} T ${f(W)} ${f(horizon + H * 0.08)} L ${f(W)} ${f(H)} L 0 ${f(H)} Z" fill="${shade(p.skyBottom, 0.72)}"/>`);
  parts.push(`<path d="M 0 ${f(H * 0.76)} Q ${f(W * 0.28)} ${f(H * 0.62)} ${f(W * 0.6)} ${f(H * 0.8)} T ${f(W)} ${f(H * 0.74)} L ${f(W)} ${f(H)} L 0 ${f(H)} Z" fill="${shade(p.skyBottom, 0.56)}"/>`);
  // Winding path.
  parts.push(`<path d="M ${f(W * 0.54)} ${f(horizon + H * 0.14)} C ${f(W * 0.42)} ${f(H * 0.58)} ${f(W * 0.62)} ${f(H * 0.68)} ${f(W * 0.48)} ${f(H)} L ${f(W * 0.62)} ${f(H)} C ${f(W * 0.72)} ${f(H * 0.68)} ${f(W * 0.52)} ${f(H * 0.56)} ${f(W * 0.57)} ${f(horizon + H * 0.14)} Z" fill="${shade(p.highlight, 0.78)}" fill-opacity=".74"/>`);
  // Windmill on the hill.
  const mx = W * 0.19;
  const my = horizon + H * 0.02;
  const mh = H * 0.3;
  parts.push(`<polygon points="${f(mx - 32)},${f(my)} ${f(mx - 17)},${f(my - mh)} ${f(mx + 17)},${f(my - mh)} ${f(mx + 32)},${f(my)}" fill="${shade(p.highlight, 0.8)}" stroke="${shade(p.shadow, 1.4)}" stroke-width="4"/><polygon points="${f(mx - 24)},${f(my - mh)} ${f(mx)},${f(my - mh - 32)} ${f(mx + 24)},${f(my - mh)}" fill="${p.accent}" stroke="${shade(p.shadow, 1.4)}" stroke-width="4"/>`);
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + 0.35;
    const ex = mx + Math.cos(a) * H * 0.15;
    const ey = my - mh + Math.sin(a) * H * 0.15;
    parts.push(`<line x1="${f(mx)}" y1="${f(my - mh)}" x2="${f(ex)}" y2="${f(ey)}" stroke="${shade(p.shadow, 1.5)}" stroke-width="6"/><rect x="${f(ex - 30)}" y="${f(ey - 16)}" width="42" height="24" rx="3" fill="${p.highlight}" fill-opacity=".8" transform="rotate(${f((a * 180) / Math.PI)} ${f(ex)} ${f(ey)})"/>`);
  }
  parts.push(`<circle cx="${f(mx)}" cy="${f(my - mh)}" r="9" fill="${p.accent}"/>`);
  // Flowers and grass in the foreground.
  for (let i = 0; i < 46; i += 1) {
    const x = c.rng() * W;
    const y = H * (0.68 + c.rng() * 0.3);
    const col = [p.accent, p.highlight, "#ffb3d1", "#ffe08a"][i % 4];
    const s = 4 + c.rng() * 5;
    parts.push(`<line x1="${f(x)}" y1="${f(y + s * 3)}" x2="${f(x)}" y2="${f(y)}" stroke="${shade(p.skyBottom, 0.5)}" stroke-width="2"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(s)}" fill="${col}" fill-opacity=".88"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 0.35)}" fill="${p.glow}"/>`);
  }
  // Birds.
  for (let i = 0; i < 3; i += 1) {
    const bx = W * (0.4 + i * 0.07);
    const by = horizon * (0.3 + i * 0.07);
    parts.push(`<path d="M ${f(bx - 14)} ${f(by)} q 7 -9 14 0 q 7 -9 14 0" fill="none" stroke="${shade(p.shadow, 1.4)}" stroke-width="3" stroke-linecap="round" opacity=".7"/>`);
  }
  return parts.join("");
}

function paintSunnyPark(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.78, horizon * 0.28, W * 0.06, false));
  parts.push(ridge(c, horizon + 8, horizon * 0.3, mix(p.skyMid, p.skyBottom, 0.62), 4));
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Bright green lawn band.
  parts.push(`<path d="M 0 ${f(horizon + H * 0.08)} Q ${f(W * 0.3)} ${f(horizon + H * 0.02)} ${f(W * 0.6)} ${f(horizon + H * 0.1)} T ${f(W)} ${f(horizon + H * 0.06)} L ${f(W)} ${f(H)} L 0 ${f(H)} Z" fill="#4fae4a"/>`);
  // Winding park path.
  parts.push(`<path d="M ${f(W * 0.5)} ${f(horizon + H * 0.1)} C ${f(W * 0.36)} ${f(H * 0.58)} ${f(W * 0.64)} ${f(H * 0.7)} ${f(W * 0.42)} ${f(H)} L ${f(W * 0.66)} ${f(H)} C ${f(W * 0.8)} ${f(H * 0.7)} ${f(W * 0.54)} ${f(H * 0.56)} ${f(W * 0.54)} ${f(horizon + H * 0.1)} Z" fill="${shade(p.highlight, 0.82)}" fill-opacity=".8"/>`);
  // Round cartoon trees left and right.
  const trees: Array<[number, number, number]> = [[0.12, 0.95, 1], [0.26, 0.78, 0.72], [0.86, 0.92, 0.95], [0.72, 0.74, 0.66], [0.06, 0.7, 0.6]];
  for (const [fx, fs, s] of trees) {
    const tx = W * fx;
    const base = horizon + (H - horizon) * 0.3 * fs + H * 0.02;
    const th = H * 0.2 * s;
    const tr = H * 0.13 * s;
    parts.push(`<rect x="${f(tx - 10 * s)}" y="${f(base - th)}" width="${f(20 * s)}" height="${f(th)}" fill="#8a5a36" stroke="${shade(p.shadow, 0.9)}" stroke-width="4"/>`);
    parts.push(`<circle cx="${f(tx)}" cy="${f(base - th - tr * 0.55)}" r="${f(tr)}" fill="#3f9e4a" stroke="${shade(p.shadow, 0.85)}" stroke-width="4"/>`);
    parts.push(`<circle cx="${f(tx - tr * 0.6)}" cy="${f(base - th - tr * 0.2)}" r="${f(tr * 0.62)}" fill="#58b85a"/>`);
    parts.push(`<circle cx="${f(tx + tr * 0.55)}" cy="${f(base - th - tr * 0.9)}" r="${f(tr * 0.5)}" fill="#7fd06a"/>`);
  }
  // Park bench beside the path.
  const bx = W * 0.3;
  const by = H * 0.76;
  parts.push(`<rect x="${f(bx - 70)}" y="${f(by - 34)}" width="140" height="18" rx="5" fill="#c98a4a" stroke="${shade(p.shadow, 1.2)}" stroke-width="4"/><rect x="${f(bx - 70)}" y="${f(by - 78)}" width="140" height="16" rx="5" fill="#d99a58" stroke="${shade(p.shadow, 1.2)}" stroke-width="4"/><rect x="${f(bx - 62)}" y="${f(by - 62)}" width="12" height="34" fill="#a86a36"/><rect x="${f(bx + 50)}" y="${f(by - 62)}" width="12" height="34" fill="#a86a36"/><rect x="${f(bx - 66)}" y="${f(by - 16)}" width="12" height="34" fill="#8a5a36"/><rect x="${f(bx + 54)}" y="${f(by - 16)}" width="12" height="34" fill="#8a5a36"/>`);
  // Flowers and grass tufts.
  for (let i = 0; i < 40; i += 1) {
    const x = c.rng() * W;
    const y = H * (0.68 + c.rng() * 0.3);
    const col = [p.accent, p.highlight, "#ffb3d1", "#ffe08a"][i % 4];
    const s = 4 + c.rng() * 5;
    parts.push(`<line x1="${f(x)}" y1="${f(y + s * 3)}" x2="${f(x)}" y2="${f(y)}" stroke="${shade("#3f9e4a", 0.6)}" stroke-width="2"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(s)}" fill="${col}" fill-opacity=".9"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 0.35)}" fill="${p.glow}"/>`);
  }
  // Birds in the blue sky.
  for (let i = 0; i < 3; i += 1) {
    const bx2 = W * (0.36 + i * 0.08);
    const by2 = horizon * (0.28 + i * 0.07);
    parts.push(`<path d="M ${f(bx2 - 14)} ${f(by2)} q 7 -9 14 0 q 7 -9 14 0" fill="none" stroke="${shade(p.shadow, 1.4)}" stroke-width="3" stroke-linecap="round" opacity=".7"/>`);
  }
  return parts.join("");
}

type ArenaEnvKey =
  | "arena"
  | "arenaIce"
  | "arenaFire"
  | "arenaStorm"
  | "arenaSky"
  | "arenaJungle"
  | "arenaCrystal"
  | "arenaMoon"
  | "arenaDesert";

interface ArenaTheme {
  stoneLight: string;
  stoneMid: string;
  stoneDark: string;
  stoneInk: string;
  sand: string;
  sandDark: string;
  bannerA: string;
  bannerB: string;
  gold: string;
  flameOuter: string;
  flameInner: string;
  before: (c: Ctx, parts: string[]) => void;
  after: (c: Ctx, parts: string[]) => void;
}

const noArenaExtra = () => {};

const ARENA_THEMES: Record<ArenaEnvKey, ArenaTheme> = {
  arena: {
    stoneLight: "#e2c08d",
    stoneMid: "#c19462",
    stoneDark: "#8a6040",
    stoneInk: "#4a3122",
    sand: "#efd49a",
    sandDark: "#d9b87a",
    bannerA: "#d63a32",
    bannerB: "#2f6fd0",
    gold: "#ffd34d",
    flameOuter: "#ff7a1f",
    flameInner: "#ffe066",
    before: noArenaExtra,
    after: noArenaExtra,
  },
  arenaIce: {
    stoneLight: "#eaf6ff",
    stoneMid: "#b7d9ef",
    stoneDark: "#6f9cc4",
    stoneInk: "#1d3a5c",
    sand: "#e8f5ff",
    sandDark: "#b9dcf5",
    bannerA: "#2f8fe0",
    bannerB: "#7fe0ff",
    gold: "#dff4ff",
    flameOuter: "#5fd0ff",
    flameInner: "#eafcff",
    before: noArenaExtra,
    after: (c, parts) => {
      const { W, H, horizon } = c;
      // Icicles hanging from the top rim of the stands.
      for (let i = 0; i < 13; i += 1) {
        const x = W * (0.06 + i * 0.073);
        const y = horizon - H * 0.5 + Math.abs(i - 6) * H * 0.009;
        const len = H * (0.045 + ((i * 7) % 5) * 0.016);
        parts.push(`<path d="M ${f(x - 13)} ${f(y)} L ${f(x + 13)} ${f(y)} L ${f(x)} ${f(y + len)} Z" fill="#dff4ff" stroke="#255a86" stroke-width="3" stroke-linejoin="round"/>`);
      }
      // Snow banks in both bottom corners.
      parts.push(`<path d="M 0 ${f(H)} L 0 ${f(horizon + H * 0.17)} Q ${f(W * 0.12)} ${f(horizon + H * 0.1)} ${f(W * 0.24)} ${f(H)} Z" fill="#f2fbff" stroke="#255a86" stroke-width="4"/>`);
      parts.push(`<path d="M ${f(W)} ${f(H)} L ${f(W)} ${f(horizon + H * 0.17)} Q ${f(W * 0.88)} ${f(horizon + H * 0.1)} ${f(W * 0.76)} ${f(H)} Z" fill="#f2fbff" stroke="#255a86" stroke-width="4"/>`);
      // Frost sparkles on the ice floor.
      for (let i = 0; i < 26; i += 1) {
        const x = c.rng() * W;
        const y = horizon + c.rng() * H * 0.36;
        parts.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(2 + c.rng() * 3)}" fill="#ffffff" opacity=".8"/>`);
      }
    },
  },
  arenaFire: {
    stoneLight: "#d9a066",
    stoneMid: "#8f4a2c",
    stoneDark: "#4d2418",
    stoneInk: "#1f0d08",
    sand: "#e8b06a",
    sandDark: "#a8623a",
    bannerA: "#d63a32",
    bannerB: "#ff8a2f",
    gold: "#ffd34d",
    flameOuter: "#ff5a1f",
    flameInner: "#ffe066",
    before: noArenaExtra,
    after: (c, parts) => {
      const { W, H, horizon } = c;
      // Glowing lava cracks across the fighting floor.
      for (let i = 0; i < 6; i += 1) {
        const x = W * (0.05 + i * 0.17);
        const y = horizon + H * (0.1 + (i % 3) * 0.09);
        const d = `M ${f(x)} ${f(y)} l ${f(W * 0.05)} ${f(H * 0.03)} l ${f(W * 0.03)} ${f(-H * 0.02)} l ${f(W * 0.05)} ${f(H * 0.035)}`;
        parts.push(`<path d="${d}" fill="none" stroke="#ff7a1f" stroke-width="8" stroke-linecap="round" opacity=".9"/>`);
        parts.push(`<path d="${d}" fill="none" stroke="#ffe066" stroke-width="3" stroke-linecap="round"/>`);
      }
      // Floating embers and sparks in the air.
      for (let i = 0; i < 44; i += 1) {
        const x = c.rng() * W;
        const y = horizon * (0.15 + c.rng() * 0.85);
        parts.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(2 + c.rng() * 3.5)}" fill="${i % 2 === 0 ? "#ff7a1f" : "#ffe066"}" opacity="${f(0.5 + c.rng() * 0.45)}"/>`);
      }
    },
  },
  arenaStorm: {
    stoneLight: "#c9bcff",
    stoneMid: "#5a4a9a",
    stoneDark: "#2a1e55",
    stoneInk: "#0e0824",
    sand: "#b9aee6",
    sandDark: "#7c6cc4",
    bannerA: "#b89cff",
    bannerB: "#ffe066",
    gold: "#ffe066",
    flameOuter: "#b89cff",
    flameInner: "#ffffff",
    before: (c, parts) => {
      const { W, H, horizon } = c;
      // Forked lightning bolts across the dark sky.
      for (const [fx, fl] of [[0.2, 1], [0.8, 0.78]] as const) {
        let x = W * fx;
        let y = H * 0.05;
        const pts: Array<[number, number]> = [];
        for (let i = 0; i < 6; i += 1) {
          pts.push([x, y]);
          x += (i % 2 === 0 ? 1 : -1) * W * 0.03 * fl;
          y += (horizon * 0.62 - H * 0.05) / 6;
        }
        const d = `M ${pts.map((q) => `${f(q[0])} ${f(q[1])}`).join(" L ")}`;
        parts.push(`<path d="${d}" fill="none" stroke="#ffffff" stroke-width="${f(10 * fl)}" stroke-linejoin="round"/>`);
        parts.push(`<path d="${d}" fill="none" stroke="#ffe066" stroke-width="${f(4 * fl)}" stroke-linejoin="round"/>`);
      }
    },
    after: (c, parts) => {
      const { W, H, horizon } = c;
      // Little sparks jumping on the stone floor.
      for (let i = 0; i < 20; i += 1) {
        const x = c.rng() * W;
        const y = horizon + c.rng() * H * 0.34;
        parts.push(`<path d="M ${f(x)} ${f(y)} l 10 -8 l -6 12 l 12 -6" fill="none" stroke="#ffe066" stroke-width="3" stroke-linecap="round" opacity=".85"/>`);
      }
    },
  },
  arenaSky: {
    stoneLight: "#ffffff",
    stoneMid: "#dfe9f5",
    stoneDark: "#a9c2dc",
    stoneInk: "#3a506e",
    sand: "#fdf6e3",
    sandDark: "#e8dcc0",
    bannerA: "#4fc3f7",
    bannerB: "#ffffff",
    gold: "#ffd34d",
    flameOuter: "#ffd34d",
    flameInner: "#fff6cf",
    before: (c, parts) => {
      const { W, H } = c;
      // Big fluffy clouds floating behind the arena.
      parts.push(cloud(W * 0.16, H * 0.18, W * 0.28, "#ffffff", 0.9));
      parts.push(cloud(W * 0.84, H * 0.22, W * 0.26, "#ffffff", 0.85));
      parts.push(cloud(W * 0.5, H * 0.1, W * 0.2, "#ffffff", 0.75));
    },
    after: (c, parts) => {
      const { W, H, horizon } = c;
      // Clouds drifting in front of the lower corners, like a floating sky arena.
      parts.push(cloud(W * 0.06, horizon + H * 0.24, W * 0.26, "#ffffff", 0.6));
      parts.push(cloud(W * 0.94, horizon + H * 0.28, W * 0.24, "#ffffff", 0.55));
      // Curling wind ribbons on both sides.
      for (let i = 0; i < 5; i += 1) {
        const y = horizon * (0.32 + i * 0.1);
        parts.push(`<path d="M ${f(W * 0.03)} ${f(y)} q ${f(W * 0.08)} ${f(-H * 0.05)} ${f(W * 0.17)} 0" fill="none" stroke="#ffffff" stroke-width="4" opacity=".55" stroke-linecap="round"/>`);
        parts.push(`<path d="M ${f(W * 0.8)} ${f(y)} q ${f(W * 0.08)} ${f(-H * 0.05)} ${f(W * 0.17)} 0" fill="none" stroke="#ffffff" stroke-width="4" opacity=".55" stroke-linecap="round"/>`);
      }
    },
  },
  arenaJungle: {
    stoneLight: "#d6dba0",
    stoneMid: "#8f9a5a",
    stoneDark: "#4f5e2c",
    stoneInk: "#1f2a12",
    sand: "#d9c78f",
    sandDark: "#b09a63",
    bannerA: "#2f9a6a",
    bannerB: "#e07a2f",
    gold: "#ffd34d",
    flameOuter: "#8fe06f",
    flameInner: "#f2ffd0",
    before: noArenaExtra,
    after: (c, parts) => {
      const { W, H, horizon } = c;
      // Hanging vines with leaves along the top of the stands.
      for (let i = 0; i < 9; i += 1) {
        const x = W * (0.06 + i * 0.11);
        const y0 = horizon - H * 0.54;
        const len = H * (0.1 + ((i * 5) % 4) * 0.045);
        parts.push(`<path d="M ${f(x)} ${f(y0)} q ${f(W * 0.014)} ${f(len * 0.5)} 0 ${f(len)}" fill="none" stroke="#2f7d3a" stroke-width="6" stroke-linecap="round"/>`);
        for (let j = 1; j <= 3; j += 1) {
          const ly = y0 + (len * j) / 3;
          parts.push(`<ellipse cx="${f(x + (j % 2 === 0 ? W * 0.016 : -W * 0.016))}" cy="${f(ly)}" rx="${f(W * 0.019)}" ry="${f(H * 0.015)}" fill="#5fbf4f" stroke="#1f4f24" stroke-width="2.5"/>`);
        }
      }
      // Moss patches on the stone floor.
      for (let i = 0; i < 16; i += 1) {
        const x = c.rng() * W;
        const y = horizon + c.rng() * H * 0.32;
        parts.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(12 + c.rng() * 16)}" ry="${f(6 + c.rng() * 7)}" fill="#5fae4a" opacity=".5"/>`);
      }
    },
  },
  arenaCrystal: {
    stoneLight: "#e9e0ff",
    stoneMid: "#8f7ad6",
    stoneDark: "#3a2f78",
    stoneInk: "#160f3a",
    sand: "#d9d0ff",
    sandDark: "#8f7ad6",
    bannerA: "#7fe0ff",
    bannerB: "#d59bff",
    gold: "#fff2a8",
    flameOuter: "#7fe0ff",
    flameInner: "#ffffff",
    before: (c, parts) => {
      const { W, H, horizon } = c;
      // Glowing crystal pillars rising behind the far stands.
      for (let i = 0; i < 7; i += 1) {
        const x = W * (0.06 + i * 0.15);
        const base = horizon - H * 0.3;
        const h = H * (0.16 + ((i * 3) % 4) * 0.05);
        const w = W * (0.024 + (i % 2) * 0.012);
        parts.push(`<polygon points="${f(x)},${f(base - h)} ${f(x + w)},${f(base - h * 0.4)} ${f(x + w * 0.7)},${f(base)} ${f(x - w * 0.7)},${f(base)} ${f(x - w)},${f(base - h * 0.4)}" fill="${i % 2 === 0 ? "#a98cff" : "#7fe0ff"}" fill-opacity=".72" stroke="#1d1448" stroke-width="3" stroke-linejoin="round"/>`);
        parts.push(`<line x1="${f(x)}" y1="${f(base - h)}" x2="${f(x)}" y2="${f(base)}" stroke="#ffffff" stroke-width="3" opacity=".55"/>`);
      }
    },
    after: (c, parts) => {
      const { W, H, horizon } = c;
      // Sparkling crystal clusters on the floor corners and floating light gems.
      for (let i = 0; i < 5; i += 1) {
        const x = W * (i < 3 ? 0.06 + i * 0.07 : 0.82 + (i - 3) * 0.08);
        const y = horizon + H * (0.28 + (i % 2) * 0.06);
        for (let j = 0; j < 3; j += 1) {
          const w = W * 0.016;
          const h = H * (0.045 + j * 0.02);
          parts.push(`<polygon points="${f(x + j * w * 1.3)},${f(y - h)} ${f(x + j * w * 1.3 + w)},${f(y - h * 0.3)} ${f(x + j * w * 1.3 + w * 0.5)},${f(y)} ${f(x + j * w * 1.3 - w * 0.5)},${f(y)} ${f(x + j * w * 1.3 - w)},${f(y - h * 0.3)}" fill="${j % 2 === 0 ? "#b79cff" : "#8fe8ff"}" stroke="#160f3a" stroke-width="2.5" opacity=".9"/>`);
        }
      }
      for (let i = 0; i < 24; i += 1) {
        const x = c.rng() * W;
        const y = horizon * (0.14 + c.rng() * 0.8);
        parts.push(`<path d="M ${f(x)} ${f(y - 7)} L ${f(x + 3)} ${f(y)} L ${f(x)} ${f(y + 7)} L ${f(x - 3)} ${f(y)} Z" fill="#ffffff" opacity="${f(0.45 + c.rng() * 0.4)}"/>`);
      }
    },
  },
  arenaMoon: {
    stoneLight: "#b9c6ee",
    stoneMid: "#54608f",
    stoneDark: "#242a4c",
    stoneInk: "#0b0f22",
    sand: "#aeb8da",
    sandDark: "#6c78a8",
    bannerA: "#8fb8ff",
    bannerB: "#ffe9a8",
    gold: "#ffe9a8",
    flameOuter: "#ffd98a",
    flameInner: "#fff8dc",
    before: (c, parts) => {
      const { W, H, horizon } = c;
      // Big pale moon behind the far stands and long moonbeams.
      parts.push(sunOrMoon(c, W * 0.5, horizon * 0.2, W * 0.085, true));
      for (let i = 0; i < 3; i += 1) {
        const x = W * (0.25 + i * 0.24);
        parts.push(`<rect x="${f(x)}" y="0" width="${f(W * 0.06)}" height="${f(horizon + H * 0.2)}" fill="#dbe6ff" opacity=".07" transform="skewX(-12) translate(${f(-H * 0.2)} 0)"/>`);
      }
    },
    after: (c, parts) => {
      const { W, H, horizon } = c;
      // Lit torches on the arena rim and cool moonlit ground haze.
      for (let i = 0; i < 6; i += 1) {
        const x = W * (0.08 + i * 0.17);
        const y = horizon - H * 0.1;
        parts.push(`<rect x="${f(x - 4)}" y="${f(y)}" width="8" height="${f(H * 0.06)}" fill="#2a2438"/>`);
        parts.push(`<circle cx="${f(x)}" cy="${f(y - 8)}" r="${f(H * 0.03)}" fill="#ffd98a" opacity=".35"/>`);
        parts.push(`<ellipse cx="${f(x)}" cy="${f(y - 10)}" rx="${f(H * 0.012)}" ry="${f(H * 0.024)}" fill="#ffe9a8"/>`);
        parts.push(`<ellipse cx="${f(x)}" cy="${f(y - 9)}" rx="${f(H * 0.006)}" ry="${f(H * 0.014)}" fill="#fff8dc"/>`);
      }
      parts.push(`<rect x="0" y="${f(horizon)}" width="${f(W)}" height="${f(H * 0.06)}" fill="#cfe0ff" opacity=".07"/>`);
    },
  },
  arenaDesert: {
    stoneLight: "#f0d29a",
    stoneMid: "#c99a5a",
    stoneDark: "#8a6236",
    stoneInk: "#3f2a16",
    sand: "#f2d79c",
    sandDark: "#cfae6e",
    bannerA: "#d68a32",
    bannerB: "#3f8fb8",
    gold: "#ffe08a",
    flameOuter: "#ffb347",
    flameInner: "#fff0b8",
    before: (c, parts) => {
      const { W, H, horizon } = c;
      // Distant dunes and tall obelisks behind the arena wall.
      parts.push(`<path d="M 0 ${f(horizon - H * 0.16)} Q ${f(W * 0.22)} ${f(horizon - H * 0.27)} ${f(W * 0.46)} ${f(horizon - H * 0.16)} T ${f(W)} ${f(horizon - H * 0.2)} L ${f(W)} ${f(horizon)} L 0 ${f(horizon)} Z" fill="${shade("#d9ad6a", 0.92)}"/>`);
      for (const fx of [0.16, 0.84]) {
        const x = W * fx;
        const top = horizon - H * 0.5;
        const w = W * 0.03;
        parts.push(`<polygon points="${f(x)},${f(top)} ${f(x + w)},${f(top + H * 0.05)} ${f(x + w * 0.8)},${f(horizon - H * 0.14)} ${f(x - w * 0.8)},${f(horizon - H * 0.14)} ${f(x - w)},${f(top + H * 0.05)}" fill="#b8864a" stroke="#3f2a16" stroke-width="4" stroke-linejoin="round"/>`);
        parts.push(`<line x1="${f(x - w * 0.4)}" y1="${f(top + H * 0.1)}" x2="${f(x - w * 0.4)}" y2="${f(horizon - H * 0.18)}" stroke="#fff0c4" stroke-width="3" opacity=".6"/>`);
      }
    },
    after: (c, parts) => {
      const { W, H, horizon } = c;
      // Sand drifts across the corners and warm dust in the air.
      parts.push(`<path d="M 0 ${f(H)} L 0 ${f(horizon + H * 0.22)} Q ${f(W * 0.16)} ${f(horizon + H * 0.16)} ${f(W * 0.3)} ${f(H)} Z" fill="${shade("#f2d79c", 0.88)}" opacity=".85"/>`);
      parts.push(`<path d="M ${f(W)} ${f(H)} L ${f(W)} ${f(horizon + H * 0.24)} Q ${f(W * 0.84)} ${f(horizon + H * 0.18)} ${f(W * 0.7)} ${f(H)} Z" fill="${shade("#f2d79c", 0.88)}" opacity=".85"/>`);
      for (let i = 0; i < 18; i += 1) {
        const x = c.rng() * W;
        const y = horizon + c.rng() * H * 0.3;
        parts.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(10 + c.rng() * 14)}" ry="${f(4 + c.rng() * 4)}" fill="${shade("#d9b87a", 0.95)}" opacity=".4"/>`);
      }
    },
  },
};

function paintArenaTheme(c: Ctx, themeKey: ArenaEnvKey): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  // Each arena style has its own stone, floor, banners, flame color and foreground extras.
  const t = ARENA_THEMES[themeKey];
  const stoneLight = t.stoneLight;
  const stoneMid = t.stoneMid;
  const stoneDark = t.stoneDark;
  const stoneInk = t.stoneInk;
  const sand = t.sand;
  const sandDark = t.sandDark;
  const bannerRed = t.bannerA;
  const bannerBlue = t.bannerB;
  const gold = t.gold;
  // Soft layered clouds drifting across the sky behind the arena, so the sky has depth.
  const skyCloud = p.cloud ?? "#ffffff";
  parts.push(cloud(W * 0.12, H * 0.1, W * 0.24, skyCloud, 0.72));
  parts.push(cloud(W * 0.88, H * 0.12, W * 0.24, skyCloud, 0.68));
  parts.push(cloud(W * 0.36, H * 0.05, W * 0.16, skyCloud, 0.55));
  parts.push(cloud(W * 0.66, H * 0.07, W * 0.17, skyCloud, 0.5));
  t.before(c, parts);
  const topY = horizon - H * 0.44;
  const sunX = W * 0.5;
  const sunY = Math.max(H * 0.06, horizon * 0.14);
  parts.push(sunOrMoon(c, sunX, sunY, W * 0.045, false));
  // Wide soft glow and slanting god rays fanning out from the sun or moon.
  parts.push(`<circle cx="${f(sunX)}" cy="${f(sunY)}" r="${f(W * 0.2)}" fill="url(#halo)" opacity=".7"/>`);
  for (let i = 0; i < 7; i += 1) {
    const a = -Math.PI * 0.5 + (i - 3) * 0.26;
    const wdt = 0.05 + (i % 2) * 0.03;
    const len = H * 0.85;
    const x1 = sunX + Math.cos(a - wdt) * W * 0.06;
    const y1 = sunY + Math.sin(a - wdt) * W * 0.06;
    const x2 = sunX + Math.cos(a + wdt) * W * 0.06;
    const y2 = sunY + Math.sin(a + wdt) * W * 0.06;
    const x3 = sunX + Math.cos(a + wdt * 2.2) * len;
    const y3 = sunY + Math.sin(a + wdt * 2.2) * len;
    const x4 = sunX + Math.cos(a - wdt * 2.2) * len;
    const y4 = sunY + Math.sin(a - wdt * 2.2) * len;
    parts.push(`<polygon points="${f(x1)},${f(y1)} ${f(x2)},${f(y2)} ${f(x3)},${f(y3)} ${f(x4)},${f(y4)}" fill="${p.glow}" opacity=".1"/>`);
  }

  // Curved colosseum wall behind the fighting floor.
  const rim = `Q ${f(W * 0.5)} ${f(topY - H * 0.07)} ${f(W * 1.05)} ${f(topY + H * 0.12)}`;
  parts.push(`<path d="M ${f(-W * 0.05)} ${f(horizon)} L ${f(-W * 0.05)} ${f(topY + H * 0.12)} ${rim} L ${f(W * 1.05)} ${f(horizon)} Z" fill="${stoneMid}" stroke="${stoneInk}" stroke-width="6"/>`);
  parts.push(`<path d="M ${f(-W * 0.05)} ${f(topY + H * 0.12)} ${rim}" fill="none" stroke="${stoneLight}" stroke-width="${f(H * 0.035)}" stroke-linecap="round"/>`);
  parts.push(`<path d="M ${f(-W * 0.05)} ${f(topY + H * 0.085)} ${`Q ${f(W * 0.5)} ${f(topY - H * 0.105)} ${f(W * 1.05)} ${f(topY + H * 0.085)}`}" fill="none" stroke="${stoneInk}" stroke-width="4" opacity=".7"/>`);

  // Top gallery: a row of small pillars, arches and fluttering pennants along the rim,
  // so the colosseum has a real skyline against the sky.
  {
    const rimY = (u: number): number => (1 - u) * (1 - u) * (topY + H * 0.12) + 2 * u * (1 - u) * (topY - H * 0.07) + u * u * (topY + H * 0.12);
    const posts = 22;
    for (let i = 0; i <= posts; i += 1) {
      const u = i / posts;
      const x = W * (-0.04 + u * 1.08);
      const y = rimY(u) - H * 0.015;
      const ph = H * (0.03 + 0.012 * Math.sin(u * Math.PI));
      const pw = W * 0.011;
      parts.push(`<rect x="${f(x - pw / 2)}" y="${f(y - ph)}" width="${f(pw)}" height="${f(ph + H * 0.02)}" fill="${stoneLight}" stroke="${stoneInk}" stroke-width="3"/>`);
      parts.push(`<rect x="${f(x + pw * 0.1)}" y="${f(y - ph)}" width="${f(pw * 0.4)}" height="${f(ph + H * 0.02)}" fill="${stoneDark}" opacity=".35"/>`);
      if (i % 2 === 0) {
        const poleH = H * 0.045;
        const wave = Math.sin(i * 1.3) * H * 0.008;
        parts.push(`<line x1="${f(x)}" y1="${f(y - ph)}" x2="${f(x)}" y2="${f(y - ph - poleH)}" stroke="${stoneInk}" stroke-width="3" stroke-linecap="round"/>`);
        parts.push(`<path d="M ${f(x)} ${f(y - ph - poleH)} L ${f(x + W * 0.028)} ${f(y - ph - poleH + H * 0.012 + wave)} L ${f(x)} ${f(y - ph - poleH + H * 0.026)} Z" fill="${i % 4 === 0 ? bannerRed : bannerBlue}" stroke="${stoneInk}" stroke-width="2.5" stroke-linejoin="round"/>`);
      }
    }
    for (let i = 0; i < posts; i += 1) {
      const u0 = i / posts;
      const u1 = (i + 1) / posts;
      const xa = W * (-0.04 + u0 * 1.08);
      const xb = W * (-0.04 + u1 * 1.08);
      const ya = rimY(u0) - H * 0.012;
      const yb = rimY(u1) - H * 0.012;
      const archH = H * (0.022 + 0.008 * Math.sin(((u0 + u1) / 2) * Math.PI));
      parts.push(`<path d="M ${f(xa)} ${f(ya)} Q ${f((xa + xb) / 2)} ${f(Math.min(ya, yb) - archH * 2)} ${f(xb)} ${f(yb)}" fill="none" stroke="${stoneLight}" stroke-width="${f(H * 0.008)}" stroke-linecap="round" opacity=".9"/>`);
      parts.push(`<path d="M ${f(xa)} ${f(ya)} Q ${f((xa + xb) / 2)} ${f(Math.min(ya, yb) - archH * 2)} ${f(xb)} ${f(yb)}" fill="none" stroke="${stoneInk}" stroke-width="2.5" opacity=".55"/>`);
    }
    // Warm haze behind the far wall pushes it back and adds air between the layers.
    parts.push(`<rect x="0" y="${f(topY - H * 0.02)}" width="${f(W)}" height="${f(H * 0.3)}" fill="${p.skyBottom}" opacity=".06"/>`);
  }

  // Stone block seams and weathered shadows along the curved outer wall.
  for (let row = 0; row < 4; row += 1) {
    const yy = topY + H * (0.15 + row * 0.1);
    parts.push(`<path d="M ${f(-W * 0.05)} ${f(yy + H * 0.05)} Q ${f(W * 0.5)} ${f(yy - H * 0.02)} ${f(W * 1.05)} ${f(yy + H * 0.03)}" fill="none" stroke="${stoneInk}" stroke-width="2.5" opacity=".28"/>`);
    for (let i = 0; i < 18; i += 1) {
      const u = (i + (row % 2) * 0.5) / 18;
      const xx = W * (-0.04 + u * 1.08);
      const archDip = Math.sin(u * Math.PI) * H * 0.07;
      const yTop = yy + H * 0.05 - archDip - H * 0.095;
      parts.push(`<line x1="${f(xx)}" y1="${f(yTop)}" x2="${f(xx)}" y2="${f(yTop + H * 0.095)}" stroke="${stoneInk}" stroke-width="2.5" opacity=".22"/>`);
    }
  }
  // Warm sunlit rim on the left half and cool shadow on the right half of the stands.
  parts.push(`<path d="M ${f(-W * 0.05)} ${f(horizon)} L ${f(-W * 0.05)} ${f(topY + H * 0.12)} ${rim} L ${f(W * 0.3)} ${f(topY + H * 0.03)} L ${f(W * 0.12)} ${f(horizon)} Z" fill="${p.highlight}" opacity=".1"/>`);
  parts.push(`<path d="M ${f(W * 1.05)} ${f(horizon)} L ${f(W * 1.05)} ${f(topY + H * 0.12)} ${rim} L ${f(W * 0.72)} ${f(topY + H * 0.05)} L ${f(W * 0.88)} ${f(horizon)} Z" fill="${p.shadow}" opacity=".16"/>`);

  // Three seating tiers with arches and a colourful crowd.
  const tiers = 3;
  for (let t = 0; t < tiers; t += 1) {
    const yTier = topY + H * (0.17 + t * 0.105);
    parts.push(`<path d="M 0 ${f(yTier)} Q ${f(W * 0.5)} ${f(yTier - H * 0.055)} ${f(W)} ${f(yTier)} L ${f(W)} ${f(yTier + H * 0.06)} Q ${f(W * 0.5)} ${f(yTier)} 0 ${f(yTier + H * 0.06)} Z" fill="${t % 2 === 0 ? stoneDark : shade(stoneDark, 1.14)}" stroke="${stoneInk}" stroke-width="4"/>`);
    const count = 26;
    for (let i = 0; i < count; i += 1) {
      const fx = (i + 0.5) / count;
      if (t === 0 && fx > 0.4 && fx < 0.6) continue;
      const arch = Math.sin(fx * Math.PI);
      const x = fx * W + (c.rng() - 0.5) * W * 0.012;
      const y = yTier + H * 0.032 - arch * H * 0.044 + (c.rng() - 0.5) * H * 0.012;
      const col = [bannerRed, bannerBlue, gold, "#7a4fd0", "#2f9a6a", "#e07a2f", p.highlight][(i + t) % 7];
      // Shoulders and body under each head so the crowd reads as people, not dots.
      parts.push(`<ellipse cx="${f(x)}" cy="${f(y + H * 0.022)}" rx="${f(H * 0.019)}" ry="${f(H * 0.014)}" fill="${shade(col, 0.62)}" stroke="${stoneInk}" stroke-width="2"/>`);
      parts.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(H * 0.017)}" fill="${col}" stroke="${stoneInk}" stroke-width="2.5"/>`);
      parts.push(`<path d="M ${f(x - H * 0.011)} ${f(y - H * 0.006)} Q ${f(x)} ${f(y - H * 0.019)} ${f(x + H * 0.011)} ${f(y - H * 0.006)}" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" opacity=".35"/>`);
      if ((i + t) % 3 === 0) {
        parts.push(`<line x1="${f(x - H * 0.011)}" y1="${f(y - H * 0.011)}" x2="${f(x - H * 0.026)}" y2="${f(y - H * 0.036)}" stroke="${col}" stroke-width="${f(H * 0.009)}" stroke-linecap="round"/><line x1="${f(x + H * 0.011)}" y1="${f(y - H * 0.011)}" x2="${f(x + H * 0.026)}" y2="${f(y - H * 0.036)}" stroke="${col}" stroke-width="${f(H * 0.009)}" stroke-linecap="round"/>`);
      }
      if ((i * 7 + t) % 11 === 0) {
        // A supporter waving a little flag.
        parts.push(`<line x1="${f(x + H * 0.02)}" y1="${f(y + H * 0.01)}" x2="${f(x + H * 0.045)}" y2="${f(y - H * 0.045)}" stroke="${stoneInk}" stroke-width="2.5" stroke-linecap="round"/>`);
        parts.push(`<path d="M ${f(x + H * 0.045)} ${f(y - H * 0.045)} L ${f(x + H * 0.075)} ${f(y - H * 0.036)} L ${f(x + H * 0.048)} ${f(y - H * 0.026)} Z" fill="${col}" stroke="${stoneInk}" stroke-width="2" stroke-linejoin="round"/>`);
      }
    }
    // Stone section columns break up each tier and frame the crowd.
    for (const fx of [0.07, 0.2, 0.33, 0.67, 0.8, 0.93]) {
      const arch = Math.sin(fx * Math.PI);
      const cy = yTier + H * 0.03 - arch * H * 0.044;
      const cw = W * 0.014;
      parts.push(`<rect x="${f(fx * W - cw / 2)}" y="${f(cy - H * 0.05)}" width="${f(cw)}" height="${f(H * 0.075)}" fill="${stoneLight}" stroke="${stoneInk}" stroke-width="3"/>`);
      parts.push(`<rect x="${f(fx * W + cw * 0.1)}" y="${f(cy - H * 0.05)}" width="${f(cw * 0.35)}" height="${f(H * 0.075)}" fill="${stoneDark}" opacity=".4"/>`);
      parts.push(`<rect x="${f(fx * W - cw * 0.85)}" y="${f(cy - H * 0.058)}" width="${f(cw * 1.7)}" height="${f(H * 0.014)}" rx="3" fill="${stoneLight}" stroke="${stoneInk}" stroke-width="3"/>`);
      parts.push(`<rect x="${f(fx * W - cw * 0.85)}" y="${f(cy + H * 0.02)}" width="${f(cw * 1.7)}" height="${f(H * 0.012)}" rx="3" fill="${stoneLight}" stroke="${stoneInk}" stroke-width="3"/>`);
    }
    // Lighter far tier and darker near tier give the stands depth.
    parts.push(`<path d="M 0 ${f(yTier)} Q ${f(W * 0.5)} ${f(yTier - H * 0.055)} ${f(W)} ${f(yTier)} L ${f(W)} ${f(yTier + H * 0.06)} Q ${f(W * 0.5)} ${f(yTier)} 0 ${f(yTier + H * 0.06)} Z" fill="${t === 0 ? p.skyBottom : p.shadow}" opacity="${t === 0 ? 0.18 : 0.1}"/>`);
  }

  // Central gate: a dark archway with a wooden portcullis and a stone frame.
  const gw = W * 0.13;
  const gh = H * 0.26;
  const gx = W * 0.5 - gw / 2;
  const gy = horizon - gh;
  parts.push(`<path d="M ${f(gx)} ${f(horizon)} L ${f(gx)} ${f(gy + gh * 0.35)} Q ${f(gx)} ${f(gy)} ${f(gx + gw / 2)} ${f(gy)} Q ${f(gx + gw)} ${f(gy)} ${f(gx + gw)} ${f(gy + gh * 0.35)} L ${f(gx + gw)} ${f(horizon)} Z" fill="#241a18" stroke="${stoneInk}" stroke-width="7"/>`);
  for (let i = 1; i < 5; i += 1) {
    const bx = gx + (gw * i) / 5;
    parts.push(`<line x1="${f(bx)}" y1="${f(gy + gh * 0.12)}" x2="${f(bx)}" y2="${f(horizon)}" stroke="${stoneDark}" stroke-width="${f(W * 0.008)}" stroke-linecap="round"/>`);
  }
  const archOuter = `M ${f(gx - W * 0.02)} ${f(horizon)} L ${f(gx - W * 0.02)} ${f(gy + gh * 0.35)} Q ${f(gx - W * 0.02)} ${f(gy - H * 0.03)} ${f(W * 0.5)} ${f(gy - H * 0.03)} Q ${f(gx + gw + W * 0.02)} ${f(gy - H * 0.03)} ${f(gx + gw + W * 0.02)} ${f(gy + gh * 0.35)} L ${f(gx + gw + W * 0.02)} ${f(horizon)}`;
  parts.push(`<path d="${archOuter}" fill="none" stroke="${stoneInk}" stroke-width="${f(W * 0.014)}"/>`);
  parts.push(`<path d="${archOuter}" fill="none" stroke="${stoneLight}" stroke-width="${f(W * 0.006)}"/>`);

  // Hanging team banners with gold trim and an emblem.
  const bannerXs = [0.12, 0.27, 0.73, 0.88];
  for (let i = 0; i < bannerXs.length; i += 1) {
    const bx = W * bannerXs[i];
    const bw = W * 0.075;
    const bh = H * (0.34 + (i % 2) * 0.06);
    const by = topY + H * 0.02;
    const col = i % 2 === 0 ? bannerRed : bannerBlue;
    parts.push(`<path d="M ${f(bx - bw / 2)} ${f(by)} L ${f(bx + bw / 2)} ${f(by)} L ${f(bx + bw / 2)} ${f(by + bh)} L ${f(bx)} ${f(by + bh - H * 0.045)} L ${f(bx - bw / 2)} ${f(by + bh)} Z" fill="${col}" stroke="${stoneInk}" stroke-width="5" stroke-linejoin="round"/>`);
    parts.push(`<line x1="${f(bx - bw / 2)}` + `" y1="${f(by + H * 0.025)}" x2="${f(bx + bw / 2)}" y2="${f(by + H * 0.025)}" stroke="${gold}" stroke-width="${f(H * 0.014)}"/>`);
    const ey = by + bh * 0.42;
    parts.push(`<polygon points="${f(bx)},${f(ey - H * 0.05)} ${f(bx + bw * 0.26)},${f(ey)} ${f(bx)},${f(ey + H * 0.05)} ${f(bx - bw * 0.26)},${f(ey)}" fill="${gold}" stroke="${stoneInk}" stroke-width="3"/>`);
    parts.push(`<polygon points="${f(bx)},${f(ey - H * 0.05)} ${f(bx + bw * 0.26)},${f(ey)} ${f(bx)},${f(ey)}" fill="#ffffff" opacity=".22"/>`);
    // Cloth folds and a shaded edge give each banner weight.
    parts.push(`<path d="M ${f(bx + bw * 0.16)} ${f(by + H * 0.03)} Q ${f(bx + bw * 0.08)} ${f(by + bh * 0.5)} ${f(bx + bw * 0.2)} ${f(by + bh * 0.86)}" fill="none" stroke="${stoneInk}" stroke-width="3" opacity=".3"/>`);
    parts.push(`<path d="M ${f(bx - bw * 0.2)} ${f(by + H * 0.03)} Q ${f(bx - bw * 0.26)} ${f(by + bh * 0.45)} ${f(bx - bw * 0.16)} ${f(by + bh * 0.8)}" fill="none" stroke="#ffffff" stroke-width="4" opacity=".22"/>`);
    parts.push(`<path d="M ${f(bx + bw / 2)} ${f(by)} L ${f(bx + bw / 2)} ${f(by + bh)} L ${f(bx)} ${f(by + bh - H * 0.045)} L ${f(bx + bw * 0.1)} ${f(by + bh)} Z" fill="${stoneInk}" opacity=".16"/>`);
    // A second trim band near the swallowtail.
    parts.push(`<line x1="${f(bx - bw * 0.44)}" y1="${f(by + bh * 0.82)}" x2="${f(bx + bw * 0.44)}" y2="${f(by + bh * 0.8)}" stroke="${gold}" stroke-width="${f(H * 0.008)}" opacity=".85"/>`);
  }
  // Swagged rope garlands with small pennants between the tall banners.
  for (let i = 0; i < bannerXs.length - 1; i += 1) {
    const xa = W * bannerXs[i];
    const xb = W * bannerXs[i + 1];
    const gy = topY + H * 0.05;
    const sag = H * 0.05;
    parts.push(`<path d="M ${f(xa)} ${f(gy)} Q ${f((xa + xb) / 2)} ${f(gy + sag)} ${f(xb)} ${f(gy)}" fill="none" stroke="${stoneInk}" stroke-width="4" opacity=".8"/>`);
    for (let j = 1; j <= 5; j += 1) {
      const k = j / 6;
      const px = xa + (xb - xa) * k;
      const py = gy + sag * 2 * k * (1 - k);
      const fcol = j % 2 === 0 ? gold : (i % 2 === 0 ? bannerBlue : bannerRed);
      parts.push(`<path d="M ${f(px - W * 0.011)} ${f(py)} L ${f(px + W * 0.011)} ${f(py)} L ${f(px)} ${f(py + H * 0.03)} Z" fill="${fcol}" stroke="${stoneInk}" stroke-width="2.5" stroke-linejoin="round"/>`);
    }
  }

  // Sand fighting floor with a ring line, scuffs and pebbles.
  parts.push(`<rect x="0" y="${f(horizon)}" width="${f(W)}" height="${f(H - horizon)}" fill="${sand}"/>`);
  parts.push(`<ellipse cx="${f(W * 0.5)}" cy="${f(horizon + (H - horizon) * 0.6)}" rx="${f(W * 0.52)}" ry="${f((H - horizon) * 0.46)}" fill="${shade(sand, 1.05)}"/>`);
  parts.push(`<path d="M ${f(-W * 0.05)} ${f(horizon + H * 0.075)} Q ${f(W * 0.5)} ${f(horizon + H * 0.165)} ${f(W * 1.05)} ${f(horizon + H * 0.075)}" fill="none" stroke="${stoneDark}" stroke-width="8" opacity=".55"/>`);
  parts.push(`<path d="M ${f(-W * 0.05)} ${f(horizon + H * 0.1)} Q ${f(W * 0.5)} ${f(horizon + H * 0.19)} ${f(W * 1.05)} ${f(horizon + H * 0.1)}" fill="none" stroke="${bannerRed}" stroke-width="5" opacity=".5"/>`);
  parts.push(`<rect x="0" y="${f(horizon)}" width="${f(W)}" height="6" fill="${stoneInk}" opacity=".45"/>`);
  // Warm pool of sunlight on the middle of the fighting floor.
  parts.push(`<ellipse cx="${f(W * 0.5)}" cy="${f(horizon + (H - horizon) * 0.42)}" rx="${f(W * 0.34)}" ry="${f((H - horizon) * 0.34)}" fill="${p.glow}" opacity=".16"/>`);
  parts.push(`<ellipse cx="${f(W * 0.5)}" cy="${f(horizon + (H - horizon) * 0.42)}" rx="${f(W * 0.2)}" ry="${f((H - horizon) * 0.2)}" fill="${p.highlight}" opacity=".12"/>`);
  // Flagstone perspective lines running out from the far edge, like a paved ring around the sand.
  for (let i = -9; i <= 9; i += 1) {
    const x0 = W * 0.5 + i * W * 0.028;
    const x1 = W * 0.5 + i * W * 0.14;
    parts.push(`<line x1="${f(x0)}" y1="${f(horizon + H * 0.05)}" x2="${f(x1)}" y2="${f(H)}" stroke="${stoneDark}" stroke-width="${i % 3 === 0 ? 4 : 2.5}" opacity="${i % 3 === 0 ? 0.26 : 0.16}"/>`);
  }
  // Curved slab joints across the floor, closer together near the far edge.
  for (const k of [0.1, 0.2, 0.34, 0.52, 0.76]) {
    const y = horizon + (H - horizon) * k;
    const bulge = H * 0.04 * (0.4 + k);
    parts.push(`<path d="M ${f(-W * 0.04)} ${f(y)} Q ${f(W * 0.5)} ${f(y + bulge)} ${f(W * 1.04)} ${f(y)}" fill="none" stroke="${stoneDark}" stroke-width="${k < 0.3 ? 2.5 : 3.5}" opacity="${k < 0.3 ? 0.2 : 0.28}"/>`);
    parts.push(`<path d="M ${f(-W * 0.04)} ${f(y - 3)} Q ${f(W * 0.5)} ${f(y + bulge - 3)} ${f(W * 1.04)} ${f(y - 3)}" fill="none" stroke="${p.highlight}" stroke-width="2" opacity=".14"/>`);
  }
  // Dusty haze at the far edge of the sand where it meets the wall.
  for (let i = 0; i < 3; i += 1) {
    parts.push(`<ellipse cx="${f(W * (0.3 + i * 0.2))}" cy="${f(horizon + H * 0.045)}" rx="${f(W * 0.22)}" ry="${f(H * 0.03)}" fill="${p.highlight}" opacity="${0.1 + i * 0.02}"/>`);
  }
  // Long shadows from the two foreground pillars fall across the sand.
  for (const side of [0, 1]) {
    const px = side === 0 ? W * 0.045 : W * 0.955;
    parts.push(`<polygon points="${f(px)},${f(horizon + H * 0.03)} ${f(px + (side === 0 ? W * 0.13 : -W * 0.13))},${f(horizon + H * 0.09)} ${f(px + (side === 0 ? W * 0.2 : -W * 0.2))},${f(horizon + H * 0.2)} ${f(px + (side === 0 ? W * 0.02 : -W * 0.02))},${f(horizon + H * 0.3)}" fill="${stoneInk}" opacity=".12"/>`);
  }
  for (let i = 0; i < 70; i += 1) {
    const x = c.rng() * W;
    const y = horizon + H * (0.04 + c.rng() * 0.36);
    const s = (3 + c.rng() * 5) * (0.5 + (y - horizon) / (H - horizon));
    parts.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(s)}" ry="${f(s * 0.4)}" fill="${i % 3 === 0 ? "#f7e2b5" : sandDark}" fill-opacity=".8"/>`);
    if (i % 5 === 0) {
      // Tiny pebble with a bright top edge.
      parts.push(`<ellipse cx="${f(x + 3)}" cy="${f(y - 1)}" rx="${f(s * 0.7)}" ry="${f(s * 0.26)}" fill="${p.highlight}" opacity=".45"/>`);
    }
  }
  // Dust puffs hanging low over the sand.
  for (let i = 0; i < 5; i += 1) {
    const x = W * (0.12 + i * 0.19);
    const y = horizon + H * (0.07 + (i % 2) * 0.04);
    parts.push(cloud(x, y, W * 0.09, p.highlight, 0.1));
  }
  for (let i = 0; i < 6; i += 1) {
    const x = W * (0.18 + i * 0.12) + (c.rng() - 0.5) * W * 0.04;
    const y = horizon + H * (0.12 + (i % 3) * 0.06);
    parts.push(`<path d="M ${f(x)} ${f(y)} l ${f(W * 0.03)} ${f(H * 0.02)} l ${f(-W * 0.015)} ${f(H * 0.018)} l ${f(W * 0.03)} ${f(H * 0.015)}" fill="none" stroke="${stoneInk}" stroke-width="3" stroke-linecap="round" opacity=".35"/>`);
  }

  // Foreground stone pillars with burning braziers on both sides of the ring.
  for (const side of [0, 1]) {
    const px = side === 0 ? W * 0.045 : W * 0.955;
    const pw = W * 0.07;
    const ph = H * 0.44;
    const py = horizon + H * 0.03;
    parts.push(`<rect x="${f(px - pw / 2)}" y="${f(py - ph)}" width="${f(pw)}" height="${f(ph)}" fill="${stoneMid}" stroke="${stoneInk}" stroke-width="6"/>`);
    for (let j = 1; j < 5; j += 1) {
      parts.push(`<line x1="${f(px - pw / 2)}" y1="${f(py - ph + (ph * j) / 5)}" x2="${f(px + pw / 2)}" y2="${f(py - ph + (ph * j) / 5)}" stroke="${stoneInk}" stroke-width="3" opacity=".5"/>`);
    }
    parts.push(`<rect x="${f(px - pw * 0.75)}" y="${f(py - ph - H * 0.03)}" width="${f(pw * 1.5)}" height="${f(H * 0.045)}" rx="6" fill="${stoneLight}" stroke="${stoneInk}" stroke-width="6"/>`);
    const by = py - ph - H * 0.05;
    parts.push(`<path d="M ${f(px - pw * 0.5)} ${f(by)} L ${f(px + pw * 0.5)} ${f(by)} L ${f(px + pw * 0.3)} ${f(by + H * 0.05)} L ${f(px - pw * 0.3)} ${f(by + H * 0.05)} Z" fill="${stoneDark}" stroke="${stoneInk}" stroke-width="5"/>`);
    const fh = H * 0.1;
    parts.push(`<circle cx="${f(px)}" cy="${f(by - fh * 0.35)}" r="${f(fh * 1.05)}" fill="url(#lampGlow)"/>`);
    parts.push(`<path d="M ${f(px - pw * 0.34)} ${f(by)} Q ${f(px - pw * 0.42)} ${f(by - fh * 0.55)} ${f(px)} ${f(by - fh)} Q ${f(px + pw * 0.42)} ${f(by - fh * 0.55)} ${f(px + pw * 0.34)} ${f(by)} Z" fill="${t.flameOuter}" stroke="${stoneInk}" stroke-width="4"/>`);
    parts.push(`<path d="M ${f(px - pw * 0.16)} ${f(by)} Q ${f(px - pw * 0.2)} ${f(by - fh * 0.35)} ${f(px)} ${f(by - fh * 0.68)} Q ${f(px + pw * 0.2)} ${f(by - fh * 0.35)} ${f(px + pw * 0.16)} ${f(by)} Z" fill="${t.flameInner}"/>`);
  }
  // Foreground framing: darker stone bases of the pillars and low dust at the bottom
  // corners pull the whole picture back and add a near layer in front of the action.
  for (const side of [0, 1]) {
    const x0 = side === 0 ? 0 : W;
    const xe = side === 0 ? W * 0.1 : W * 0.9;
    parts.push(`<path d="M ${f(x0)} ${f(H)} L ${f(x0)} ${f(H * 0.9)} Q ${f(xe)} ${f(H * 0.93)} ${f(xe)} ${f(H)} Z" fill="${stoneInk}" opacity=".5"/>`);
    parts.push(cloud(side === 0 ? W * 0.05 : W * 0.95, H * 0.985, W * 0.14, p.highlight, 0.14));
  }
  // Near dust motes drifting in the sun in front of the stands.
  for (let i = 0; i < 26; i += 1) {
    const x = W * (0.04 + c.rng() * 0.92);
    const y = horizon * (0.3 + c.rng() * 0.6);
    parts.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(1.5 + c.rng() * 2.6)}" fill="${p.glow}" opacity="${f(0.18 + c.rng() * 0.3)}"/>`);
  }
  // Soft shadow under the lip of the stands where the wall meets the sand.
  parts.push(`<rect x="0" y="${f(horizon - H * 0.01)}" width="${f(W)}" height="${f(H * 0.03)}" fill="${stoneInk}" opacity=".18"/>`);
  t.after(c, parts);
  return parts.join("");
}

function paintArena(c: Ctx): string {
  return paintArenaTheme(c, "arena");
}

function paintBridge(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.75, horizon * 0.28, W * 0.06, true));
  parts.push(skyline(c, horizon, horizon * 0.14, horizon * 0.44, mix(p.skyMid, p.shadow, 0.45), p.highlight, 17, 0.42));
  // River.
  parts.push(`<rect x="0" y="${f(horizon - 4)}" width="${f(W)}" height="${f(H * 0.26)}" fill="${mix(p.skyMid, p.skyBottom, 0.34)}"/>`);
  for (let i = 0; i < 20; i += 1) {
    const x = c.rng() * W;
    const y = horizon + 4 + c.rng() * H * 0.2;
    parts.push(`<line x1="${f(x)}" y1="${f(y)}" x2="${f(x + 40 + c.rng() * 90)}" y2="${f(y)}" stroke="${p.highlight}" stroke-opacity="${f(0.08 + c.rng() * 0.2)}" stroke-width="3" stroke-linecap="round"/>`);
  }
  parts.push(ground(c, p.skyBottom, p.shadow));
  // Suspension bridge.
  const deck = horizon + (H - horizon) * 0.36;
  const t1 = W * 0.24;
  const t2 = W * 0.76;
  const top = deck - H * 0.48;
  for (const tx of [t1, t2]) {
    parts.push(`<rect x="${f(tx - 22)}" y="${f(top)}" width="44" height="${f(H - top)}" fill="${shade(p.skyBottom, 0.5)}" stroke="${shade(p.shadow, 1.4)}" stroke-width="4"/><rect x="${f(tx - 34)}" y="${f(top + H * 0.1)}" width="68" height="14" fill="${shade(p.skyBottom, 0.62)}"/><rect x="${f(tx - 34)}" y="${f(deck - H * 0.06)}" width="68" height="14" fill="${shade(p.skyBottom, 0.62)}"/><circle cx="${f(tx)}" cy="${f(top - 10)}" r="8" fill="${p.accent}"/>`);
  }
  // Main cables: two spans and side anchors.
  const cable = `M 0 ${f(deck - H * 0.08)} Q ${f(t1 * 0.45)} ${f(deck - H * 0.02)} ${f(t1)} ${f(top + 16)} Q ${f((t1 + t2) / 2)} ${f(deck + H * 0.08)} ${f(t2)} ${f(top + 16)} Q ${f(W - t2 * 0.45)} ${f(deck - H * 0.02)} ${f(W)} ${f(deck - H * 0.08)}`;
  parts.push(`<path d="${cable}" fill="none" stroke="${shade(p.shadow, 2.4)}" stroke-width="9" stroke-linecap="round"/><path d="${cable}" fill="none" stroke="${p.accent}" stroke-width="3" stroke-linecap="round" opacity=".8"/>`);
  for (let i = 1; i < 24; i += 1) {
    const x = W * (i / 24);
    // Approximate cable height with the same curve shape.
    let y: number;
    if (x < t1) y = lerp(deck - H * 0.08, top + 16, Math.pow(x / t1, 0.6));
    else if (x > t2) y = lerp(top + 16, deck - H * 0.08, Math.pow((x - t2) / (W - t2), 0.6));
    else y = (top + 16) + (deck + H * 0.08 - (top + 16)) * (1 - Math.pow((x - t1) / (t2 - t1) * 2 - 1, 2));
    parts.push(`<line x1="${f(x)}" y1="${f(y)}" x2="${f(x)}" y2="${f(deck)}" stroke="${p.highlight}" stroke-opacity=".6" stroke-width="2.4"/>`);
  }
  parts.push(`<rect x="0" y="${f(deck)}" width="${f(W)}" height="${f(H * 0.07)}" fill="${shade(p.skyBottom, 0.46)}" stroke="${shade(p.shadow, 1.5)}" stroke-width="4"/>`);
  // Lights along the deck.
  for (let i = 0; i < 13; i += 1) {
    const x = W * (i / 12);
    parts.push(`<circle cx="${f(x)}" cy="${f(deck - 12)}" r="18" fill="${p.glow}" fill-opacity=".12"/><circle cx="${f(x)}" cy="${f(deck - 12)}" r="5" fill="${p.glow}"/>`);
  }
  // Foreground road and rails.
  for (let i = 0; i < 5; i += 1) {
    const y = deck + H * 0.07 + (H * 0.93 - deck - H * 0.07) * ((i + 0.5) / 5);
    parts.push(`<line x1="0" y1="${f(y)}" x2="${f(W)}" y2="${f(y)}" stroke="${p.highlight}" stroke-opacity=".09" stroke-width="4"/>`);
  }
  return parts.join("");
}

function paintBambooGrove(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.24, horizon * 0.24, W * 0.05, false));
  parts.push(ridge(c, horizon + 8, horizon * 0.2, mix(p.skyMid, p.skyBottom, 0.7), 3));
  parts.push(ground(c, mix(p.skyBottom, "#7fbf6a", 0.45), shade(p.shadow, 0.95)));
  // Soft grass floor and a stone path.
  parts.push(`<path d="M 0 ${f(horizon + H * 0.1)} Q ${f(W * 0.3)} ${f(horizon + H * 0.03)} ${f(W * 0.65)} ${f(horizon + H * 0.12)} T ${f(W)} ${f(horizon + H * 0.08)} L ${f(W)} ${f(H)} L 0 ${f(H)} Z" fill="${shade("#5fae52", 0.86)}"/>`);
  parts.push(`<path d="M ${f(W * 0.52)} ${f(horizon + H * 0.12)} C ${f(W * 0.4)} ${f(H * 0.6)} ${f(W * 0.62)} ${f(H * 0.72)} ${f(W * 0.46)} ${f(H)} L ${f(W * 0.62)} ${f(H)} C ${f(W * 0.78)} ${f(H * 0.7)} ${f(W * 0.56)} ${f(H * 0.58)} ${f(W * 0.56)} ${f(horizon + H * 0.12)} Z" fill="${shade(p.highlight, 0.78)}" fill-opacity=".75"/>`);
  // Rows of tall bamboo stalks with leaf clusters along both sides.
  for (let i = 0; i < 13; i += 1) {
    const left = i % 2 === 0;
    const fx = i < 7 ? 0.03 + i * 0.055 : 0.98 - (i - 7) * 0.06;
    const x = W * fx;
    const base = horizon + H * (0.12 + (i % 3) * 0.06);
    const h = horizon * (0.8 + ((i * 5) % 4) * 0.07);
    const lean = (left ? 1 : -1) * H * 0.025;
    const stalk = `M ${f(x)} ${f(base)} Q ${f(x + lean * 0.4)} ${f(base - h * 0.5)} ${f(x + lean)} ${f(base - h)}`;
    parts.push(`<path d="${stalk}" fill="none" stroke="${shade("#2f6a3a", 0.9)}" stroke-width="${f(H * 0.016)}" stroke-linecap="round"/>`);
    parts.push(`<path d="${stalk}" fill="none" stroke="${shade("#6fbf5a", 1.05)}" stroke-width="${f(H * 0.009)}" stroke-linecap="round"/>`);
    for (let j = 1; j <= 4; j += 1) {
      const u = j / 5;
      const ly = base - h * u;
      const lx = x + lean * u;
      parts.push(`<line x1="${f(lx - H * 0.014)}" y1="${f(ly)}" x2="${f(lx + H * 0.014)}" y2="${f(ly)}" stroke="${shade("#2f6a3a", 1.2)}" stroke-width="${f(H * 0.005)}"/>`);
      const dir = j % 2 === 0 ? 1 : -1;
      parts.push(`<path d="M ${f(lx)} ${f(ly)} Q ${f(lx + dir * W * 0.035)} ${f(ly - H * 0.03)} ${f(lx + dir * W * 0.06)} ${f(ly - H * 0.012)} Q ${f(lx + dir * W * 0.03)} ${f(ly - H * 0.005)} ${f(lx)} ${f(ly)} Z" fill="${j % 2 === 0 ? "#4fae4a" : "#78cf62"}" stroke="${shade("#2f6a3a", 1.1)}" stroke-width="2"/>`);
      parts.push(`<path d="M ${f(lx)} ${f(ly)} Q ${f(lx + dir * W * 0.02)} ${f(ly - H * 0.05)} ${f(lx + dir * W * 0.045)} ${f(ly - H * 0.062)} Q ${f(lx + dir * W * 0.04)} ${f(ly - H * 0.03)} ${f(lx)} ${f(ly)} Z" fill="${j % 2 === 0 ? "#5fbf52" : "#8fdf70"}" stroke="${shade("#2f6a3a", 1.1)}" stroke-width="2"/>`);
    }
  }
  // Stone lantern and falling leaves.
  const lx = W * 0.8;
  const ly = H * 0.8;
  parts.push(`<rect x="${f(lx - 14)}" y="${f(ly - 70)}" width="28" height="${f(70)}" fill="#9a9a8a" stroke="#3a3a2e" stroke-width="4"/><rect x="${f(lx - 34)}" y="${f(ly - 96)}" width="68" height="34" rx="6" fill="#b4b4a2" stroke="#3a3a2e" stroke-width="4"/><polygon points="${f(lx - 44)},${f(ly - 96)} ${f(lx)},${f(ly - 132)} ${f(lx + 44)},${f(ly - 96)}" fill="#8a8a78" stroke="#3a3a2e" stroke-width="4"/><circle cx="${f(lx)}" cy="${f(ly - 79)}" r="${f(14)}" fill="${p.glow}" opacity=".85"/>`);
  for (let i = 0; i < 26; i += 1) {
    const x = c.rng() * W;
    const y = H * (0.2 + c.rng() * 0.72);
    parts.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(5 + c.rng() * 4)}" ry="${f(2 + c.rng() * 1.6)}" fill="${i % 3 === 0 ? "#9fe07a" : "#6fc45a"}" fill-opacity=".75" transform="rotate(${f(c.rng() * 360)} ${f(x)} ${f(y)})"/>`);
  }
  return parts.join("");
}

function paintStarlitLake(c: Ctx): string {
  const { W, H, horizon, p } = c;
  const parts: string[] = [];
  parts.push(sunOrMoon(c, W * 0.74, horizon * 0.24, W * 0.06, true));
  parts.push(stars(c, horizon * 0.8, 170));
  parts.push(ridge(c, horizon + 6, horizon * 0.42, mix(p.skyMid, p.shadow, 0.45), 5));
  parts.push(mountains(c, horizon + 4, horizon * 0.3, mix(p.skyMid, p.skyBottom, 0.35), p.highlight, 6));
  // Still lake water with moon reflection and ripples.
  parts.push(`<rect x="0" y="${f(horizon)}" width="${f(W)}" height="${f(H - horizon)}" fill="${shade(p.skyMid, 0.62)}"/>`);
  parts.push(`<rect x="0" y="${f(horizon)}" width="${f(W)}" height="${f(H - horizon)}" fill="url(#halo)" opacity=".3"/>`);
  const moonX = W * 0.74;
  for (let i = 0; i < 16; i += 1) {
    const u = (i + 1) / 16;
    const y = horizon + (H - horizon) * u * 0.92;
    const w = W * (0.03 + u * 0.08);
    parts.push(`<ellipse cx="${f(moonX + Math.sin(i * 1.7) * W * 0.02)}" cy="${f(y)}" rx="${f(w)}" ry="${f(2 + u * 4)}" fill="${p.highlight}" opacity="${f(0.42 - u * 0.24)}"/>`);
  }
  for (let i = 0; i < 18; i += 1) {
    const x = c.rng() * W;
    const y = horizon + c.rng() * (H - horizon);
    parts.push(`<line x1="${f(x)}" y1="${f(y)}" x2="${f(x + W * 0.04)}" y2="${f(y)}" stroke="${p.highlight}" stroke-opacity=".16" stroke-width="2.5" stroke-linecap="round"/>`);
  }
  // Wooden dock on the left with posts and a lantern.
  const dockY = H * 0.74;
  parts.push(`<polygon points="${f(-10)},${f(dockY)} ${f(W * 0.3)},${f(dockY - H * 0.07)} ${f(W * 0.34)},${f(dockY + H * 0.02)} ${f(-10)},${f(dockY + H * 0.1)}" fill="#8a5a32" stroke="#2e1c10" stroke-width="4"/>`);
  for (let i = 0; i < 4; i += 1) {
    const x = W * (0.02 + i * 0.075);
    const y = dockY + H * (0.02 - i * 0.012);
    parts.push(`<rect x="${f(x)}" y="${f(y)}" width="${f(W * 0.014)}" height="${f(H * 0.1)}" fill="#5f3d22" stroke="#2e1c10" stroke-width="3"/><circle cx="${f(x + W * 0.007)}" cy="${f(y - 6)}" r="${f(H * 0.022)}" fill="${p.glow}" opacity=".4"/>`);
  }
  parts.push(lamp(c, W * 0.29, dockY - H * 0.06, H * 0.16, "#3a3a4a", p.glow));
  // Wide wooden boardwalk across the near shore, so the cast has a dry floor to stand on.
  const bwY = H * 0.855;
  parts.push(`<rect x="0" y="${f(bwY)}" width="${f(W)}" height="${f(H - bwY)}" fill="#8a5a32" stroke="#2e1c10" stroke-width="4"/>`);
  parts.push(`<rect x="0" y="${f(bwY)}" width="${f(W)}" height="${f(H * 0.022)}" fill="#b07a48" stroke="#2e1c10" stroke-width="4"/>`);
  for (let i = 1; i < 12; i += 1) {
    const x = W * (i / 12);
    parts.push(`<line x1="${f(x)}" y1="${f(bwY)}" x2="${f(x)}" y2="${f(H)}" stroke="#5f3d22" stroke-width="3" opacity=".7"/>`);
  }
  for (let i = 0; i < 8; i += 1) {
    const y = bwY + H * 0.03 + (H - bwY - H * 0.03) * ((i + 0.5) / 8);
    parts.push(`<line x1="0" y1="${f(y)}" x2="${f(W)}" y2="${f(y)}" stroke="#5f3d22" stroke-width="2.5" opacity=".55"/>`);
  }
  // Grass and reeds along the near shore.
  parts.push(`<path d="M 0 ${f(H)} L 0 ${f(H * 0.9)} Q ${f(W * 0.14)} ${f(H * 0.86)} ${f(W * 0.28)} ${f(H)} Z" fill="${shade(p.shadow, 0.9)}"/>`);
  parts.push(`<path d="M ${f(W)} ${f(H)} L ${f(W)} ${f(H * 0.9)} Q ${f(W * 0.86)} ${f(H * 0.85)} ${f(W * 0.72)} ${f(H)} Z" fill="${shade(p.shadow, 0.9)}"/>`);
  for (let i = 0; i < 14; i += 1) {
    const x = i < 7 ? W * (0.02 + i * 0.045) : W * (0.94 - (i - 7) * 0.045);
    const h = H * (0.05 + ((i * 3) % 4) * 0.018);
    parts.push(`<path d="M ${f(x)} ${f(H)} Q ${f(x + (i % 2 === 0 ? 8 : -8))} ${f(H - h * 0.6)} ${f(x + (i % 2 === 0 ? 14 : -14))} ${f(H - h)}" fill="none" stroke="${shade("#2f5f4a", 1.2)}" stroke-width="4" stroke-linecap="round"/>`);
  }
  return parts.join("");
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Safe standing line for each painted place, as a fraction of frame height (0 = top, 1 = bottom).
 * The cast's feet are kept between min and max, so they stand on the bridge deck, the boardwalk
 * or the arena floor, and never in water or in the air.
 */
export interface PlaceFloor {
  min: number;
  max: number;
}

export const PLACE_FLOORS: Record<EnvironmentKey, PlaceFloor> = {
  stormCity: { min: 0.66, max: 1.06 },
  neonStreet: { min: 0.66, max: 1.06 },
  snowVillage: { min: 0.66, max: 1.06 },
  fireValley: { min: 0.66, max: 1.06 },
  sakuraSchool: { min: 0.68, max: 1.06 },
  moonRooftop: { min: 0.7, max: 1.06 },
  skyHarbor: { min: 0.78, max: 1.0 },
  forest: { min: 0.66, max: 1.06 },
  spaceStation: { min: 0.68, max: 1.06 },
  desertRuins: { min: 0.66, max: 1.06 },
  trainingDojo: { min: 0.7, max: 1.06 },
  meadowHill: { min: 0.66, max: 1.06 },
  sunnyPark: { min: 0.66, max: 1.06 },
  // Bridge: the deck runs from y = 0.757H to 0.827H (landscape), so feet stay on the deck top.
  bridge: { min: 0.755, max: 0.815 },
  bambooGrove: { min: 0.66, max: 1.06 },
  // Starlit lake: the wooden boardwalk starts at 0.855H.
  starlitLake: { min: 0.88, max: 0.99 },
  // Arenas: the floor starts at the horizon (about 0.62H).
  arena: { min: 0.72, max: 1.02 },
  arenaIce: { min: 0.72, max: 1.02 },
  arenaFire: { min: 0.72, max: 1.02 },
  arenaStorm: { min: 0.72, max: 1.02 },
  arenaSky: { min: 0.72, max: 1.02 },
  arenaJungle: { min: 0.72, max: 1.02 },
  arenaCrystal: { min: 0.72, max: 1.02 },
  arenaMoon: { min: 0.72, max: 1.02 },
  arenaDesert: { min: 0.72, max: 1.02 },
};

const ENVIRONMENTS: Record<EnvironmentKey, (c: Ctx) => string> = {
  stormCity: paintStormCity,
  neonStreet: paintNeonStreet,
  snowVillage: paintSnowVillage,
  fireValley: paintFireValley,
  sakuraSchool: paintSakuraSchool,
  moonRooftop: paintMoonRooftop,
  skyHarbor: paintSkyHarbor,
  forest: paintForest,
  spaceStation: paintSpaceStation,
  desertRuins: paintDesertRuins,
  trainingDojo: paintTrainingDojo,
  meadowHill: paintMeadowHill,
  bridge: paintBridge,
  sunnyPark: paintSunnyPark,
  arena: paintArena,
  arenaIce: (c) => paintArenaTheme(c, "arenaIce"),
  arenaFire: (c) => paintArenaTheme(c, "arenaFire"),
  arenaStorm: (c) => paintArenaTheme(c, "arenaStorm"),
  arenaSky: (c) => paintArenaTheme(c, "arenaSky"),
  arenaJungle: (c) => paintArenaTheme(c, "arenaJungle"),
  arenaCrystal: (c) => paintArenaTheme(c, "arenaCrystal"),
  arenaMoon: (c) => paintArenaTheme(c, "arenaMoon"),
  arenaDesert: (c) => paintArenaTheme(c, "arenaDesert"),
  bambooGrove: paintBambooGrove,
  starlitLake: paintStarlitLake,
};

/* ---------- weather, light and finishing layers ---------- */

function weatherLayer(c: Ctx, weather: WeatherKey, amount: number): string {
  if (weather === "clear" || amount <= 0) return "";
  const { W, H, p, rng } = c;
  const density = amount * ((W * H) / (1280 * 720));
  const parts: string[] = [];
  if (weather === "rain") {
    const count = Math.round(70 * density);
    for (let i = 0; i < count; i += 1) {
      const x = rng() * W * 1.08;
      const y = rng() * H;
      const len = 26 + rng() * 62;
      parts.push(`<line x1="${f(x)}" y1="${f(y)}" x2="${f(x - len * 0.22)}" y2="${f(y + len)}" stroke="#d7ebff" stroke-opacity="${f(0.14 + rng() * 0.32)}" stroke-width="${f(0.9 + rng() * 1.5)}" stroke-linecap="round"/>`);
    }
  } else if (weather === "snow") {
    const count = Math.round(84 * density);
    for (let i = 0; i < count; i += 1) parts.push(`<circle cx="${f(rng() * W)}" cy="${f(rng() * H)}" r="${f(1.2 + rng() * 3.4)}" fill="${p.highlight}" fill-opacity="${f(0.35 + rng() * 0.5)}"/>`);
  } else if (weather === "petals") {
    const count = Math.round(46 * density);
    for (let i = 0; i < count; i += 1) {
      const x = rng() * W;
      const y = rng() * H;
      parts.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(4 + rng() * 5)}" ry="${f(1.8 + rng() * 2)}" fill="${rng() > 0.45 ? p.accent : "#ffe9f1"}" fill-opacity="${f(0.42 + rng() * 0.38)}" transform="rotate(${f(rng() * 360)} ${f(x)} ${f(y)})"/>`);
    }
  } else if (weather === "embers") {
    const count = Math.round(56 * density);
    for (let i = 0; i < count; i += 1) parts.push(`<circle cx="${f(rng() * W)}" cy="${f(rng() * H)}" r="${f(1 + rng() * 2.4)}" fill="${p.glow}" fill-opacity="${f(0.4 + rng() * 0.5)}"/>`);
  } else if (weather === "wind") {
    const count = Math.max(5, Math.round(9 * density));
    for (let i = 0; i < count; i += 1) {
      const x = rng() * W * 1.1 - W * 0.15;
      const y = rng() * H * 0.8 + H * 0.05;
      const w = W * (0.25 + rng() * 0.24);
      parts.push(`<path d="M ${f(x)} ${f(y)} q ${f(w * 0.45)} ${f(-H * 0.035)} ${f(w)} ${f(-H * 0.008)} t ${f(w * 0.8)} ${f(H * 0.012)}" fill="none" stroke="${p.highlight}" stroke-opacity="${f(0.12 + rng() * 0.14)}" stroke-width="3" stroke-linecap="round"/>`);
    }
    const leaves = Math.round(18 * density);
    for (let i = 0; i < leaves; i += 1) {
      const x = rng() * W;
      const y = rng() * H;
      parts.push(`<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(4 + rng() * 4)}" ry="${f(1.5 + rng() * 1.6)}" fill="${p.accent}" fill-opacity="${f(0.3 + rng() * 0.35)}" transform="rotate(${f(-30 + rng() * 70)} ${f(x)} ${f(y)})"/>`);
    }
  }
  return parts.join("");
}

function speedLines(c: Ctx, focusX: number, focusY: number, sceneId: number): string {
  const { W, H, p, rng } = c;
  const reach = Math.max(W, H);
  const cx = clamp(focusX, 0.32, 0.68) * W;
  const cy = 0.48 * H;
  const count = Math.round(36 * ((W * H) / (1280 * 720)));
  const parts: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = rng() * Math.PI * 2;
    const r0 = reach * (0.4 + rng() * 0.16);
    const r1 = reach * (0.82 + rng() * 0.38);
    parts.push(`<line x1="${f(cx + Math.cos(angle) * r0)}" y1="${f(cy + Math.sin(angle) * r0 * 0.82)}" x2="${f(cx + Math.cos(angle) * r1)}" y2="${f(cy + Math.sin(angle) * r1 * 0.82)}" stroke="${rng() > 0.42 ? p.highlight : p.accent}" stroke-opacity="${f(0.14 + rng() * 0.3)}" stroke-width="${f(1 + rng() * 2.4)}" stroke-linecap="round"/>`);
  }
  const flip = sceneId % 2 === 0 ? -1 : 1;
  const xa = (0.5 - flip * 0.55) * W;
  const xb = (0.5 + flip * 0.55) * W;
  const cxp = (0.5 + flip * 0.08) * W;
  parts.push(`<path d="M ${f(xa)} ${f(H * 0.8)} Q ${f(cxp)} ${f(H * 0.52)} ${f(xb)} ${f(H * 0.15)}" fill="none" stroke="${p.accent}" stroke-opacity=".14" stroke-width="${f(H * 0.05)}" stroke-linecap="round"/><path d="M ${f(xa)} ${f(H * 0.8)} Q ${f(cxp)} ${f(H * 0.52)} ${f(xb)} ${f(H * 0.15)}" fill="none" stroke="${p.highlight}" stroke-opacity=".55" stroke-width="${f(H * 0.01)}" stroke-linecap="round"/>`);
  return parts.join("");
}

function finishingLayer(c: Ctx, scene: FilmScene, focusX: number, focusY: number): string {
  const { W, H, p, rng } = c;
  const parts: string[] = [];
  // Soft diagonal light shafts from the upper corner.
  const shaftColor = p.glow;
  for (let i = 0; i < 3; i += 1) {
    const x = W * (0.05 + i * 0.3 + rng() * 0.08);
    const wTop = W * (0.03 + rng() * 0.035);
    const wBot = W * (0.1 + rng() * 0.08);
    const skew = W * (0.15 + rng() * 0.12);
    parts.push(`<path d="M ${f(x)} 0 L ${f(x + wTop)} 0 L ${f(x + wBot + skew)} ${f(c.horizon)} L ${f(x + skew)} ${f(c.horizon)} Z" fill="${shaftColor}" fill-opacity="${f(0.035 + rng() * 0.035)}"/>`);
  }
  // Dramatic key light: one strong beam from the upper left, with a bright core and a
  // cool counter-rim from the right. Pure SVG shapes, so the paint cost stays low.
  parts.push(
    `<path d="M ${f(W * 0.01)} 0 L ${f(W * 0.15)} 0 L ${f(W * 0.5)} ${f(c.horizon)} L ${f(W * 0.3)} ${f(c.horizon)} Z" fill="${p.highlight}" fill-opacity=".06"/>` +
      `<path d="M ${f(W * 0.04)} 0 L ${f(W * 0.085)} 0 L ${f(W * 0.4)} ${f(c.horizon)} L ${f(W * 0.34)} ${f(c.horizon)} Z" fill="${p.glow}" fill-opacity=".07"/>` +
      `<path d="M ${f(W * 0.82)} 0 L ${f(W * 0.92)} 0 L ${f(W * 0.78)} ${f(c.horizon * 0.8)} L ${f(W * 0.72)} ${f(c.horizon * 0.8)} Z" fill="${p.highlight}" fill-opacity=".04"/>`,
  );
  // Deep framing shadows in the top corners pull the eye toward the lit middle of the scene.
  parts.push(
    `<path d="M 0 0 L ${f(W * 0.24)} 0 Q ${f(W * 0.06)} ${f(H * 0.12)} 0 ${f(H * 0.32)} Z" fill="${p.shadow}" fill-opacity=".34"/>` +
      `<path d="M ${f(W)} 0 L ${f(W * 0.78)} 0 Q ${f(W * 0.94)} ${f(H * 0.1)} ${f(W)} ${f(H * 0.28)} Z" fill="${p.shadow}" fill-opacity=".3"/>`,
  );
  // Floating light motes in the air.
  const motes = Math.round(20 * clamp((W * H) / (1280 * 720), 0.6, 2.2));
  for (let i = 0; i < motes; i += 1) {
    const mx = W * (0.04 + rng() * 0.92);
    const my = H * (0.08 + rng() * 0.56);
    parts.push(`<circle cx="${f(mx)}" cy="${f(my)}" r="${f(1 + rng() * 2.4)}" fill="${i % 3 === 0 ? p.glow : p.highlight}" fill-opacity="${f(0.15 + rng() * 0.3)}"/>`);
  }
  // Soft depth fog near the horizon gives the scene a sense of distance.
  parts.push(`<rect x="0" y="${f(c.horizon - c.H * 0.05)}" width="${c.W}" height="${f(c.H * 0.11)}" fill="${c.p.highlight}" fill-opacity=".07"/>`);
  // Second, wider fog band and a pale horizon strip add more air between the far and near layers.
  parts.push(`<rect x="0" y="${f(c.horizon - c.H * 0.11)}" width="${c.W}" height="${f(c.H * 0.22)}" fill="${c.p.skyBottom}" fill-opacity=".07"/>`);
  parts.push(`<rect x="0" y="${f(c.horizon - c.H * 0.016)}" width="${c.W}" height="${f(c.H * 0.032)}" fill="${c.p.glow}" fill-opacity=".14"/>`);
  // Near foreground framing: soft dark ground shapes in the bottom corners and low mist
  // give every place a close layer in front of the action.
  parts.push(`<path d="M 0 ${f(H)} L 0 ${f(H * 0.93)} Q ${f(W * 0.07)} ${f(H * 0.895)} ${f(W * 0.16)} ${f(H)} Z" fill="${p.shadow}" fill-opacity=".55"/>`);
  parts.push(`<path d="M ${f(W)} ${f(H)} L ${f(W)} ${f(H * 0.93)} Q ${f(W * 0.93)} ${f(H * 0.895)} ${f(W * 0.84)} ${f(H)} Z" fill="${p.shadow}" fill-opacity=".55"/>`);
  parts.push(cloud(W * 0.08, H * 0.985, W * 0.16, p.highlight, 0.09));
  parts.push(cloud(W * 0.92, H * 0.985, W * 0.16, p.highlight, 0.09));
  if (scene.speedLines) parts.push(speedLines(c, focusX, focusY, scene.id));
  // Depth: darker top and bottom, soft reflection glow near the horizon.
  parts.push(`<rect width="${W}" height="${f(H * 0.2)}" fill="url(#topFade)" opacity=".5"/>`);
  parts.push(`<rect y="${f(H * 0.62)}" width="${W}" height="${f(H * 0.38)}" fill="url(#bottomFade)" opacity=".62"/>`);
  parts.push(`<ellipse cx="${f(focusX * W)}" cy="${f(c.horizon)}" rx="${f(W * 0.46)}" ry="${f(H * 0.055)}" fill="${p.glow}" fill-opacity=".07"/>`);
  parts.push(`<rect width="${W}" height="${H}" fill="url(#vignette)"/>`);
  return parts.join("");
}

/**
 * Paints one complete 2D cartoon background for a scene. The world is built
 * from scratch with vector art (sky, skyline, landscape, props, light, weather).
 * The uploaded reference picture is never used as image pixels here: it only
 * supplies the lead character's colors through extractReferenceColors().
 */
export interface PaintedKeyframeLayers {
  background: Buffer;
  midground: Buffer;
  foreground: Buffer;
}

export interface PaintedKeyframe {
  /** Flat composite image kept for disk storage and previews. */
  image: Buffer;
  /** Depth-separated layers used for real parallax compositing. Missing when one AI image is used. */
  layers?: PaintedKeyframeLayers;
  /** True when the background came from the free AI image service. */
  aiUsed?: boolean;
  /** Background prompt used for the free AI image service (for logs and checks). */
  prompt?: string;
}

/** Extra story details used to make each scene background match the user's prompt. */
export interface PaintContext {
  /** The user's story prompt (the plan logline). */
  story?: string;
  /** Main film mood (palette key). */
  mood?: string;
  /** Film title. */
  title?: string;
  /** Animation style picked by the plan; bright fight/kids styles get flat cartoon scenery prompts. */
  style?: string;
  /** One fixed world for the whole film: every shot paints this same place, palette and seed. */
  world?: {
    environment: EnvironmentKey;
    palette: PaletteKey;
    weather: WeatherKey;
    weatherAmount: number;
    seed: number;
  };
}

const TIME_OF_DAY: Record<PaletteKey, string> = {
  moonBlue: "night",
  rainTeal: "rainy night",
  ember: "dusk",
  sakura: "spring evening",
  frost: "cold winter day",
  skyAzure: "bright daytime",
  goldDawn: "early dawn",
  stormViolet: "stormy night",
};

/** Short art direction for each painted world, written for a 2D anime background. */
const ENV_ART: Record<EnvironmentKey, string> = {
  stormCity: "stormy city avenue with dark towers, glowing windows and wet reflective road",
  neonStreet: "narrow city shopping street at night with bright neon signs and glowing shop fronts",
  snowVillage: "small snowy village with wooden cottages, snow covered pines and a frozen pond",
  fireValley: "volcanic valley with a glowing lava river, dark rock spires and a red torii gate",
  sakuraSchool: "japanese school building and courtyard framed by blooming cherry blossom trees",
  moonRooftop: "city rooftop at night with a huge full moon, railings and a water tower",
  skyHarbor: "harbor pier and airport runway at sunset with a sea horizon and distant airplane",
  forest: "deep green forest with tall tree trunks, a winding dirt path and soft sunbeams",
  spaceStation: "futuristic space station corridor with large windows looking out on stars and planets",
  desertRuins: "ancient stone desert ruins with broken pillars, sand dunes and golden light",
  trainingDojo: "traditional wooden martial arts dojo interior with paper screens and a polished floor",
  meadowHill: "wide green meadow hill with wildflowers and soft clouds in a blue sky",
  bridge: "long stone suspension bridge over a river valley with cables and lamps",
  sunnyPark: "sunny green city park with round leafy trees, a winding path, a wooden bench and flower beds under a bright blue sky",
  arena: "grand stone battle arena with tiered spectator stands, colorful banners, burning braziers and a sand fighting floor",
  arenaIce: "frozen ice battle arena with blue ice stands, hanging icicles, snow banks and a snowy fighting floor",
  arenaFire: "volcanic battle arena with dark red stone stands, glowing lava cracks, burning braziers and floating embers",
  arenaStorm: "storm battle arena with purple stone stands, purple banners and forked lightning in a violet night sky",
  arenaSky: "floating white marble battle arena above the clouds with clouds floating around and a golden floor",
  arenaJungle: "jungle temple battle arena with mossy green stone stands, hanging vines with leaves and a mossy stone floor",
  arenaCrystal: "crystal cave battle arena with glowing purple and blue gem pillars, sparkling crystals and a bright floor",
  arenaMoon: "moonlit night battle arena with silver stone stands, torches and a big pale full moon",
  arenaDesert: "desert battle arena with sandstone stands, tall obelisks, golden sand dunes and warm sunlight",
  bambooGrove: "quiet green bamboo grove with tall stalks, leaf clusters, a stone path and a small stone lantern",
  starlitLake: "calm mountain lake at night with a full moon, starry sky, wooden dock, lantern and moon reflection on the water",
};

/** Bright, simple scenery for the flat kids-cartoon and stick-fighter fight looks. */
const ENV_KIDS_ART: Record<EnvironmentKey, string> = {
  stormCity: "sunny cartoon city street with colorful simple buildings and a clean road",
  neonStreet: "cheerful cartoon town street with colorful shop fronts and awnings",
  snowVillage: "sunny cartoon snowy village with round snow hills and colorful cottages",
  fireValley: "bright cartoon volcano valley with friendly orange lava and rounded hills",
  sakuraSchool: "bright cartoon school yard with pink cherry blossom trees and a simple school building",
  moonRooftop: "cartoon rooftop under a deep blue starry sky with a big friendly moon",
  skyHarbor: "sunny cartoon harbor with blue sea, white boats and fluffy clouds",
  forest: "bright cartoon forest with round green trees, bushes and a winding dirt path",
  spaceStation: "colorful cartoon space station with big round windows and smiling stars",
  desertRuins: "sunny cartoon desert with golden sand dunes and simple stone ruins",
  trainingDojo: "bright cartoon martial arts dojo with a wooden floor, paper screens and red pillars",
  meadowHill: "bright cartoon green meadow hill with wildflowers, a few round trees and fluffy white clouds in a light blue sky",
  bridge: "sunny cartoon stone bridge over a sparkling blue river with green hills",
  sunnyPark: "bright cartoon sunny green park with round leafy trees, a winding path, a wooden bench and colorful flowers under a light blue sky with fluffy white clouds and a happy sun",
  arena: "bright cartoon stone battle arena with tiered stands full of cheering fans, red and blue banners, burning braziers on stone pillars and a wide sand fighting floor under a sunny blue sky",
  arenaIce: "bright cartoon frozen battle arena with blue ice stands, hanging icicles, snow banks and a wide icy white fighting floor under a clear cold sky",
  arenaFire: "bright cartoon volcanic battle arena with dark red stone stands, glowing orange lava cracks on the floor, burning braziers and floating embers",
  arenaStorm: "bright cartoon storm battle arena with dark purple stone stands, purple banners and forked lightning bolts in a violet night sky",
  arenaSky: "bright cartoon sky battle arena with white marble stands, fluffy clouds floating behind and around it and a golden white fighting floor under a bright blue sky",
  arenaJungle: "bright cartoon jungle temple battle arena with mossy green stone stands, hanging vines with leaves, moss patches and a sandy stone fighting floor",
  arenaCrystal: "bright cartoon crystal cave battle arena with glowing purple and blue gem pillars, sparkling crystals and a bright stone fighting floor",
  arenaMoon: "bright cartoon moonlit battle arena with silver stone stands, burning torches and a big pale full moon in a starry sky",
  arenaDesert: "bright cartoon desert battle arena with sandstone stands, tall obelisks, golden sand dunes and a wide sandy floor under a sunny sky",
  bambooGrove: "bright cartoon bamboo grove with tall green stalks, big leaves, a stone path and a small glowing stone lantern",
  starlitLake: "bright cartoon mountain lake at night with a full moon, stars, a wooden dock, a lantern and shining water reflections",
};

/** Builds a fresh, scene-specific background prompt. No text and no characters. */
function backgroundPrompt(scene: FilmScene, context?: PaintContext): string {
  // The world (place, palette, weather) is the same for every shot of one film.
  const place = context?.world?.environment ?? scene.environment;
  const paletteKey = context?.world?.palette ?? scene.palette;
  const weatherKey = context?.world?.weather ?? scene.weather;
  const weatherAmount = context?.world ? context.world.weatherAmount : scene.weatherAmount;
  const palette = PALETTES[paletteKey] ?? PALETTES.moonBlue;
  const bright = context?.style === "fight" || context?.style === "kids";
  const story = (context?.story || scene.storyBeat || scene.keyframePrompt || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  const weather =
    weatherKey === "clear" || weatherAmount <= 0
      ? ""
      : `${weatherKey === "petals" ? "falling cherry petals" : weatherKey} weather`;
  const house = scene.entrance ? "a simple cartoon house with a wooden front door on the left side" : "";
  if (bright) {
    // Flat, bright kids-cartoon scenery. No characters and no text, so the animated cast sits on top cleanly.
    return [
      "empty scenery background only, no people, no characters, no humans, no animals",
      `bright flat 2D kids cartoon background of ${ENV_KIDS_ART[place] ?? ENV_KIDS_ART.meadowHill}`,
      "daytime, light blue sky, vivid saturated colors, simple clean shapes, thick clean outlines",
      house,
      weather,
      story ? `story: ${story}` : "",
      "empty stage for cartoon characters, no characters, no people, no animals, no text, no letters, no logo, no watermark, no border",
    ]
      .filter(Boolean)
      .join(", ")
      .slice(0, 760);
  }
  const title = (context?.title || scene.title || "").replace(/\s+/g, " ").trim().slice(0, 80);
  const mood = [palette.description, context?.mood ? `${context.mood} film mood` : ""].filter(Boolean).join(", ");
  return [
    `2D anime cartoon background painting of ${ENV_ART[place] ?? place}`,
    house,
    `time of day: ${TIME_OF_DAY[paletteKey] ?? "day"}`,
    `mood and light: ${mood}`,
    weather,
    title ? `scene \"${title}\"` : "",
    story ? `story: ${story}` : "",
    "clean line art, cel shading, rich detailed painted light, wide empty stage, no characters, no people, no text, no letters, no logo, no watermark, no border",
  ]
    .filter(Boolean)
    .join(", ")
    .slice(0, 800);
}

/** Fetches one anime background from the free image service. Returns null on any failure. */
async function fetchAiBackground(
  prompt: string,
  width: number,
  height: number,
  seed: number,
): Promise<Buffer | null> {
  try {
    const raw = await fetchPollinationsImage(prompt, width, height, seed, 25000);
    if (!raw || raw.length < 1000) return null;
    // Decode and normalize so a broken reply can never fail the render.
    const upright = await sharp(raw).rotate().toBuffer({ resolveWithObject: true });
    const sw = upright.info.width;
    const sh = upright.info.height;
    if (sw < 32 || sh < 32) return null;
    // Trim the bottom-right corner (14% of the width, 12% of the height) so the free
    // image service's small corner watermark falls outside the painted frame.
    const normalized = await sharp(upright.data)
      .extract({ left: 0, top: 0, width: Math.max(8, Math.round(sw * 0.86)), height: Math.max(8, Math.round(sh * 0.88)) })
      .resize(width, height, { fit: "cover" })
      .jpeg({ quality: 92 })
      .toBuffer();
    return normalized.length > 1000 ? normalized : null;
  } catch {
    return null;
  }
}

/** Warm sunlit palette for the battle arena, so its sand and stone stay warm all the way down. */
const ARENA_PALETTE: Palette = {
  name: "Arena Day",
  description: "clear light blue sky, white clouds and warm sunshine",
  skyTop: "#3a97e3",
  skyMid: "#86ccf5",
  skyBottom: "#dcf4ff",
  glow: "#fff7cf",
  accent: "#ffd34d",
  cloud: "#ffffff",
  highlight: "#ffffff",
  shadow: "#7a4f28",
  brightness: 1.08,
  saturation: 1.22,
  contrast: 1.02,
};

/** Sky and light for each arena style, so every arena has its own mood. */
const ARENA_PALETTES: Record<string, Palette> = {
  arena: ARENA_PALETTE,
  arenaIce: { ...ARENA_PALETTE, name: "Ice Arena", skyTop: "#3f8fd6", skyMid: "#a9dcff", skyBottom: "#eefaff", glow: "#eafcff", accent: "#7fe0ff", cloud: "#ffffff", shadow: "#4a6f96" },
  arenaFire: { ...ARENA_PALETTE, name: "Fire Arena", skyTop: "#3a1210", skyMid: "#9a3a1c", skyBottom: "#ffb46a", glow: "#ffe0a0", accent: "#ff7a2f", cloud: "#a0522d", shadow: "#5a1f12" },
  arenaStorm: { ...ARENA_PALETTE, name: "Storm Arena", skyTop: "#241750", skyMid: "#5a3fa0", skyBottom: "#b89cff", glow: "#e8e0ff", accent: "#ffe066", cloud: "#8f7ad6", shadow: "#2a1e55" },
  arenaSky: { ...ARENA_PALETTE, name: "Sky Arena", skyTop: "#3a97e3", skyMid: "#9fd6fa", skyBottom: "#fff3d6", glow: "#fff6cf", accent: "#ffd34d", cloud: "#ffffff", shadow: "#7a6a4a" },
  arenaJungle: { ...ARENA_PALETTE, name: "Jungle Arena", skyTop: "#3f9c5a", skyMid: "#9fd67a", skyBottom: "#eaf7c9", glow: "#fff7cf", accent: "#ffd34d", cloud: "#ffffff", shadow: "#3f5e2a" },
  arenaCrystal: { ...ARENA_PALETTE, name: "Crystal Arena", skyTop: "#241a5a", skyMid: "#5a46a8", skyBottom: "#c9b4ff", glow: "#e9e0ff", accent: "#7fe0ff", cloud: "#9a86e0", shadow: "#2a1e55" },
  arenaMoon: { ...ARENA_PALETTE, name: "Moon Arena", skyTop: "#10142e", skyMid: "#2c3766", skyBottom: "#8fa2d8", glow: "#e8eeff", accent: "#ffe9a8", cloud: "#5a6690", shadow: "#161c38" },
  arenaDesert: { ...ARENA_PALETTE, name: "Desert Arena", skyTop: "#3f97d6", skyMid: "#f0c27a", skyBottom: "#ffe7b8", glow: "#fff6cf", accent: "#ffb347", cloud: "#fff3dc", shadow: "#7a5228" },
};

/** True for the hand-painted battle arena places, which never use an AI background. */
export function isArenaPlace(env: string): boolean {
  return (
    env === "arena" ||
    env === "arenaIce" ||
    env === "arenaFire" ||
    env === "arenaStorm" ||
    env === "arenaSky" ||
    env === "arenaJungle" ||
    env === "arenaCrystal" ||
    env === "arenaMoon" ||
    env === "arenaDesert"
  );
}

/** Sunny flat-cartoon palette for the bright fight and kids styles, painted as a daytime scene. */
const DAY_PALETTE: Palette = {
  name: "Sunny Day",
  description: "clear light blue sky, white clouds and warm sunshine",
  skyTop: "#3a97e3",
  skyMid: "#86ccf5",
  skyBottom: "#dcf4ff",
  glow: "#fff7cf",
  accent: "#ffd34d",
  cloud: "#ffffff",
  highlight: "#ffffff",
  // Warm green shadow so the painted ground reads as sunny grass, not blue pavement.
  shadow: "#2f7d46",
  brightness: 1.08,
  saturation: 1.22,
  contrast: 1.02,
};

const ENV_PROMPT: Record<string, string> = {
  stormCity: "stormy cyberpunk city at night with neon signs and wet streets",
  neonStreet: "neon lit city street at night with glowing signs",
  snowVillage: "snowy village with wooden houses and falling snow",
  fireValley: "volcanic valley with lava and dark rocks",
  sakuraSchool: "japanese school courtyard with cherry blossoms",
  moonRooftop: "rooftop under a large moon and starry sky",
  skyHarbor: "harbor at sunset with ships and sky",
  forest: "deep forest with tall trees and sunlight beams",
  spaceStation: "futuristic space station interior with stars outside",
  desertRuins: "ancient desert ruins in golden sand",
  trainingDojo: "traditional martial arts dojo interior",
  meadowHill: "green meadow hill under blue sky with clouds",
  bridge: "stone bridge over a river in a valley",
  sunnyPark: "sunny green park with trees, a path and a bench under blue sky",
  arena: "stone battle arena with stands, banners, braziers and a sand floor",
  arenaCrystal: "crystal cave arena with gem pillars and sparkling crystals",
  arenaMoon: "moonlit arena with torches under a big full moon",
  arenaDesert: "desert arena with sandstone stands and tall obelisks",
  bambooGrove: "quiet bamboo grove with tall green stalks and a stone path",
  starlitLake: "calm mountain lake at night with a full moon and a wooden dock",
};

async function paintKeyframeUncached(
  _reference: Buffer,
  scene: FilmScene,
  size: PaintSize,
  context?: PaintContext,
): Promise<PaintedKeyframe> {
  const width = Math.max(64, Math.round(size.width));
  const height = Math.max(64, Math.round(size.height));
  const brightStyle = context?.style === "fight" || context?.style === "kids";
  // Every shot of a film paints the same world: fixed place, palette, weather and seed.
  const world = context?.world;
  const ws: FilmScene = world
    ? { ...scene, environment: world.environment, palette: world.palette, weather: world.weather, weatherAmount: world.weatherAmount, seed: world.seed }
    : scene;
  const brightPalette = ARENA_PALETTES[ws.environment] ?? DAY_PALETTE;
  const paletteForGrade = brightStyle ? brightPalette : PALETTES[ws.palette] ?? PALETTES.moonBlue;
  const gradeOverlay: OverlayOptions = {
    input: Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="grade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${paletteForGrade.skyTop}" stop-opacity=".16"/><stop offset=".45" stop-color="${paletteForGrade.skyMid}" stop-opacity="0"/><stop offset="1" stop-color="${paletteForGrade.skyBottom}" stop-opacity=".14"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#grade)"/></svg>`,
    ),
    blend: "soft-light",
  };

  // The battle arena is always hand-painted, so it always looks like a real arena.
  // Other places try the free AI image service first; on any failure they fall back to the painted vector world.
  if (process.env.KAGE_NO_AI_IMAGE !== "1" && !isArenaPlace(ws.environment)) {
    try {
      const prompt = backgroundPrompt(ws, context);
      const ai = await fetchAiBackground(prompt, width, height, ws.seed);
      if (ai) {
        const image = await sharp(ai)
          .resize(width, height, { fit: "cover" })
          .composite([gradeOverlay])
          .jpeg({ quality: 93, chromaSubsampling: "4:4:4" })
          .toBuffer();
        return { image, aiUsed: true, prompt };
      }
    } catch {
      // Fall back to the painted background below.
    }
  }

  const W = VIEW_W;
  const H = Math.round((VIEW_W * height) / width);
  const tall = H > W;
  const horizon = H * (tall ? 0.6 : 0.62);
  const palette = brightStyle ? brightPalette : PALETTES[ws.palette] ?? PALETTES.moonBlue;
  // The world seed (not the scene id) drives the vector world, so every shot shows the same place.
  const rng = makeRng(ws.seed * 13 + ws.environment.length * 101 + 17);
  const ctx: Ctx = { W, H, horizon, p: palette, rng };

  const sky = `<defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette.skyTop}"/><stop offset=".46" stop-color="${palette.skyMid}"/><stop offset="1" stop-color="${palette.skyBottom}"/></linearGradient>
    <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(palette.skyBottom, 0.72)}"/><stop offset=".5" stop-color="${shade(palette.shadow, 1.55)}"/><stop offset="1" stop-color="${palette.shadow}"/></linearGradient>
    <radialGradient id="halo" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${palette.glow}" stop-opacity=".7"/><stop offset=".35" stop-color="${palette.glow}" stop-opacity=".24"/><stop offset="1" stop-color="${palette.glow}" stop-opacity="0"/></radialGradient>
    <radialGradient id="lampGlow" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${palette.glow}" stop-opacity=".42"/><stop offset="1" stop-color="${palette.glow}" stop-opacity="0"/></radialGradient>
    <radialGradient id="planetShade" cx="36%" cy="32%" r="72%"><stop offset="0" stop-color="#ffffff" stop-opacity=".34"/><stop offset=".5" stop-color="${palette.skyMid}" stop-opacity=".05"/><stop offset="1" stop-color="${palette.shadow}" stop-opacity=".78"/></radialGradient>
    <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette.shadow}" stop-opacity=".78"/><stop offset="1" stop-color="${palette.shadow}" stop-opacity="0"/></linearGradient>
    <linearGradient id="bottomFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${palette.shadow}" stop-opacity="0"/><stop offset="1" stop-color="${palette.shadow}" stop-opacity=".8"/></linearGradient>
    <radialGradient id="vignette" cx="50%" cy="47%" r="74%"><stop offset=".5" stop-color="${palette.shadow}" stop-opacity="0"/><stop offset=".82" stop-color="${palette.shadow}" stop-opacity=".2"/><stop offset="1" stop-color="${palette.shadow}" stop-opacity=".7"/></radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>`;

  const starCount = tall ? 150 : 90;
  const darkSky = ["stormViolet", "moonBlue", "rainTeal", "ember"].includes(ws.palette);
  const skyExtras =
    (darkSky ? stars(ctx, horizon * 0.8, starCount) : "") +
    cloud(W * (0.12 + rng() * 0.1), horizon * (0.22 + rng() * 0.08), W * (0.16 + rng() * 0.06), palette.cloud, 0.2) +
    cloud(W * (0.76 + rng() * 0.1), horizon * (0.42 + rng() * 0.1), W * (0.15 + rng() * 0.05), palette.cloud, 0.16) +
    (tall ? cloud(W * 0.28, horizon * 0.72, W * 0.22, palette.cloud, 0.18) : "");
  const focusX = 0.5 + (rng() - 0.5) * 0.16;
  const focusY = 0.46 + (rng() - 0.5) * 0.14;

  const env = (ENVIRONMENTS[ws.environment] ?? ENVIRONMENTS.moonRooftop)(ctx);
  const finish = finishingLayer(ctx, ws, focusX, focusY);
  const defsMatch = sky.match(/<defs>[\s\S]*<\/defs>/);
  const defs = defsMatch ? defsMatch[0] : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${sky}${skyExtras}${env}${finish}</svg>`;
  // Depth-separated SVGs for real parallax: sky+clouds (back), environment (mid), lighting overlay (front).
  const bgSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${sky}${skyExtras}</svg>`;
  const midSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${defs}${env}</svg>`;
  const fgSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${defs}${finish}</svg>`;

  const layers: OverlayOptions[] = [gradeOverlay];

  const finishWithNote = finish;

  const svgWithFinish = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${sky}${skyExtras}${env}${finishWithNote}</svg>`;

  const image = await sharp(Buffer.from(svgWithFinish))
    .resize(width, height, { fit: "fill" })
    .composite(layers)
    .sharpen({ sigma: 0.65 })
    .jpeg({ quality: 94, chromaSubsampling: "4:4:4" })
    .toBuffer();

  const rasterize = (s: string) =>
    sharp(Buffer.from(s)).resize(width, height, { fit: "fill" }).png().toBuffer();

  let background: Buffer;
  let midground: Buffer;
  let foreground: Buffer;
  [background, midground, foreground] = await Promise.all([
    rasterize(bgSvg),
    rasterize(midSvg),
    rasterize(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${defs}${finishWithNote}</svg>`),
  ]);

  return { image, layers: { background, midground, foreground }, aiUsed: false };
}

/**
 * Backgrounds are painted once per film world. Every shot of one film shares the
 * same place, palette, weather, seed and size, so the finished background is kept
 * in memory and handed to the next shot instead of being painted again. This cuts
 * a large part of the time each shot takes.
 */
const paintedBgCache = new Map<string, PaintedKeyframe>();

export async function paintKeyframe(
  _reference: Buffer,
  scene: FilmScene,
  size: PaintSize,
  context?: PaintContext,
): Promise<PaintedKeyframe> {
  const width = Math.max(64, Math.round(size.width));
  const height = Math.max(64, Math.round(size.height));
  const world = context?.world;
  const ws: FilmScene = world
    ? { ...scene, environment: world.environment, palette: world.palette, weather: world.weather, weatherAmount: world.weatherAmount, seed: world.seed }
    : scene;
  const key = [
    ws.environment, ws.palette, ws.weather, ws.weatherAmount, ws.seed, width, height,
    context?.style ?? "", context?.story ?? "", context?.title ?? "", scene.entrance ? 1 : 0,
  ].join("|");
  const hit = paintedBgCache.get(key);
  if (hit) {
    // Hand out a fresh header copy of the images so callers cannot mutate the cache.
    return {
      ...hit,
      image: Buffer.from(hit.image),
      layers: hit.layers
        ? { background: Buffer.from(hit.layers.background), midground: Buffer.from(hit.layers.midground), foreground: Buffer.from(hit.layers.foreground) }
        : undefined,
    };
  }
  const made = await paintKeyframeUncached(_reference, scene, size, context);
  if (paintedBgCache.size >= 16) paintedBgCache.clear();
  paintedBgCache.set(key, {
    ...made,
    image: Buffer.from(made.image),
    layers: made.layers
      ? { background: Buffer.from(made.layers.background), midground: Buffer.from(made.layers.midground), foreground: Buffer.from(made.layers.foreground) }
      : undefined,
  });
  return made;
}

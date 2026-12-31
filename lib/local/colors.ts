import sharp from "sharp";

export interface RefColors {
  hair: string;
  skin: string;
  top: string;
  bottom: string;
  accent: string;
  eye: string;
}

interface Cluster {
  r: number;
  g: number;
  b: number;
  weight: number;
}

type Rgb = [number, number, number];

function hex([r, g, b]: Rgb): string {
  const to = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d > 0.0001) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = ((h % 360) + 360) % 360 / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

function adjust(rgb: Rgb, dl: number, ds = 0): Rgb {
  const [h, s, l] = rgbToHsl(rgb);
  return hslToRgb(h, Math.max(0, Math.min(1, s + ds)), Math.max(0.06, Math.min(0.96, l + dl)));
}

function dist(a: Rgb, b: Rgb): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

export async function extractReferenceColors(reference: Buffer): Promise<RefColors | null> {
  let data: Buffer;
  let channels: number;
  try {
    const res = await sharp(reference)
      .rotate()
      .resize(56, 56, { fit: "cover" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    data = res.data;
    channels = res.info.channels;
  } catch {
    return null;
  }

  const pixels: Rgb[] = [];
  for (let i = 0; i + channels - 1 < data.length; i += channels) {
    pixels.push([data[i], data[i + 1], data[i + 2]]);
  }
  if (pixels.length < 40) return null;

  const k = 6;
  const centers: Rgb[] = [];
  for (let i = 0; i < k; i += 1) {
    centers.push(pixels[Math.floor(((i + 0.5) / k) * pixels.length)]);
  }
  let assign = new Array<number>(pixels.length).fill(0);
  for (let round = 0; round < 10; round += 1) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pixels.length; i += 1) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c += 1) {
        const d = dist(pixels[i], centers[c]);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      assign[i] = best;
      sums[best][0] += pixels[i][0];
      sums[best][1] += pixels[i][1];
      sums[best][2] += pixels[i][2];
      sums[best][3] += 1;
    }
    for (let c = 0; c < k; c += 1) {
      if (sums[c][3] > 0) {
        centers[c] = [
          sums[c][0] / sums[c][3],
          sums[c][1] / sums[c][3],
          sums[c][2] / sums[c][3],
        ];
      }
    }
  }

  const clusters: Cluster[] = centers.map((c, index) => ({
    r: c[0],
    g: c[1],
    b: c[2],
    weight: assign.filter((a) => a === index).length / pixels.length,
  }));
  const used = clusters.filter((c) => c.weight > 0.025);
  if (used.length === 0) return null;

  const info = used.map((c) => {
    const rgb: Rgb = [c.r, c.g, c.b];
    const [h, s, l] = rgbToHsl(rgb);
    return { c, rgb, h, s, l };
  });

  const skinCandidates = info
    .filter((p) => p.l > 0.42 && p.l < 0.92 && p.s > 0.08 && p.s < 0.62 && (p.h < 55 || p.h > 330))
    .sort((a, b) => b.c.weight * b.l - a.c.weight * a.l);
  const skin = skinCandidates[0]?.rgb ?? [242, 214, 188];

  const hairPick = [...info].sort((a, b) => a.l - b.l)[0];
  const hair = adjust(hairPick.rgb, Math.max(0, 0.2 - hairPick.l), 0.08);

  const outfit = info
    .filter((p) => Math.abs(p.l - hairPick.l) > 0.12 && dist(p.rgb, skin) > 5000)
    .sort((a, b) => b.c.weight - a.c.weight);
  const topPick = outfit[0] ?? info.sort((a, b) => b.c.weight - a.c.weight)[0];
  const top = adjust(topPick.rgb, adjustTone(topPick.l));

  const bottomSource =
    outfit.find((p) => dist(p.rgb, topPick.rgb) > 3500) ?? { ...topPick, rgb: topPick.rgb };
  const bottom = adjust(bottomSource.rgb, -0.14, 0.02);

  const accentPick = [...info].sort((a, b) => b.s * Math.sqrt(b.c.weight) - a.s * Math.sqrt(a.c.weight))[0];
  const accent = adjust(accentPick.rgb, accentPick.l < 0.45 ? 0.18 : -0.04, 0.12);

  const eyePick = [...info].sort((a, b) => b.s - a.s).find((p) => p.l < 0.6) ?? accentPick;
  const eye = adjust(eyePick.rgb, 0.06, 0.1);

  return {
    hair: hex(hair),
    skin: hex(skin),
    top: hex(top),
    bottom: hex(bottom),
    accent: hex(accent),
    eye: hex(eye),
  };
}

function adjustTone(lightness: number): number {
  if (lightness < 0.22) return 0.16;
  if (lightness > 0.82) return -0.1;
  return 0;
}

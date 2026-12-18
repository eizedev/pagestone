// How far apart two colours look, for the test of the default chart colours: CIEDE2000 (CIE 142,
// as Sharma, Wu and Dalal give it) between their CIELAB values, under normal vision, the three
// colour vision deficiencies at full severity (Machado, Oliveira and Fernandes, 2009) and in
// greyscale, where only the lightness is left.
import { srgb } from "../../../src/engine/tokens/dtcg.ts";

export const VISIONS = ["normal", "protanopia", "deuteranopia", "tritanopia", "greyscale"] as const;
export type Vision = (typeof VISIONS)[number];

type Vector = [number, number, number];

// linear sRGB to linear sRGB as a dichromat sees it, severity 1 (Machado et al., table)
const DICHROMACY: Record<"protanopia" | "deuteranopia" | "tritanopia", Vector[]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};

const linear = (u: number) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const dot = (row: Vector, [r, g, b]: Vector) => row[0] * r + row[1] * g + row[2] * b;

/** The linear sRGB of a hex colour as `vision` sees it. */
function seen(hex: string, vision: Vision): Vector {
  const [r, g, b] = srgb(hex).components.map(linear) as Vector;
  if (vision === "normal") return [r, g, b];
  if (vision === "greyscale") {
    const y = dot([0.2126, 0.7152, 0.0722], [r, g, b]);
    return [y, y, y];
  }
  return DICHROMACY[vision].map((row) => clamp(dot(row, [r, g, b]))) as Vector;
}

/** CIELAB (D65) of a linear sRGB colour. */
function lab(rgb: Vector): Vector {
  const x = dot([0.4124, 0.3576, 0.1805], rgb) / 0.95047;
  const y = dot([0.2126, 0.7152, 0.0722], rgb);
  const z = dot([0.0193, 0.1192, 0.9505], rgb) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

const RAD = Math.PI / 180;
const hue = (b: number, a: number) => (Math.atan2(b, a) / RAD + 360) % 360;
const seventh = (c: number) => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7));

/** CIEDE2000 between two CIELAB colours. */
export function ciede2000([l1, a1, b1]: Vector, [l2, a2, b2]: Vector): number {
  const g = 0.5 * (1 - seventh((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2));
  const [p1, p2] = [(1 + g) * a1, (1 + g) * a2];
  const [c1, c2] = [Math.hypot(p1, b1), Math.hypot(p2, b2)];
  const [h1, h2] = [c1 === 0 ? 0 : hue(b1, p1), c2 === 0 ? 0 : hue(b2, p2)];
  let dh = c1 * c2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh / 2) * RAD);
  const [lm, cm] = [(l1 + l2) / 2, (c1 + c2) / 2];
  let hm = h1 + h2;
  if (c1 * c2 !== 0)
    hm = Math.abs(h1 - h2) > 180 ? (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2 : (h1 + h2) / 2;
  const t =
    1 -
    0.17 * Math.cos((hm - 30) * RAD) +
    0.24 * Math.cos(2 * hm * RAD) +
    0.32 * Math.cos((3 * hm + 6) * RAD) -
    0.2 * Math.cos((4 * hm - 63) * RAD);
  const sl = 1 + (0.015 * (lm - 50) ** 2) / Math.sqrt(20 + (lm - 50) ** 2);
  const [sc, sh] = [1 + 0.045 * cm, 1 + 0.015 * cm * t];
  const rt = -Math.sin(60 * Math.exp(-(((hm - 275) / 25) ** 2)) * RAD) * 2 * seventh(cm);
  const [dl, dc, dhh] = [(l2 - l1) / sl, (c2 - c1) / sc, dH / sh];
  return Math.sqrt(dl ** 2 + dc ** 2 + dhh ** 2 + rt * dc * dhh);
}

/** How far apart two hex colours look to `vision`, in CIEDE2000. */
export function difference(a: string, b: string, vision: Vision): number {
  return ciede2000(lab(seen(a, vision)), lab(seen(b, vision)));
}

// The Cat Clearly Did Not Knock Over That Mug
// A hand-drawn vector scene rendered by code: an orange tabby sits bolt
// upright beside a freshly toppled red mug, halo askew, while a trail of
// coffee pawprints leads from the spill straight to its stained paw and
// yellow evidence markers number the crime scene. The label pleads the
// only defence available: "I WAS ASLEEP."
//
// Everything is drawn from primitives into a supersampled framebuffer,
// box-downsampled to 1024x1024, and encoded as a PNG with node:zlib.
// No assets, no network, no randomness: the same picture every run.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = 1024;
const SS = 2; // supersample factor for antialiasing
const W = OUT * SS;
const buf = new Float32Array(W * W * 3);

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

function blend(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= W || a <= 0) return;
  const i = (y * W + x) * 3;
  buf[i] += (c[0] - buf[i]) * a;
  buf[i + 1] += (c[1] - buf[i + 1]) * a;
  buf[i + 2] += (c[2] - buf[i + 2]) * a;
}

// Fill every supersampled pixel whose centre (in 1024-space) passes `inside`,
// scanning only the given bounding box.
function shape(
  x0: number, y0: number, x1: number, y1: number,
  inside: (x: number, y: number) => boolean,
  c: RGB, a = 1,
): void {
  const sx0 = Math.max(0, Math.floor(x0 * SS));
  const sy0 = Math.max(0, Math.floor(y0 * SS));
  const sx1 = Math.min(W - 1, Math.ceil(x1 * SS));
  const sy1 = Math.min(W - 1, Math.ceil(y1 * SS));
  for (let y = sy0; y <= sy1; y++) {
    for (let x = sx0; x <= sx1; x++) {
      if (inside((x + 0.5) / SS, (y + 0.5) / SS)) blend(x, y, c, a);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1, rot = 0): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.max(rx, ry) + 2;
  shape(cx - ext, cy - ext, cx + ext, cy + ext, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos + dy * sin) / rx;
    const v = (-dx * sin + dy * cos) / ry;
    return u * u + v * v <= 1;
  }, c, a);
}

// Elliptical ring stroke (halo, mug rim, clock).
function ring(cx: number, cy: number, rx: number, ry: number, wdt: number, c: RGB, a = 1, rot = 0): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.max(rx, ry) + wdt + 2;
  shape(cx - ext, cy - ext, cx + ext, cy + ext, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos + dy * sin) / rx;
    const v = (-dx * sin + dy * cos) / ry;
    const d = Math.sqrt(u * u + v * v);
    return Math.abs(d - 1) * Math.min(rx, ry) <= wdt / 2;
  }, c, a);
}

function poly(points: [number, number][], c: RGB, a = 1): void {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  shape(Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1,
    (x, y) => {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i], [xj, yj] = points[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      return inside;
    }, c, a);
}

// Thick round-capped line segment.
function capsule(x1: number, y1: number, x2: number, y2: number, wdt: number, c: RGB, a = 1): void {
  const r = wdt / 2;
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  shape(Math.min(x1, x2) - r - 1, Math.min(y1, y2) - r - 1,
    Math.max(x1, x2) + r + 1, Math.max(y1, y2) + r + 1, (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
      const px = x1 + t * dx - x, py = y1 + t * dy - y;
      return px * px + py * py <= r * r;
    }, c, a);
}

function path(points: [number, number][], wdt: number, c: RGB, a = 1): void {
  for (let i = 0; i + 1 < points.length; i++) {
    capsule(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], wdt, c, a);
  }
}

// Rounded rectangle, optionally rotated about its centre.
function roundRect(cx: number, cy: number, w: number, h: number, r: number, c: RGB, a = 1, rot = 0): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.max(w, h) / 2 + 2;
  shape(cx - ext, cy - ext, cx + ext, cy + ext, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = Math.abs(dx * cos + dy * sin) - (w / 2 - r);
    const v = Math.abs(-dx * sin + dy * cos) - (h / 2 - r);
    const ox = Math.max(u, 0), oy = Math.max(v, 0);
    const dist = Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(u, v), 0);
    return dist <= r;
  }, c, a);
}

// ---- palette -------------------------------------------------------------
const WALL_TOP = rgb("#f7e3c2"), WALL_BOT = rgb("#f3cf9e");
const TABLE = rgb("#b9793f"), TABLE_DARK = rgb("#9c5f2c"), TABLE_LINE = rgb("#8a5124");
const FUR = rgb("#f09a3e"), FUR_DARK = rgb("#d97c26"), FUR_DEEP = rgb("#b95f16");
const CREAM = rgb("#fff1d6"), PINK = rgb("#f28ba0"), INK = rgb("#40260f");
const COFFEE = rgb("#4a2410"), COFFEE_LT = rgb("#7a4520"), COFFEE_HI = rgb("#c98d54");
const MUG = rgb("#d63a2f"), MUG_DARK = rgb("#a8231a"), MUG_LT = rgb("#f0664f");
const GOLD = rgb("#ffc93c"), MARKER = rgb("#ffd23c"), MARKER_SH = rgb("#e0a81e");
const GREEN = rgb("#3e9b4f"), WHITE = rgb("#ffffff");

// ---- room ----------------------------------------------------------------
// Wall: warm vertical gradient, painted row by row.
for (let y = 0; y < W; y++) {
  const t = y / W;
  const c: RGB = [
    WALL_TOP[0] + (WALL_BOT[0] - WALL_TOP[0]) * t,
    WALL_TOP[1] + (WALL_BOT[1] - WALL_TOP[1]) * t,
    WALL_TOP[2] + (WALL_BOT[2] - WALL_TOP[2]) * t,
  ];
  for (let x = 0; x < W; x++) blend(x, y, c, 1);
}

// Window light shaft from the upper left.
poly([[60, 0], [430, 0], [760, 640], [300, 640]], WHITE, 0.13);
poly([[120, 0], [330, 0], [620, 640], [360, 640]], WHITE, 0.1);

// Framed fish-skeleton picture, upper right: the cat's other alibi.
roundRect(848, 168, 236, 176, 10, rgb("#7c4a21"));
roundRect(848, 168, 208, 148, 6, rgb("#fdf6e3"));
capsule(770, 168, 912, 168, 9, rgb("#8fb8c9")); // spine
for (let i = 0; i < 5; i++) {
  const x = 792 + i * 26;
  capsule(x, 168, x - 12, 138, 7, rgb("#8fb8c9"));
  capsule(x, 168, x - 12, 198, 7, rgb("#8fb8c9"));
}
poly([[912, 168], [946, 140], [946, 196]], rgb("#8fb8c9")); // tail
ellipse(762, 160, 7, 7, INK); // eye

// Tabletop from y=620 down, with plank seams converging slightly.
shape(0, 620, 1024, 1024, () => true, TABLE);
shape(0, 620, 1024, 638, () => true, rgb("#cf8b4c"));
for (const x of [90, 300, 512, 724, 936]) {
  capsule(x, 640, x + (x - 512) * 0.16, 1024, 5, TABLE_LINE, 0.55);
}
capsule(0, 768, 1024, 768, 4, TABLE_LINE, 0.3);
capsule(0, 892, 1024, 892, 4, TABLE_LINE, 0.3);
// Wood knots.
ellipse(150, 830, 26, 10, TABLE_DARK, 0.5);
ellipse(150, 830, 12, 5, TABLE_LINE, 0.6);
ellipse(905, 955, 30, 11, TABLE_DARK, 0.45);

// Soft shadows under the two suspects.
ellipse(400, 918, 270, 42, rgb("#6e3f16"), 0.35);
ellipse(790, 838, 215, 36, rgb("#6e3f16"), 0.35);

// ---- coffee spill (drawn before mug and cat paws) ------------------------
const spill: [number, number, number, number][] = [
  [715, 812, 170, 50], [640, 852, 105, 36], [805, 862, 145, 42],
  [690, 880, 100, 28], [880, 812, 80, 28],
];
for (const [x, y, rx, ry] of spill) ellipse(x, y, rx, ry, COFFEE);
for (const [x, y, rx, ry] of spill) ellipse(x - 8, y - 7, rx * 0.72, ry * 0.62, COFFEE_LT, 0.55);
// Glossy reflections on the puddle.
capsule(600, 826, 720, 812, 13, COFFEE_HI, 0.75);
capsule(760, 852, 845, 844, 10, COFFEE_HI, 0.65);
capsule(540, 856, 610, 850, 8, COFFEE_HI, 0.6);
// Splash droplets frozen mid-flight and stray drips.
for (const [x, y, r] of [[612, 742, 11], [662, 706, 8], [726, 724, 9], [560, 782, 7],
  [905, 760, 8], [948, 818, 10], [486, 862, 9], [430, 900, 7]] as [number, number, number][]) {
  ellipse(x, y, r, r * 1.25, COFFEE);
  ellipse(x - r * 0.3, y - r * 0.4, r * 0.32, r * 0.32, COFFEE_HI, 0.9);
}
// Steam still rising: it only just happened.
for (const [x, y, s] of [[760, 800, 0.85], [855, 812, 0.65]] as [number, number, number][]) {
  path([[x, y], [x - 16 * s, y - 42 * s], [x + 14 * s, y - 84 * s], [x - 8 * s, y - 126 * s]],
    15 * s, WHITE, 0.32);
}

// Coffee pawprints: the trail that betrays the defence.
function pawprint(x: number, y: number, s: number, rot: number, a: number): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const at = (u: number, v: number): [number, number] =>
    [x + (u * cos - v * sin) * s, y + (u * sin + v * cos) * s];
  const [px, py] = at(0, 10);
  ellipse(px, py, 21 * s, 16 * s, COFFEE, a, rot);
  for (const [u, v] of [[-26, -12], [-9, -20], [9, -20], [26, -12]] as [number, number][]) {
    const [tx, ty] = at(u, v);
    ellipse(tx, ty, 8.5 * s, 11 * s, COFFEE, a, rot);
  }
}
pawprint(642, 946, 0.92, -0.45, 0.92);
pawprint(730, 972, 0.85, -0.2, 0.85);

// ---- the mug, on its side -------------------------------------------------
// Handle first, so the barrel overlaps its inner edge.
ring(930, 702, 40, 58, 21, MUG_DARK, 1, 0.15);
ring(924, 696, 40, 58, 19, MUG, 1, 0.15);
// Body: a rounded rectangle lying with its mouth toward the cat.
roundRect(798, 722, 232, 178, 34, MUG_DARK, 1, 0.1);
roundRect(790, 712, 232, 178, 34, MUG, 1, 0.1);
// A white paw badge on the mug: the owner's mug, naturally.
ellipse(772, 712, 34, 34, WHITE, 0.95);
pawprint(772, 716, 0.62, 0, 0.9);
// Highlight along the top of the barrel.
capsule(716, 648, 862, 664, 20, MUG_LT, 0.8);
// Mouth of the mug: dark coffee still inside the rim.
ellipse(680, 700, 36, 86, MUG_DARK, 1, 0.1);
ellipse(685, 700, 28, 76, COFFEE, 1, 0.1);
ellipse(690, 668, 9, 30, COFFEE_LT, 0.8, 0.1);
ring(680, 700, 36, 86, 10, MUG_LT, 1, 0.1);
// Coffee still pouring from the mouth into the puddle.
path([[664, 748], [640, 792], [628, 832]], 24, COFFEE);
path([[664, 748], [640, 792], [628, 832]], 10, COFFEE_LT, 0.8);
capsule(668, 772, 660, 806, 13, COFFEE);
ellipse(659, 814, 10, 13, COFFEE);

// ---- the cat --------------------------------------------------------------
// Tail curling round the front, tip pointing at the evidence.
path([[565, 850], [640, 880], [648, 918], [560, 938], [452, 940]], 56, FUR);
path([[565, 850], [640, 880], [648, 918], [560, 938], [452, 940]], 56, FUR_DARK, 0.25);
for (const [x, y] of [[622, 872], [642, 908], [596, 932]] as [number, number][]) {
  capsule(x - 8, y - 22, x + 10, y + 22, 15, FUR_DEEP, 0.85);
}
ellipse(448, 940, 34, 24, CREAM); // tail tip

// Haunches and body: sitting bolt upright, the picture of composure.
ellipse(238, 812, 104, 128, FUR, 1, 0.25);
ellipse(562, 812, 104, 128, FUR, 1, -0.25);
ellipse(400, 706, 222, 268, FUR);
ellipse(400, 706, 222, 268, FUR_DARK, 0.18);
// Body stripes down the flanks.
for (const [x, y, r] of [[212, 640, 0.5], [200, 716, 0.35], [588, 640, -0.5], [600, 716, -0.35]] as [number, number, number][]) {
  capsule(x, y, x + Math.sin(r) * 62, y + Math.cos(r) * 20, 17, FUR_DEEP, 0.8);
}
// Cream chest bib.
ellipse(400, 742, 118, 178, CREAM);
ellipse(400, 742, 118, 178, rgb("#f3ddba"), 0.35);

// Front legs pressed neatly together, paws side by side.
roundRect(348, 812, 74, 210, 34, FUR);
roundRect(452, 812, 74, 210, 34, FUR);
ellipse(348, 916, 52, 30, CREAM);
ellipse(452, 916, 52, 30, CREAM);
for (const x of [330, 352, 434, 456]) capsule(x, 900, x, 928, 6, FUR_DEEP, 0.7);
// The right paw is stained with coffee. Coincidence, surely.
ellipse(470, 908, 30, 19, COFFEE, 0.85, -0.3);
ellipse(448, 928, 16, 10, COFFEE, 0.8, 0.2);

// Ears, pricked with innocence.
poly([[258, 300], [238, 128], [392, 208]], FUR);
poly([[542, 300], [562, 128], [408, 208]], FUR);
poly([[278, 272], [266, 168], [362, 216]], PINK);
poly([[522, 272], [534, 168], [438, 216]], PINK);
capsule(252, 150, 300, 232, 13, FUR_DEEP, 0.75);
capsule(548, 150, 500, 232, 13, FUR_DEEP, 0.75);

// Head.
ellipse(400, 372, 196, 182, FUR);
ellipse(400, 372, 196, 182, FUR_DARK, 0.12);
ellipse(400, 452, 128, 92, CREAM); // muzzle and cheeks
// Forehead tabby stripes.
for (const [x, len] of [[338, 58], [378, 74], [418, 74], [458, 58]] as [number, number][]) {
  capsule(x, 206, x + (x - 400) * 0.12, 206 + len, 16, FUR_DEEP, 0.85);
}
// Cheek stripes.
capsule(238, 424, 292, 436, 13, FUR_DEEP, 0.75);
capsule(246, 468, 296, 470, 13, FUR_DEEP, 0.75);
capsule(562, 424, 508, 436, 13, FUR_DEEP, 0.75);
capsule(554, 468, 504, 470, 13, FUR_DEEP, 0.75);

// The halo, slightly askew. It slipped. Gravity. Nothing to do with the mug.
ring(408, 104, 92, 24, 26, GOLD, 0.25, -0.16);
ring(408, 104, 92, 24, 13, GOLD, 1, -0.16);
ring(408, 101, 92, 24, 5, rgb("#ffe89a"), 0.9, -0.16);

// Eyes: enormous, round, and pointedly looking anywhere but at the mug.
for (const ex of [322, 478]) {
  ellipse(ex, 368, 56, 66, WHITE);
  ellipse(ex - 17, 348, 35, 42, GREEN); // iris glancing up and away
  ellipse(ex - 19, 346, 17, 26, INK); // pupil
  ellipse(ex - 30, 330, 10, 13, WHITE); // catchlight
  ellipse(ex - 4, 362, 5, 6, WHITE, 0.9);
  // A raised, blameless brow, arched high.
  path([[ex - 42, 282], [ex - 8, 262], [ex + 38, 270]], 10, FUR_DEEP, 0.85);
}

// Nose and the smallest possible mouth.
poly([[378, 438], [422, 438], [400, 462]], PINK);
path([[400, 462], [400, 476], [382, 490], [362, 484]], 8, INK, 0.8);
path([[400, 476], [418, 490], [438, 484]], 8, INK, 0.8);
// One coffee speck on the chin. From breakfast. Probably.
ellipse(428, 508, 7, 9, COFFEE, 0.9);

// Whiskers, fanned in wounded dignity.
for (const [x1, y1, x2, y2] of [
  [300, 448, 168, 420], [298, 472, 172, 478], [306, 494, 196, 532],
  [500, 448, 632, 420], [502, 472, 628, 478], [494, 494, 604, 532],
] as [number, number, number, number][]) {
  capsule(x1, y1, x2, y2, 6, WHITE, 0.85);
}

// ---- evidence markers -----------------------------------------------------
// Tiny stroke digits for the yellow tents.
const DIGITS: Record<string, [number, number, number, number][]> = {
  "1": [[0.35, 0.18, 0.55, 0.05], [0.55, 0.05, 0.55, 0.95], [0.3, 0.95, 0.8, 0.95]],
  "2": [[0.25, 0.22, 0.45, 0.05], [0.45, 0.05, 0.72, 0.12], [0.72, 0.12, 0.72, 0.38],
    [0.72, 0.38, 0.28, 0.92], [0.28, 0.95, 0.78, 0.95]],
  "3": [[0.28, 0.14, 0.55, 0.05], [0.55, 0.05, 0.74, 0.2], [0.74, 0.2, 0.55, 0.46],
    [0.55, 0.46, 0.76, 0.62], [0.76, 0.62, 0.6, 0.92], [0.6, 0.92, 0.28, 0.9]],
};
function marker(x: number, y: number, s: number, digit: string): void {
  ellipse(x, y + 52 * s, 52 * s, 11 * s, rgb("#6e3f16"), 0.35); // shadow
  poly([[x - 46 * s, y + 52 * s], [x - 30 * s, y - 52 * s], [x + 30 * s, y - 52 * s],
    [x + 46 * s, y + 52 * s]], MARKER);
  poly([[x + 30 * s, y - 52 * s], [x + 46 * s, y + 52 * s], [x + 62 * s, y + 40 * s],
    [x + 44 * s, y - 44 * s]], MARKER_SH); // folded side
  for (const [u1, v1, u2, v2] of DIGITS[digit]) {
    capsule(x + (u1 - 0.5) * 56 * s, y + (v1 - 0.5) * 78 * s,
      x + (u2 - 0.5) * 56 * s, y + (v2 - 0.5) * 78 * s, 10 * s, INK);
  }
}
marker(918, 566, 0.92, "3"); // by the mug
marker(892, 928, 0.85, "1"); // by the spill
marker(818, 958, 0.62, "2"); // by the pawprints

// ---- the defence label ----------------------------------------------------
// Stroke-letter font, just the letters the alibi needs.
const GLYPHS: Record<string, [number, number, number, number][]> = {
  I: [[0.2, 0, 0.8, 0], [0.5, 0, 0.5, 1], [0.2, 1, 0.8, 1]],
  W: [[0, 0, 0.22, 1], [0.22, 1, 0.5, 0.3], [0.5, 0.3, 0.78, 1], [0.78, 1, 1, 0]],
  A: [[0, 1, 0.5, 0], [0.5, 0, 1, 1], [0.24, 0.62, 0.76, 0.62]],
  S: [[0.85, 0.12, 0.5, 0], [0.5, 0, 0.15, 0.14], [0.15, 0.14, 0.2, 0.42],
    [0.2, 0.42, 0.8, 0.58], [0.8, 0.58, 0.85, 0.86], [0.85, 0.86, 0.5, 1], [0.5, 1, 0.15, 0.88]],
  L: [[0.15, 0, 0.15, 1], [0.15, 1, 0.85, 1]],
  E: [[0.85, 0, 0.15, 0], [0.15, 0, 0.15, 1], [0.15, 1, 0.85, 1], [0.15, 0.5, 0.7, 0.5]],
  P: [[0.15, 1, 0.15, 0], [0.15, 0, 0.72, 0], [0.72, 0, 0.85, 0.24],
    [0.85, 0.24, 0.72, 0.5], [0.72, 0.5, 0.15, 0.5]],
  ".": [[0.42, 0.92, 0.58, 0.92]],
  " ": [],
};
function label(text: string, cx: number, cy: number): void {
  const cw = 27, ch = 40, gap = 9;
  const width = text.length * (cw + gap) - gap;
  roundRect(cx, cy + 5, width + 64, 84, 16, rgb("#6e3f16"), 0.35);
  roundRect(cx, cy, width + 64, 84, 16, rgb("#fdf6e3"));
  roundRect(cx, cy, width + 64, 84, 16, INK, 0); // (kept for symmetry; border below)
  let x = cx - width / 2;
  for (const ch2 of text) {
    for (const [u1, v1, u2, v2] of GLYPHS[ch2] ?? []) {
      capsule(x + u1 * cw, cy - ch / 2 + v1 * ch, x + u2 * cw, cy - ch / 2 + v2 * ch, 8, INK);
    }
    x += cw + gap;
  }
}
label("I WAS ASLEEP.", 330, 968);

// ---- downsample and encode PNG --------------------------------------------
const raw = Buffer.alloc(OUT * (OUT * 3 + 1));
for (let y = 0; y < OUT; y++) {
  const row = y * (OUT * 3 + 1);
  raw[row] = 0; // filter: none
  for (let x = 0; x < OUT; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) {
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * W + x * SS + dx) * 3;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    }
    const o = row + 1 + x * 3, n = SS * SS;
    raw[o] = Math.round(r / n);
    raw[o + 1] = Math.round(g / n);
    raw[o + 2] = Math.round(b / n);
  }
}

const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(OUT, 0);
ihdr.writeUInt32BE(OUT, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // colour type: truecolour RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

try {
  mkdirSync("/output", { recursive: true });
  writeFileSync("/output/entry.png", png);
} catch {
  writeFileSync("entry.png", png); // local preview when /output is absent
}
console.log(`entry.png ${OUT}x${OUT} ${png.length} bytes`);

// src/golf3d/hole.js
// The hole being played. setHole() lays it out; everything else reads its shape.
// Units are yards. x is right, y is toward the green, height is up. Water sits at 0.
import { COURSES } from "./courses";

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
export function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export let HOLE, GREEN, BUNKERS, PONDS, FAIRWAY, TREES, BOX, THEME;
let ROUTE, PROFILE, HALF, ROLL;

// A little wobble keeps the shapes from looking drawn with a compass. 1 is the edge, less is inside.
const reach = (o, x, y, wobble = 0) => {
  const u = (x - o.x) / o.a, v = (y - o.y) / o.b, r = Math.hypot(u, v);
  return wobble ? r * (1 + wobble * Math.sin(Math.atan2(v, u) * 3 + o.x)) : r;
};
// Yards from the nearest water; negative is in it.
export function pondOut(x, y) { let best = 999; for (const p of PONDS) best = Math.min(best, (reach(p, x, y, 0.05) - 1) * Math.min(p.a, p.b)); return best; }
export const greenReach = (x, y) => reach(GREEN, x, y, 0.05);
export function bunkerReach(x, y) { let best = 9; for (const b of BUNKERS) if (Math.abs(x - b.x) < b.a * 2.2 && Math.abs(y - b.y) < b.b * 2.2) best = Math.min(best, reach(b, x, y, 0.12)); return best; }

function toLine(x, y) {
  let best = Infinity;
  for (let i = 1; i < FAIRWAY.length; i++) {
    const [ax, ay] = FAIRWAY[i - 1], [bx, by] = FAIRWAY[i], dx = bx - ax, dy = by - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}
const along = (list, y) => { if (y <= list[0][0]) return list[0][1]; for (let i = 1; i < list.length; i++) if (y <= list[i][0]) return mix(list[i - 1][1], list[i][1], (y - list[i - 1][0]) / (list[i][0] - list[i - 1][0])); return list[list.length - 1][1]; };
export const centerAt = (y) => along(ROUTE, y);
export const pathAt = (y) => centerAt(y) + HOLE.pathSide * (24 + 9 * smooth(HOLE.green.y - 60, HOLE.green.y - 20, y)); // the cart path
// Yards inside the edge (negative is outside).
export const fairwayIn = (x, y) => HALF + 1.6 * Math.sin(y * 0.06) - toLine(x, y);
export const teeIn = (x, y) => Math.min(6 - Math.abs(x), 6 - y, y + 9);
export const greenIn = (x, y) => (1 - greenReach(x, y)) * GREEN.a;
export const bunkerIn = (x, y) => (1 - bunkerReach(x, y)) * 5;

export function height(x, y) {
  let i = 1; while (i < PROFILE.length - 1 && y > PROFILE[i][0]) i++;
  let h = mix(PROFILE[i - 1][1], PROFILE[i][1], smooth(PROFILE[i - 1][0], PROFILE[i][0], y));
  const side = Math.abs(x - centerAt(y)), rough = THEME.links ? 1.5 : 1;
  h += smooth(26, 105, side) * THEME.hills + (0.45 * Math.sin(x * 0.09 + 1) * Math.sin(y * 0.055) + 0.25 * Math.sin(x * 0.05 - y * 0.08)) * rough * smooth(-5, 4, side) * smooth(12, 40, Math.abs(y));
  const wet = pondOut(x, y); if (wet < 5) h = mix(h, -2.2, smooth(5, -5, wet));
  const g = greenReach(x, y);
  if (g < 1.9) {
    // A tilt, sometimes a tier behind the hole, and rolls with the hole in a soft hollow.
    const u = x - GREEN.x, v = y - GREEN.y, a = u - ROLL.u, b = v - ROLL.v;
    const top = GREEN.h + ROLL.back * v + ROLL.side * u + ROLL.tier * smooth(5, 14, a * ROLL.tx + b * ROLL.ty) - ROLL.wave * Math.cos(a / ROLL.wx) * Math.cos(b / ROLL.wy);
    h = mix(top, h, smooth(1.12, 1.9, g));
  }
  const b = bunkerReach(x, y);
  if (b < 1) h -= (THEME.links ? 1.5 : 1.1) * smooth(1, 0.35, b);
  return h;
}
export function slope(x, y) {
  const e = 0.25;
  return { x: (height(x + e, y) - height(x - e, y)) / (2 * e), y: (height(x, y + e) - height(x, y - e)) / (2 * e) };
}
export function surfaceAt(x, y) {
  if (x < BOX.x0 || x > BOX.x1 || y < BOX.y0 || y > BOX.y1) return pondOut(x, y) < 0 ? "water" : "out";
  if (pondOut(x, y) < 5 && height(x, y) < 0) return "water";
  if (greenReach(x, y) <= 1) return "green";
  if (bunkerReach(x, y) <= 1) return "bunker";
  if (greenReach(x, y) <= 1.16) return "fringe";
  if (teeIn(x, y) >= 0) return "tee";
  if (fairwayIn(x, y) >= 0) return "fairway";
  return "rough";
}

// Bends the line of play so its length matches the scorecard.
function route(yards, bend) {
  const kink = bend ? 0 : 5, curve = (end) => Array.from({ length: 25 }, (_, i) => { const t = i / 24; return [2 * t * (1 - t) * kink + t * t * bend, 2 * t * (1 - t) * end * 0.6 + t * t * end]; });
  const long = (list) => list.reduce((sum, p, i) => i ? sum + Math.hypot(p[0] - list[i - 1][0], p[1] - list[i - 1][1]) : 0, 0);
  let lo = yards * 0.7, hi = yards; for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (long(curve(mid)) < yards) lo = mid; else hi = mid; }
  return curve((lo + hi) / 2);
}

export function setHole(courseId, number) {
  const course = COURSES[courseId], [par, yards, index, bend, water, sand, climb, name] = course.holes[number - 1];
  const rnd = seeded(number * 977 + [...courseId].reduce((s, c) => s * 31 + c.charCodeAt(0), 7)), between = (a, b) => a + (b - a) * rnd(), flip = rnd() < 0.5 ? -1 : 1;
  THEME = course; const line = route(yards, bend), [gx, gy] = line[24];
  ROUTE = line.map(([x, y]) => [y, x]); HALF = course.links ? 22 : between(15.5, 18.5);
  GREEN = { x: gx, y: gy, a: between(12, 15.5) * (course.links ? 1.15 : 1), b: between(13.5, 17.5) * (course.links ? 1.15 : 1), h: 3 };
  const has = (c) => water.includes(c), side = (c, d) => has(c) ? -1 : has(d) ? 1 : 0;

  PONDS = [];
  if (has("F")) PONDS.push(par === 3 ? { x: gx / 2, y: gy / 2 - 4, a: 48, b: Math.max(18, gy / 2 - 38) } : { x: -2, y: 64, a: 56, b: 30 });
  if (has("X")) { const y = yards * 0.63; PONDS.push({ x: centerAt(y) + flip * 14, y, a: 52, b: 13 }); }
  if (has("C")) PONDS.push({ x: gx, y: gy - GREEN.b - 21, a: 75, b: 7.5 });
  if (side("L", "R")) { const s = side("L", "R"), y = par === 3 ? gy * 0.6 : 215; PONDS.push({ x: centerAt(y) + s * (HALF + 32), y, a: 25, b: 62 }); }
  if (side("l", "r")) { const s = side("l", "r"); PONDS.push({ x: gx + s * (GREEN.a + 29), y: gy - 5, a: 18, b: 27 }); }
  if (side("<", ">")) { const s = side("<", ">"), y = gy * 0.5; PONDS.push({ x: (s > 0 ? Math.max(0, gx, centerAt(y)) : Math.min(0, gx, centerAt(y))) + s * (HALF + 11 + 170), y, a: 170, b: gy * 0.95 }); }

  // Ground heights along the hole. It dips to the water, and stays above it everywhere else.
  const rise = clamp(climb / 3, -12, 12), low = has("l") || has("r") ? 2.4 : has(">") || has("<") ? 4 : 3;
  let teeH = low + Math.max(0, -rise), greenH = teeH + rise; if ((has("l") || has("r")) && greenH > 2.4) { greenH = 2.4; }
  const waves = course.links ? 1.1 : 1.7, mids = [0.2, 0.34, 0.48, 0.62, 0.76].map(u => { const y = gy * u, wet = PONDS.some(p => p.a < 100 && Math.abs(y - p.y) < p.b + 10); return [y, wet ? Math.min(2.2, mix(teeH, greenH, u)) : Math.max(1.8, mix(teeH, greenH, u) + (rnd() - 0.5) * 2 * waves)]; });
  PROFILE = [[-60, teeH + 0.6], [7, teeH], ...mids.filter(([y]) => y > 22 && y < gy - GREEN.b - 26), [gy - GREEN.b - 6, greenH - 0.6], [gy + GREEN.b, greenH + 0.4], [gy + 120, greenH + 0.4 + course.hills * 0.55]];
  GREEN.h = greenH;

  const pu = between(-0.42, 0.42) * GREEN.a, pv = between(-0.42, 0.35) * GREEN.b, turn = between(-1.1, 1.1);
  ROLL = { u: pu, v: pv, back: between(0.007, 0.015), side: between(-0.009, 0.009), tier: rnd() < 0.6 ? between(0.12, 0.27) : 0, tx: Math.sin(turn), ty: Math.cos(turn), wave: between(0.045, 0.08), wx: between(3.4, 4.6), wy: between(3.8, 5) };

  const from = par === 3 ? gy - 52 : has("F") ? 112 : 78, to = gy - GREEN.b - 10, steps = Math.max(2, Math.ceil((to - from) / 28));
  FAIRWAY = Array.from({ length: steps + 1 }, (_, i) => { const y = from + (to - from) * i / steps; return [centerAt(y), y]; });

  // Bunkers guard the green first, then the landing areas.
  BUNKERS = []; const spots = [], pot = course.links;
  [[-1, 0.15], [1, -0.35], [1, 0.65], [-1, -0.75]].forEach(([s, v]) => spots.push(() => ({ x: gx + s * flip * (GREEN.a + between(5, 7)), y: gy + v * GREEN.b, a: pot ? 3 : between(4, 5.5), b: pot ? 3 : between(5, 7.5) })));
  const drives = par === 3 ? [gy - 34] : par === 4 ? [205, 228] : [212, 235, gy - 95]; drives.forEach((y, i) => [-1, 1].forEach(s => spots.push(() => ({ x: centerAt(y) + s * flip * (HALF - (i % 2 ? 3 : -2)), y: y + between(-7, 7), a: pot ? 3 : between(4.5, 6.5), b: pot ? 3 : between(4.5, 7) }))));
  const order = sand > 2 && par > 3 ? [0, 4, 1, 7, 2, 5, 3, 6, 8, 9] : [0, 1, 2, 3, 4, 5];
  order.forEach(i => { if (BUNKERS.length >= sand || !spots[i]) return; const b = spots[i](); if (b.y < 60 || b.y > gy + 40 || pondOut(b.x, b.y) < Math.max(b.a, b.b) + 6 || greenReach(b.x, b.y) < 1 + Math.max(b.a, b.b) / GREEN.a * 0.9 || BUNKERS.some(o => Math.hypot(o.x - b.x, o.y - b.y) < o.a + b.a + 2)) return; BUNKERS.push(b); });

  BOX = { x0: Math.min(0, gx) - 100, x1: Math.max(0, gx) + 104, y0: -45, y1: gy + 85 };
  HOLE = { id: `${courseId}-${number}`, name: name || "", number, index, course: course.name, courseId, par, yards, pin: { x: gx + pu, y: gy + pv }, green: GREEN, pathSide: -(side("L", "R") || side("<", ">") || side("l", "r") || flip) };
  if (courseId === "owls" && number === 6) bullfrog();
  TREES = plant(rnd);
  return HOLE;
}

// Owl's Nest hole 6 was drawn by hand first, and keeps its own shape.
function bullfrog() {
  FAIRWAY = [[-2, 118], [-8, 165], [-2, 215], [10, 262], [18, 292]]; HALF = 17; ROUTE = [[0, 0], ...FAIRWAY.map(([x, y]) => [y, x]), [320, 22]];
  PROFILE = [[-60, 9.6], [6, 9], [30, 2], [100, 1.3], [170, 2.6], [250, 4], [300, 6.3], [350, 8.5], [440, 17]];
  PONDS = [{ x: -2, y: 64, a: 56, b: 32 }]; GREEN = { x: 24, y: 320, a: 14, b: 17, h: 7 };
  BUNKERS = [{ x: 9, y: 212, a: 7, b: 5 }, { x: -22, y: 226, a: 6, b: 8 }, { x: 15, y: 229, a: 5, b: 4.5 }, { x: 5, y: 311, a: 4.5, b: 8 }, { x: 40, y: 305, a: 7, b: 4.5 }, { x: 42, y: 330, a: 4, b: 6.5 }];
  ROLL = { u: -2, v: -4, back: 0.013, side: 0.007, tier: 0.24, tx: 0, ty: 1, wave: 0.075, wx: 3.6, wy: 4.4 };
  BOX = { x0: -100, x1: 105, y0: -45, y1: 405 }; HOLE.pin = { x: 22, y: 316 }; HOLE.green = GREEN; HOLE.pathSide = -1;
}

function plant(rnd) {
  const list = [], long = (BOX.y1 - BOX.y0) / 450, gorse = !!THEME.links, want = gorse ? 150 * long : 430 * long * THEME.trees;
  for (let n = 0; n < want * 12 && list.length < want; n++) {
    const x = BOX.x0 - 8 + rnd() * (BOX.x1 - BOX.x0 + 16), y = BOX.y0 - 1 + rnd() * (BOX.y1 - BOX.y0 + 10), side = Math.abs(x - centerAt(y));
    if (side < (gorse ? 32 : 28) + rnd() * 9 || pondOut(x, y) < 7 || greenReach(x, y) < 2.1 || bunkerReach(x, y) < 1.5 || (y < 14 && side < 16) || Math.abs(x - pathAt(y)) < 3.5) continue;
    const pine = !gorse && rnd() < THEME.pines, bush = gorse || (!pine && !!THEME.flowers), tall = bush ? 1.6 + rnd() * 1.3 : pine ? 11 + rnd() * 9 : 8 + rnd() * 5;
    if (list.some(t => Math.abs(t.x - x) < 3.4 && Math.hypot(t.x - x, t.y - y) < 3.4)) continue;
    list.push({ x, y, base: height(x, y) - (bush ? tall * 0.35 : 0), tall, bush, wide: tall * (bush ? 0.75 : pine ? 0.2 : 0.3), pine, tint: rnd(), turn: rnd() * 6.3 });
  }
  return list;
}

setHole("owls", 6);

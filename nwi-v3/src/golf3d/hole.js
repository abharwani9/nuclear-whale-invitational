// src/golf3d/hole.js
// The hole being played, cut from the real map of the course. loadMap() fetches a course, setHole() lays out
// one hole, and everything else reads its shape. Units are yards. x is right, y is toward the green, height is up.
import { COURSES } from "./courses";
import { part } from "../lib/part";
import JSMath from "./math";

const Math = JSMath; // kept close by: looking it up is slow in the test runner, and this code does it millions of times

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
export function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/* ---------- the course map ---------- */
const MAPS = {}, STEP = 18, KINDS = ["fairway", "green", "bunker", "tee", "water", "wood"];
const digit = (c) => (c < 58 ? c - 48 : c < 91 && c > 64 ? c - 55 : c > 96 ? c - 61 : c === 45 ? 62 : 63);
// Shapes are stored as steps of half a yard from corner to corner, heights as two letters per spot.
export function addMap(id, m) {
  const land = new Float32Array(m.nx * m.ny); for (let i = 0; i < land.length; i++) land[i] = m.min + (digit(m.land.charCodeAt(i * 2)) * 64 + digit(m.land.charCodeAt(i * 2 + 1))) / 20;
  const map = { x0: m.x0, y0: m.y0, nx: m.nx, ny: m.ny, land, lines: m.lines, sea: m.sea, span: m.span || [] }, unpack = (r) => { const pts = []; let x = 0, y = 0; for (let i = 0; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; pts.push([x / 2, y / 2]); } return pts; };
  KINDS.forEach(k => { map[k] = m[k].map(rings => rings.map(unpack)); });
  map.house = (m.house || []).map(([kind, tall, r]) => ({ kind, tall: tall / 10, ring: unpack(r) })); map.road = (m.road || []).map(([wide, r]) => ({ wide: wide / 2, line: unpack(r) })); map.lot = (m.lot || []).map(unpack);
  MAPS[id] = map;
}
export async function loadMap(id) { if (!MAPS[id]) { const file = await part(() => import(`./maps/${id}.json`)); addMap(id, file.default || file); } }

// Smooth ground height anywhere on the course, in course coordinates.
function landAt(map, x, y) {
  const u = clamp((x - map.x0) / STEP, 1, map.nx - 2.001), v = clamp((y - map.y0) / STEP, 1, map.ny - 2.001), i = Math.floor(u), j = Math.floor(v), f = u - i, g = v - j;
  const w = (t) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6], a = w(f), b = w(g); let h = 0;
  for (let n = 0; n < 4; n++) for (let k = 0; k < 4; k++) h += a[k] * b[n] * map.land[Math.min(map.ny - 1, j - 1 + n) * map.nx + Math.min(map.nx - 1, i - 1 + k)];
  return h;
}
const crossings = (ring, y, out) => { for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [ax, ay] = ring[i], [bx, by] = ring[j]; if ((ay > y) !== (by > y)) out.push(ax + (y - ay) * (bx - ax) / (by - ay)); } return out; };
const within = (rings, x, y) => { let odd = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) odd = !odd; } return odd; };
const boxOf = (rings) => { const b = [1e9, 1e9, -1e9, -1e9]; for (const r of rings) for (const [x, y] of r) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } return b; };

/* ---------- the hole ---------- */
export let HOLE, GREEN, BUNKERS, PONDS, TREES, BOX, THEME, FAR;
export let HOUSES, ROADS, LOTS, SPANS; // buildings (kind 0 house, 1 clubhouse, 2 large building, 3 shed), roads, car parks and footbridges, from the map
let NEAR = []; // the buildings a ball could reach
export let STAKES = []; // white stakes along the edge of out of bounds
let offCourse = null, OW, OH; // one value per CELL yards: 1 is out of bounds
const CELL = 3;
let ROUTE, PATH, ROLL, TEE, LOW; // LOW is the course height that counts as zero here
let RX, RY, RW, RH, GX, GY, GW; // the grid of yards this hole is drawn on, and the coarser one for its height
let fairs, own, others, sand, wets, lake, base; // yards inside each edge (negative is outside), one value per yard
const EDGE = 14; // edges are measured this far out

const read = (layer, x, y) => {
  const u = clamp(x - RX, 0, RW - 1.001), v = clamp(y - RY, 0, RH - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * RW + i;
  return (layer[k] * (1 - f) + layer[k + 1] * f) * (1 - g) + (layer[k + RW] * (1 - f) + layer[k + RW + 1] * f) * g;
};
const ground = (x, y) => {
  const u = clamp((x - GX) / 2, 0, GW - 1.001), v = clamp((y - GY) / 2, 0, base.length / GW - 1.001), i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * GW + i;
  return (base[k] * (1 - f) + base[k + 1] * f) * (1 - g) + (base[k + GW] * (1 - f) + base[k + GW + 1] * f) * g;
};
// Adds one shape to a layer. mark is called for each spot where this shape is now the closest.
function draw(layer, rings, mark) {
  const b = boxOf(rings), x0 = Math.max(0, Math.floor(b[0] - EDGE - RX)), x1 = Math.min(RW - 1, Math.ceil(b[2] + EDGE - RX)), y0 = Math.max(0, Math.floor(b[1] - EDGE - RY)), y1 = Math.min(RH - 1, Math.ceil(b[3] + EDGE - RY)); if (x0 >= x1 || y0 >= y1) return false;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, d = new Float32Array(w * h).fill(EDGE);
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const ax = r[j][0] - RX - x0, ay = r[j][1] - RY - y0, dx = r[i][0] - r[j][0], dy = r[i][1] - r[j][1], l2 = dx * dx + dy * dy || 1;
    const p0 = Math.max(0, Math.floor(Math.min(ax, ax + dx) - EDGE)), p1 = Math.min(w - 1, Math.ceil(Math.max(ax, ax + dx) + EDGE)), q0 = Math.max(0, Math.floor(Math.min(ay, ay + dy) - EDGE)), q1 = Math.min(h - 1, Math.ceil(Math.max(ay, ay + dy) + EDGE));
    for (let q = q0; q <= q1; q++) for (let p = p0; p <= p1; p++) { const t = clamp(((p - ax) * dx + (q - ay) * dy) / l2, 0, 1), ex = p - ax - dx * t, ey = q - ay - dy * t, e = ex * ex + ey * ey, k = q * w + p; if (e < d[k] * d[k]) d[k] = Math.sqrt(e); }
  }
  let any = false;
  for (let q = 0; q < h; q++) {
    const cuts = []; for (const r of rings) crossings(r, q + y0 + RY + 1e-4, cuts); cuts.sort((a, c) => a - c); let n = 0;
    for (let p = 0; p < w; p++) { while (n < cuts.length && cuts[n] <= p + x0 + RX) n++; const v = n % 2 ? d[q * w + p] : -d[q * w + p], k = (q + y0) * RW + p + x0; if (v > 0) any = true; if (v > layer[k]) { layer[k] = v; mark?.(k); } }
  }
  return any;
}

// Yards from the nearest water; negative is in it.
export const pondOut = (x, y) => -read(wets, x, y);
export const levelAt = (x, y) => PONDS[lake[clamp(Math.round(y) - RY, 0, RH - 1) * RW + clamp(Math.round(x) - RX, 0, RW - 1)] - 1]?.level ?? -99;
// The nearest bit of each pond to a spot, looking no more than about 50 degrees either side of dir.
export function waterFrom(p, dir) {
  const best = PONDS.map(() => null);
  for (let j = 0; j < RH; j += 2) for (let i = 0; i < RW; i += 2) {
    const id = lake[j * RW + i]; if (!id || wets[j * RW + i] <= 0) continue; const x = RX + i, y = RY + j, d = Math.hypot(x - p.x, y - p.y), a = Math.atan2(x - p.x, y - p.y) - dir;
    if ((!best[id - 1] || d < best[id - 1].d) && Math.cos(a) > 0.62 && x > BOX.x0 && x < BOX.x1 && y < BOX.y1) best[id - 1] = { x, y, d };
  }
  return best.filter(Boolean);
}
export const greenIn = (x, y) => read(own, x, y);
export const greensIn = (x, y) => Math.max(read(own, x, y), read(others, x, y)); // every green in view, for drawing
export const bunkerIn = (x, y) => read(sand, x, y);
export const fairwayIn = (x, y) => read(fairs, x, y);
export const teeIn = (x, y) => Math.min(4 - Math.abs(x), 4 - y, y + 7);

const along = (list, y) => { if (y <= list[0][0]) return list[0][1]; for (let i = 1; i < list.length; i++) if (y <= list[i][0]) return mix(list[i - 1][1], list[i][1], (y - list[i - 1][0]) / (list[i][0] - list[i - 1][0])); return list[list.length - 1][1]; };
export const centerAt = (y) => (along(ROUTE, y - 14) + along(ROUTE, y) * 2 + along(ROUTE, y + 14)) / 4; // the line of play
export const pathAt = (y) => along(PATH, y); // the cart path

export function height(x, y) {
  let h = ground(x, y); const out = -read(own, x, y), dry = -read(fairs, x, y), wet = pondOut(x, y), d = Math.hypot(x, y);
  if (dry > 0) h += (0.32 * Math.sin(x * 0.09 + 1) * Math.sin(y * 0.055) + 0.18 * Math.sin(x * 0.05 - y * 0.08)) * (THEME.links ? 1.8 : 1) * smooth(0, 8, dry);
  if (d < 15) h = mix(TEE, h, smooth(8, 15, d));
  if (out < 12) {
    // The green keeps the lie of the real land, with a soft hollow around the hole and sometimes a tier behind it.
    const a = x - HOLE.pin.x, b = y - HOLE.pin.y, tilt = GREEN.h + ROLL.back * b + ROLL.side * a, top = mix(tilt, h, smooth(24, 46, Math.hypot(a, b))) + ROLL.tier * smooth(5, 14, a * ROLL.tx + b * ROLL.ty) - ROLL.wave * Math.cos(a / ROLL.wx) * Math.cos(b / ROLL.wy);
    h = mix(top, h, smooth(1.5, 12, out));
  }
  if (wet < 8) { const level = levelAt(x, y); h = Math.max(h, level + 0.5); h = mix(h, Math.min(h, level + 2.5), smooth(8, 1, wet) * smooth(0, 3, out)); h = mix(h, level - 2.2, smooth(5, -5, wet) * smooth(0, 2, out)); }
  const deep = read(sand, x, y); if (deep > 0) h -= THEME.links ? 1.4 * smooth(0, 1.8, deep) : 0.95 * smooth(0, 3, deep);
  return h;
}
export const floatAt = (x, y) => (surfaceAt(x, y) === "water" ? levelAt(x, y) : height(x, y)); // where a ball sits: on the ground, or floating
export const topAt = (x, y) => Math.max(height(x, y), pondOut(x, y) < 5 ? levelAt(x, y) : -99); // the ground, or the water over it
// Height of the highest roof at a spot, or -Infinity in the open. The camera uses it to stay out of buildings.
export const roofAt = (x, y, by = 1.2) => HOUSES.reduce((top, { box: b, tall, ring }) => x > b[0] - by && x < b[2] + by && y > b[1] - by && y < b[3] + by ? Math.max(top, landHeight(...ring[0]) + tall + 5) : top, -Infinity);
const inHouse = (x, y, by = 0) => NEAR.some(({ box: b, ring }) => x > b[0] - by && x < b[2] + by && y > b[1] - by && y < b[3] + by && (by > 0 || within([ring], x, y)));
export function slope(x, y) {
  const e = 0.25;
  return { x: (height(x + e, y) - height(x - e, y)) / (2 * e), y: (height(x, y + e) - height(x, y - e)) / (2 * e) };
}
export function surfaceAt(x, y) {
  const green = greenIn(x, y); if (green >= 0) return "green";
  if (pondOut(x, y) < 5 && height(x, y) < levelAt(x, y)) return "water";
  if (x < BOX.x0 || x > BOX.x1 || y < BOX.y0 || y > BOX.y1 || beyondStakes(x, y) || (NEAR.length && inHouse(x, y))) return "out";
  if (bunkerIn(x, y) >= 0) return "bunker";
  if (green >= -2.2) return "fringe";
  if (teeIn(x, y) >= 0) return "tee";
  return Math.max(fairwayIn(x, y), read(others, x, y)) >= 0 ? "fairway" : "rough";
}

const beyondStakes = (x, y) => !!offCourse && offCourse[clamp(Math.round((y - RY) / CELL), 0, OH - 1) * OW + clamp(Math.round((x - RX) / CELL), 0, OW - 1)] === 1;
// The building a ball at this height would hit, if any.
export function wallAt(x, y, z) { for (let i = 0; i < NEAR.length; i++) { const { box: b, ring, top } = NEAR[i]; if (z < top && x > b[0] && x < b[2] && y > b[1] && y < b[3] && within([ring], x, y)) return NEAR[i]; } return null; }

// Yards from each cell to the nearest marked one.
function spread(marked) {
  const d = new Float32Array(OW * OH).fill(999), side = CELL, slant = CELL * 1.41; for (let k = 0; k < d.length; k++) if (marked[k]) d[k] = 0;
  for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) { const k = j * OW + i; if (i) d[k] = Math.min(d[k], d[k - 1] + side); if (j) { d[k] = Math.min(d[k], d[k - OW] + side); if (i) d[k] = Math.min(d[k], d[k - OW - 1] + slant); if (i < OW - 1) d[k] = Math.min(d[k], d[k - OW + 1] + slant); } }
  for (let j = OH - 1; j >= 0; j--) for (let i = OW - 1; i >= 0; i--) { const k = j * OW + i; if (i < OW - 1) d[k] = Math.min(d[k], d[k + 1] + side); if (j < OH - 1) { d[k] = Math.min(d[k], d[k + OW] + side); if (i < OW - 1) d[k] = Math.min(d[k], d[k + OW + 1] + slant); if (i) d[k] = Math.min(d[k], d[k + OW - 1] + slant); } }
  return d;
}
// Out of bounds: buildings and car parks, their yards, everything behind them as seen from the line of play, and anywhere
// a long way from the hole that isn't part of another one. Houses close together count as one row.
function stakeOut(route) {
  OW = Math.ceil(RW / CELL) + 1; OH = Math.ceil(RH / CELL) + 1; offCourse = null; STAKES = [];
  const built = new Uint8Array(OW * OH), fill = (ring) => { const b = boxOf([ring]); for (let j = Math.max(0, Math.floor((b[1] - RY) / CELL)); j <= Math.min(OH - 1, Math.ceil((b[3] - RY) / CELL)); j++) for (let i = Math.max(0, Math.floor((b[0] - RX) / CELL)); i <= Math.min(OW - 1, Math.ceil((b[2] - RX) / CELL)); i++) if (within([ring], RX + i * CELL, RY + j * CELL)) built[j * OW + i] = 1; ring.forEach(([x, y]) => { const i = Math.round((x - RX) / CELL), j = Math.round((y - RY) / CELL); if (i >= 0 && j >= 0 && i < OW && j < OH) built[j * OW + i] = 1; }); };
  HOUSES.forEach(h => { if (h.kind !== 3) fill(h.ring); }); LOTS.forEach(fill); // a shed or a rain shelter doesn't make a boundary
  const row = spread(built).map(d => (d > 15 ? 1 : 0)), deep = spread(row), solid = (x, y) => deep[clamp(Math.round((y - RY) / CELL), 0, OH - 1) * OW + clamp(Math.round((x - RX) / CELL), 0, OW - 1)] > 9;
  const line = []; for (let i = 1; i < route.length; i++) { const [ax, ay] = route[i - 1], [bx, by] = route[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 8); for (let k = 0; k <= n; k++) line.push([ax + (bx - ax) * k / n, ay + (by - ay) * k / n]); }
  const inPlay = (x, y, d) => d < 16 || greenIn(x, y) > -10 || (d < 50 && Math.max(fairwayIn(x, y), bunkerIn(x, y)) > -5), out = new Uint8Array(OW * OH);
  for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) {
    const x = RX + i * CELL, y = RY + j * CELL; let d = 1e9, at = null; for (const p of line) { const e = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (e < d) { d = e; at = p; } } d = Math.sqrt(d);
    if (inPlay(x, y, d)) continue; if (d > 80 && Math.max(fairwayIn(x, y), read(others, x, y), bunkerIn(x, y)) <= -EDGE + 0.1) { out[j * OW + i] = 1; continue; }
    for (let r = 16; r <= d; r += CELL) { const u = r / d, px = at[0] + (x - at[0]) * u, py = at[1] + (y - at[1]) * u; if (solid(px, py) && !inPlay(px, py, r)) { out[j * OW + i] = 1; break; } }
  }
  offCourse = out;
  for (let j = 1; j < OH - 1; j++) for (let i = 1; i < OW - 1; i++) { const k = j * OW + i, x = RX + i * CELL, y = RY + j * CELL; if (!out[k] || (out[k - 1] && out[k + 1] && out[k - OW] && out[k + OW]) || x < BOX.x0 || x > BOX.x1 || y < BOX.y0 || y > BOX.y1 || pondOut(x, y) < 2 || surfaceAt(x, y) !== "out" || inHouse(x, y, 1) || STAKES.some(s => Math.hypot(s.x - x, s.y - y) < 13)) continue; STAKES.push({ x, y }); }
}

export function setHole(courseId, number) {
  const map = MAPS[courseId], course = COURSES[courseId], [par, yards, index, name] = course.holes[number - 1], line = map.lines[number - 1], last = line.length - 2;
  const rnd = seeded(number * 977 + [...courseId].reduce((s, c) => s * 31 + c.charCodeAt(0), 7)), between = (a, b) => a + (b - a) * rnd();
  // Turn the map so the tee is at zero and the green is straight ahead.
  const [tx, ty] = line, far = Math.hypot(line[last] - tx, line[last + 1] - ty), ux = (line[last] - tx) / far, uy = (line[last + 1] - ty) / far;
  const local = ([x, y]) => [(x - tx) * uy - (y - ty) * ux, (x - tx) * ux + (y - ty) * uy], world = (x, y) => [tx + x * uy + y * ux, ty - x * ux + y * uy];
  const route = []; for (let i = 0; i <= last; i += 2) route.push(local([line[i], line[i + 1]]));
  THEME = course; const xs = route.map(p => p[0]), gy = far;
  BOX = { x0: Math.min(...xs) - 95, x1: Math.max(...xs) + 95, y0: Math.min(-40, ...route.map(p => p[1] - 40)), y1: Math.max(gy, ...route.map(p => p[1])) + 70 };
  RX = Math.floor(BOX.x0 - 42); RY = Math.floor(BOX.y0 - 42); RW = Math.ceil(BOX.x1 + 42) - RX + 1; RH = Math.ceil(BOX.y1 + 45) - RY + 1;
  ROUTE = []; route.forEach(([x, y]) => { if (!ROUTE.length || y > ROUTE[ROUTE.length - 1][0] + 4) ROUTE.push([y, x]); });

  const blank = () => new Float32Array(RW * RH).fill(-EDGE), turned = {}, reach = Math.hypot(RW, RH) / 2 + 400, mid = world((BOX.x0 + BOX.x1) / 2, (BOX.y0 + BOX.y1) / 2);
  KINDS.forEach(k => { turned[k] = map[k].map((rings, i) => ({ rings, i })).filter(({ rings }) => { const b = boxOf(rings); return b[0] < mid[0] + reach && b[2] > mid[0] - reach && b[1] < mid[1] + reach && b[3] > mid[1] - reach; }).map(({ rings, i }) => { const r = rings.map(ring => ring.map(local)); return { rings: r, box: boxOf(r), sea: k === "water" && i === map.sea }; }); });
  const center = ({ box: b }) => ({ x: clamp((b[0] + b[2]) / 2, BOX.x0, BOX.x1), y: clamp((b[1] + b[3]) / 2, BOX.y0, BOX.y1) });

  // Heights: the sea is zero on seaside courses. Elsewhere zero is the lowest ground nearby.
  GX = RX - 2; GY = RY - 2; GW = Math.ceil(RW / 2) + 4; base = new Float32Array(GW * (Math.ceil(RH / 2) + 4)); LOW = 0; let low = 1e9;
  for (let k = 0; k < base.length; k++) { const [x, y] = world(GX + (k % GW) * 2, GY + Math.floor(k / GW) * 2); base[k] = landAt(map, x, y); low = Math.min(low, base[k]); }
  if (!course.sea) LOW = low - 1; for (let k = 0; k < base.length; k++) base[k] = course.sea ? Math.max(1.3, base[k]) : base[k] - LOW;

  fairs = blank(); own = blank(); others = blank(); sand = blank(); wets = blank(); lake = new Uint8Array(RW * RH); PONDS = []; BUNKERS = [];
  [...turned.fairway, ...turned.tee].forEach(s => draw(fairs, s.rings));
  // This hole's green is the one its line ends on.
  const end = { x: 0, y: gy }, off = (s) => within(s.rings, end.x, end.y) ? -1 : Math.min(...s.rings[0].map(p => Math.hypot(p[0] - end.x, p[1] - end.y))), mine = turned.green.reduce((a, b) => (off(b) < off(a) ? b : a));
  turned.green.forEach(s => draw(s === mine ? own : others, s.rings));
  turned.bunker.forEach(s => { if (draw(sand, s.rings)) BUNKERS.push(center(s)); });
  turned.water.forEach(s => {
    const id = PONDS.length + 1, spots = []; if (!draw(wets, s.rings, k => { lake[k] = id; })) return;
    let n = 0, sx = 0, sy = 0; for (let k = 0; k < lake.length; k++) if (lake[k] === id && wets[k] > 0) { const x = RX + k % RW, y = RY + Math.floor(k / RW); n++; sx += x; sy += y; if (n % 7 === 0 || n < 40) spots.push(ground(x, y)); }
    spots.sort((a, b) => a - b); PONDS.push({ x: n ? sx / n : 0, y: n ? sy / n : 0, size: n, sea: s.sea, level: s.sea ? 0 : (spots[Math.floor(spots.length * 0.3)] ?? 0) - 0.4 });
  });

  const across = (dx, dy) => { let k = 0; while (k < 25 && greenIn(end.x + dx * k, end.y + dy * k) > 0) k++; return k; }, [l, r, f, b] = [across(-1, 0), across(1, 0), across(0, -1), across(0, 1)];
  GREEN = { x: end.x + (r - l) / 2, y: end.y + (b - f) / 2, a: clamp((l + r) / 2, 6, 22), b: clamp((f + b) / 2, 6, 22), h: 0 };
  let pin = { x: GREEN.x, y: GREEN.y }, best = -99; for (let i = 0; i < 24; i++) { const x = GREEN.x + between(-0.6, 0.6) * GREEN.a, y = GREEN.y + between(-0.6, 0.6) * GREEN.b, v = Math.min(greenIn(x, y), 4.5) - i * 0.01; if (v > best) { best = v; pin = { x, y }; } }
  // The green tilts the way the land does, within what a putt can hold.
  let back = (ground(pin.x, pin.y + 14) - ground(pin.x, pin.y - 14)) / 28, side = (ground(pin.x + 14, pin.y) - ground(pin.x - 14, pin.y)) / 28; const steep = Math.hypot(back, side) || 0.001, keep = clamp(steep, 0.007, 0.018) / steep, turn = between(-1.1, 1.1); back *= keep; side *= keep;
  GREEN.h = ground(pin.x, pin.y) + 0.35; TEE = ground(0, 0) + 0.4;
  ROLL = { back, side, tier: rnd() < 0.6 ? between(0.12, 0.27) : 0, tx: Math.sin(turn), ty: Math.cos(turn), wave: between(0.045, 0.08), wx: between(3.4, 4.6), wy: between(3.8, 5) };
  HOLE = { id: `${courseId}-${number}`, name: name || "", number, index, course: course.name, courseId, par, yards, pin, green: GREEN, pathSide: 1 };

  // The cart path runs down whichever side has more room, clear of the short grass, sand and water.
  const clear = (x, y) => Math.max(fairwayIn(x, y), greenIn(x, y), read(others, x, y), bunkerIn(x, y), -pondOut(x, y)) < -4, sides = [-1, 1].map(s => { const list = []; for (let y = -48; y <= gy + 24; y += 8) { let o = y < 24 ? 9 : 15; while (o < 62 && !clear(centerAt(y) + s * o, y)) o += 2; list.push(o); } return { s, list, cost: list.reduce((a, c) => a + c, 0) }; });
  const way = sides[0].cost < sides[1].cost ? sides[0] : sides[1]; let wide = way.list.map((v, i, a) => Math.max(v, a[i - 1] || 0, a[i + 1] || 0)); for (let n = 0; n < 2; n++) wide = wide.map((v, i, a) => ((a[i - 1] ?? v) + v * 2 + (a[i + 1] ?? v)) / 4);
  HOLE.pathSide = way.s; PATH = wide.map((o, i) => { const y = -48 + i * 8; return [y, centerAt(y) + way.s * o]; });
  if (HOLE.id === "owls-6") { let near = 1e9; for (let y = 8; y < 200; y += 2) for (let x = -60; x < 60; x += 2) { const o = pondOut(x, y); if (o < -0.5 && o > -3 && Math.hypot(x, y) < near) { near = Math.hypot(x, y); HOLE.frog = { x, y }; } } }

  const view = ([x, y]) => x > RX - 420 && x < RX + RW + 420 && y > RY - 420 && y < RY + RH + 420;
  HOUSES = map.house.map(h => { const ring = h.ring.map(local); return { ...h, ring, box: boxOf([ring]) }; }).filter(h => view(h.ring[0]));
  ROADS = map.road.map(r => ({ ...r, line: r.line.map(local) })).filter(r => r.line.some(view)); LOTS = map.lot.map(r => r.map(local)).filter(r => view(r[0]));
  SPANS = map.span.map(([x, y, turn, long, kind]) => { const [u, v] = local([x, y]); return { x: u, y: v, turn: turn - Math.atan2(ux, uy), long, kind }; }).filter(s => s.x > BOX.x0 && s.x < BOX.x1 && s.y > BOX.y0 && s.y < BOX.y1);
  NEAR = HOUSES.filter(({ box: b }) => b[2] > BOX.x0 && b[0] < BOX.x1 && b[3] > BOX.y0 && b[1] < BOX.y1);
  FAR = { map, turned, world }; NEAR.forEach(h => { h.top = landHeight(...h.ring[0]) + h.tall + 1; }); stakeOut(route); plant(rnd, turned.wood);
  return HOLE;
}

const onRoad = (x, y) => ROADS.some(({ line, wide }) => { for (let i = 1; i < line.length; i++) { const [ax, ay] = line[i - 1], dx = line[i][0] - ax, dy = line[i][1] - ay, u = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1); if (Math.hypot(x - ax - dx * u, y - ay - dy * u) < wide / 2 + 2) return true; } return false; }) || LOTS.some(r => within([r], x, y));
// The height of the ground anywhere in view, on this hole or past it.
export function landHeight(x, y) { if (x > RX + 18 && x < RX + RW - 18 && y > RY + 18 && y < RY + RH - 18) return height(x, y); const [wx, wy] = FAR.world(x, y), h = landAt(FAR.map, wx, wy) - LOW; return (THEME.sea ? Math.max(1.3, h) : h) - 0.35; }
// The trees near a spot, as places in the TREES list, so a ball in the air doesn't have to check all of them.
let GROVES = {}; const GROVE = 12, NONE = [];
export const treesNear = (x, y) => GROVES[Math.floor(x / GROVE) * 4096 + Math.floor(y / GROVE)] || NONE;
// Trees stand where the map shows woods, with a few more scattered wherever nobody mows.
function plant(rnd, woods) {
  TREES = []; const area = (BOX.x1 - BOX.x0 + 16) * (BOX.y1 - BOX.y0 + 10), tries = Math.min(9000, area / 14), gap = THEME.links ? 2.6 : 5.4 / THEME.trees, cells = {};
  for (let n = 0; n < tries && TREES.length < 1000; n++) {
    const x = BOX.x0 - 8 + rnd() * (BOX.x1 - BOX.x0 + 16), y = BOX.y0 - 1 + rnd() * (BOX.y1 - BOX.y0 + 10), wooded = woods.some(w => x > w.box[0] && x < w.box[2] && y > w.box[1] && y < w.box[3] && within(w.rings, x, y)), pick = rnd(), side = Math.abs(x - centerAt(y));
    if (!wooded && pick > THEME.stray * 0.5) continue;
    if (Math.max(fairwayIn(x, y), greensIn(x, y), bunkerIn(x, y)) > (wooded ? -4 : -9) || pondOut(x, y) < 4 || side < (wooded ? 15 : 24) || Math.abs(x - pathAt(y)) < 3.5 || (y < 16 && side < 16) || inHouse(x, y, 3) || onRoad(x, y)) continue;
    const bush = !!THEME.links || (!!THEME.flowers && rnd() < 0.22), pine = !bush && rnd() < THEME.pines, tall = bush ? 1.6 + rnd() * 1.3 : pine ? (THEME.sea ? 8 : 12) + rnd() * 9 : 9 + rnd() * 6;
    const i = Math.floor(x / gap), j = Math.floor(y / gap); if (cells[`${i},${j}`]) continue; cells[`${i},${j}`] = true;
    TREES.push({ x, y, base: height(x, y) - (bush ? tall * 0.35 : 0), tall, bush, wide: tall * (bush ? 0.75 : pine ? 0.2 : 0.3), pine, tint: rnd(), turn: rnd() * 6.3 });
  }
  GROVES = {}; TREES.forEach((t, n) => { for (let i = Math.floor((t.x - t.wide) / GROVE); i <= Math.floor((t.x + t.wide) / GROVE); i++) for (let j = Math.floor((t.y - t.wide) / GROVE); j <= Math.floor((t.y + t.wide) / GROVE); j++) (GROVES[i * 4096 + j] ||= []).push(n); });
}

// The rest of the course, seen in the distance: rougher ground, neighboring holes, water and woods.
export function beyond(step = 15, more = 420) {
  const { map, turned, world } = FAR, x0 = RX - more, y0 = RY - more, nx = Math.ceil((RW + more * 2) / step) + 1, ny = Math.ceil((RH + more * 2) / step) + 1, spots = [], trees = [], rnd = seeded(77);
  const hit = (list, x, y) => list.find(s => x > s.box[0] && x < s.box[2] && y > s.box[1] && y < s.box[3] && within(s.rings, x, y));
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * step, y = y0 + j * step, inner = x > RX + step + 14 && x < RX + RW - step - 14 && y > RY + step + 14 && y < RY + RH - step - 14, [wx, wy] = world(x, y), water = hit(turned.water, x, y); let h = landAt(map, wx, wy) - LOW; if (THEME.sea) h = water?.sea ? -4 : Math.max(1.3, h);
    const wood = !inner && !water && hit(turned.wood, x, y), kind = water ? "water" : wood ? "wood" : hit(turned.fairway, x, y) ? "fairway" : hit(turned.green, x, y) ? "green" : "rough";
    spots.push([x, y, inner ? h - 9 : h - 0.35, kind]);
    if (inner || x > RX + 20 && x < RX + RW - 20 && y > RY + 20 && y < RY + RH - 20 || kind !== "wood" && !(kind === "rough" && rnd() < THEME.stray * 0.45)) continue;
    for (let k = 0; k < (kind === "wood" ? 2 : 1); k++) { const t = { x: x + (rnd() - 0.5) * step, y: y + (rnd() - 0.5) * step, h: h - 0.6, tall: THEME.links ? 2 : 11 + rnd() * 9, pine: rnd() < THEME.pines, tint: rnd() }; if (!HOUSES.some(({ box: b }) => t.x > b[0] - 4 && t.x < b[2] + 4 && t.y > b[1] - 4 && t.y < b[3] + 4)) trees.push(t); }
  }
  return { spots, nx, ny, trees };
}

// src/golf3d/physics.js
// Ball flight, bounce, roll and putting over the real ground shape. Yards and seconds.
import { BOX, HOLE, TREES, bunkerIn, centerAt, clamp, fairwayIn, floatAt, height, levelAt, pathAt, pondOut, slope, smooth, surfaceAt, topAt, treesNear, wallAt } from "./hole";
import JSMath from "./math";

const Math = JSMath; // kept close by: looking it up is slow in the test runner, and this code does it millions of times

const STEP = 1 / 120, G = 10.72, LIFT = 6.4, DRAG = 0.0021;
export const CLUBS = [
  { id: "DR", name: "Driver", share: 1, loft: 14, spin: 0.9 }, { id: "3W", name: "3 Wood", share: 0.91, loft: 16, spin: 0.85 },
  { id: "5I", name: "5 Iron", share: 0.76, loft: 20, spin: 0.72 }, { id: "7I", name: "7 Iron", share: 0.65, loft: 25, spin: 0.6 },
  { id: "9I", name: "9 Iron", share: 0.53, loft: 32, spin: 0.46 }, { id: "PW", name: "Wedge", share: 0.44, loft: 38, spin: 0.38 },
  { id: "SW", name: "Sand Wedge", share: 0.31, loft: 47, spin: 0.3 }, { id: "PT", name: "Putter", share: 0, loft: 0, spin: 1 },
];
// How each surface plays: power and accuracy from it, bounce up, speed kept on a bounce, and rolling drag.
export const LIE = {
  tee: { label: "Tee", power: 1, wild: 1, up: 0.27, keep: 0.5, drag: 0.5 }, fairway: { label: "Fairway", power: 1, wild: 1, up: 0.27, keep: 0.5, drag: 0.5 },
  fringe: { label: "Fringe", power: 0.98, wild: 1, up: 0.24, keep: 0.58, drag: 0.14 }, green: { label: "Green", power: 1, wild: 1, up: 0.24, keep: 0.62, drag: 0.056 },
  rough: { label: "Rough", power: 0.86, wild: 1.6, up: 0.2, keep: 0.45, drag: 0.55 }, bunker: { label: "Bunker", power: 0.68, wild: 1.7, up: 0, keep: 0.1, drag: 2 },
  water: { label: "Surfboard", power: 0.88, wild: 1.3, up: 0, keep: 0, drag: 2 }, // only for a golfer with a surfboard
};
export const PUTT_MAX = 26; // yards at full power on flat ground
const PUTT_TOP = Math.sqrt(2 * LIE.green.drag * G * PUTT_MAX);

// Handicap sets how accurate a golfer is. How far they hit it is mostly their own: reach is -1 for a short hitter, 1 for a long one.
// edge is strokes a round to take back for what their powerup and traits are worth, so the scores still follow the handicaps.
export function skillsFor(handicap, { reach = 0, edge = 0 } = {}) {
  const h = clamp(Number.isFinite(Number(handicap)) && handicap !== "" && handicap != null ? Number(handicap) : 20, 0, 40);
  const e = clamp(h + edge + reach * 3, 0, 60);
  return { handicap: e, drive: 250 - h * 0.9 + reach * 25, wild: 0.3 + e * 0.23, touch: 0.01 + e * 0.0068, putt: 0.1 + e * 0.13 };
}
export const carryOf = (club, skills) => skills.drive * 0.93 * club.share;

const flatCarry = (speed, loft) => {
  let x = 0, z = 0, vx = speed * Math.cos(loft), vz = speed * Math.sin(loft);
  while (z >= 0 && x < 500) { const v = Math.hypot(vx, vz); vx -= DRAG * v * vx * STEP; vz -= (LIFT + DRAG * v * vz) * STEP; x += vx * STEP; z += vz * STEP; }
  return x;
};
// Worked out once per loft, for every whole speed, then read between the lines.
const CARRIES = {};
export function speedFor(carry, loftDeg) {
  const list = (CARRIES[loftDeg] ||= Array.from({ length: 171 }, (_, v) => flatCarry(v, loftDeg * Math.PI / 180))); let lo = 0, hi = 170;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (list[mid] < carry) lo = mid; else hi = mid; }
  return clamp(lo + (carry - list[lo]) / (list[hi] - list[lo] || 1), 1, 170);
}

// Runs a whole shot. path holds one point every 1/60 s; events mark bounces, trees, splash and cup.
export function run({ from, vx, vy, vz, wind = { x: 0, y: 0 }, curve = 0, spin = 0.6, random = Math.random, airOnly = false, noCup = false, noTrees = false }) {
  let { x, y } = from, z = floatAt(x, y) + 0.02, rolling = vz <= 0, t = 0, n = 0, landed = null;
  const path = [{ x, y, z }], events = [], hit = new Set();
  const { pin } = HOLE, trees = TREES, z0 = z, afloat = surfaceAt(x, y) === "water";
  const end = (surface, holed = false) => { path.push({ x, y, z }); return { path, events, final: { x, y }, surface, holed, landed: landed || { x, y }, time: t }; };
  while (t < 32) {
    const px = x, py = y;
    if (!rolling) {
      const ax = vx - wind.x, ay = vy - wind.y, v = Math.hypot(ax, ay, vz), side = curve * Math.min(1, v / 60);
      const flat = Math.hypot(vx, vy) || 1;
      vx += (-DRAG * v * ax + side * vy / flat) * STEP; vy += (-DRAG * v * ay - side * vx / flat) * STEP; vz += (-LIFT - DRAG * v * vz) * STEP;
      x += vx * STEP; y += vy * STEP; z += vz * STEP;
      if (!airOnly && !noTrees) for (const i of treesNear(x, y)) {
        const tree = trees[i]; if (hit.has(i) || Math.abs(tree.x - x) > tree.wide || Math.abs(tree.y - y) > tree.wide) continue;
        const up = (z - tree.base) / tree.tall; if (up > 1 || up < 0.08) continue;
        const wide = tree.pine ? tree.wide * (1.05 - up) : up < 0.3 ? 0.35 : tree.wide * Math.sqrt(Math.max(0, 1 - ((up - 0.65) / 0.37) ** 2));
        if (Math.hypot(tree.x - x, tree.y - y) < wide) { hit.add(i); vx = vx * 0.22 + (random() - 0.5) * 9; vy = vy * 0.22 + (random() - 0.5) * 9; vz = Math.min(vz * 0.3, 2); curve = 0; events.push({ at: n, type: "tree", tree: i }); }
      }
      // A ball that flies into a building drops off the wall. On top of one, it bounces along the roof.
      const wall = airOnly ? null : wallAt(x, y, z);
      if (wall) { events.push({ at: n, type: "house" }); curve = 0; if (wallAt(px, py, wall.top - 0.01) === wall) { z = wall.top; if (Math.abs(vz) < 3) return end("out"); vx *= 0.6; vy *= 0.6; vz = Math.abs(vz) * 0.4; } else { x = px; y = py; vx *= -0.2; vy *= -0.2; vz = Math.min(vz, 0); } }
      const ground = height(x, y), wet = z > ground + 4 ? "air" : surfaceAt(x, y);
      if (wet === "water" && z <= levelAt(x, y)) { z = levelAt(x, y); landed = landed || { x, y }; events.push({ at: n, type: "splash" }); return end("water"); }
      if (afloat && z <= ground && ground < z0 + 3 && Math.hypot(x - from.x, y - from.y) < 8) z = ground + 0.02; // from a surfboard, a low bank doesn't stop the shot
      if (wet !== "water" && wet !== "air" && z <= ground) {
        if (wet === "out") { z = ground; return end("out"); }
        landed = landed || { x, y }; z = ground; if (airOnly) return end(wet);
        const s = slope(x, y), l = Math.hypot(s.x, s.y, 1), nx = -s.x / l, ny = -s.y / l, nz = 1 / l, into = vx * nx + vy * ny + vz * nz, lie = LIE[wet];
        // Speed along the ground, with backspin taking more off the lofted clubs.
        const grip = events.some(e => e.type === "bounce") ? lie.keep : lie.keep * (0.05 + 0.85 * spin);
        vx = (vx - into * nx) * grip - into * nx * lie.up; vy = (vy - into * ny) * grip - into * ny * lie.up; vz = (vz - into * nz) * grip - into * nz * lie.up;
        events.push({ at: n, type: "bounce", surface: wet, hard: -into }); curve = 0;
        if (-into * lie.up < 1.5) { rolling = true; vz = 0; }
      }
    } else {
      const on = surfaceAt(x, y); if (on === "water") { z = levelAt(x, y); events.push({ at: n, type: "splash" }); return end("water"); } if (on === "out") return end("out");
      const s = slope(x, y), v = Math.hypot(vx, vy), drag = LIE[on].drag;
      if (v < 0.06 && Math.hypot(s.x, s.y) <= drag * 1.15) return end(on);
      const slow = Math.min(v, drag * G * STEP);
      vx += -s.x * G * STEP - (v ? vx / v * slow : 0); vy += -s.y * G * STEP - (v ? vy / v * slow : 0);
      x += vx * STEP; y += vy * STEP; z = height(x, y);
    }
    // The cup is a touch bigger than real life, and a ball going too fast skips over it.
    if (!noCup && z - height(x, y) < 0.12) {
      const dx = x - px, dy = y - py, l2 = dx * dx + dy * dy, u = l2 ? clamp(((pin.x - px) * dx + (pin.y - py) * dy) / l2, 0, 1) : 0;
      if (Math.hypot(pin.x - px - dx * u, pin.y - py - dy * u) < 0.12 && Math.hypot(vx, vy) < 2.6) { x = pin.x; y = pin.y; z = height(x, y); events.push({ at: n, type: "cup" }); return end("green", true); }
    }
    t += STEP; if (Math.round(t / STEP) % 2 === 0) { path.push({ x, y, z }); n++; }
  }
  return end(surfaceAt(x, y));
}

const gauss = (random) => (random() + random() + random() + random() - 2) * 0.87;

// Tops, chunks and shanks come from bad timing, and higher handicaps get away with less of it.
// A clean strike is nearly safe: about 1 in 60 for a 21 handicap from the fairway.
const TRICKY = { rough: 1.6, bunker: 2.2 };
export const mishitChance = (miss, handicap, lie) => Math.min(0.8, (smooth(0.35, 1, Math.abs(miss)) * (0.18 + handicap * 0.012) + handicap * 0.0008) * (TRICKY[lie] || 1));
const mishitKind = (r, lie) => (r < (lie === "bunker" ? 0.2 : 0.45) ? "top" : r < 0.8 ? "chunk" : "shank");

// power 0..1 from the meter; miss is -1..1, where 0 is a perfect strike (right is positive).
// mods come from powerups, traits and drinks: power and wild multiply, slice adds degrees to the right, mishit scales the odds.
// side is -1 for a left-handed golfer, whose late hits, slices and shanks go left.
export function swing({ from, lie, club, aim, power, miss, skills, wind, random = Math.random, mods = {} }) {
  const { power: push = 1, wild = 1, slice = 0, mishit = 1, low = false, putt = 1, side = 1, over = false } = mods; // over: too high for the trees
  const L = LIE[lie] || LIE.rough;
  if (club.id === "PT") {
    const v = PUTT_TOP * Math.sqrt(power) * (1 + gauss(random) * skills.touch * 1.5 * putt), a = aim + (gauss(random) * skills.putt * putt) * Math.PI / 180;
    return run({ from, vx: Math.sin(a) * v, vy: Math.cos(a) * v, vz: 0, random });
  }
  const kind = random() < mishitChance(miss, skills.handicap, lie) * mishit ? mishitKind(random(), lie) : null, loft = (low ? Math.min(club.loft, 11) : club.loft) * Math.PI / 180;
  const lost = kind === "top" ? 0.55 : kind === "chunk" ? 0.45 + random() * 0.2 : kind === "shank" ? 0.72 : 1, off = kind === "shank" ? 26 + random() * 18 : 0;
  const carry = push * carryOf(club, skills) * Math.max(0.05, power) * L.power * (1 - 0.1 * Math.abs(miss)) * (1 + gauss(random) * skills.touch * L.wild);
  const speed = speedFor(carry * (low ? 0.94 : 1), low ? Math.min(club.loft, 11) : club.loft) * lost, up = kind === "top" ? 0.04 : loft;
  const a = aim + (side * (off + miss * 4.5 + slice) + gauss(random) * skills.wild * L.wild * wild) * Math.PI / 180, flat = speed * Math.cos(up);
  const shot = run({ from, vx: Math.sin(a) * flat, vy: Math.cos(a) * flat, vz: speed * Math.sin(up), wind: low ? undefined : wind, curve: side * (miss * 9 + slice * 1.2), spin: club.spin, random, noTrees: low || over });
  return { ...shot, kind };
}

// Where a clean, full-aim shot lands, for the target marker. Ignores wind, as a player would have to judge it.
export function preview({ from, lie, club, aim, power = 1, skills }) {
  const L = LIE[lie] || LIE.rough, loft = club.loft * Math.PI / 180, speed = speedFor(carryOf(club, skills) * power * L.power, club.loft), flat = speed * Math.cos(loft);
  return run({ from, vx: Math.sin(aim) * flat, vy: Math.cos(aim) * flat, vz: speed * Math.sin(loft), airOnly: true });
}
// How far a club goes at full power along the aim: where it comes down, or where a putt stops.
export function reach({ from, lie, club, aim, skills }) {
  const spot = club.id === "PT" ? run({ from, vx: Math.sin(aim) * PUTT_TOP, vy: Math.cos(aim) * PUTT_TOP, vz: 0, noCup: true }).final : preview({ from, lie, club, aim, skills }).final;
  return { x: spot.x, y: spot.y, yards: Math.hypot(spot.x - from.x, spot.y - from.y) };
}
// The power that lands a shot (or rolls a putt) level with the flag.
export function powerToPin({ from, lie, club, skills }) {
  const { pin } = HOLE, d = Math.hypot(pin.x - from.x, pin.y - from.y);
  if (club.id === "PT") { const rise = height(pin.x, pin.y) - height(from.x, from.y); return clamp((LIE.green.drag * (d + 0.3) + rise) / (LIE.green.drag * PUTT_MAX), 0.015, 1); }
  const aim = Math.atan2(pin.x - from.x, pin.y - from.y); let lo = 0.05, hi = 1;
  const far = p => { const { final } = preview({ from, lie, club, aim, power: p, skills }); return Math.hypot(final.x - from.x, final.y - from.y); };
  if (far(1) < d) return null;
  for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (far(mid) < d) lo = mid; else hi = mid; }
  return hi;
}
export function pickClub({ from, lie, skills }) {
  if (lie === "green" || lie === "fringe") return CLUBS.length - 1;
  if (lie === "tee" && (powerToPin({ from, lie, club: CLUBS[1], skills }) === null || HOLE.par > 3)) return 0;
  if (lie === "bunker" && Math.hypot(HOLE.pin.x - from.x, HOLE.pin.y - from.y) < 60) return 6;
  for (let i = 6; i > 0; i--) { const p = powerToPin({ from, lie, club: CLUBS[i], skills }); if (p && p < 0.96) return i; }
  return lie === "fairway" ? 1 : 2;
}

// A sensible line for a long shot: down the fairway, clear of trees, water and sand, with less club if that is safer.
export function smartLine({ from, lie, skills, clubs }) {
  const { pin } = HOLE, toPin = Math.atan2(pin.x - from.x, pin.y - from.y); let best = null;
  for (const i of clubs) {
    if (best?.score > -30) break; // the longer club is fine
    const carry = carryOf(CLUBS[i], skills) * LIE[lie].power, y = Math.min(from.y + carry * 1.06, HOLE.green.y - 12), base = Math.atan2(centerAt(y) - from.x, y - from.y);
    for (let k = 0; k <= 10; k++) {
      const aim = base + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.045, shot = swing({ from, lie, club: CLUBS[i], aim, power: 1, miss: 0, skills, wind: { x: 0, y: 0 }, random: () => 0.5 }), { x, y: at } = shot.final, land = shot.landed;
      const left = Math.hypot(pin.x - x, pin.y - at), safe = Math.min(...[shot.final, land].map(p => Math.min(12, pondOut(p.x, p.y)) - 12)), score = Math.min(7, fairwayIn(x, at)) * 3 + safe * 2 - Math.max(0, bunkerIn(x, at) + 3) * 4 - left * 0.16 - Math.abs(aim - base) * 25 - (shot.events.some(e => e.type === "tree") ? 45 : 0) - (["water", "out"].includes(shot.surface) ? 90 : 0) - Math.abs(aim - toPin) * 4;
      if (!best || score > best.score) best = { score, aim, club: i };
    }
  }
  return best;
}

// How much faster to play a putt back where it runs downhill. A downhill putt is hit softly, so at true speed it looks slow.
// Only the picture changes: the ball still takes the same path and stops in the same place.
export function downhillRush(path, i) {
  const a = path[Math.min(i, path.length - 1)], b = path[Math.min(path.length - 1, i + 8)], run = Math.hypot(b.x - a.x, b.y - a.y);
  return run < 0.02 ? 1 : 1 + clamp((a.z - b.z) / run * 30, 0, 1.5);
}

// What the green does to a well-paced putt aimed straight at the hole: yards it misses by (right is positive).
export function readPutt({ from, skills }) {
  const { pin } = HOLE, dx = pin.x - from.x, dy = pin.y - from.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
  const v = PUTT_TOP * Math.sqrt(powerToPin({ from, lie: "green", club: CLUBS[CLUBS.length - 1], skills }));
  const { path } = run({ from, vx: ux * v, vy: uy * v, vz: 0, noCup: true });
  const at = path.find(p => (p.x - from.x) * ux + (p.y - from.y) * uy >= d) || path[path.length - 1];
  return (at.x - from.x) * uy - (at.y - from.y) * ux;
}

// Sunday Tiger, Clinic and Chip Magnet: this swing finds the cup.
export function holeInOne({ from, club }) {
  const { pin } = HOLE, d = Math.hypot(pin.x - from.x, pin.y - from.y), putt = club.id === "PT", fly = putt ? 0 : Math.max(0, d - Math.min(4, d * 0.3)), high = clamp(d * 0.11, 2, 28);
  const air = putt ? 0 : Math.round((1.4 + d / 70) * 60), roll = Math.round((putt ? 0.6 + d * 0.16 : 1.3) * 60), z0 = height(from.x, from.y), path = [];
  const spot = (far) => ({ x: from.x + (pin.x - from.x) * far / d, y: from.y + (pin.y - from.y) * far / d });
  for (let i = 0; i <= air + roll; i++) {
    const inAir = i < air, u = inAir ? i / air : (i - air) / roll, p = spot(inAir ? fly * u : fly + (d - fly) * (1 - (1 - u) ** 2)), ground = height(p.x, p.y);
    if (!inAir) { path.push({ ...p, z: ground }); continue; }
    const land = spot(fly); path.push({ ...p, z: Math.max(ground, z0 + (height(land.x, land.y) - z0) * u + 4 * high * u * (1 - u)) });
  }
  return { path, events: [...(putt ? [] : [{ at: air, type: "bounce", surface: "green", hard: 6 }]), { at: air + roll, type: "cup" }], final: { ...pin }, surface: "green", holed: true, landed: spot(fly), time: path.length / 60 };
}

// A shot that flies straight to a spot and stops there: Mr. Consistent and the Flop Shot.
export function stopAt({ from, aim, yards, high = 0.16 }) {
  const to = { x: from.x + Math.sin(aim) * yards, y: from.y + Math.cos(aim) * yards }, n = Math.round((0.9 + yards / 60) * 60), z0 = height(from.x, from.y), on = surfaceAt(to.x, to.y), z1 = topAt(to.x, to.y), path = [];
  for (let i = 0; i <= n; i++) { const u = i / n, x = from.x + (to.x - from.x) * u, y = from.y + (to.y - from.y) * u; path.push({ x, y, z: Math.max(z0 + (z1 - z0) * u + 4 * yards * high * u * (1 - u), topAt(x, y)) }); }
  for (let i = 0; i < 20; i++) path.push({ ...to, z: z1 });
  return { path, events: [{ at: n, type: on === "water" ? "splash" : "bounce", surface: on, hard: 5 }], final: to, surface: on, holed: false, landed: to, time: path.length / 60 };
}

// Adds hops to the end of a shot, from where it is to a new resting place.
function hopTo(shot, to, hops, high) {
  const path = shot.path.slice(), a = path[path.length - 1], events = shot.events.slice(), far = Math.hypot(to.x - a.x, to.y - a.y), each = Math.max(12, Math.round(far / hops * 1.5)), on = surfaceAt(to.x, to.y);
  for (let k = 0; k < hops; k++) for (let i = 1; i <= each; i++) {
    const u = (k + i / each) / hops, v = i / each, x = a.x + (to.x - a.x) * u, y = a.y + (to.y - a.y) * u; path.push({ x, y, z: topAt(x, y) + 4 * high * (1 - k / hops) * v * (1 - v) });
    if (i === each) events.push({ at: path.length - 1, type: surfaceAt(x, y) === "water" ? "skip" : "bounce", surface: "path", hard: 6 });
  }
  return { ...shot, path, events, final: { ...to }, surface: on, holed: false };
}
// Boat Day: carries on across the water and up the far bank. If there is no far bank, it curls round to the nearest dry land.
export function skipWater(shot, from) {
  const p = shot.final, d = Math.hypot(p.x - from.x, p.y - from.y) || 1, ux = (p.x - from.x) / d, uy = (p.y - from.y) / d, dry = (x, y) => !["water", "out"].includes(surfaceAt(x, y));
  const hop = (to, k) => hopTo({ ...shot, events: shot.events.filter(e => e.type !== "splash") }, to, Math.max(2, Math.round(k / 14)), 1.6);
  for (let k = 4; k < 130; k += 2) { const x = p.x + ux * k, y = p.y + uy * k, to = { x: x + ux * 5, y: y + uy * 5 }; if (surfaceAt(x, y) === "out") break; if (dry(x, y) && dry(to.x, to.y)) return hop(to, k); }
  for (let k = 3; k < 320; k += 3) { let best = null; for (let i = 0; i < 48; i++) { const a = i / 48 * 6.2832, to = { x: p.x + Math.cos(a) * k, y: p.y + Math.sin(a) * k }, left = Math.hypot(HOLE.pin.x - to.x, HOLE.pin.y - to.y); if (dry(to.x, to.y) && (!best || left < best.left)) best = { to, left }; } if (best) return hop(best.to, k); }
  return null;
}
// Cart Path Bounce: the drive kicks onto the cart path and runs 50 yards further.
export function pathBounce(shot) {
  const y0 = shot.final.y, y = Math.min(y0 + 50, HOLE.green.y - HOLE.green.b - 14), at = Math.min(shot.path.length - 1, (shot.events.find(e => e.type === "bounce")?.at || shot.path.length) + 1); if (y < y0 + 12) return null;
  const cut = { ...shot, path: shot.path.slice(0, at), events: shot.events.filter(e => e.at < at) }, land = cut.path[cut.path.length - 1], onPath = hopTo(cut, { x: pathAt(land.y + 8), y: land.y + 8 }, 1, 2);
  const run50 = hopTo(onPath, { x: pathAt(y - 12), y: y - 12 }, 4, 2.4); return hopTo(run50, { x: centerAt(y) + HOLE.pathSide * 9, y }, 2, 1);
}
// Water and out of bounds are played as a lateral drop: about a club length from where the ball went in, no nearer the hole.
export function dropSpot(shot, from) {
  const { pin } = HOLE, good = (x, y) => !["water", "out"].includes(surfaceAt(x, y)); let edge = from;
  for (let i = shot.path.length - 1; i >= 0; i--) { const p = shot.path[i]; if (good(p.x, p.y)) { edge = p; break; } }
  const now = Math.hypot(pin.x - edge.x, pin.y - edge.y);
  for (const fussy of [true, false]) for (const r of [1.2, 2, 3, 4.5, 6.5, 9, 13, 18, 25, 35, 50]) {
    let best = null; for (let k = 0; k < 24; k++) {
      const a = k / 24 * 6.2832, x = edge.x + Math.cos(a) * r, y = edge.y + Math.sin(a) * r, left = Math.hypot(pin.x - x, pin.y - y); if (!good(x, y) || left < now - 0.3 || left < 1) continue;
      const s = slope(x, y); if (fussy && (Math.hypot(s.x, s.y) > 0.5 || surfaceAt(x, y) === "bunker" || TREES.some(t => Math.hypot(t.x - x, t.y - y) < t.wide + 0.6))) continue;
      const room = [0, 1, 2, 3, 4, 5, 6, 7].filter(n => good(x + Math.cos(n * 0.785) * 0.9, y + Math.sin(n * 0.785) * 0.9)).length, score = room * 10 - left; if (!best || score > best.score) best = { x, y, score };
    }
    if (best) return { x: best.x, y: best.y };
  }
  return { x: from.x, y: from.y };
}
// The closest clean lie that is no nearer the hole: Cart Whip, Foot Wedge and Francis's geese.
export function cleanLie(from, reachYards) {
  const { pin } = HOLE, now = Math.hypot(pin.x - from.x, pin.y - from.y); let best = null, near = reachYards;
  for (let r = 0.5; r <= reachYards && !best; r += 1.5) for (let k = 0; k < 24; k++) { const a = k / 24 * 6.283, x = from.x + Math.cos(a) * r, y = from.y + Math.sin(a) * r; if (["fairway", "fringe"].includes(surfaceAt(x, y)) && Math.hypot(pin.x - x, pin.y - y) > now - 6 && r <= near) { best = { x, y }; near = r; } }
  if (!best && from.y > BOX.y0) for (let r = 1; r <= Math.min(reachYards, 14) && !best; r += 1) for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283, x = from.x + Math.cos(a) * r, y = from.y + Math.sin(a) * r; if (surfaceAt(x, y) === "rough" && !TREES.some(t => Math.hypot(t.x - x, t.y - y) < t.wide + 2)) { best = { x, y }; break; } }
  return best;
}

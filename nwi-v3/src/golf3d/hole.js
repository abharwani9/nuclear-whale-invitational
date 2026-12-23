// src/golf3d/hole.js
// Owl's Nest hole 6, "Bullfrog": par 4, water off the tee, bunkers to carry, two-tiered green.
// Par and yardage are from the resort's scorecard (blue tees). The shape is our own sketch of it.
// Units are yards. x is right, y is toward the green, height is up. The pond's surface is 0.
export const HOLE = { name: "Bullfrog", number: 6, index: 11, course: "Owl's Nest", par: 4, yards: 321, pin: { x: 22, y: 316 } };

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
export function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const PROFILE = [[-60, 9.6], [6, 9], [30, 2], [100, 1.3], [170, 2.6], [250, 4], [300, 6.3], [350, 8.5], [440, 17]];
export const FAIRWAY = [[-2, 118], [-8, 165], [-2, 215], [10, 262], [18, 292]];
const HALF_WIDTH = 17;
export const POND = { x: -2, y: 64, a: 56, b: 32 };
export const GREEN = { x: 24, y: 320, a: 14, b: 17 };
export const BUNKERS = [
  { x: 9, y: 212, a: 7, b: 5 }, { x: -22, y: 226, a: 6, b: 8 }, { x: 15, y: 229, a: 5, b: 4.5 },
  { x: 5, y: 311, a: 4.5, b: 8 }, { x: 40, y: 305, a: 7, b: 4.5 }, { x: 42, y: 330, a: 4, b: 6.5 },
];
// 1 at the edge, less inside. A little wobble keeps the shapes from looking drawn with a compass.
const reach = (o, x, y, wobble = 0) => {
  const u = (x - o.x) / o.a, v = (y - o.y) / o.b, r = Math.hypot(u, v);
  return wobble ? r * (1 + wobble * Math.sin(Math.atan2(v, u) * 3 + o.x)) : r;
};
export const pondReach = (x, y) => reach(POND, x, y, 0.07);
export const greenReach = (x, y) => reach(GREEN, x, y, 0.05);
export const bunkerReach = (x, y) => Math.min(...BUNKERS.map(b => reach(b, x, y, 0.12)));

function toLine(x, y) {
  let best = Infinity;
  for (let i = 1; i < FAIRWAY.length; i++) {
    const [ax, ay] = FAIRWAY[i - 1], [bx, by] = FAIRWAY[i], dx = bx - ax, dy = by - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
}
export function centerAt(y) {
  if (y <= FAIRWAY[0][1]) return FAIRWAY[0][0] * clamp(y / FAIRWAY[0][1], 0, 1);
  for (let i = 1; i < FAIRWAY.length; i++) if (y <= FAIRWAY[i][1]) return mix(FAIRWAY[i - 1][0], FAIRWAY[i][0], (y - FAIRWAY[i - 1][1]) / (FAIRWAY[i][1] - FAIRWAY[i - 1][1]));
  return 22;
}
// Yards inside the edge (negative is outside).
export const fairwayIn = (x, y) => HALF_WIDTH + 1.6 * Math.sin(y * 0.06) - toLine(x, y);
export const teeIn = (x, y) => Math.min(6 - Math.abs(x), 6 - y, y + 9);
export const greenIn = (x, y) => (1 - greenReach(x, y)) * GREEN.a;
export const bunkerIn = (x, y) => (1 - bunkerReach(x, y)) * 5;

export function height(x, y) {
  let i = 1; while (i < PROFILE.length - 1 && y > PROFILE[i][0]) i++;
  let h = mix(PROFILE[i - 1][1], PROFILE[i][1], smooth(PROFILE[i - 1][0], PROFILE[i][0], y));
  const side = Math.abs(x - centerAt(y));
  h += smooth(26, 105, side) * 15 + (0.45 * Math.sin(x * 0.09 + 1) * Math.sin(y * 0.055) + 0.25 * Math.sin(x * 0.05 - y * 0.08)) * smooth(-5, 4, side) * smooth(12, 40, Math.abs(y));
  h = mix(h, -2.2, smooth(1.14, 0.86, pondReach(x, y)));
  const g = greenReach(x, y);
  if (g < 1.9) {
    const u = x - GREEN.x, v = y - GREEN.y, top = 7 + 0.013 * v + 0.007 * u + 0.24 * smooth(1, 10, v) - 0.075 * Math.sin(u / 3.6 + 2.1) * Math.cos(v / 4.4 + 0.9); // a gentle tilt, a back tier and rolls, with the hole in a soft hollow
    h = mix(top, h, smooth(1.12, 1.9, g));
  }
  const b = bunkerReach(x, y);
  if (b < 1) h -= 1.1 * smooth(1, 0.35, b);
  return h;
}
export function slope(x, y) {
  const e = 0.25;
  return { x: (height(x + e, y) - height(x - e, y)) / (2 * e), y: (height(x, y + e) - height(x, y - e)) / (2 * e) };
}
export function surfaceAt(x, y) {
  if (x < -100 || x > 105 || y < -45 || y > 405) return "out";
  if (pondReach(x, y) < 1.15 && height(x, y) < 0) return "water";
  if (greenReach(x, y) <= 1) return "green";
  if (bunkerReach(x, y) <= 1) return "bunker";
  if (greenReach(x, y) <= 1.16) return "fringe";
  if (teeIn(x, y) >= 0) return "tee";
  if (fairwayIn(x, y) >= 0) return "fairway";
  return "rough";
}

export const TREES = (() => {
  const rnd = seeded(66), list = [];
  for (let n = 0; n < 5000 && list.length < 430; n++) {
    const x = -108 + rnd() * 218, y = -46 + rnd() * 460, side = Math.abs(x - centerAt(y));
    if (side < 27 + rnd() * 9 || pondReach(x, y) < 1.24 || greenReach(x, y) < 2.1 || bunkerReach(x, y) < 1.5 || (y < 14 && side < 16)) continue;
    const pine = rnd() < 0.68, tall = pine ? 11 + rnd() * 9 : 8 + rnd() * 5;
    if (list.some(t => Math.hypot(t.x - x, t.y - y) < 3.4)) continue;
    list.push({ x, y, base: height(x, y), tall, wide: tall * (pine ? 0.2 : 0.3), pine, tint: rnd(), turn: rnd() * 6.3 });
  }
  return list;
})();

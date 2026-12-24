/** @jest-environment node */
import { BUNKERS, HOLE, PONDS, TREES, height, loadMap, seeded, setHole, surfaceAt } from "./hole";
import { COURSES } from "./courses";
import { CLUBS, carryOf, downhillRush, holeInOne, mishitChance, pickClub, powerToPin, preview, readPutt, skillsFor, smartLine, speedFor, swing, reach } from "./physics";

const skills = skillsFor(20), club = id => CLUBS.find(c => c.id === id), calm = { x: 0, y: 0 }, tee = { x: 0, y: 0 };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), aimAt = (from, to) => Math.atan2(to.x - from.x, to.y - from.y);

beforeAll(async () => { await Promise.all(Object.keys(COURSES).map(loadMap)); });
beforeEach(() => { setHole("owls", 6); });

test("every hole on every course runs from a dry tee to its own green, at about the scorecard length", () => {
  for (const [id, course] of Object.entries(COURSES)) for (let n = 1; n <= 18; n++) {
    setHole(id, n); const at = `${id} ${n}`, [par, yards] = course.holes[n - 1];
    expect([at, surfaceAt(0, 0), surfaceAt(HOLE.pin.x, HOLE.pin.y)]).toEqual([at, "tee", "green"]);
    expect([at, dist(tee, HOLE.pin) < yards + 65, dist(tee, HOLE.pin) > yards * (par === 5 ? 0.72 : 0.78) - 15]).toEqual([at, true, true]);
    expect(PONDS.every(p => Number.isFinite(p.level))).toBe(true);
  }
});

test("the ground is the real course", () => {
  expect(PONDS.length).toBeGreaterThan(0); expect(surfaceAt(60, 100)).toBe("water"); // Bullfrog's pond, right of the tee shot
  expect(TREES.every(t => !["fairway", "green", "tee", "water", "bunker"].includes(surfaceAt(t.x, t.y)))).toBe(true);
  const climb = (id, n) => { setHole(id, n); return (height(HOLE.pin.x, HOLE.pin.y) - height(0, 0)) * 3; };
  expect(climb("augusta", 10)).toBeLessThan(-80); expect(climb("augusta", 18)).toBeGreaterThan(45); expect(climb("pebble", 7)).toBeLessThan(-15);
  setHole("pebble", 18); expect(PONDS.some(p => p.sea)).toBe(true); setHole("standrews", 17); expect(BUNKERS.length).toBeGreaterThan(1);
});

test("clubs carry what they should on flat ground, longest first", () => {
  const full = CLUBS.slice(0, 7).map(c => carryOf(c, skills));
  expect([...full].sort((a, b) => b - a)).toEqual(full);
  expect(speedFor(200, 14)).toBeGreaterThan(speedFor(150, 14));
  expect(carryOf(club("DR"), skillsFor(0))).toBeGreaterThan(carryOf(club("DR"), skillsFor(36)));
});

test("the suggested line finds dry land, and a ball hit at the water gets wet", () => {
  const plan = smartLine({ from: tee, lie: "tee", skills, clubs: [0, 1, 2] }), go = (aim, power) => swing({ from: tee, lie: "tee", club: CLUBS[plan.club], aim, power, miss: 0, skills, wind: calm, random: () => 0.5 });
  expect(go(plan.aim, 1).surface).toBe("fairway"); expect([0.35, 0.45, 0.55, 0.65].map(p => go(0.5, p).surface)).toContain("water");
});

test("a late strike goes right, an early one left, and wind pushes the ball", () => {
  const go = (miss, wind = calm) => swing({ from: tee, lie: "tee", club: club("7I"), aim: 0, power: 1, miss, skills, wind, random: () => 0.5 }).landed.x;
  expect(go(0.6)).toBeGreaterThan(8); expect(go(-0.6)).toBeLessThan(-8);
  expect(go(0, { x: 8, y: 0 })).toBeGreaterThan(go(0) + 3);
});

test("the suggested power reaches the flag from the fairway", () => {
  const from = { x: 28, y: 205 }, c = CLUBS[pickClub({ from, lie: "fairway", skills })], p = powerToPin({ from, lie: "fairway", club: c, skills });
  expect(p).toBeLessThan(0.96);
  expect(dist(preview({ from, lie: "fairway", club: c, aim: aimAt(from, HOLE.pin), power: p, skills }).final, HOLE.pin)).toBeLessThan(2);
});

test("suggested putts from around the cup finish close, and short ones usually drop", () => {
  let dropped = 0;
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * 6.28, r = i % 2 ? 1.2 : 6, from = { x: HOLE.pin.x + Math.sin(a) * r, y: HOLE.pin.y + Math.cos(a) * r };
    const res = swing({ from, lie: "green", club: club("PT"), aim: aimAt(from, HOLE.pin), power: powerToPin({ from, lie: "green", club: club("PT"), skills }), miss: 0, skills, random: seeded(i) });
    if (r < 2 && res.holed) dropped++;
    expect(res.holed ? 0 : dist(res.final, HOLE.pin)).toBeLessThan(r < 2 ? 1.5 : 4.5);
  }
  expect(dropped).toBeGreaterThan(6); // of 12, aimed straight with no allowance for the slope
});

test("mishits come from bad timing and handicap, not luck", () => {
  expect(mishitChance(0, 21, "fairway")).toBeLessThan(0.02);
  expect(mishitChance(0, 0, "tee")).toBe(0);
  expect(mishitChance(1, 21, "fairway")).toBeGreaterThan(0.35);
  expect(mishitChance(-1, 36, "fairway")).toBeGreaterThan(mishitChance(-1, 5, "fairway") * 2);
  expect(mishitChance(0.7, 21, "bunker")).toBeGreaterThan(mishitChance(0.7, 21, "fairway"));
});

test("aiming off by the read brings the putt closer than aiming at the hole", () => {
  let better = 0, tried = 0;
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * 6.28, from = { x: HOLE.pin.x + Math.sin(a) * 6, y: HOLE.pin.y + Math.cos(a) * 6 }; if (surfaceAt(from.x, from.y) !== "green") continue;
    const read = readPutt({ from, skills }); if (Math.abs(read) < 0.15) continue;
    const power = powerToPin({ from, lie: "green", club: club("PT"), skills }), go = (aim) => { const s = swing({ from, lie: "green", club: club("PT"), aim, power, miss: 0, skills, random: () => 0.5 }); return s.holed ? 0 : Math.min(...s.path.map(p => dist(p, HOLE.pin))); };
    tried++; if (go(aimAt(from, HOLE.pin) - Math.atan2(read, 6)) < go(aimAt(from, HOLE.pin))) better++;
  }
  expect(tried).toBeGreaterThan(3); expect(better / tried).toBeGreaterThan(0.8);
});

test("Sunday Tiger always finds the cup", () => {
  for (const [from, id] of [[{ x: 0, y: 0 }, "DR"], [{ x: 30, y: 200 }, "7I"], [{ x: 2, y: 298 }, "PT"]]) {
    const s = holeInOne({ from, club: club(id) }); expect(s.holed).toBe(true); expect(dist(s.path.at(-1), HOLE.pin)).toBeLessThan(0.01);
    for (const p of s.path) expect(p.z).toBeGreaterThan(height(p.x, p.y) - 0.01);
  }
});

test("downhill putts play back faster, flat and uphill ones don't", () => {
  const ramp = grade => Array.from({ length: 40 }, (_, i) => ({ x: 0, y: i * 0.05, z: -i * 0.05 * grade }));
  expect(downhillRush(ramp(0), 0)).toBe(1); expect(downhillRush(ramp(-0.03), 0)).toBe(1);
  expect(downhillRush(ramp(0.02), 0)).toBeCloseTo(1.6); expect(downhillRush(ramp(0.2), 0)).toBe(2.5); expect(downhillRush(ramp(0.03), 39)).toBe(1);
});

test("club distances shrink club by club, and drop from the rough", () => {
  const far = (id, lie = "fairway") => reach({ from: tee, lie, club: club(id), aim: 0, skills }).yards, list = CLUBS.map(c => far(c.id));
  expect(list.every((d, i) => !i || d < list[i - 1])).toBe(true);
  expect(far("7I", "rough")).toBeLessThan(far("7I"));
  expect(far("PT")).toBeGreaterThan(1); // it barely rolls in longer grass
});

import { HOLE, TREES, height, seeded, surfaceAt } from "./hole";
import { CLUBS, carryOf, holeInOne, mishitChance, pickClub, powerToPin, preview, readPutt, skillsFor, speedFor, swing } from "./physics";

const skills = skillsFor(20), club = id => CLUBS.find(c => c.id === id), calm = { x: 0, y: 0 }, tee = { x: 0, y: 0 };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), aimAt = (from, to) => Math.atan2(to.x - from.x, to.y - from.y);

test("the hole is laid out as the scorecard says", () => {
  expect(Math.round(dist(tee, { x: 24, y: 320 }))).toBe(HOLE.yards);
  expect(["tee", "water", "fairway", "bunker", "green", "rough", "out"]).toEqual([[0, 0], [0, 60], [-4, 180], [9, 212], [22, 316], [40, 160], [300, 0]].map(([x, y]) => surfaceAt(x, y)));
  expect(TREES.length).toBeGreaterThan(300);
  expect(TREES.every(t => !["fairway", "green", "tee", "water", "bunker"].includes(surfaceAt(t.x, t.y)))).toBe(true);
});

test("clubs carry what they should on flat ground, longest first", () => {
  const full = CLUBS.slice(0, 7).map(c => carryOf(c, skills));
  expect([...full].sort((a, b) => b - a)).toEqual(full);
  expect(speedFor(200, 14)).toBeGreaterThan(speedFor(150, 14));
  expect(carryOf(club("DR"), skillsFor(0))).toBeGreaterThan(carryOf(club("DR"), skillsFor(36)));
});

test("a clean drive clears the pond; a weak one gets wet", () => {
  const shot = p => swing({ from: tee, lie: "tee", club: club("DR"), aim: 0, power: p, miss: 0, skills, wind: calm, random: () => 0.5 });
  expect(shot(1).surface).toBe("fairway");
  expect(shot(0.25).surface).toBe("water");
  expect(shot(1).events.at(-1).type).toBe("bounce");
});

test("a late strike goes right, an early one left, and wind pushes the ball", () => {
  const go = (miss, wind = calm) => swing({ from: tee, lie: "tee", club: club("7I"), aim: 0, power: 1, miss, skills, wind, random: () => 0.5 }).landed.x;
  expect(go(0.6)).toBeGreaterThan(8); expect(go(-0.6)).toBeLessThan(-8);
  expect(go(0, { x: 8, y: 0 })).toBeGreaterThan(go(0) + 3);
});

test("the suggested power reaches the flag from the fairway", () => {
  const from = { x: 0, y: 225 }, c = CLUBS[pickClub({ from, lie: "fairway", skills })], p = powerToPin({ from, lie: "fairway", club: c, skills });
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
  for (const [from, id] of [[{ x: 0, y: 0 }, "DR"], [{ x: 30, y: 200 }, "7I"], [{ x: 20, y: 318 }, "PT"]]) {
    const s = holeInOne({ from, club: club(id) }); expect(s.holed).toBe(true); expect(dist(s.path.at(-1), HOLE.pin)).toBeLessThan(0.01);
    for (const p of s.path) expect(p.z).toBeGreaterThan(height(p.x, p.y) - 0.01);
  }
});

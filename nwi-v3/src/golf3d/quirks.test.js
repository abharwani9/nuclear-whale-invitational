/** @jest-environment node */
import { HOLE, loadMap, seeded, setHole, surfaceAt } from "./hole";
import { CLUBS, skillsFor, swing } from "./physics";
import { lookOf } from "./looks";
import { caddie, cartComes, cartVisit, drink, endHole, gooseSpot, hasClub, mayPickUp, MENUS, nearestClub, newRound, pickUpScore, powerButton, scaresGoose, skillsOf, startHole, takeShot } from "./quirks";
import { perksOf } from "../lib/perks";

const skills = skillsFor(20), wind = { x: 0, y: 0 }, club = id => CLUBS.find(c => c.id === id), tee = { x: 0, y: 0 }, far = (a, b = tee) => Math.hypot(a.x - b.x, a.y - b.y);
const begin = (power, traits = [], extra = {}) => { const perks = { power, traits, drinks: "any" }, r = newRound({ place: "owls", length: "all", holes: Array.from({ length: 18 }, (_, i) => i + 1), golfer: "Al", perks, random: () => 0 }); startHole(r); return { perks, r: Object.assign(r, extra) }; };
const hit = ({ r, perks }, o = {}, seed = 3) => takeShot(r, perks, { from: tee, lie: "tee", club: club("DR"), aim: 0, power: 1, miss: 0, skills, wind, random: seeded(seed), ...o });
beforeAll(async () => { await Promise.all(["owls", "lochmere", "pebble", "augusta", "standrews", "geneva", "wintonbury"].map(loadMap)); });
beforeEach(() => { setHole("owls", 1); });

test("Sunday Tiger aces the first hole of the round and nothing after it", () => {
  const g = begin("tiger", ["nwi"]); expect(hit(g).shot.holed).toBe(true); expect(endHole(g.r, g.perks, 1).join()).toContain("last NWI"); startHole(g.r); setHole("owls", 2);
  for (let i = 0; i < 10; i++) expect(hit(g, {}, i).shot.holed).toBe(false);
});
test("Mr. Consistent goes 100 yards dead straight with every club but the putter", () => {
  for (const c of CLUBS.slice(0, 7)) { const { final } = hit(begin("consistent"), { club: c, miss: 0.9, aim: 0.1 }).shot; expect(far(final)).toBeCloseTo(100, 0); expect(Math.atan2(final.x, final.y)).toBeCloseTo(0.1, 5); }
});
test("Boat Day skips across water every time, on every course", () => {
  setHole("lochmere", 17); const g = begin("boatday", ["sealegs"]), weak = { power: 0.25 };
  for (let i = 0; i < 3; i++) { const { shot } = hit(g, weak); expect(shot.events.some(e => e.type === "skip")).toBe(true); expect(["water", "out"]).not.toContain(shot.surface); expect(g.r.sway).toBe(2); }
  const random = seeded(5); let wet = 0;
  for (const place of ["owls", "lochmere", "pebble", "augusta", "standrews", "geneva", "wintonbury"]) for (let n = 1; n <= 18; n++) { setHole(place, n); for (let k = 0; k < 3; k++) {
    const { shot } = hit(begin("boatday"), { aim: random() * 1.6 - 0.8, power: 0.3 + random() * 0.7 }, k + 1); if (shot.events.some(e => e.type === "skip")) wet++; expect([place, n, shot.surface]).not.toEqual([place, n, "water"]);
  } } expect(wet).toBeGreaterThan(10);
});
test("a ball in the water can be played from a surfboard", () => {
  const random = seeded(8); let tried = 0, short = 0;
  for (const place of ["owls", "lochmere", "pebble", "augusta", "geneva"]) for (let n = 1; n <= 18; n++) { setHole(place, n); for (let k = 0; k < 3; k++) {
    const { shot } = hit(begin("none"), { aim: random() * 1.6 - 0.8, power: 0.3 + random() * 0.7 }, k + 1); if (shot.surface !== "water") continue;
    const next = swing({ from: shot.final, lie: "water", club: club("7I"), aim: Math.atan2(HOLE.pin.x - shot.final.x, HOLE.pin.y - shot.final.y), power: 1, miss: 0, skills, wind, random: () => 0.5 }); tried++;
    if (far(next.final, shot.final) < 20) short++; // under a sea cliff or behind a tree
  } } expect(tried).toBeGreaterThan(10); expect(short / tried).toBeLessThan(0.15);
});
test("the goose always leaves the ball on short grass, on every course, without moving it up the hole", () => {
  const random = seeded(4); let rough = 0, moved = 0;
  for (const place of ["owls", "lochmere", "pebble", "augusta", "standrews", "geneva", "wintonbury"]) for (let n = 1; n <= 18; n++) { setHole(place, n); for (let k = 0; k < 4; k++) {
    const from = hit(begin("quickdraw"), { aim: random() * 0.5 - 0.25, power: 0.4 + random() * 0.6 }, k + 1).shot.final; if (surfaceAt(from.x, from.y) !== "rough") continue; rough++;
    const to = gooseSpot(from); if (!to) continue; moved++; expect(["fairway", "fringe"]).toContain(surfaceAt(to.x, to.y)); expect(far(HOLE.pin, from) - far(HOLE.pin, to)).toBeLessThan(9);
  } } expect(rough).toBeGreaterThan(30); expect(moved / rough).toBeGreaterThan(0.6);
});
test("Vibes are either decent or terrible", () => {
  const miss = { Good: [], Bad: [] }; for (let i = 0; i < 60; i++) { const { shot, notes } = hit(begin("vibes"), {}, i + 1); miss[notes[0][0].split(" ")[0]].push(Math.abs(shot.final.x)); }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length; expect(Math.min(miss.Good.length, miss.Bad.length)).toBeGreaterThan(15); expect(mean(miss.Bad)).toBeGreaterThan(mean(miss.Good) * 2);
});
test("tap powerups show only when they fit, once a nine", () => {
  const g = begin("clinic"), green = { from: { ...HOLE.pin, y: HOLE.pin.y - 9 }, lie: "green", club: club("PT") }; expect(powerButton(g.r, g.perks, { lie: "tee", club: club("DR"), from: tee })).toBe(null); expect(powerButton(g.r, g.perks, green).name).toBe("Clinic");
  expect(hit(g, { ...green, armed: true, power: 0.2 }).shot.holed).toBe(true); expect(powerButton(g.r, g.perks, green)).toBe(null); g.r.i = 9; g.r.cur = null; startHole(g.r); expect(powerButton(g.r, g.perks, green)).not.toBe(null);
});
test("the Flop Shot stops where it lands, and Chip Magnet chips in now and then", () => {
  const from = { x: HOLE.pin.x, y: HOLE.pin.y - 30 }, chip = { from, lie: "fairway", club: club("SW"), hint: 0.6, power: 0.6 }; expect(far(hit(begin("flop"), { ...chip, armed: true }).shot.final, HOLE.pin)).toBeLessThan(1);
  let holed = 0; for (let i = 0; i < 300; i++) if (hit(begin("chipin"), chip, i + 1).notes.some(n => n[0] === "Chip Magnet!")) holed++; expect(holed).toBeGreaterThan(18); expect(holed).toBeLessThan(65);
  for (let i = 0; i < 60; i++) expect(hit(begin("quickdraw"), chip, i + 1).notes).toEqual([]); // Quick Draw is about the goose now
});
test("traits change clubs, slices and hangovers", () => {
  const f = begin("none", ["nodriver"]).r; expect(hasClub(f, 0)).toBe(false); expect(nearestClub(f, 0)).toBe(1); const c = begin("none", ["clubthrower"]); endHole(c.r, c.perks, HOLE.par + 2); expect(c.r.lost.length).toBe(1);
  let right = 0; for (let i = 0; i < 24; i++) if (hit(begin("none", ["slicer"]), {}, i + 1).shot.final.x > 14) right++; expect(right).toBeGreaterThan(9);
  const h = begin("none", ["hungover"]); expect(drink(h.r, h.perks, MENUS.big[0])[1]).toContain("Hangover cured");
});
test("the cart girl comes every 2 to 3 holes and never on the last", () => {
  const g = begin("none"); let visits = 0, passed = 0; const random = seeded(4); for (let k = 0; k < 40; k++) { g.r.cart = 1; for (g.r.i = 0; g.r.i < 18; g.r.i++) if (cartComes(g.r)) { visits++; if (cartVisit(g.r, g.perks, random)) passed++; expect(g.r.i).toBeLessThan(17); } }
  expect(visits / 40).toBeGreaterThan(5); expect(passed / visits).toBeGreaterThan(0.25); expect(passed / visits).toBeLessThan(0.5); expect([MENUS.milk.length, MENUS.dry.length, MENUS.big.map(m => m[1])]).toEqual([1, 2, [2, 4]]);
});
test("a left-handed slice goes left", () => {
  setHole("owls", 1); const miss = (lefty) => { let x = 0; for (let k = 1; k <= 30; k++) x += hit(begin("none", ["slicer"]), { lefty, wind: { x: 0, y: 0 } }, k).shot.path.slice(-1)[0].x / 30; return x; };
  expect(miss(true)).toBeLessThan(-5); expect(miss(false)).toBeGreaterThan(5); expect(lookOf("Patrick McGlew").lefty).toBe(true);
});
test("John rages, James hugs trees, Akash limps", () => { expect(perksOf("John Hickey").traits).toContain("rage"); expect(perksOf("James Curtis").traits).toContain("treehug"); expect(perksOf("Akash Bharwani").traits).toContain("limp"); });
test("picking up costs double par, and only Pat can do it before hitting a shot", () => {
  const pat = perksOf("Patrick McGlew"), al = { traits: [] }; expect([mayPickUp(pat, 0), mayPickUp(al, 0), mayPickUp(al, HOLE.par - 1), mayPickUp(al, HOLE.par)]).toEqual([true, false, false, true]);
  expect([pickUpScore(0), pickUpScore(5), pickUpScore(9)]).toEqual([8, 8, 10]); const g = begin("vibes"); endHole(g.r, g.perks, pickUpScore(0)); expect(g.r.strokes).toEqual([8]);
});
test("Quick Draw is the goose, and losing a club never means a putter from the fairway", () => {
  expect(scaresGoose(perksOf("Francis Sirois"))).toBe(true); expect(scaresGoose(perksOf("John Hickey"))).toBe(false); expect(perksOf("x", { power: "quickdraw", traits: [] }).power).toBe("quickdraw");
  const r = { lost: ["SW", "PW"] }; expect(CLUBS[caddie(r, 6)].id).toBe("9I"); expect(CLUBS[caddie(r, 5)].id).toBe("9I"); expect(CLUBS[caddie(r, 7)].id).toBe("PT"); expect(CLUBS[caddie({ lost: ["DR"] }, 0)].id).toBe("3W");
});
test("skills follow the handicap, and distance is set apart from it", () => {
  const none = { power: "none", traits: [] }, low = skillsOf(8, none), high = skillsOf(28, none); ["wild", "touch", "putt"].forEach(k => expect(high[k]).toBeGreaterThan(low[k] * 2)); expect(low.drive - high.drive).toBeLessThan(25);
  const akash = perksOf("Akash Bharwani"), mine = skillsOf(21, akash); expect(akash.reach).toBe(-1); expect(mine.drive).toBeLessThan(skillsOf(33, perksOf("Josh Pritchard")).drive); expect(mine.putt).toBeLessThan(skillsOf(28, none).putt); expect(perksOf("Akash Bharwani", { reach: 1 }).reach).toBe(1);
});

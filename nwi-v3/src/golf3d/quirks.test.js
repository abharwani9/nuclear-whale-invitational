import { HOLE, seeded, setHole, surfaceAt } from "./hole";
import { CLUBS, skillsFor } from "./physics";
import { cartComes, cartVisit, drink, endHole, hasClub, MENUS, nearestClub, newRound, powerButton, startHole, takeShot } from "./quirks";
import { POWERUPS, TRAITS, perksOf } from "../lib/perks";

const skills = skillsFor(20), wind = { x: 0, y: 0 }, club = id => CLUBS.find(c => c.id === id), tee = { x: 0, y: 0 }, far = (a, b = tee) => Math.hypot(a.x - b.x, a.y - b.y);
const begin = (power, traits = [], extra = {}) => { const perks = { power, traits, drinks: "any" }, r = newRound({ place: "owls", length: "all", holes: Array.from({ length: 18 }, (_, i) => i + 1), golfer: "Al", perks, random: () => 0 }); startHole(r); return { perks, r: Object.assign(r, extra) }; };
const hit = ({ r, perks }, o = {}, seed = 3) => takeShot(r, perks, { from: tee, lie: "tee", club: club("DR"), aim: 0, power: 1, miss: 0, skills, wind, random: seeded(seed), ...o });
beforeEach(() => setHole("owls", 1));

test("Sunday Tiger aces the first hole of the round and nothing after it", () => {
  const g = begin("tiger", ["nwi"]); expect(hit(g).shot.holed).toBe(true); expect(endHole(g.r, g.perks, 1).join()).toContain("last NWI"); startHole(g.r); setHole("owls", 2);
  for (let i = 0; i < 10; i++) expect(hit(g, {}, i).shot.holed).toBe(false);
});
test("Mr. Consistent goes 100 yards dead straight with every club but the putter", () => {
  for (const c of CLUBS.slice(0, 7)) { const { final } = hit(begin("consistent"), { club: c, miss: 0.9, aim: 0.1 }).shot; expect(far(final)).toBeCloseTo(100, 0); expect(Math.atan2(final.x, final.y)).toBeCloseTo(0.1, 5); }
});
test("Boat Day skips across the water once", () => {
  setHole("owls", 6); const g = begin("boatday", ["sealegs"]), weak = { power: 0.28 }; const one = hit(g, weak).shot; expect(one.events.some(e => e.type === "skip")).toBe(true); expect(["water", "out"]).not.toContain(one.surface); expect(g.r.sway).toBe(2); expect(hit(g, weak).shot.surface).toBe("water");
});
test("Cart Path Bounce, Big Dawg and Glamour Muscles add real distance", () => {
  const avg = (power, o, only) => { let s = 0, n = 0; for (let i = 0; i < 32; i++) { const g = begin(power), a = hit(g, o, i + 1); if (only && !a.notes.some(x => x[0].includes(only))) continue; s += far(a.shot.final); n++; } return { mean: s / n, n }; };
  const plain = avg("none").mean, path = avg("cartpath", {}, "Cart Path"), dawg = avg("bigdawg", {}, "BIG DAWG"); expect(path.n).toBeGreaterThan(5); expect(path.mean).toBeGreaterThan(plain + 30); expect(dawg.n).toBeGreaterThan(5); expect(dawg.mean).toBeGreaterThan(plain + 45); expect(avg("muscles", { armed: true }).mean).toBeGreaterThan(plain + 60);
});
test("Vibes are either decent or terrible", () => {
  const miss = { Good: [], Bad: [] }; for (let i = 0; i < 60; i++) { const { shot, notes } = hit(begin("vibes"), {}, i + 1); miss[notes[0][0].split(" ")[0]].push(Math.abs(shot.final.x)); }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length; expect(Math.min(miss.Good.length, miss.Bad.length)).toBeGreaterThan(15); expect(mean(miss.Bad)).toBeGreaterThan(mean(miss.Good) * 2);
});
test("tap powerups show only when they fit, once a nine", () => {
  const g = begin("clinic"), green = { from: { ...HOLE.pin, y: HOLE.pin.y - 9 }, lie: "green", club: club("PT") }; expect(powerButton(g.r, g.perks, { lie: "tee", club: club("DR"), from: tee })).toBe(null); expect(powerButton(g.r, g.perks, green).name).toBe("Clinic");
  expect(hit(g, { ...green, armed: true, power: 0.2 }).shot.holed).toBe(true); expect(powerButton(g.r, g.perks, green)).toBe(null); g.r.i = 9; g.r.cur = null; startHole(g.r); expect(powerButton(g.r, g.perks, green)).not.toBe(null);
});
test("the Flop Shot stops where it lands, and Quick Draw sometimes chips in", () => {
  const from = { x: HOLE.pin.x, y: HOLE.pin.y - 40 }, chip = { from, lie: "fairway", club: club("SW"), hint: 0.6, power: 0.6 }; expect(far(hit(begin("flop"), { ...chip, armed: true }).shot.final, HOLE.pin)).toBeLessThan(1);
  let holed = 0; for (let i = 0; i < 80; i++) if (hit(begin("quickdraw"), chip, i + 1).shot.holed) holed++; expect(holed).toBeGreaterThan(8); expect(holed).toBeLessThan(40);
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
test("every powerup and trait survives a shot from everywhere on every course", () => {
  const all = Object.keys(TRAITS), random = seeded(11); let n = 0;
  for (const place of ["owls", "lochmere", "pebble", "augusta", "standrews", "geneva", "wintonbury"]) for (const hole of [3, 11]) { setHole(place, hole); for (const power of Object.keys(POWERUPS)) {
    const from = { x: random() * 40 - 20, y: random() * HOLE.yards }, lie = surfaceAt(from.x, from.y); if (["water", "out"].includes(lie)) continue; const g = begin(power, all); g.r.i = 4;
    const { shot } = hit(g, { from, lie, club: CLUBS[Math.floor(random() * 8)], armed: POWERUPS[power].use === "tap", power: random(), hint: 0.5 }, ++n); expect(Number.isFinite(shot.final.x + shot.final.y) && shot.path.every(p => Number.isFinite(p.z))).toBe(true); expect(JSON.parse(JSON.stringify(g.r))).toEqual(g.r);
  } } expect(n).toBeGreaterThan(120);
});
test("John rages, James hugs trees, Akash limps", () => { expect(perksOf("John Hickey").traits).toContain("rage"); expect(perksOf("James Curtis").traits).toContain("treehug"); expect(perksOf("Akash Bharwani").traits).toContain("limp"); });

/** @jest-environment node */
import { loadMap, seeded, setHole } from "./hole";
import { CLUBS, skillsFor } from "./physics";
import { newRound, startHole, takeShot } from "./quirks";

const skills = skillsFor(20), wind = { x: 0, y: 0 }, club = id => CLUBS.find(c => c.id === id), tee = { x: 0, y: 0 }, far = (a, b = tee) => Math.hypot(a.x - b.x, a.y - b.y);
const begin = (power, traits = [], extra = {}) => { const perks = { power, traits, drinks: "any" }, r = newRound({ place: "owls", length: "all", holes: Array.from({ length: 18 }, (_, i) => i + 1), golfer: "Al", perks, random: () => 0 }); startHole(r); return { perks, r: Object.assign(r, extra) }; };
const hit = ({ r, perks }, o = {}, seed = 3) => takeShot(r, perks, { from: tee, lie: "tee", club: club("DR"), aim: 0, power: 1, miss: 0, skills, wind, random: seeded(seed), ...o });
beforeAll(async () => { await Promise.all(["owls", "lochmere", "pebble", "augusta", "standrews", "geneva", "wintonbury"].map(loadMap)); });
beforeEach(() => { setHole("owls", 1); });

test("Cart Path Bounce, Big Dawg and Glamour Muscles add real distance", () => {
  const avg = (power, o, only) => { let s = 0, n = 0; for (let i = 0; i < 32; i++) { const g = begin(power), a = hit(g, o, i + 1); if (only && !a.notes.some(x => x[0].includes(only))) continue; s += far(a.shot.final); n++; } return { mean: s / n, n }; };
  const plain = avg("none").mean, path = avg("cartpath", {}, "Cart Path"), dawg = avg("bigdawg", {}, "BIG DAWG"); expect(path.n).toBeGreaterThan(5); expect(path.mean).toBeGreaterThan(plain + 30); expect(dawg.n).toBeGreaterThan(5); expect(dawg.mean).toBeGreaterThan(plain + 45); const huge = avg("muscles", { armed: true, power: 0.75 }).mean; expect(huge).toBeGreaterThan(plain + 90); expect(huge).toBeGreaterThan(310);
});

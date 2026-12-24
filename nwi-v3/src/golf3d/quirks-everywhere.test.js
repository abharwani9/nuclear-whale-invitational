/** @jest-environment node */
import { HOLE, loadMap, seeded, setHole, surfaceAt } from "./hole";
import { CLUBS, skillsFor } from "./physics";
import { newRound, startHole, takeShot } from "./quirks";
import { POWERUPS, TRAITS } from "../lib/perks";

const skills = skillsFor(20), wind = { x: 0, y: 0 }, club = id => CLUBS.find(c => c.id === id), tee = { x: 0, y: 0 }, far = (a, b = tee) => Math.hypot(a.x - b.x, a.y - b.y);
const begin = (power, traits = [], extra = {}) => { const perks = { power, traits, drinks: "any" }, r = newRound({ place: "owls", length: "all", holes: Array.from({ length: 18 }, (_, i) => i + 1), golfer: "Al", perks, random: () => 0 }); startHole(r); return { perks, r: Object.assign(r, extra) }; };
const hit = ({ r, perks }, o = {}, seed = 3) => takeShot(r, perks, { from: tee, lie: "tee", club: club("DR"), aim: 0, power: 1, miss: 0, skills, wind, random: seeded(seed), ...o });
beforeAll(async () => { await Promise.all(["owls", "lochmere", "pebble", "augusta", "standrews", "geneva", "wintonbury"].map(loadMap)); });
beforeEach(() => { setHole("owls", 1); });

test("every powerup and trait survives a shot from everywhere on every course", () => {
  const all = Object.keys(TRAITS), random = seeded(11); let n = 0;
  for (const place of ["owls", "lochmere", "pebble", "augusta", "standrews", "geneva", "wintonbury"]) for (const hole of [3, 11]) { setHole(place, hole); for (const power of Object.keys(POWERUPS)) {
    const from = { x: random() * 40 - 20, y: random() * HOLE.yards }, lie = surfaceAt(from.x, from.y); if (["water", "out"].includes(lie)) continue; const g = begin(power, all); g.r.i = 4;
    const { shot } = hit(g, { from, lie, club: CLUBS[Math.floor(random() * 8)], armed: POWERUPS[power].use === "tap", power: random(), hint: 0.5 }, ++n); expect(Number.isFinite(shot.final.x + shot.final.y) && shot.path.every(p => Number.isFinite(p.z))).toBe(true); expect(JSON.parse(JSON.stringify(g.r))).toEqual(g.r);
  } } expect(n).toBeGreaterThan(120);
});

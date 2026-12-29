/** @jest-environment node */
import { HOLE, HOUSES, STAKES, loadMap, pondOut, seeded, setHole, surfaceAt, wallAt } from "./hole";
import { CLUBS, dropSpot, run, skillsFor, swing } from "./physics";

const PLACES = ["owls", "lochmere", "pebble", "augusta", "standrews", "geneva", "wintonbury"], skills = skillsFor(20), calm = { x: 0, y: 0 }, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
beforeAll(async () => { await Promise.all(PLACES.map(loadMap)); });

test("tees and greens are always in play, and the ground behind houses never is", () => {
  let rows = 0;
  for (const place of PLACES) for (let n = 1; n <= 18; n++) {
    setHole(place, n); expect([place, n, surfaceAt(0, 0), surfaceAt(HOLE.pin.x, HOLE.pin.y)]).toEqual([place, n, "tee", "green"]); expect(STAKES.every(s => surfaceAt(s.x, s.y) === "out")).toBe(true);
  }
  // On hole 8 at Owl's Nest a street runs up the right side: the far side of it is out.
  setHole("owls", 8); for (const h of HOUSES.filter(h => h.kind !== 3 && h.box[0] > 24 && h.box[0] < 105 && h.box[1] > 60 && h.box[3] < 330)) { rows++; expect(surfaceAt(h.box[2] + 6, (h.box[1] + h.box[3]) / 2)).toBe("out"); }
  expect(rows).toBeGreaterThan(3);
});
test("a ball into a wall drops there instead of going through", () => {
  setHole("owls", 8); const h = HOUSES.find(h => h.kind !== 3 && h.box[0] > 45 && h.box[0] < 80 && h.box[1] > 90), y = (h.box[1] + h.box[3]) / 2, s = run({ from: { x: h.box[0] - 25, y }, vx: 45, vy: 0, vz: 9, random: () => 0.5, noTrees: true });
  expect(s.events.some(e => e.type === "house")).toBe(true); expect(s.final.x).toBeLessThan(h.box[2]); expect(wallAt((h.box[0] + h.box[2]) / 2, y, -999)).not.toBe(null);
});
test("penalty drops are beside where the ball went, in play and no nearer the hole", () => {
  const random = seeded(12); let wet = 0, out = 0, close = 0, all = 0;
  for (const place of PLACES) for (let n = 1; n <= 18; n++) { setHole(place, n); for (let k = 0; k < 3; k++) {
    const from = { x: 0, y: 0 }, shot = swing({ from, lie: "tee", club: CLUBS[0], aim: (random() - 0.5) * 1.6, power: 0.7 + random() * 0.3, miss: 0, skills, wind: calm, random }); if (!["water", "out"].includes(shot.surface)) continue;
    const spot = dropSpot(shot, from), edge = [...shot.path].reverse().find(p => !["water", "out"].includes(surfaceAt(p.x, p.y))) || from; all++; if (shot.surface === "water") wet++; else out++;
    expect(["water", "out"]).not.toContain(surfaceAt(spot.x, spot.y)); expect(dist(spot, HOLE.pin)).toBeGreaterThan(dist(edge, HOLE.pin) - 0.5); if (dist(spot, edge) < 7) close++;
  } }
  expect(wet).toBeGreaterThan(8); expect(out).toBeGreaterThan(8); expect(close / all).toBeGreaterThan(0.75); expect(pondOut(0, 0)).toBeGreaterThan(-99);
});

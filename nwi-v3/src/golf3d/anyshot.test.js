import { height, seeded, surfaceAt } from "./hole";
import { CLUBS, run, skillsFor, swing } from "./physics";

const skills = skillsFor(20);

test("every shot ends somewhere playable or penalised, never underground or endless", () => {
  const random = seeded(5), seen = new Set();
  for (let i = 0; i < 150; i++) {
    const from = { x: random() * 60 - 25, y: random() * 330 }, lie = surfaceAt(from.x, from.y); if (["water", "out"].includes(lie)) continue;
    const res = swing({ from, lie, club: CLUBS[Math.floor(random() * 8)], aim: random() * 6.28, power: random(), miss: random() * 2 - 1, skills, wind: { x: random() * 12 - 6, y: random() * 12 - 6 }, random });
    seen.add(res.surface); expect(res.time).toBeLessThan(31);
    for (const p of res.path) expect(p.z).toBeGreaterThan(Math.min(0, height(p.x, p.y)) - 0.05);
  }
  expect(seen.size).toBeGreaterThan(3);
  expect(run({ from: { x: 0, y: 200 }, vx: 0, vy: 0, vz: 0 }).final.y).toBeCloseTo(200, 1);
});

import { byFormat, canPick, newRows, stillFree, tapPlayer, uneven, usedIn, withPlayers } from "./pairing";

let n = 0; const newId = () => `m${n++}`;
const pairs = { size: 2, teams: 2 };
const tapAll = (taps, rule) => taps.reduce((p, [id, name]) => tapPlayer(p, id, name, rule), {});

test("picks stay as they are while more players are tapped", () => {
  expect(tapAll([["nukes", "A"], ["whales", "C"], ["nukes", "B"]], pairs)).toEqual({ nukes: ["A", "B"], whales: ["C"] });
});
test("one side with more players than the other is pointed out", () => {
  expect(uneven({ nukes: ["A"], whales: ["C"] })).toBe(false);
  expect(uneven({ nukes: ["A", "B"], whales: ["C"] })).toBe(true);
  expect(uneven({ nukes: ["A"], whales: [] })).toBe(false);
});
test("a third team or a third player can't join, and a second tap takes a player out", () => {
  const two = tapAll([["nukes", "A"], ["whales", "C"]], pairs);
  expect(canPick(two, "invitationals", pairs)).toBe(false);
  expect(canPick(two, "invitationals", { size: 2, teams: 3 })).toBe(true);
  const full = tapAll([["nukes", "A"], ["nukes", "B"], ["nukes", "X"]], pairs);
  expect(full.nukes).toEqual(["A", "B"]);
  expect(tapPlayer(full, "nukes", "A", pairs).nukes).toEqual(["B"]);
});
test("picks kept from earlier lose anyone who is no longer free", () => {
  expect(stillFree({ nukes: ["A", "B"], whales: ["C"] }, (id, n) => n !== "B" && n !== "C")).toEqual({ nukes: ["A"] });
});
test("an ordinary match is one row, a scramble is three that share players", () => {
  const picked = { nukes: ["A", "B"], whales: ["C", "D"], invitationals: [] };
  const [row] = newRows({ picked, comp: { name: "Best Ball" }, newId });
  expect(row).toMatchObject({ nukes: ["A", "B"], whales: ["C", "D"], winner: null, competitionName: "Best Ball", pointsWorth: "" });
  expect(row).not.toHaveProperty("invitationals");
  const rows = newRows({ picked, comp: { name: "Scramble", isScramble: true }, points: { "18-Holes": 6 }, newId });
  expect(rows.map(r => [r.subLabel, r.pointsWorth])).toEqual([["Front 9", 2], ["Back 9", 2], ["18-Holes", 6]]);
  expect(new Set(rows.map(r => r.scrambleGroup)).size).toBe(1);
  const [format] = byFormat(rows, []);
  expect(format.entries).toHaveLength(1);
  expect([...usedIn(format.entries)]).toEqual(["A", "B", "C", "D"]);
});
test("changing a player keeps the result, changing the teams clears it", () => {
  const m = { id: "x", nukes: ["A", "B"], whales: ["C", "D"], winner: "nukes", pointsWorth: 3 };
  expect(withPlayers(m, { nukes: ["A", "E"], whales: ["C", "D"] })).toEqual({ ...m, nukes: ["A", "E"] });
  const moved = withPlayers(m, { nukes: ["A", "B"], invitationals: ["Z"] });
  expect(moved.winner).toBe(null);
  expect(moved).not.toHaveProperty("whales");
  expect(moved.invitationals).toEqual(["Z", ""]);
});
test("match types follow the competitions list, unknown ones last", () => {
  const list = [{ competitionName: "Old" }, { competitionName: "B" }, { competitionName: "A" }];
  expect(byFormat(list, [{ name: "A", order: 1 }, { name: "B", order: 2 }]).map(f => f.name)).toEqual(["A", "B", "Old"]);
});

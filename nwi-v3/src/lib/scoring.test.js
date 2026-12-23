import { mergeRoundResults, scoreMatches } from "./scoring";
import { findMatchup } from "./useMatchups";

jest.mock("../firebase/hooks", () => ({ firestore: {} }));

const four = { nukes: ["A", "B"], whales: ["C", "D"] };
const pts = (nukes, whales, invitationals = 0) => ({ nukes, whales, invitationals });
const row = (subLabel, pointsWorth, winner) =>
  ({ ...four, subLabel, pointsWorth, winner, competitionName: "Scramble", scrambleGroup: "g" });
const merge = (matchups, existing = [], extra = {}) =>
  mergeRoundResults({ rounds: [{ id: "r", name: "R1", matchups }], existing, competitions: [], meta: {}, ...extra });

test("a mid-round import does not hide later results for the same players", () => {
  const first = merge([row("Front 9", 2, "nukes"), row("Back 9", 2, null), row("18-Holes", 4, null)]);
  expect(first).toMatchObject({ added: 1, pending: 2 });
  const done = merge([row("Front 9", 2, "nukes"), row("Back 9", 2, "whales"), row("18-Holes", 4, "whales")], first.matches);
  expect(done.score).toEqual({ points: pts(2, 6), winner: "whales" });
  expect(done).toMatchObject({ added: 2, already: 1 });
});

test("closing out twice adds nothing", () => {
  const rows = [row("Front 9", 2, "nukes"), row("Back 9", 2, "tie")];
  const once = merge(rows);
  expect(merge(rows, once.matches)).toMatchObject({ added: 0, already: 2, score: once.score });
});

test("an identical rematch in the same competition still counts", () => {
  const m = { ...four, competitionName: "Best Ball", pointsWorth: 2, winner: "nukes" };
  const once = merge([m]);
  expect(merge([m, { ...m, winner: "whales" }], once.matches).score).toEqual({ points: pts(2, 2), winner: null });
});

test("changed results are reported, and only replaced when asked", () => {
  const once = merge([row("Front 9", 2, "nukes")]);
  const changed = [row("Front 9", 2, "whales")];
  expect(merge(changed, once.matches)).toMatchObject({ conflicts: 1, score: { points: pts(2, 0) } });
  expect(merge(changed, once.matches, { preferRounds: true }).score.points).toEqual(pts(0, 2));
});

test("headings and undecided matches score nothing; input is not mutated", () => {
  const existing = [{ type: "heading", label: "Day 1" }, { nukes: ["B", "A"], whales: ["C"], winner: null, pointsWorth: 2 }];
  const copy = JSON.stringify(existing);
  merge([row("Front 9", 2, "nukes")], existing);
  expect(JSON.stringify(existing)).toBe(copy);
  expect(scoreMatches(existing)).toEqual({ points: pts(0, 0), winner: null });
});

test("three teams: every pairing and a three-way match move into History once", () => {
  const rows = [
    { nukes: ["A"], invitationals: ["E"], pointsWorth: 2, winner: "invitationals", competitionName: "Singles" },
    { nukes: ["A"], whales: ["C"], invitationals: ["E"], pointsWorth: 3, winner: "tie", competitionName: "Singles" },
    { nukes: ["A"], whales: ["C"], invitationals: ["F"], pointsWorth: 3, winner: "tie", tied: ["whales", "invitationals"], competitionName: "Singles" },
  ];
  const once = merge(rows);
  expect(once).toMatchObject({ added: 3, score: { points: pts(1, 2.5, 4.5), winner: "invitationals" } });
  expect(once.matches[0].whales).toBeUndefined();
  expect(merge(rows, once.matches)).toMatchObject({ added: 0, already: 3, conflicts: 0 });
  const other = [rows[0], rows[1], { ...rows[2], tied: ["nukes", "whales"] }];
  expect(merge(other, once.matches, { preferRounds: true })).toMatchObject({ conflicts: 1, score: { points: pts(2.5, 2.5, 3) } });
});

test("a matchup is found by id, then position, then content", () => {
  const a = { id: "1", ...four }, b = { id: "2", ...four }, legacy = { nukes: ["X"], whales: ["Y"] };
  expect(findMatchup([b, a], a, 0, 2)).toBe(1);
  expect(findMatchup([b], a, 0, 2)).toBe(-1);
  expect(findMatchup([a, legacy], legacy, 1, 2)).toBe(1);
  expect(findMatchup([legacy], legacy, 1, 2)).toBe(0);
});

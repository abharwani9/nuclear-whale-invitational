import { catchUp, readPool, settle, takeOut } from "./pool";

const entries = [
  { year: 2026, buyIn: 20, optedIn: ["A", "B"] },
  { year: 2025, buyIn: 20, optedIn: ["A", "B", "J"] },
  { year: 2024, buyIn: 10, optedIn: ["A"] },
];
test("without catching up, a player can only win the years they bought", () => {
  const pool = readPool(entries, [], 2027);
  expect(pool.couldWin("J")).toBe(60);
  expect(pool.skipped("J").map(e => e.year)).toEqual([2024, 2026]);
  expect(pool.owes("J")).toBe(30);
  expect(pool.adds("J")).toBe(20 + 60);
});
test("catching up adds their money and lets them win those years", () => {
  const before = readPool(entries, [], 2027), next = catchUp(entries, "J", [2024, 2026], "2027-08-01"), after = readPool(next, [], 2027);
  expect(after.couldWin("J")).toBe(before.couldWin("J") + before.adds("J"));
  expect(after.total).toBe(before.total + 30);
  expect(after.skipped("J")).toEqual([]);
  expect(catchUp(next, "J", [2024], "2027-08-02")).toEqual(next);
});
test("one skipped year can be bought on its own", () => {
  const pool = readPool(catchUp(entries, "J", [2024], "2027-08-01"), [], 2027);
  expect(pool.skipped("J").map(e => e.year)).toEqual([2026]);
});
test("a year that was already won can't be bought, and this year isn't a skipped year", () => {
  const wins = settle(entries, [{ name: "B", year: 2026, at: "2026-08-14" }]);
  expect(wins[0]).toMatchObject({ yearsWon: [2026, 2025], amount: 100 });
  expect(readPool(entries, wins, 2027).skipped("J").map(e => e.year)).toEqual([2024]);
  expect(readPool(entries, [], 2026).skipped("J").map(e => e.year)).toEqual([2024]);
});
test("a past winner who catches up later doesn't win that year backwards, but can with a new ace", () => {
  const first = { name: "B", year: 2026, at: "2026-08-14" }, next = catchUp(entries, "B", [2024], "2027-08-01");
  expect(settle(next, [first])[0].amount).toBe(100);
  const both = settle(next, [first, { name: "B", year: 2027, at: "2027-08-15" }]);
  expect(both[1]).toMatchObject({ yearsWon: [2024], amount: 20 });
});
test("taking a late player out clears the late mark", () => {
  const e = catchUp(entries, "J", [2024], "2027-08-01")[2];
  expect(takeOut(e, "J")).toEqual({ year: 2024, buyIn: 10, optedIn: ["A"], contributions: 10 });
});

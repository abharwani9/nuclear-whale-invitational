import { homeHighlight } from "./home";

const now = new Date("2027-08-10T15:00:00");
const match = (winner) => ({ nukes: ["A"], whales: ["B"], winner });
const pick = (over) => homeHighlight({ meta: { date: "2027-08-13" }, now, ...over });

test("counts down before the tournament", () => {
  expect(pick()).toMatchObject({ tab: "countdown", title: "3 days to go" });
  expect(pick({ meta: { date: "2027-08-11" } }).title).toBe("It starts tomorrow");
  expect(pick({ now: new Date("2027-02-13T23:00:00") }).title).toBe("181 days to go");
});

test("points to matches, then standings, during the tournament", () => {
  const meta = { date: "2027-08-10" };
  expect(pick({ meta })).toMatchObject({ tab: "schedule" });
  expect(pick({ meta, rounds: [{ matchups: [match("nukes"), match("")] }] })).toMatchObject({ tab: "matchups", title: "1 match still to play" });
  expect(pick({ meta, rounds: [{ matchups: [match("tie")] }] })).toMatchObject({ tab: "leaderboard" });
});

test("open voting comes first", () => {
  expect(pick({ meta: { date: "2027-08-13", votingOpen: true } }).tab).toBe("superlatives");
});

test("falls back to the last finished year, or nothing", () => {
  const meta = { date: "2026-08-13" };
  const history = [{ year: 2025, winner: "THE NUKES" }, { year: 2027, winner: "TBD" }, { year: "2026", winner: "THE WHALES" }];
  expect(pick({ meta, history })).toMatchObject({ tab: "history", title: "The Whales won in 2026" });
  expect(pick({ meta })).toBe(null);
  expect(homeHighlight({ meta: null })).toBe(null);
});

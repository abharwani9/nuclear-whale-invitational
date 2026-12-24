import { cardOf, holesFor } from "../golf3d/courses";
import { dropRound, justLeft, keepRound, savedRound } from "./golfsave";
import { perksOf, readTraitList } from "./perks";
import { PLACES, buildGolfers, leaderboard, makeRound, teamRace, toPar } from "./golf";

const round = (playedBy, net, extra = {}) => ({ playedBy, golfer: playedBy, place: "x", course: "all", par: 70, gross: net + 10, net, team: "nukes", ...extra });

test("leaderboard keeps one best round per person, for one course", () => {
  const board = leaderboard([round("A", 75), round("A", 71), round("B", 72), round("C", 60, { place: undefined }), round("D", 60, { place: "y" }), round("E", 30, { course: "front" }), round("F", 20, { ranked: false })], "x", "all");
  expect(board.map(r => [r.playedBy, r.net])).toEqual([["A", 71], ["B", 72]]);
});

test("team race averages each side and handles an empty one", () => {
  const board = leaderboard([round("A", 71), round("B", 74)], "x", "all");
  expect(teamRace(board, n => ({ A: "nukes", B: "nukes" }[n]))).toEqual({ nukes: { players: 2, score: 2.5 }, whales: { players: 0, score: null }, invitationals: { players: 0, score: null } });
});

test("golfers use their latest real team and count titles from the year's draft", () => {
  const [g, ...rest] = buildGolfers({
    roster: [{ name: "Al", handicap: 12 }, { name: "Never Drafted" }],
    drafts: [{ year: 2025, assignments: { Al: "nukes" } }, { year: "2026", assignments: { Al: "tbd" } }],
    history: [{ year: 2025, winner: "THE NUKES" }], stats: {},
  });
  expect(rest).toMatchObject([{ name: "Never Drafted", team: "nukes" }]);
  expect(g).toMatchObject({ name: "Al", team: "nukes", titles: "2025" });
  expect([toPar(0), toPar(3), toPar(-2)]).toEqual(["E", "+3", "-2"]);
});

test("golfers wear a team that plays this year when they have been on one", () => {
  const data = { roster: [{ name: "Al" }, { name: "Bo" }], history: [{ year: 2027, winnerTeam: "invitationals" }], stats: {},
    drafts: [{ year: 2026, assignments: { Al: "nukes" } }, { year: 2027, assignments: { Al: "invitationals", Bo: "invitationals" } }] };
  expect(buildGolfers(data).map(g => g.team)).toEqual(["invitationals", "invitationals"]);
  expect(buildGolfers({ ...data, ids: ["nukes", "whales"] }).map(g => [g.team, g.titles])).toEqual([["nukes", "2027"], ["invitationals", "2027"]]);
});

const cardFor = (from, n, par = 4) => Array.from({ length: n }, (_, i) => ({ n: from + i, par, index: from + i }));
test("a round has everything the database asks for", () => {
  const make = (handicap, strokes = [5]) => makeRound({ place: PLACES[0], card: [{ n: 6, par: 4, index: 11 }], golfer: { name: "Al", team: "nukes", handicap }, strokes, year: 2027 }), d = make(14);
  expect(d).toMatchObject({ course: "short", ranked: false, holes: [6], nets: [4], gross: 5, net: 4, par: 4, golfer: "Al" });
  expect([make(5).net, make(30).net, make("").net]).toEqual([5, 3, 5]);
  expect(Object.values(d).every(v => v !== undefined)).toBe(true); expect(Object.keys(d).length).toBeLessThan(30);
});

test("only 9 and 18 hole rounds are ranked", () => {
  const make = (from, n) => makeRound({ place: { id: "x" }, card: cardFor(from, n), golfer: { name: "Al", team: "nukes", handicap: 0 }, strokes: Array(n).fill(5) });
  expect([make(1, 18), make(1, 9), make(10, 9), make(6, 1)].map(r => [r.course, r.ranked, r.par])).toEqual([["all", true, 72], ["front", true, 36], ["back", true, 36], ["short", false, 4]]);
});

test("the course list matches the scorecards", () => {
  PLACES.forEach(p => { const card = cardOf(p.id, holesFor("all")); expect([p.id, card.reduce((s, c) => s + c.par, 0), card.reduce((s, c) => s + c.yards, 0), new Set(card.map(c => c.index)).size]).toEqual([p.id, p.par, p.yards, 18]); });
});

test("handicaps in the game follow the odds rule", () => {
  const golfers = buildGolfers({ roster: [{ name: "Low", handicap: 0.1 }, { name: "Blank" }, { name: "Ok", handicap: 14 }, { name: "Joke", handicap: 100 }], drafts: [], history: [], stats: {} });
  expect(golfers.map(g => g.handicap)).toEqual([27, 27, 14, 36]);
});

test("admin choices replace the built-in perks, and pasted traits are added", () => {
  expect(perksOf("Patrick McGlew").power).toBe("vibes"); expect(perksOf("Patrick McGlew", { power: "flop", traits: ["bad", "nope"] })).toMatchObject({ power: "flop", traits: ["bad"] });
  const out = readTraitList("james curtis: nap, bad\nNobody: bad\n", [{ id: "1", name: "James Curtis" }]);
  expect(out.found[0].golf.traits).toEqual(["treehug", "nap", "bad"]); expect(out.unknown).toEqual(["Nobody: bad"]);
});

test("a round in progress is kept, and only reopens by itself if the app was closed mid-game", () => {
  const r = { v: 2, holes: [1], strokes: [], golfer: "Al" }; keepRound(r, true); expect(justLeft(savedRound())).toBe(true); keepRound(r, false); expect(savedRound().golfer).toBe("Al"); expect(justLeft(savedRound())).toBe(false); dropRound(); expect(savedRound()).toBe(null);
});

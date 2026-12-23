import { buildGolfers, leaderboard, teamRace, toPar } from "./golf";

const round = (playedBy, net, extra = {}) => ({ playedBy, golfer: playedBy, course: "all", par: 70, gross: net + 10, net, team: "nukes", ...extra });

test("leaderboard keeps one best round per person and skips unranked rounds", () => {
  const board = leaderboard([round("A", 75), round("A", 71), round("B", 72), round("C", 18, { ranked: false }), round("D", 60, { course: "front" })], "all");
  expect(board.map(r => [r.playedBy, r.net])).toEqual([["A", 71], ["B", 72]]);
});

test("team race averages each side and handles an empty one", () => {
  const board = leaderboard([round("A", 71), round("B", 74)], "all");
  expect(teamRace(board, n => ({ A: "nukes", B: "nukes" }[n]))).toEqual({ nukes: { players: 2, score: 2.5 }, whales: { players: 0, score: null }, invitationals: { players: 0, score: null } });
});

test("golfers use their latest real team and count titles from the year's draft", () => {
  const [g, ...rest] = buildGolfers({
    roster: [{ name: "Al", handicap: 12 }, { name: "Never Drafted" }],
    drafts: [{ year: 2025, assignments: { Al: "nukes" } }, { year: "2026", assignments: { Al: "tbd" } }],
    history: [{ year: 2025, winner: "THE NUKES" }], stats: {},
  });
  expect(rest).toHaveLength(0);
  expect(g).toMatchObject({ name: "Al", team: "nukes", titles: "2025" });
  expect([toPar(0), toPar(3), toPar(-2)]).toEqual(["E", "+3", "-2"]);
});

test("golfers wear a team that plays this year when they have been on one", () => {
  const data = { roster: [{ name: "Al" }, { name: "Bo" }], history: [{ year: 2027, winnerTeam: "invitationals" }], stats: {},
    drafts: [{ year: 2026, assignments: { Al: "nukes" } }, { year: 2027, assignments: { Al: "invitationals", Bo: "invitationals" } }] };
  expect(buildGolfers(data).map(g => g.team)).toEqual(["invitationals", "invitationals"]);
  expect(buildGolfers({ ...data, ids: ["nukes", "whales"] }).map(g => [g.team, g.titles])).toEqual([["nukes", "2027"], ["invitationals", "2027"]]);
});

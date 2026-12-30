import { addMatch, cleanAssignments, hasClinched, isEliminated, isResult, leader, matchSides, outcome, readTeams, resultOptions, sidePoints, teamTotals, teamsConfig, teamsForYear, winnerOf, withResult, wonTitle, yearPoints } from "./teams";
import { matchOdds } from "./odds";

const three = { nukes: ["A"], whales: ["C"], invitationals: ["E"], pointsWorth: 3 };

test("a year without saved teams is Nukes and Whales", () => {
  const T = readTeams(undefined);
  expect(T.list.map(t => t.full)).toEqual(["THE NUKES", "THE WHALES"]);
  expect(T.uneven).toBe(false);
});

test("renaming this year leaves past years alone", () => {
  const meta = { year: 2028, teams: { count: 3, list: { nukes: { name: "Red Team", color: "#aa0000" }, whales: { color: "bad" } } } };
  const history = [{ year: 2026 }, { year: 2027, teams: teamsConfig(readTeams({ count: 3, list: { whales: { name: "Orcas" } } })) }];
  expect(teamsForYear(2028, meta, history).list.map(t => t.name)).toEqual(["Red Team", "Whales", "Invitationals"]);
  expect(teamsForYear(2028, meta, history).of("whales").color).toBe("#00aaff");
  expect(teamsForYear(2027, meta, history).of("whales").name).toBe("Orcas");
  expect(teamsForYear(2026, meta, history).list).toHaveLength(2);
  expect(teamsForYear("2026", meta, history).of("nukes").name).toBe("Nukes");
});

test("past years show the logo or emoji picked now, unless the team has a new name", () => {
  const list = { nukes: { logo: "n.png" }, whales: { name: "Orcas", logo: "o.png" }, invitationals: { logo: "" } }, meta = { year: 2028, teams: { count: 3, list } };
  const history = [{ year: 2026 }, { year: 2027, teams: { count: 3, list: { nukes: { logo: "old.png" }, whales: { logo: "w.png" }, invitationals: { logo: "i.png" } } } }];
  const logos = (y) => teamsForYear(y, meta, history).list.map(t => t.logo);
  expect(logos(2026)).toEqual(["n.png", ""]); expect(logos(2027)).toEqual(["n.png", "w.png", ""]);
});

test("switching to the emoji keeps the logo for later, through every save", () => {
  const again = (T) => readTeams(teamsConfig(T)), off = again(readTeams({ count: 3, list: { nukes: { logo: "", spare: "n.png" }, invitationals: { logo: "" } } }));
  expect([off.of("nukes").logo, off.of("nukes").spare]).toEqual(["", "n.png"]); expect(off.of("invitationals").spare).toBe("/teams/invitationals.png"); expect(off.of("whales").spare).toBe("");
  const on = readTeams({ list: { nukes: { logo: "new.png", spare: "n.png" } } }); expect([on.of("nukes").logo, on.of("nukes").spare]).toEqual(["new.png", ""]);
});

test("a team can go without a logo", () => {
  expect(readTeams({ count: 3 }).of("invitationals").logo).toBeTruthy();
  expect(readTeams({ count: 3, list: { invitationals: { logo: "" } } }).of("invitationals").logo).toBe("");
});

test("players on a team that isn't playing are undecided", () => {
  expect(cleanAssignments({ A: "nukes", E: "invitationals" }, readTeams({ count: 2 }))).toEqual({ A: "nukes", E: "tbd" });
  expect(cleanAssignments({ E: "invitationals" }, readTeams({ count: 3 }))).toEqual({ E: "invitationals" });
});

test("ties split the points between the teams that tied", () => {
  const all = withResult(three, "tie"), two = withResult(three, "tie", ["nukes", "whales"]);
  expect(sidePoints(all, "invitationals", 3)).toBe(1);
  expect(["nukes", "whales", "invitationals"].map(id => sidePoints(two, id, 3))).toEqual([1.5, 1.5, 0]);
  expect(outcome(two, "invitationals")).toBe("loss");
  expect(withResult(two, "nukes").tied).toBeUndefined();
});

test("result buttons match what was saved", () => {
  const T = readTeams({ count: 3 });
  const options = resultOptions(three, T);
  expect(options).toHaveLength(7);
  options.forEach(o => {
    const saved = withResult(three, o.winner, o.tied);
    expect(options.filter(x => isResult(saved, x)).map(x => x.key)).toEqual([o.key]);
  });
  expect(resultOptions({ nukes: ["A"], whales: ["C"] }, T).map(o => o.key)).toEqual(["nukes", "tie", "whales"]);
});

test("a match belongs to the sides it was set up with", () => {
  expect(matchSides({ nukes: ["A"], invitationals: ["", ""] })).toEqual(["nukes", "invitationals"]);
  expect(matchSides({ winner: null })).toEqual(["nukes", "whales"]);
});

test("a team clinches only when nobody can catch it", () => {
  const ids = ["nukes", "whales", "invitationals"];
  const played = [{ nukes: ["A"], whales: ["C"], pointsWorth: 4, winner: "nukes" }];
  const open = { whales: ["C"], invitationals: ["E"], pointsWorth: 4, winner: null };
  const before = teamTotals([...played, open]);
  expect(hasClinched(before, "nukes", ids)).toBe(false);
  const smaller = teamTotals([...played, { ...open, pointsWorth: 3 }]);
  expect(hasClinched(smaller, "nukes", ids)).toBe(true);
  expect(isEliminated(smaller, "whales", ids)).toBe(true);
  expect(isEliminated(smaller, "nukes", ids)).toBe(false);
  expect(leader(smaller.points, ids)).toBe("nukes");
});

test("history reads old and new winners", () => {
  expect(winnerOf({ winner: "THE WHALES" })).toBe("whales");
  expect(winnerOf({ winner: "THE RED TEAM", winnerTeam: "nukes" })).toBe("nukes");
  expect(winnerOf({ winner: "TBD" })).toBeNull();
  expect(wonTitle({ year: 2026, winner: "THE WHALES" }, "C", [{ year: "2026", assignments: { C: "whales" } }])).toBe(true);
  expect(yearPoints({ nukes_pts: 14, whales_pts: "20", matches: [] })).toMatchObject({ nukes: 14, whales: 20 });
});

test("player records count wins, ties and losses", () => {
  const stats = {};
  addMatch(stats, withResult(three, "tie", ["nukes", "whales"]), 3, { create: true });
  addMatch(stats, { ...three, winner: "nukes" }, 3, { create: true });
  expect(stats.A).toMatchObject({ ptsWon: 4.5, ptsAvail: 6, matchWins: 1, matchTies: 1 });
  expect(stats.E).toMatchObject({ ptsWon: 0, matchLosses: 2 });
});

test("odds add up to one for two or three sides", () => {
  const ctx = { history: [], rounds: [], roster: [{ name: "A", handicap: 6 }, { name: "C", handicap: 20 }, { name: "E", handicap: 12 }] };
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const o3 = matchOdds({ nukes: ["A"], whales: ["C"], invitationals: ["E"] }, 100, "", ctx);
  expect(sum(o3)).toBeCloseTo(1);
  expect(o3.nukes).toBeGreaterThan(o3.invitationals);
  expect(o3.invitationals).toBeGreaterThan(o3.whales);
  expect(sum(matchOdds({ nukes: ["A"], whales: ["C"] }, 100, "", ctx))).toBeCloseTo(1);
  expect(matchOdds({ nukes: ["A"], whales: [""] }, 100, "", ctx)).toEqual({});
});

test("the third team can lead, with its own color", () => {
  const T = readTeams({ count: 3 }), ids = T.list.map(t => t.id), lead = leader({ nukes: 3, whales: 4, invitationals: 5 }, ids);
  expect(lead).toBe("invitationals"); expect(T.of(lead).color).toMatch(/^#[0-9a-f]{6}$/i);
  expect(new Set(T.list.map(t => t.color)).size).toBe(3);
});

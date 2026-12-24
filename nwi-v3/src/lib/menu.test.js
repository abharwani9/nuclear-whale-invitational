import { PAGES, menuFor, menuPhase, shift, swapList } from "./menu";

const all = PAGES.map(p => p.id).sort();
const ids = (m) => [...m.bar, ...m.more].sort();
const meta = { date: "2027-08-13" };

test("switches at midnight on the tournament date", () => {
  expect(menuPhase(meta, new Date("2027-08-12T23:59:00"))).toBe("before");
  expect(menuPhase(meta, new Date("2027-08-13T00:00:00"))).toBe("during");
  expect(menuPhase(null)).toBe("during");
  expect(menuPhase({ ...meta, dateTBD: true }, new Date("2028-01-01"))).toBe("before");
});

test("countdown leads before, and moves under More once it starts", () => {
  expect(menuFor(meta, "before").bar[0]).toBe("countdown");
  expect(menuFor(meta, "during").bar[0]).toBe("leaderboard");
  expect(menuFor(meta, "during").more).toContain("countdown");
});

test("never loses or repeats a page, whatever was saved", () => {
  const odd = { menu: { during: { bar: ["golf", "golf", "gone", "rules", "media", "players", "history"], more: ["golf", "schedule"] } } };
  const m = menuFor(odd, "during");
  expect(m.bar).toEqual(["golf", "rules", "media", "players"]);
  expect(m.more.slice(0, 2)).toEqual(["history", "schedule"]);
  expect(ids(m)).toEqual(all);
  expect(ids(menuFor({ menu: { during: { bar: [], more: "x" } } }, "during"))).toEqual(all);
});

test("moving pages keeps the bar between one and four", () => {
  const m = menuFor(meta, "during");
  expect(swapList(m, "countdown")).toBe(m);
  const freed = swapList(m, "golf");
  expect(freed.bar).toEqual(["leaderboard", "matchups", "schedule"]);
  expect(swapList(freed, "countdown").bar).toEqual(["leaderboard", "matchups", "schedule", "countdown"]);
  const one = { bar: ["golf"], more: [] };
  expect(swapList(one, "golf")).toBe(one);
  expect(shift(m, "matchups", -1).bar[0]).toBe("matchups");
  expect(shift(m, "leaderboard", -1)).toBe(m);
  expect(ids(freed)).toEqual(all);
});

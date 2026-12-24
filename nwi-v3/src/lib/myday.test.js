import { minutes, myDay, teeOff } from "./myday";

const schedule = [
  { event: "Round 1 Tee Off (2:30pm-2:50pm)", day: "Thu", time: "14:30", course: "Lochmere" },
  { event: "Round 2 Tee Off", day: "Fri", time: "9:00 AM" }, { event: "Round 3 Tee Off", day: "Fri", time: "2:00 PM" }, { event: "Draft", day: "Thu", time: "12:00" },
];
const days = ["Thu", "Fri"], pair = (a, b, more) => ({ nukes: a, whales: b, winner: null, ...more });
const rounds = [
  { id: "r2", name: "Round 2", day: "Day 2", order: 20, matchups: [
    pair(["Me", "P"], ["X", "Y"], { scrambleGroup: "g", subLabel: "Front 9", pointsWorth: 2, winner: "whales" }),
    pair(["Me", "P"], ["X", "Y"], { scrambleGroup: "g", subLabel: "Back 9", pointsWorth: 2 }),
    pair(["Me", "P"], ["X", "Y"], { scrambleGroup: "g", subLabel: "18-Holes", pointsWorth: 4 })] },
  { id: "h", type: "segment", label: "Day 2", order: 15, matchups: [] },
  { id: "r1", name: "Round 1", day: "Day 1", order: 10, matchups: [pair(["Q", ""], ["Z", ""], { pointsWorth: 3 }), pair(["Me", ""], ["X", ""], { pointsWorth: 3, winner: "tie" })] },
  { id: "r3", name: "Best Ball", day: "Day 1", order: 30, matchups: [{ nukes: ["Me", ""], whales: ["X", ""], invitationals: ["I", ""], winner: null, pointsWorth: 1 }] },
];
const day = (me) => myDay({ me, rounds, schedule, scheduleDays: days, ptsOf: m => m.pointsWorth });

test("shows the next unfinished match, with a scramble as one match", () => {
  const { next, later, finished, record, points } = day("Me");
  expect(next).toMatchObject({ partners: ["P"], against: [{ id: "whales", names: ["X", "Y"] }], worth: 8, left: 2 });
  expect(next.tee.time).toBe("9:00 AM");
  expect(later.map(m => m.round.id)).toEqual(["r3"]);
  expect(later[0].against.map(a => a.id)).toEqual(["whales", "invitationals"]);
  expect(finished.map(m => [m.round.id, m.won])).toEqual([["r1", 1.5]]);
  expect(record).toEqual({ w: 0, l: 1, t: 1 });
  expect(points).toBe(1.5);
});
test("someone without matches gets an empty day", () => expect(day("Nobody")).toMatchObject({ any: false, next: null }));
test("tee time: by round name, then by the day's only tee-off, otherwise none", () => {
  expect(teeOff({ name: "Round 1", day: "Day 2" }, schedule, days).day).toBe("Thu");
  expect(teeOff({ name: "Best Ball", day: "Day 1" }, schedule, days).time).toBe("14:30");
  expect(teeOff({ name: "Stableford", day: "Day 2" }, schedule, days)).toBe(null);
  expect(teeOff({ name: "Round 1" }, [{ event: "Round 10 Tee Off", day: "Thu" }], days)).toBe(null);
});
test("reads both kinds of saved time", () => expect(["14:30", "2:30 PM", "12:15 AM", ""].map(minutes)).toEqual([870, 870, 15, 0]));

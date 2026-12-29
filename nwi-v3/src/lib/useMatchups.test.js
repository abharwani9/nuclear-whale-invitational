import { act } from "react";
import { createRoot } from "react-dom/client";
import { useMatchups } from "./useMatchups";

const mock = { saves: [] };
jest.mock("../firebase/hooks", () => ({ firestore: { transact: (...a) => mock.transact(...a) } }));

const round = (winner) => ({ id: "r1", matchups: [{ winner, id: "m1", nukes: ["Al"], whales: ["Bo"] }] });
test("the last winner tapped stays, even when an older copy arrives late", async () => {
  global.IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers();
  let db = round(""), api, show; mock.transact = async (_, id, fn) => { db = { ...db, ...fn(db) }; };
  function Page({ rounds }) { api = useMatchups(rounds, () => {}); return null; }
  const root = createRoot(document.createElement("div")), start = [round("")]; show = (rounds) => act(async () => { root.render(<Page rounds={rounds}/>); });
  const winner = () => api.getMatchups(start[0])[0].winner;
  await show(start); await act(async () => { api.setWinner(start[0], 0, "nukes"); }); expect(winner()).toBe("nukes");
  await act(async () => { api.setWinner(start[0], 0, "whales"); }); expect(db.matchups[0].winner).toBe("whales");
  await show([round("nukes")]); expect(winner()).toBe("whales"); // the first tap's copy, arriving after the second was saved
  await show([round("whales")]); expect(winner()).toBe("whales");
  await show([round("nukes")]); expect(winner()).toBe("nukes"); // another admin changed it later
  await act(async () => { api.setWinner(start[0], 0, "whales"); }); await act(async () => { jest.advanceTimersByTime(5000); }); expect(winner()).toBe("nukes"); // never came back: trust the database
  await act(async () => { root.unmount(); }); jest.useRealTimers();
});

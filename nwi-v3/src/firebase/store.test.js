import { createStore } from "./store";

const setup = (over = {}) => {
  const s = { disk: {}, reconnects: 0, stopped: 0, listens: 0 };
  s.store = createStore({
    listen: (q, onData, onError) => { s.listens++; s.push = onData; s.fail = onError; return () => { s.stopped++; }; },
    fetchOnce: async () => s.remote ?? [],
    reconnect: () => { s.reconnects++; },
    saved: { read: k => s.disk[k] || null, write: (k, d) => { s.disk[k] = d; } },
    view: (q, d) => d, shared: q => q.col !== "votes", ...over,
  });
  return s;
};
const q = { col: "roster" }, A = [{ id: "a" }], B = [{ id: "b" }];
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());
const settle = async (ms) => { jest.advanceTimersByTime(ms); for (let i = 0; i < 5; i++) await Promise.resolve(); };

test("the saved copy shows at once, marked as not fresh, then the server's replaces it", () => {
  const s = setup(); s.disk["roster||"] = A;
  expect(s.store.get(q)).toEqual({ docs: A, fresh: false, failed: false });
  s.store.subscribe(q, () => {});
  s.push(B, true, true);
  expect(s.store.get(q)).toEqual({ docs: B, fresh: true, failed: false });
  expect(s.disk["roster||"]).toEqual(B);
});

test("an empty report from a stalled connection is never shown as real", () => {
  const s = setup(); s.store.subscribe(q, () => {});
  s.push([], false, true);
  expect(s.store.get(q).docs).toBe(null);
  s.push([], true, false);
  expect(s.store.get(q)).toEqual({ docs: [], fresh: true, failed: false });
});

test("a slow connection falls back to a plain request, then reconnects", async () => {
  const s = setup(); s.remote = A; s.store.subscribe(q, () => {});
  await settle(1300);
  expect(s.store.get(q).docs).toBe(A);
  s.store.subscribe(q, () => {}); expect(s.listens).toBe(1);
  await settle(8000); expect(s.reconnects).toBe(1);
  s.push(A, true, false); s.push(B, true, true);
  expect(s.store.get(q).docs).toBe(B);
});

test("a plain request that finishes late can't undo a newer change", async () => {
  const s = setup(); s.remote = A; s.store.subscribe(q, () => {});
  s.push(A, true, true);
  s.store.refresh(); s.push(B, false, true);
  await settle(0);
  expect(s.store.get(q).docs).toBe(B);
});

test("private lists are not saved and stop when nobody is looking", () => {
  const s = setup(), v = { col: "votes" };
  const off = s.store.subscribe(v, () => {}); s.push(A, true, true); off();
  expect([s.disk, s.stopped, s.store.get(v).docs]).toEqual([{}, 1, null]);
  s.store.subscribe(q, () => {})(); expect(s.stopped).toBe(1);
});

test("a refused list reports failure and tries again next time", () => {
  const s = setup(), v = { col: "votes" };
  const off = s.store.subscribe(v, () => {}); s.fail();
  expect(s.store.get(v).failed).toBe(true);
  off(); s.store.subscribe(v, () => {}); expect(s.listens).toBe(2);
});

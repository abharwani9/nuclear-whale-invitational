import { part } from "./part";
const gone = () => Promise.reject(new Error("Loading chunk 250 failed"));
beforeEach(() => { sessionStorage.clear(); global.fetch = jest.fn(async () => ({ ok: true })); });

test("a hiccup is tried again", async () => {
  const load = jest.fn().mockRejectedValueOnce(new Error("x")).mockResolvedValue("game");
  expect(await part(load, { wait: 0 })).toBe("game");
});
test("after an update it reloads once, never in a loop", async () => {
  const reload = jest.fn();
  part(gone, { reload, wait: 0 }); await new Promise(r => setTimeout(r, 50));
  expect(reload).toHaveBeenCalledTimes(1);
  await expect(part(gone, { reload, wait: 0 })).rejects.toThrow("250");
  expect(reload).toHaveBeenCalledTimes(1);
});
test("with no connection it says so instead of reloading into a dead page", async () => {
  global.fetch = jest.fn(() => Promise.reject(new Error("offline"))); const reload = jest.fn();
  await expect(part(gone, { reload, wait: 0 })).rejects.toThrow("250");
  expect(reload).not.toHaveBeenCalled();
});

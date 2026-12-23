import { bellWasOn, rememberBell, signUpDevice } from "./push";

const phone = (permission) => { global.Notification = permission ? { permission } : undefined; };
beforeEach(() => localStorage.clear());

test("the bell remembers this device's choice, and is off without permission", () => {
  phone("granted"); expect(bellWasOn()).toBe(false);
  rememberBell(false); expect(bellWasOn()).toBe(false);
  rememberBell(true); expect(bellWasOn()).toBe(true);
  phone("denied"); expect(bellWasOn()).toBe(false);
  phone(null); expect(bellWasOn()).toBe(false);
});

test("a phone that never answers gives up instead of hanging", async () => {
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { register: async () => ({}), ready: Promise.resolve("sw") } });
  expect(await signUpDevice(async sw => sw + "-token", 50)).toBe("sw-token");
  await expect(signUpDevice(() => new Promise(() => {}), 20)).rejects.toThrow("timeout");
});

describe("sign-ups", () => {
  const { splitSignUps, isGone, sendToDevices } = require("./push");
  const list = [{ id: "a", token: "ta", deviceId: "1", updatedAt: "2026-03-01" }, { id: "b", token: "tb", deviceId: "1", updatedAt: "2026-12-01" }, { id: "c", token: "tc", deviceId: "2", updatedAt: "2026-04-01" }, { id: "d", token: "td" }, { id: "e", token: "te" }];
  test("only the latest sign-up per device counts, and unlabelled ones are kept", () => {
    const { current, old } = splitSignUps(list);
    expect(current.map(t => t.id).sort()).toEqual(["b", "c", "d", "e"]); expect(old.map(t => t.id)).toEqual(["a"]);
  });
  test("tells a deleted app from a passing problem", () => {
    expect(isGone('{"error":{"code":404,"status":"NOT_FOUND"}}')).toBe(true); expect(isGone('"errorCode": "UNREGISTERED"')).toBe(true);
    expect(isGone('{"error":{"code":503}}')).toBe(false); expect(isGone("network")).toBe(false);
  });
  test("sends to each once and reports the gone ones", async () => {
    const asked = [];
    const r = await sendToDevices(list, async t => { asked.push(t); return t === "tb" ? { sent: 0, errors: ["UNREGISTERED"] } : t === "tc" ? { sent: 0, errors: ["busy"] } : { sent: 1 }; });
    expect(asked.sort()).toEqual(["ta", "tb", "tc", "td", "te"]); expect(r.gone.map(t => t.id)).toEqual(["b"]); expect(r.failed.map(t => t.id)).toEqual(["c"]); expect(r.sent).toHaveLength(3);
  });
  test("removes nobody when nothing was delivered", async () => {
    const r = await sendToDevices(list, async () => ({ sent: 0, errors: ["UNREGISTERED"] }));
    expect(r.gone).toEqual([]); expect(r.failed).toHaveLength(5);
  });
});

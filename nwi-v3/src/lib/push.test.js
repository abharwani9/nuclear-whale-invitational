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

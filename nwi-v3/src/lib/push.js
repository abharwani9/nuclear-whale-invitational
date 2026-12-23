// src/lib/push.js
// Signing this device up for notifications. Phones can hang here, so every step has a time limit.
const KEY = "nwi_bell";
const granted = () => typeof Notification !== "undefined" && Notification.permission === "granted";

export const bellWasOn = () => { try { return granted() && localStorage.getItem(KEY) === "on"; } catch (e) { return false; } };
export const rememberBell = (on) => { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (e) { /* storage is blocked */ } };

export const withLimit = (promise, ms) => {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error("timeout")), ms); })])
    .finally(() => clearTimeout(timer));
};

export const signUpDevice = (getDeviceToken, ms = 15000) => withLimit((async () => {
  await navigator.serviceWorker.register("/firebase-messaging-sw.js", { updateViaCache: "none" });
  return getDeviceToken(await navigator.serviceWorker.ready);
})(), ms);

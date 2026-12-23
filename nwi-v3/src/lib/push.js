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

// Remembers this device's sign-up, and hands back an earlier one that has been replaced.
const SIGNUP = "nwi_token_key";
export const savedSignUp = () => { try { return localStorage.getItem(SIGNUP); } catch (e) { return null; } };
export const saveSignUp = (key) => { try { if (key) localStorage.setItem(SIGNUP, key); else localStorage.removeItem(SIGNUP); } catch (e) { /* storage is blocked */ } };

// A device has one working sign-up: its latest. Anything earlier is left over.
export function splitSignUps(list) {
  const seen = new Set(), current = [], old = [];
  [...(list || [])].filter(t => t.token).sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))).forEach(t => {
    if (t.deviceId && seen.has(t.deviceId)) old.push(t); else { current.push(t); if (t.deviceId) seen.add(t.deviceId); }
  });
  return { current, old };
}

// Google's answers for a phone that deleted the app or blocked notifications.
export const isGone = (error) => /UNREGISTERED|not a valid FCM registration token/i.test(String(error || ""))
  || /"code":\s*404/.test(String(error || ""));

// One request per device, a few at a time, so we learn exactly which ones no longer work.
export async function sendToDevices(list, sendOne, atOnce = 4) {
  const sent = [], gone = [], failed = [], queue = [...list];
  const work = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const { sent: ok, errors } = await sendOne(t.token);
      if (ok) sent.push(t); else if ((errors || []).some(isGone)) gone.push(t); else failed.push(t);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, list.length) }, work));
  // If nothing got through, the connection is the likelier problem, so nobody is called gone.
  return sent.length ? { sent, gone, failed } : { sent, gone: [], failed: [...gone, ...failed] };
}

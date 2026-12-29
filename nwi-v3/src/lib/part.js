// src/lib/part.js
// Loads a piece of the app that isn't in the first download. After an update the old pieces are gone from the site, so an
// app left open can't find them: reload once to get the new version. With no connection, let the caller say so instead.
const KEY = "nwi_part_reload", pause = (ms) => new Promise(done => setTimeout(done, ms));
const reachable = () => fetch(window.location.pathname, { method: "HEAD", cache: "no-store" }).then(r => r.ok, () => false);
const recent = () => { try { return Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 60000; } catch (e) { return true; } }; // no storage: never risk a loop
const page = { reload: () => window.location.reload() };

export async function part(load, { reload = page.reload, wait = 800 } = {}) {
  try { return await load(); } catch (e) { await pause(wait); }
  try { return await load(); } catch (e) {
    if (recent() || !(await reachable())) throw e;
    sessionStorage.setItem(KEY, String(Date.now()));
    reload();
    return new Promise(() => {}); // the page is on its way out
  }
}

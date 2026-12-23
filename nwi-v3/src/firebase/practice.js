// src/firebase/practice.js
// Preview links and local copies read the real tournament but never write to it.
// Changes are kept in this browser only, layered over the real data.

const KEY = "nwi_practice";

export function isPracticeHost(host) {
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (!host.endsWith("-projects.vercel.app")) return false;
  // These two addresses are the real site under another name.
  return !/^nuclear-whale-invitational-(git-main-)?abharwani9-8263s-projects\.vercel\.app$/.test(host);
}

export const PRACTICE = typeof window !== "undefined" && isPracticeHost(window.location.hostname);

let changes = {};
try { changes = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { changes = {}; }
const listeners = new Set();

const copy = (value) => JSON.parse(JSON.stringify(value));
const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// The database refuses undefined values, so practice does too.
function check(value, path) {
  if (value === undefined) throw new Error(`Missing value for ${path}`);
  if (value && typeof value === "object") Object.entries(value).forEach(([k, v]) => check(v, `${path}.${k}`));
}

export const hasPracticeChanges = () => Object.keys(changes).length > 0;
export const onPracticeChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

function commit(next) {
  changes = next;
  try { localStorage.setItem(KEY, JSON.stringify(changes)); } catch (e) { /* kept in memory only */ }
  listeners.forEach(fn => fn());
}
export const resetPractice = () => { changes = {}; try { localStorage.removeItem(KEY); } catch (e) { /* nothing stored */ } listeners.forEach(fn => fn()); };

// Real documents with the practice changes applied. null marks a deleted one.
export function withPractice(col, docs, orderField) {
  const mine = changes[col] || {};
  const list = docs.filter(d => !(d.id in mine));
  Object.entries(mine).forEach(([id, data]) => { if (data) list.push({ ...copy(data), id }); });
  const field = orderField || "id";
  return list.sort((a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0));
}

// readReal(col, id) returns the real document or null.
export function practiceStore(readReal) {
  const current = async (col, id) => {
    const mine = changes[col];
    if (mine && id in mine) return mine[id] ? copy(mine[id]) : null;
    const real = await readReal(col, id);
    if (!real) return null;
    const { id: _id, ...data } = real;
    return data;
  };
  const put = (state, col, id, data) => ({ ...state, [col]: { ...state[col], [id]: data } });
  const merged = async (col, id, data) => {
    check(data, col);
    const now = await current(col, id);
    if (!now) throw new Error("this was deleted.");
    return { ...now, ...copy(data) };
  };
  return {
    add: async (col, data) => { check(data, col); const id = newId(); commit(put(changes, col, id, copy(data))); return { id }; },
    set: async (col, id, data) => { check(data, col); commit(put(changes, col, id, copy(data))); },
    update: async (col, id, data) => { const next = await merged(col, id, data); commit(put(changes, col, id, next)); },
    delete: async (col, id) => { commit(put(changes, col, id, null)); },
    transact: async (col, id, change) => {
      const now = await current(col, id);
      if (!now) throw new Error("this was deleted on another device.");
      const next = await merged(col, id, change(now));
      commit(put(changes, col, id, next));
    },
    batch: async (build) => {
      const steps = [];
      build({
        add: (col, data) => { check(data, col); steps.push([col, newId(), copy(data)]); },
        update: (col, id, data) => steps.push([col, id, data, true]),
        delete: (col, id) => steps.push([col, id, null]),
      });
      const ready = [];
      for (const [col, id, data, isUpdate] of steps) ready.push([col, id, isUpdate ? await merged(col, id, data) : data]);
      commit(ready.reduce((state, [col, id, data]) => put(state, col, id, data), changes));
    },
    getDoc: async (col, id) => { const now = await current(col, id); return now ? { id, ...now } : null; },
  };
}

// src/firebase/store.js
// One shared copy of each collection, so moving between pages never reloads anything.
// - The last copy seen is saved on the device and shown right away on the next visit.
// - If the live connection is slow to answer, the same data is fetched with a plain request.
// - Coming back to the app after a break refreshes everything.

export const keyOf = (col, order, id) => [col, order || "", id || ""].join("|");

// listen(q, onData(docs, fromServer), onError) → stop     fetchOnce(q) → docs
// saved: { read(key), write(key, docs) }                   view(q, docs) → what pages see
export function createStore({ listen, fetchOnce, reconnect, saved, view, shared, slowMs = 1200, stuckMs = 9000 }) {
  const entries = new Map();

  const entryFor = (q) => {
    const key = keyOf(q.col, q.order, q.id);
    let e = entries.get(key);
    if (!e) {
      const keep = shared(q);
      const docs = keep ? saved.read(key) : null;
      e = { key, q, keep, docs, live: false, fresh: false, failed: false, beat: 0, users: new Set(), stop: null, timers: [] };
      e.state = snapshot(e);
      entries.set(key, e);
    }
    return e;
  };
  const snapshot = (e) => ({ docs: e.docs ? view(e.q, e.docs) : null, fresh: e.fresh, failed: e.failed });
  const emit = (e) => { e.state = snapshot(e); [...e.users].forEach(fn => fn()); };
  const accept = (e, docs) => {
    e.docs = docs; e.fresh = true; e.failed = false;
    if (e.keep) saved.write(e.key, docs);
    emit(e);
  };

  // A plain request, ignored if the live connection answers first.
  const fetchNow = async (e) => {
    const beat = e.beat;
    try {
      const docs = await fetchOnce(e.q);
      if (e.stop && e.beat === beat) { e.live = false; accept(e, docs); }
    } catch (err) { /* the live connection is still trying */ }
  };

  const start = (e) => {
    e.failed = false;
    e.stop = listen(e.q, (docs, fromServer, changed) => {
      // Before the server answers, the live connection can report an empty or partial list.
      if (!fromServer && !e.fresh) return;
      if (fromServer) e.timers.forEach(clearTimeout);
      e.beat++;
      if (!changed && e.live) return;
      e.live = true;
      accept(e, docs);
    }, () => { e.timers.forEach(clearTimeout); e.stop = null; e.failed = true; e.docs = e.keep ? e.docs : null; emit(e); });
    if (e.failed) e.stop = null;
    else e.timers = [setTimeout(() => fetchNow(e), slowMs), setTimeout(() => reconnect(), stuckMs)];
  };

  return {
    get: (q) => entryFor(q).state,
    subscribe(q, fn) {
      const e = entryFor(q);
      e.users.add(fn);
      if (!e.stop) start(e);
      return () => {
        e.users.delete(fn);
        if (e.keep || e.users.size) return;
        e.timers.forEach(clearTimeout);
        e.stop?.(); e.stop = null;
        entries.delete(e.key);
      };
    },
    refresh() { entries.forEach(e => { if (e.stop) fetchNow(e); else if (e.users.size) start(e); }); },
    redraw() { entries.forEach(emit); },
  };
}

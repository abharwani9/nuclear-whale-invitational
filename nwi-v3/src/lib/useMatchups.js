// src/lib/useMatchups.js
// Editing matchups safely when several admins are scoring at once.
//
// All matchups of a round live in one array on the round document. Writing the
// whole array back would erase anything another phone saved a moment earlier, so
// every edit here re-reads the round in a transaction and changes one matchup.
import { useCallback, useEffect, useRef, useState } from "react";
import { firestore } from "../firebase/hooks";
import { TEAM_IDS, sameResult, withResult } from "./teams";

export const newMatchupId = () =>
  `m_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const fingerprint = (m) =>
  JSON.stringify([...TEAM_IDS.map(id => m[id] || []), m.competitionName || "", m.scrambleGroup || "", m.subLabel || ""]);

// Older matchups have no id: use their position if the list is still the length
// the admin was looking at, otherwise look for the same players and competition.
export function findMatchup(list, m, index, seenLength) {
  if (m.id) return list.findIndex(x => x.id === m.id);
  if (list.length === seenLength && list[index] && !list[index].id) return index;
  return list.findIndex(x => fingerprint(x) === fingerprint(m));
}

// The same text for the same matchups, whatever order the database lists the fields in.
const textOf = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const PATIENCE = 4000; // how long to wait for the database to show what was just saved

export function useMatchups(rounds, showToast) {
  const [local, setLocal] = useState({});
  const pending = useRef({});
  const queue = useRef(Promise.resolve());
  const latest = useRef(rounds);
  const saved = useRef({}); // what was just saved per round, until the database shows it
  const timers = useRef({});
  latest.current = rounds;

  useEffect(() => { const all = timers.current; return () => Object.values(all).forEach(clearTimeout); }, []);

  // Follow the database, except for rounds that still have a save on its way, or whose last save hasn't come back yet.
  // Without that, an older copy arriving late would undo the last tap for a moment.
  useEffect(() => {
    setLocal(prev => {
      const next = {};
      rounds.forEach(r => {
        if (!pending.current[r.id] && saved.current[r.id] === textOf(r.matchups || [])) delete saved.current[r.id];
        next[r.id] = (pending.current[r.id] || saved.current[r.id]) && prev[r.id] ? prev[r.id] : (r.matchups || []);
      });
      return next;
    });
  }, [rounds]);

  const getMatchups = useCallback((round) => local[round.id] ?? round.matchups ?? [], [local]);

  // change: (matchups) => matchups. Runs on the local copy now and on the saved copy.
  const edit = useCallback((round, change) => {
    const id = round.id;
    setLocal(prev => {
      try { return { ...prev, [id]: change(prev[id] ?? round.matchups ?? []) }; } catch (e) { return prev; }
    });
    pending.current[id] = (pending.current[id] || 0) + 1;
    const run = queue.current.then(async () => {
      let ok = true, list = null;
      try {
        await firestore.transact("rounds", id, doc => { list = change(doc.matchups || []); return { matchups: list }; });
      } catch (e) {
        ok = false;
        const offline = e?.code === "unavailable" || (typeof navigator !== "undefined" && navigator.onLine === false);
        showToast(offline ? "Not saved: no connection. Try again when you have signal." : `Not saved: ${e.message}`, true);
      }
      pending.current[id] -= 1;
      if (!pending.current[id]) {
        const fromDatabase = () => { delete saved.current[id]; const now = latest.current.find(r => r.id === id); if (now) setLocal(prev => ({ ...prev, [id]: now.matchups || [] })); };
        clearTimeout(timers.current[id]);
        if (!ok) fromDatabase();
        else if (textOf(latest.current.find(r => r.id === id)?.matchups || []) !== textOf(list)) {
          saved.current[id] = textOf(list); setLocal(prev => ({ ...prev, [id]: list }));
          timers.current[id] = setTimeout(() => { if (!pending.current[id] && saved.current[id]) fromDatabase(); }, PATIENCE);
        }
      }
      return ok;
    });
    queue.current = run;
    return run;
  }, [showToast]);

  // Change one matchup; `change` returns the new matchup, or null to delete it.
  const editOne = useCallback((round, index, change) => {
    const seen = getMatchups(round);
    const target = seen[index];
    return edit(round, list => {
      const i = findMatchup(list, target, index, seen.length);
      if (i < 0) throw new Error("another admin changed or removed this matchup.");
      const next = change(list[i]);
      return next === null ? list.filter((_, k) => k !== i) : list.map((m, k) => (k === i ? next : m));
    });
  }, [edit, getMatchups]);

  // `tied` names the teams when only some of three tied.
  const setWinner = useCallback(async (round, index, winner, tied) => {
    const before = getMatchups(round)[index];
    if (!before || sameResult(before, withResult(before, winner, tied))) return;
    const ok = await editOne(round, index, m => withResult(m, winner, tied));
    if (ok) showToast(winner ? "Result saved" : "Result cleared", false, () => editOne(round, index, m => withResult(m, before.winner, before.tied)));
  }, [editOne, getMatchups, showToast]);

  return { getMatchups, edit, editOne, setWinner };
}

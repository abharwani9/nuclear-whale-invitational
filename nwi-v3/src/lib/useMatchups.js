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

export function useMatchups(rounds, showToast) {
  const [local, setLocal] = useState({});
  const pending = useRef({});
  const queue = useRef(Promise.resolve());
  const latest = useRef(rounds);
  latest.current = rounds;

  // Follow the database, except for rounds that still have a save on its way.
  useEffect(() => {
    setLocal(prev => {
      const next = {};
      rounds.forEach(r => { next[r.id] = pending.current[r.id] && prev[r.id] ? prev[r.id] : (r.matchups || []); });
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
      let ok = true;
      try {
        await firestore.transact("rounds", id, doc => ({ matchups: change(doc.matchups || []) }));
      } catch (e) {
        ok = false;
        const offline = e?.code === "unavailable" || (typeof navigator !== "undefined" && navigator.onLine === false);
        showToast(offline ? "Not saved: no connection. Try again when you have signal." : `Not saved: ${e.message}`, true);
      }
      pending.current[id] -= 1;
      if (!pending.current[id]) {
        const saved = latest.current.find(r => r.id === id);
        if (saved && !ok) setLocal(prev => ({ ...prev, [id]: saved.matchups || [] }));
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

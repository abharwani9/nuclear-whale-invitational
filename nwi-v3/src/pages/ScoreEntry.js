// src/pages/ScoreEntry.js
// Fast on-course scoring: every matchup in one list, one tap to record a result.
import { useState } from "react";
import { useMatchups } from "../lib/useMatchups";
import { matchupPoints } from "../lib/scoring";
import { matchPlayers, showPts, teamTotals } from "../lib/teams";
import { entriesOf } from "../lib/pairing";
import { TeamMark } from "../components/Teams";
import MatchCard from "../components/MatchCard";

export default function ScoreEntry({ rounds, roster, competitions, meta, T, showToast, onSetUp }) {
  const { getMatchups, setWinner } = useMatchups(rounds, showToast);
  const [show, setShow] = useState("open");
  const [kept, setKept] = useState([]); // matches scored just now stay put, so a second tap can fix a slip
  const keyOf = (round, e) => round.id + ":" + e.key, isOpen = (e) => e.rows.some(r => !r.m.winner);
  const score = (round, e, index, ...result) => { setKept(k => [...new Set([...k, keyOf(round, e)])]); setWinner(round, index, ...result); };

  const ordered = [...rounds].filter(r => r.type !== "segment").sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const list = ordered.map(round => ({
    round,
    entries: entriesOf(getMatchups(round)).filter(e => matchPlayers(e.rows[0].m).length),
  }));
  const all = list.flatMap(g => g.entries);
  const open = all.filter(isOpen).length;
  const { points } = teamTotals(all.flatMap(e => e.rows.map(r => r.m)), m => matchupPoints(m, competitions, meta));
  const left = open ? `${open} to play` : all.length ? "All in" : "No matches";

  const visible = list.map(g => ({ ...g, entries: g.entries.filter(e => show === "all" || isOpen(e) || kept.includes(keyOf(g.round, e))) })).filter(g => g.entries.length);
  const filter = (id, label) => (
    <button onClick={() => { setShow(id); setKept([]); }} aria-pressed={show === id}
      style={{ flex: 1, minHeight: 42, borderRadius: 10, border: `1px solid ${show === id ? "rgba(var(--ink-rgb),0.4)" : "rgba(var(--ink-rgb),0.12)"}`, background: show === id ? "rgba(var(--ink-rgb),0.12)" : "transparent", color: show === id ? "var(--text)" : "var(--soft)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer" }}>{label}</button>
  );
  const total = (t) => (
    <div key={t.id} style={{ minWidth: 0 }}>
      <div style={{ fontSize: 16, color: t.color, fontWeight: 700 }}><TeamMark team={t} size={14}/> {t.name}</div>
      <div style={{ fontSize: 36, fontWeight: 900, lineHeight: 1, color: t.color }}>{showPts(points[t.id])}</div>
    </div>
  );
  const note = <div key="left" style={{ fontSize: 16, color: "var(--soft)", gridColumn: T.count === 3 ? "1 / -1" : undefined }}>{left}</div>;

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: T.count === 3 ? "repeat(3,minmax(0,1fr))" : "1fr auto 1fr", gap: T.count === 3 ? "8px 4px" : 0, alignItems: "center", textAlign: "center", padding: "14px 10px", marginBottom: 14, background: "var(--card)", border: "1px solid rgba(var(--ink-rgb),0.08)", borderRadius: 14 }}>
        {T.count === 3 ? [...T.list.map(total), note] : [total(T.list[0]), note, total(T.list[1])]}
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {filter("open", `To play (${open})`)}
        {filter("all", `All matches (${all.length})`)}
      </div>

      {!visible.length && (
        <div style={{ textAlign: "center", padding: "36px 16px", color: "var(--soft)", fontSize: 16 }}>
          {all.length ? "Every match has a result." : "Add players to matchups first, then score them here."}
          <div style={{ marginTop: 14 }}>
            <button onClick={all.length ? () => setShow("all") : onSetUp}
              style={{ minHeight: 44, padding: "8px 18px", borderRadius: 10, border: "1px solid rgba(var(--ink-rgb),0.25)", background: "none", color: "var(--text)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer" }}>{all.length ? "Review results" : "Set up rounds"}</button>
          </div>
        </div>
      )}

      {visible.map(({ round, entries }) => (
        <section key={round.id} style={{ marginBottom: 22 }}>
          <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>{round.name} <span style={{ fontWeight: 600, color: "var(--dim)" }}>{round.day}</span></h2>
          {entries.map(e => <MatchCard key={e.key} rows={e.rows} T={T} roster={roster} title={e.name || "Match"} ptsOf={m => matchupPoints(m, competitions, meta)} onScore={(index, ...result) => score(round, e, index, ...result)}/>)}
        </section>
      ))}
    </div>
  );
}

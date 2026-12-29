// src/pages/ScoreEntry.js
// Fast on-course scoring: every matchup in one list, one tap to record a result.
import { useState } from "react";
import { useMatchups } from "../lib/useMatchups";
import { matchupPoints } from "../lib/scoring";
import { isResult, matchPlayers, matchSides, names, resultOptions, showPts, teamTotals, tint } from "../lib/teams";
import { TeamMark } from "../components/Teams";

export default function ScoreEntry({ rounds, competitions, meta, T, showToast, onSetUp }) {
  const { getMatchups, setWinner } = useMatchups(rounds, showToast);
  const [show, setShow] = useState("open");
  const [kept, setKept] = useState([]); // matches scored just now stay put, so a second tap can fix a slip
  const keyOf = (round, index) => round.id + ":" + index;
  const score = (round, index, ...result) => { setKept(k => [...new Set([...k, keyOf(round, index)])]); setWinner(round, index, ...result); };

  const ordered = [...rounds].filter(r => r.type !== "segment").sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const list = ordered.map(round => ({
    round,
    rows: getMatchups(round).map((m, index) => ({ m, index })).filter(({ m }) => matchPlayers(m).length),
  }));
  const all = list.flatMap(g => g.rows);
  const open = all.filter(r => !r.m.winner).length;
  const { points } = teamTotals(all.map(r => r.m), m => matchupPoints(m, competitions, meta));
  const left = open ? `${open} to play` : all.length ? "All in" : "No matches";

  const visible = list.map(g => ({ ...g, rows: g.rows.filter(r => show === "all" || !r.m.winner || kept.includes(keyOf(g.round, r.index))) })).filter(g => g.rows.length);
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

      {visible.map(({ round, rows }) => (
        <section key={round.id} style={{ marginBottom: 22 }}>
          <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>{round.name} <span style={{ fontWeight: 600, color: "var(--dim)" }}>{round.day}</span></h2>
          {rows.map(({ m, index }) => {
            const sides = matchSides(m), three = sides.length > 2;
            const button = (r, partial) => {
              const on = isResult(m, r);
              return (
                <button key={r.key} aria-pressed={on} onClick={() => (on ? score(round, index, null) : score(round, index, r.winner, r.tied))}
                  style={{ minHeight: partial ? 44 : 52, padding: "4px 6px", borderRadius: 12, border: `2px solid ${on ? r.color : "rgba(var(--ink-rgb),0.14)"}`, background: on ? tint(r.color, 0.2) : "rgba(var(--ink-rgb),0.03)", color: on ? "var(--text)" : r.color, fontFamily: "inherit", fontSize: partial ? 14 : three ? 15 : 17, fontWeight: 800, lineHeight: 1.1, cursor: "pointer", overflowWrap: "anywhere" }}>{on ? "✓ " : ""}{r.label}</button>
              );
            };
            const options = resultOptions(m, T);
            return (
              <div key={m.id || index} style={{ background: "var(--card)", border: "1px solid rgba(var(--ink-rgb),0.09)", borderRadius: 14, padding: 12, marginBottom: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 16, fontWeight: 700, color: "var(--soft)", marginBottom: 8 }}>
                  <span>{[m.competitionName, m.subLabel].filter(Boolean).join(" · ") || "Match"}</span>
                  <span>{showPts(matchupPoints(m, competitions, meta))} pts</span>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: `repeat(${sides.length},minmax(0,1fr))`, gap: 10, fontSize: three ? 15 : 16, fontWeight: 700, lineHeight: 1.25, marginBottom: 10 }}>
                  {sides.map((id, i) => <div key={id} style={{ textAlign: three ? "center" : i ? "right" : "left" }}>{names(m[id]).map(n => <div key={n}>{n}</div>)}</div>)}
                </div>
                {three ? <>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 8 }}>{options.slice(0, 3).map(r => button(r))}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>{options.slice(3).map(r => button(r, true))}</div>
                </> : <div style={{ display: "grid", gridTemplateColumns: "1fr 0.7fr 1fr", gap: 8 }}>{options.map(r => button(r))}</div>}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

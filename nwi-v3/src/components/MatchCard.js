// src/components/MatchCard.js
// One match with everyone's photo and who won. A 9-9-18 scramble shows its three results in the same box.
import { useState } from "react";
import { isResult, matchSides, names, resultOptions, showPts, tint } from "../lib/teams";
import { Avatar, TeamMark } from "./Teams";

const PART = { "18-Holes": "18 Holes" };

// Photo and name for each player, one column a team. `ids` are the teams to show; a missing one is an open spot.
export function Faces({ m, ids, T, roster, open }) {
  const three = ids.length > 2;
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${ids.length},minmax(0,1fr))`, gap: three ? 6 : 12 }}>
      {ids.map((id, k) => id ? (
        <div key={id} style={{ display: "grid", gap: 6, alignContent: "start", minWidth: 0, paddingLeft: k ? (three ? 6 : 12) : 0, borderLeft: k ? "1px solid rgba(var(--ink-rgb),0.14)" : "none" }}>
          {names(m[id]).map(n => (
            <div key={n} style={{ display: "flex", alignItems: "center", gap: three ? 5 : 8, minWidth: 0 }}>
              <Avatar name={n} roster={roster} size={three ? 26 : 34} color={T.of(id).color}/>
              <span style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.1, color: T.of(id).color, minWidth: 0, overflowWrap: "anywhere" }}>{n}</span>
            </div>
          ))}
          {!names(m[id]).length && <span style={{ fontSize: 16, color: "var(--soft)" }}><TeamMark team={T.of(id)} size={14}/> No players yet</span>}
        </div>
      ) : <div key="open" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: 44, borderRadius: 10, border: "1px dashed rgba(var(--ink-rgb),0.3)", fontSize: 16, color: "var(--soft)", textAlign: "center" }}>{open}</div>)}
    </div>
  );
}

// Tap the winner; tap it again to clear it.
function Winner({ m, T, label, pts, onScore }) {
  const options = resultOptions(m, T), three = matchSides(m).length > 2;
  const [ties, setTies] = useState(false); // with three teams, the ways to tie stay folded
  const button = (r) => {
    const on = isResult(m, r);
    return (
      <button key={r.key} type="button" aria-pressed={on} onClick={() => { setTies(false); if (on) onScore(null); else onScore(r.winner, r.tied); }}
        style={{ minHeight: 46, minWidth: 0, padding: "3px 4px", borderRadius: 10, border: `2px solid ${on ? r.color : "rgba(var(--ink-rgb),0.14)"}`, background: on ? (r.winner === "tie" ? "rgba(var(--gold-rgb),0.24)" : tint(r.color, 0.3)) : "rgba(var(--ink-rgb),0.03)", color: on ? "var(--text)" : r.color, fontFamily: "inherit", fontSize: 16, fontWeight: 800, lineHeight: 1.1, cursor: "pointer", overflowWrap: "anywhere" }}>{r.label}</button>
    );
  };
  const name = label && <div style={{ fontSize: 16, fontWeight: 800, lineHeight: 1.15 }}>{label}<div style={{ color: "var(--soft)", fontWeight: 600 }}>{showPts(pts)} pts</div></div>;
  if (three) {
    const tied = options.slice(3).find(r => isResult(m, r));
    return (
      <div role="group" aria-label={label || "Winner"} style={{ display: "grid", gap: 6 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          {name || <span/>}
          <button type="button" aria-expanded={ties} onClick={() => setTies(!ties)} style={{ minHeight: 40, padding: "3px 14px", borderRadius: 10, border: `2px solid ${tied ? "var(--gold)" : "rgba(var(--ink-rgb),0.14)"}`, background: tied ? "rgba(var(--gold-rgb),0.24)" : "none", color: tied ? "var(--text)" : "var(--gold)", fontFamily: "inherit", fontSize: 16, fontWeight: 800, cursor: "pointer" }}>{tied ? tied.label : "Tie"}</button>
        </div>
        {ties ? <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>{options.slice(3).map(button)}</div>
          : <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 6 }}>{options.slice(0, 3).map(button)}</div>}
      </div>
    );
  }
  return <div role="group" aria-label={label || "Winner"} style={{ display: "grid", gridTemplateColumns: `${label ? "58px " : ""}minmax(0,1fr) 46px minmax(0,1fr)`, gap: 6, alignItems: "center" }}>{name}{options.map(button)}</div>;
}

// `rows` are the saved rows of one match: one, or three for a scramble. `ptsOf(m)` is what a row is worth.
export default function MatchCard({ rows, T, roster, title, ptsOf, onScore, onEdit }) {
  const first = rows[0].m, many = rows.length > 1, one = !many && first.subLabel ? PART[first.subLabel] || first.subLabel : "";
  const total = rows.reduce((n, r) => n + ptsOf(r.m), 0);
  return (
    <div style={{ background: "var(--card)", border: "1px solid rgba(var(--ink-rgb),0.13)", borderRadius: 12, padding: 12, marginBottom: 10 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 26, marginBottom: 8, fontSize: 16, fontWeight: 700, color: "var(--soft)" }}>
        <span style={{ flex: 1, minWidth: 0 }}>{[title, one].filter(Boolean).join(" · ")}</span>
        <span>{showPts(total)} pts{many ? " in all" : ""}</span>
        {onEdit && <button type="button" onClick={onEdit} style={{ minHeight: 40, margin: "-7px -4px -7px 4px", padding: "4px 8px", border: "none", background: "none", color: "var(--gold)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer" }}>Edit</button>}
      </div>
      <Faces m={first} ids={matchSides(first)} T={T} roster={roster}/>
      <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
        {rows.map((r, i) => <Winner key={r.m.id || r.index} m={r.m} T={T} label={many ? PART[r.m.subLabel] || r.m.subLabel || ["Front 9", "Back 9", "18 Holes"][i] || "Match" : ""} pts={ptsOf(r.m)} onScore={(...result) => onScore(r.index, ...result)}/>)}
      </div>
    </div>
  );
}

// src/pages/ScoreEntry.js
// Fast on-course scoring: every matchup in one list, one tap to record a result.
import { useState } from "react";
import { useMatchups } from "../lib/useMatchups";
import { matchupPoints } from "../lib/scoring";

const RESULTS = [
  { id: "nukes", label: "Nukes", color: "#ff4500", bg: "rgba(255,69,0,0.22)" },
  { id: "tie", label: "Tie", color: "#ffd700", bg: "rgba(255,215,0,0.16)" },
  { id: "whales", label: "Whales", color: "#00aaff", bg: "rgba(0,170,255,0.2)" },
];

export default function ScoreEntry({ rounds, competitions, meta, showToast, onSetUp }) {
  const { getMatchups, setWinner } = useMatchups(rounds, showToast);
  const [show, setShow] = useState("open");

  const ordered = [...rounds].filter(r => r.type !== "segment").sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const list = ordered.map(round => ({
    round,
    rows: getMatchups(round).map((m, index) => ({ m, index })).filter(({ m }) => [...(m.nukes || []), ...(m.whales || [])].some(Boolean)),
  }));
  const all = list.flatMap(g => g.rows);
  const open = all.filter(r => !r.m.winner).length;

  let nukes = 0, whales = 0;
  all.forEach(({ m }) => {
    const pts = matchupPoints(m, competitions, meta);
    if (m.winner === "nukes") nukes += pts;
    else if (m.winner === "whales") whales += pts;
    else if (m.winner === "tie") { nukes += pts / 2; whales += pts / 2; }
  });

  const visible = list.map(g => ({ ...g, rows: g.rows.filter(r => show === "all" || !r.m.winner) })).filter(g => g.rows.length);
  const filter = (id, label) => (
    <button onClick={() => setShow(id)} aria-pressed={show === id}
      style={{ flex: 1, minHeight: 42, borderRadius: 10, border: `1px solid ${show === id ? "rgba(255,255,255,0.4)" : "rgba(255,255,255,0.12)"}`, background: show === id ? "rgba(255,255,255,0.12)" : "transparent", color: show === id ? "#fff" : "rgba(255,255,255,0.6)", fontFamily: "inherit", fontSize: 14, fontWeight: 700, cursor: "pointer" }}>{label}</button>
  );

  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", textAlign: "center", padding: "14px 10px", marginBottom: 14, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 14 }}>
        <div><div style={{ fontSize: 13, color: "#ff7a4d", fontWeight: 700 }}>☢️ Nukes</div><div style={{ fontSize: 36, fontWeight: 900, lineHeight: 1, color: "#ff4500" }}>{nukes}</div></div>
        <div style={{ fontSize: 13, color: "rgba(255,255,255,0.6)" }}>{open ? `${open} to play` : all.length ? "All in" : "No matches"}</div>
        <div><div style={{ fontSize: 13, color: "#5cc8ff", fontWeight: 700 }}>🐋 Whales</div><div style={{ fontSize: 36, fontWeight: 900, lineHeight: 1, color: "#00aaff" }}>{whales}</div></div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        {filter("open", `To play (${open})`)}
        {filter("all", `All matches (${all.length})`)}
      </div>

      {!visible.length && (
        <div style={{ textAlign: "center", padding: "36px 16px", color: "rgba(255,255,255,0.65)", fontSize: 16 }}>
          {all.length ? "Every match has a result." : "Add players to matchups first, then score them here."}
          <div style={{ marginTop: 14 }}>
            <button onClick={all.length ? () => setShow("all") : onSetUp}
              style={{ minHeight: 44, padding: "8px 18px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.25)", background: "none", color: "#fff", fontFamily: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer" }}>{all.length ? "Review results" : "Set up rounds"}</button>
          </div>
        </div>
      )}

      {visible.map(({ round, rows }) => (
        <section key={round.id} style={{ marginBottom: 22 }}>
          <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 8 }}>{round.name} <span style={{ fontWeight: 600, color: "rgba(255,255,255,0.5)" }}>{round.day}</span></h2>
          {rows.map(({ m, index }) => (
            <div key={m.id || index} style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.09)", borderRadius: 14, padding: 12, marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, color: "rgba(255,255,255,0.6)", marginBottom: 8 }}>
                <span>{[m.competitionName, m.subLabel].filter(Boolean).join(" · ") || "Match"}</span>
                <span>{matchupPoints(m, competitions, meta)} pts</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 16, fontWeight: 700, lineHeight: 1.25, marginBottom: 10 }}>
                <div>{(m.nukes || []).filter(Boolean).map(n => <div key={n}>{n}</div>)}</div>
                <div style={{ textAlign: "right" }}>{(m.whales || []).filter(Boolean).map(n => <div key={n}>{n}</div>)}</div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 0.7fr 1fr", gap: 8 }}>
                {RESULTS.map(r => {
                  const on = m.winner === r.id;
                  return (
                    <button key={r.id} aria-pressed={on} onClick={() => setWinner(round, index, on ? null : r.id)}
                      style={{ minHeight: 52, borderRadius: 12, border: `2px solid ${on ? r.color : "rgba(255,255,255,0.14)"}`, background: on ? r.bg : "rgba(255,255,255,0.03)", color: on ? "#fff" : r.color, fontFamily: "inherit", fontSize: 17, fontWeight: 800, cursor: "pointer" }}>{on ? "✓ " : ""}{r.label}</button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

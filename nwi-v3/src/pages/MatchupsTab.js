// src/pages/MatchupsTab.js
// Every round's matchups with odds and results. Tap one for the players' records.
import { useState } from "react";
import { americanOdds, handicapOf, matchOdds, teamHandicap } from "../lib/odds";
import { isReady, matchPlayers, matchSides, names, outcome, resultLabel, sideOf, tint } from "../lib/teams";
import { Avatar, MatchSides, SideGrid } from "../components/Teams";

const SCRAMBLE = { "Front 9": "Front 9 Scramble", "Back 9": "Back 9 Scramble", "18-Holes": "18-Hole Scramble" };
const pick = (m) => Object.fromEntries(matchSides(m).map(id => [id, names(m[id])]));

function Records({ m, history, rounds, roster, T, year, imported }) {
  const past = [
    ...history.filter(yr => !(imported && Number(yr.year) === Number(year))).flatMap(yr => yr.matches || []),
    ...rounds.flatMap(r => r.matchups || []),
  ].filter(x => x.winner && x.type !== "heading");

  const records = matchPlayers(m).map(name => {
    const st = { name, win: 0, tie: 0, loss: 0 };
    past.forEach(x => { const side = sideOf(x, name); if (side) st[outcome(x, side)]++; });
    return st;
  }).filter(p => p.win + p.tie + p.loss > 0);
  if (!records.length) return <div style={{ marginTop: 8, fontSize: 13, color: "rgba(255,255,255,0.5)", textAlign: "center" }}>No match history yet</div>;

  // Head-to-head: exactly the same two groups, on whichever teams they were then.
  const ids = matchSides(m), key = (list) => names(list).sort().join("+");
  const h2h = { a: 0, b: 0, tie: 0 };
  if (ids.length === 2 && isReady(m)) {
    const [a, b] = ids.map(id => key(m[id]));
    past.forEach(x => {
      const sides = matchSides(x);
      if (x === m || sides.length !== 2) return;
      const [p, q] = sides.map(id => key(x[id]));
      const first = p === a && q === b ? sides[0] : p === b && q === a ? sides[1] : null;
      if (first) h2h[{ win: "a", loss: "b", tie: "tie" }[outcome(x, first)]]++;
    });
  }
  const met = h2h.a + h2h.b + h2h.tie, [A, B] = ids.map(T.of);

  return (
    <div style={{ marginTop: 10, padding: "10px 12px", background: "rgba(255,255,255,0.04)", borderRadius: 8 }}>
      {met > 0 && (
        <div style={{ textAlign: "center", marginBottom: 10, paddingBottom: 8, borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
          <div style={{ fontSize: 11, color: "rgba(255,200,0,0.75)", marginBottom: 3 }}>Head-to-head, {met} match{met !== 1 ? "es" : ""}</div>
          <div style={{ fontSize: 13, fontWeight: 800 }}>
            <span style={{ color: A.color }}>{A.emoji} {h2h.a}</span>
            <span style={{ color: "rgba(255,255,255,0.25)", margin: "0 8px" }}>–</span>
            <span style={{ color: B.color }}>{h2h.b} {B.emoji}</span>
            {h2h.tie > 0 && <span style={{ fontSize: 11, color: "#ffd700", marginLeft: 8 }}>({h2h.tie} tie{h2h.tie !== 1 ? "s" : ""})</span>}
          </div>
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "rgba(255,255,255,0.5)", marginBottom: 6 }}><span>Player</span><span>W · T · L</span></div>
      {records.map(p => (
        <div key={p.name} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
          <span style={{ color: "rgba(255,255,255,0.8)" }}>{p.name}<span style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", marginLeft: 6 }}>HCP {handicapOf(p.name, roster)}</span></span>
          <span style={{ color: "rgba(255,255,255,0.6)" }}>{p.win} · {p.tie} · {p.loss}</span>
        </div>
      ))}
    </div>
  );
}

function Odds({ m, allowance, compName, ctx, T }) {
  const ids = matchSides(m), odds = matchOdds(pick(m), allowance, compName, ctx);
  const best = Math.max(...Object.values(odds));
  return (
    <div style={{ marginTop: 10, padding: "6px 10px", background: "rgba(255,255,255,0.03)", borderRadius: 8 }}>
      <SideGrid ids={ids} vs={<span style={{ fontSize: 11, fontWeight: 400, color: "rgba(255,255,255,0.45)" }}>Win chance<br/>Tap for stats</span>}>
        {id => {
          const color = odds[id] >= best ? T.of(id).color : tint(T.of(id).color, 0.7);
          return (
            <div style={{ textAlign: "center", color }}>
              <div style={{ fontSize: 18, fontWeight: 900, lineHeight: 1.1 }}>{Math.round(odds[id] * 100)}%</div>
              <div style={{ fontSize: 12, fontWeight: 700, marginTop: 1 }}>{americanOdds(odds[id])}</div>
              <div style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", marginTop: 2 }}>Team HCP {teamHandicap(names(m[id]), allowance, ctx.roster)}{allowance < 100 ? ` (${allowance}%)` : ""}</div>
            </div>
          );
        }}
      </SideGrid>
      {ids.length > 2 && <div style={{ fontSize: 11, color: "rgba(255,255,255,0.45)", textAlign: "center", marginTop: 4 }}>Win chance. Tap for stats.</div>}
    </div>
  );
}

export default function MatchupsTab({ rounds, roster, competitions, meta, history, T, year, imported }) {
  const [opened, setOpened] = useState({});
  const [selected, setSelected] = useState(null);
  const ctx = { history, rounds, roster, currentYearImported: imported };
  const toggle = (key) => setSelected(s => (s === key ? null : key));
  const allowanceOf = (comp) => Number(meta?.hcpAllowances?.[comp?.id] ?? 100);
  const records = (m) => <Records m={m} history={history} rounds={rounds} roster={roster} T={T} year={year} imported={imported}/>;

  return (
    <div>
      <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 16 }}>Round Matchups</div>
      {!rounds.some(r => r.type !== "segment") && <div style={{ textAlign: "center", padding: "40px 0", color: "rgba(255,255,255,0.5)" }}>No rounds set up yet</div>}
      {[...rounds].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(round => {
        if (round.type === "segment") return (
          <div key={round.id} style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 20, marginBottom: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 900, letterSpacing: "0.06em", textTransform: "uppercase" }}>{round.label}</div>
            <div style={{ flex: 1, height: 1, background: "rgba(255,255,255,0.08)" }}/>
          </div>
        );
        const list = round.matchups || [], open = !!opened[round.id];
        // Rows of one scramble share a card.
        const groups = [];
        list.forEach((m, i) => {
          const group = m.scrambleGroup && groups.find(g => g.id === m.scrambleGroup);
          if (group) group.rows.push(m);
          else groups.push({ id: m.scrambleGroup || null, rows: [m], key: `${round.id}-${m.id || i}` });
        });
        return (
          <div key={round.id} style={{ marginBottom: 20 }}>
            <button aria-expanded={open} onClick={() => setOpened(o => ({ ...o, [round.id]: !open }))}
              style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, marginBottom: open ? 10 : 4, flexWrap: "wrap", cursor: "pointer", padding: "6px 0", background: "none", border: "none", color: "inherit", fontFamily: "inherit", textAlign: "left" }}>
              <span aria-hidden="true" style={{ fontSize: 11, color: "rgba(255,255,255,0.4)", width: 14 }}>{open ? "▼" : "▶"}</span>
              <span style={{ fontSize: 14, fontWeight: 700, textTransform: "uppercase", color: "rgba(255,255,255,0.7)" }}>{round.name}</span>
              {round.day && <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", background: "rgba(255,255,255,0.05)", padding: "2px 8px", borderRadius: 20 }}>{round.day}</span>}
              {round.competitionName && <span style={{ fontSize: 11, color: "#ffd700", background: "rgba(255,200,0,0.1)", padding: "2px 10px", borderRadius: 20 }}>🏅 {round.competitionName}</span>}
              <span style={{ marginLeft: "auto", fontSize: 11, color: "rgba(255,255,255,0.5)" }}>{list.length} match{list.length !== 1 ? "es" : ""}</span>
            </button>
            {open && groups.map(g => {
              const m = g.rows[0], isOpen = selected === g.key && matchPlayers(m).length > 0;
              if (g.id) {
                const comp = competitions?.find(c => c.isScramble || c.name?.toLowerCase().includes("scramble"));
                return (
                  <div key={g.key} className="card" style={{ padding: 14, marginBottom: 10, cursor: "pointer" }} onClick={() => toggle(g.key)}>
                    <div style={{ fontSize: 12, color: "#ffd700", marginBottom: 8 }}>🏌️ 9-9-18 Scramble</div>
                    <SideGrid ids={matchSides(m)} vs="vs">
                      {id => (
                        <div style={{ textAlign: "center", minWidth: 0 }}>
                          <div style={{ display: "flex", justifyContent: "center", gap: 3 }}>{names(m[id]).map(n => <Avatar key={n} name={n} roster={roster} size={26}/>)}</div>
                          <div style={{ fontSize: 12, fontWeight: 700, color: T.of(id).color, marginTop: 4 }}>{names(m[id]).join(" & ")}</div>
                        </div>
                      )}
                    </SideGrid>
                    {isReady(m) && <Odds m={m} allowance={allowanceOf(comp) || 100} compName={comp?.name || ""} ctx={ctx} T={T}/>}
                    <div style={{ marginTop: 8 }}>
                      {g.rows.map((row, i) => {
                        const res = resultLabel(row, T), color = row.winner && row.winner !== "tie" ? T.of(row.winner).color : row.winner ? "#ffd700" : "#ffffff";
                        return (
                          <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 10px", background: tint(color, row.winner ? 0.12 : 0.03), border: `1px solid ${tint(color, row.winner ? 0.3 : 0.07)}`, borderRadius: 7, marginBottom: 4 }}>
                            <span style={{ fontSize: 12, color: "rgba(255,255,255,0.7)", fontWeight: 600 }}>{SCRAMBLE[row.subLabel] || row.subLabel || Object.values(SCRAMBLE)[Math.min(i, 2)]}</span>
                            <span style={{ fontSize: 12, fontWeight: 700, color: res.color }}>{res.text}</span>
                            <span style={{ fontSize: 11, color: "rgba(255,255,255,0.5)", fontWeight: 600 }}>{Number(row.pointsWorth) || 2}pts</span>
                          </div>
                        );
                      })}
                    </div>
                    {isOpen && records(m)}
                  </div>
                );
              }
              const comp = competitions?.find(c => c.name === m.competitionName);
              const pts = Number(m.pointsWorth) || Number(meta?.compPts?.[comp?.id]) || Number(round.pointsPerWin) || 2;
              const oddsComp = competitions?.find(c => c.name === round.competitionName || c.name === m.competitionName);
              return (
                <div key={g.key} className="card" style={{ padding: 14, marginBottom: 10, cursor: "pointer" }} onClick={() => toggle(g.key)}>
                  {m.competitionName && <div style={{ fontSize: 12, color: "#ffd700", marginBottom: 8 }}>🏅 {SCRAMBLE[m.subLabel] || m.subLabel || m.competitionName} · {pts}pts</div>}
                  <MatchSides m={m} T={T} roster={roster} strong/>
                  {isReady(m) && <Odds m={m} allowance={allowanceOf(oddsComp)} compName={m.competitionName || round.competitionName || ""} ctx={ctx} T={T}/>}
                  {isOpen && records(m)}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

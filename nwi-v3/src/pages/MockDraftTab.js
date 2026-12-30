// src/pages/MockDraftTab.js
// Players try out teams and pairings. Nothing here is saved to the app, only to this browser tab.
import { Component, useState } from "react";
import { americanOdds, handicapOf, matchOdds, teamHandicap } from "../lib/odds";
import { addMatch, blankStats, names as filled, outcome, sideOf, tint } from "../lib/teams";
import { Avatar, SideGrid, TeamMark } from "../components/Teams";

const SCRAMBLE = "__scramble__";
const KEY = "nwi_mock_draft";
const EMPTY = { teams: {}, saved: {}, pts: {}, comp: null, vs: null };
const load = () => { try { return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(KEY)) }; } catch (e) { return EMPTY; } };
const pairKey = (pair) => [...pair].sort().join("|");
const allPairs = (list) => list.flatMap((a, i) => list.slice(i + 1).map(b => [a, b]));
const muted = "rgba(var(--ink-rgb),0.5)";
const box = { background: "var(--card)", border: "1px solid rgba(var(--ink-rgb),0.08)", borderRadius: 12, padding: 14, marginBottom: 20 };
const heading = { fontSize: 16, fontWeight: 800 };
const select = { background: "var(--field)", border: "1px solid rgba(var(--ink-rgb),0.2)", borderRadius: 8, color: "var(--text)", fontFamily: "inherit", fontSize: 16, padding: "8px 10px", minHeight: 40 };
const warn = { fontSize: 16, color: "var(--gold)", marginBottom: 4 };

class MockDraftErrorBoundary extends Component {
  constructor(p) { super(p); this.state = { err: null }; }
  static getDerivedStateFromError(e) { return { err: e }; }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div style={{ padding: 20, fontSize: 16 }}>
        <div style={{ marginBottom: 12 }}>The mock draft ran into a problem.</div>
        <button className="ghost-btn" onClick={() => { try { sessionStorage.removeItem(KEY); } catch (e) {} this.setState({ err: null }); }}>Start over</button>
      </div>
    );
  }
}

function SortSelect({ value, onChange }) {
  return (
    <select aria-label="Sort players" value={value} onChange={e => onChange(e.target.value)} style={{ ...select, fontSize: 16, padding: "4px 6px" }}>
      <option value="hcp">By HCP</option>
      <option value="alpha">A–Z</option>
      <option value="record">By Record</option>
      <option value="winRate">By Win%</option>
      <option value="ptsRate">By Pts%</option>
    </select>
  );
}

function PtsInput({ value, onChange, label }) {
  return <input type="number" min="0" step="0.5" aria-label={label} value={value} onChange={e => onChange(e.target.value)}
    style={{ width: 46, background: "rgba(var(--ink-rgb),0.06)", border: "1px solid rgba(var(--ink-rgb),0.12)", borderRadius: 4, color: "var(--gold)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, textAlign: "center", padding: "4px" }}/>;
}

function Bar({ parts }) {
  return <div style={{ height: 8, background: "rgba(var(--ink-rgb),0.06)", borderRadius: 4, overflow: "hidden", display: "flex" }}>{parts.map(p => <div key={p.team.id} style={{ width: `${p.share}%`, background: p.team.color, transition: "width 0.5s" }}/>)}</div>;
}

function MockDraft({ roster, competitions, meta, history, rounds, T, imported }) {
  const [draft, setDraft] = useState(load);
  const [sel, setSel] = useState({}); // team id → up to two names
  const [assignSort, setAssignSort] = useState("hcp");
  const [explorerSort, setExplorerSort] = useState("hcp");
  const update = (change) => setDraft(d => {
    const next = { ...d, ...change(d) };
    try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch (e) { /* storage is full or blocked */ }
    return next;
  });

  const ids = T.list.map(t => t.id);
  const everyone = roster.map(p => p.name).filter(Boolean).sort((a, b) => a.localeCompare(b));
  const members = Object.fromEntries(ids.map(id => [id, (draft.teams[id] || []).filter(n => everyone.includes(n))]));
  const unassigned = everyone.filter(n => !ids.some(id => members[id].includes(n)));
  const ctx = { history, rounds, roster, currentYearImported: imported };

  // ── Competitions, in the order they are played ─────────────────────────────
  const isScramble = (c) => c.isScramble || c.name?.toLowerCase().includes("scramble");
  const scrambles = competitions.filter(isScramble);
  const played = [...(rounds || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .flatMap(r => [r.competitionName, ...(r.matchups || []).map(m => m.competitionName)]);
  const position = (c) => { const i = played.indexOf(c.name); return i < 0 ? 1000 + (c.order ?? 0) : i; };
  const comps = competitions.filter(c => meta?.teamFormats?.[c.id] && !isScramble(c)).sort((a, b) => position(a) - position(b));
  if (scrambles.some(c => meta?.teamFormats?.[c.id])) comps.push({ id: SCRAMBLE, name: "Scramble", icon: "🏌️" });
  const comp = comps.find(c => c.id === draft.comp) || null;

  const basePts = Number(meta?.defaultMatchPts) || 2;
  const scramblePts = [["Front 9", "f9", basePts], ["Back 9", "b9", basePts], ["18 holes", "18", basePts * 2]]
    .map(([label, k, normal]) => { const key = `${SCRAMBLE}_${k}`; return { label, key, pts: Number(draft.pts[key]) || normal, shown: draft.pts[key] ?? normal }; });
  const ptsFor = (c) => {
    if (c.id === SCRAMBLE) return scramblePts.reduce((n, x) => n + x.pts, 0);
    const round = (rounds || []).find(r => r.competitionName === c.name || (r.matchups || []).some(m => m.competitionName === c.name));
    return Number(draft.pts[c.id]) || Number(meta?.compPts?.[c.id]) || Number(round?.pointsPerWin) || basePts;
  };
  const allowance = (c) => Number(meta?.hcpAllowances?.[c.id === SCRAMBLE ? scrambles[0]?.id : c.id]) || 100;
  const oddsFor = (sides, c) => matchOdds(sides, allowance(c), c.id === SCRAMBLE ? null : c.name, ctx);

  // ── Records ────────────────────────────────────────────────────────────────
  const past = (history || []).flatMap(y => y.matches || []).filter(m => m.winner && m.type !== "heading");
  const stats = {};
  past.forEach(m => addMatch(stats, m, Number(m.pointsWorth) || basePts, { create: true }));
  const record = (n) => stats[n] || blankStats();
  const pairRecord = (pair, compName) => {
    const word = compName?.toLowerCase().split(" ")[0];
    const r = { win: 0, tie: 0, loss: 0 };
    pair.forEach(n => past.forEach(m => {
      const side = sideOf(m, n);
      if (side && (!word || (m.roundName || "").toLowerCase().includes(word))) r[outcome(m, side)]++;
    }));
    return r.win + r.tie + r.loss < 2 ? null : r;
  };
  const recordText = (r) => `${r.win}W-${r.tie}T-${r.loss}L`;
  const sorted = (list, by) => {
    const rate = (s) => { const n = s.matchWins + s.matchTies + s.matchLosses; return n ? (s.matchWins + s.matchTies / 2) / n : 0; };
    const pts = (s) => (s.ptsAvail ? s.ptsWon / s.ptsAvail : 0);
    return [...list].sort((a, b) => {
      const x = record(a), y = record(b);
      if (by === "alpha") return a.localeCompare(b);
      if (by === "record") return y.matchWins - x.matchWins || y.matchTies - x.matchTies || x.matchLosses - y.matchLosses;
      if (by === "winRate") return rate(y) - rate(x);
      if (by === "ptsRate") return pts(y) - pts(x);
      return handicapOf(a, roster) - handicapOf(b, roster);
    });
  };

  // ── Who meets whom ─────────────────────────────────────────────────────────
  const meetings = ids.length === 2 ? [ids] : [[ids[0], ids[1]], [ids[0], ids[2]], [ids[1], ids[2]], ids];
  const vs = meetings.find(m => m.join() === draft.vs) || meetings[0];
  const meetingName = (m) => (m.length > 2 ? "All three teams" : m.map(id => T.of(id).name).join(" v "));
  const saved = Object.fromEntries(comps.map(c => [c.id, (draft.saved[c.id] || []).filter(m => Object.keys(m.sides).every(id => ids.includes(id)))]));
  const savedPairs = Object.entries(saved).flatMap(([cid, list]) => list.flatMap(m => Object.values(m.sides).map(p => ({ cid, key: pairKey(p) }))));
  const pairUsed = (pair, cid) => pair.length === 2 && savedPairs.some(p => p.key === pairKey(pair) && (cid === undefined || p.cid !== cid));
  const usedHere = comp && comp.id !== SCRAMBLE ? saved[comp.id].flatMap(m => Object.values(m.sides).flat()) : [];
  const pairCount = ids.map(id => Math.floor(members[id].length / 2));
  const slots = Math.max(1, ids.length === 2 ? Math.min(...pairCount) : Math.floor(pairCount.reduce((a, b) => a + b, 0) / 2));

  // With all but one side chosen, suggest pairs for the last one.
  const suggestions = (() => {
    if (!comp) return null;
    const known = vs.filter(id => (sel[id] || []).length === 2);
    if (known.length < vs.length - 1) return null;
    const chosen = Object.fromEntries(vs.map(id => [id, sel[id] || []]));
    const open = vs.find(id => !known.includes(id)) || vs[vs.length - 1];
    const taken = vs.filter(id => id !== open).flatMap(id => chosen[id]);
    const pool = (members[open].length >= 2 ? members[open] : everyone).filter(n => !taken.includes(n) && !usedHere.includes(n));
    let pairs = allPairs(pool);
    const fresh = pairs.filter(p => !pairUsed(p));
    if (fresh.length) pairs = fresh;
    const build = (pair) => { const sides = { ...chosen, [open]: pair }, odds = oddsFor(sides, comp), v = Object.values(odds); return { sides, odds, spread: Math.max(...v) - Math.min(...v) }; };
    const options = pairs.map(build);
    const first = vs.find(id => id !== open);
    const next = (list, base) => {
      const alt = list.find(o => pairKey(o.sides[open]) !== pairKey(base.sides[open]));
      return alt && { pair: alt.sides[open], odds: alt.odds[first], shift: Math.abs(alt.odds[first] - base.odds[first]) };
    };
    const even = [...options].sort((a, b) => a.spread - b.spread);
    if (known.length === vs.length) {
      const pick = build(chosen[open]);
      return [{ ...pick, label: "🎯 Projected Matchup", color: "var(--gold)", next: next(even, pick), first }];
    }
    if (!options.length) return [];
    return [
      { ...even[0], label: "⚖️ Most Competitive", color: "var(--good)", next: next(even, even[0]), first },
      ...vs.map(id => {
        const list = [...options].sort((a, b) => b.odds[id] - a.odds[id]), t = T.of(id);
        return { ...list[0], team: t, label: `${list[0].odds[id] >= (vs.length === 2 ? 0.6 : 0.45) ? `${t.name} Stomp` : `Best for ${t.name}`}`, color: t.color, next: next(list, list[0]), first };
      }),
    ];
  })();

  const assign = (name, team) => {
    update(d => ({ teams: Object.fromEntries(ids.map(id => [id, [...(d.teams[id] || []).filter(n => n !== name), ...(id === team ? [name] : [])]])) }));
    setSel({});
  };
  const pick = (id, name) => setSel(s => {
    const list = s[id] || [];
    if (list.includes(name)) return { ...s, [id]: list.filter(n => n !== name) };
    return list.length < 2 ? { ...s, [id]: [...list, name] } : s;
  });
  const saveMatchup = (m) => { update(d => ({ saved: { ...d.saved, [comp.id]: [...(saved[comp.id] || []), { sides: m.sides, odds: m.odds }] } })); setSel({}); };
  const remove = (cid, i) => update(d => ({ saved: { ...d.saved, [cid]: saved[cid].filter((_, k) => k !== i) } }));
  const setPts = (key, value) => update(d => ({ pts: { ...d.pts, [key]: value } }));
  const columns = `repeat(${ids.length},minmax(0,1fr))`;

  const side = (m, id, c, small) => {
    const color = T.of(id).color, rec = pairRecord(m.sides[id], c.id === SCRAMBLE ? scrambles[0]?.name : c.name);
    return (
      <div style={{ textAlign: "center", minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "center", gap: 3, marginBottom: 3 }}>{m.sides[id].map(n => <Avatar key={n} name={n} roster={roster} size={small ? 20 : 26}/>)}</div>
        {m.sides[id].map(n => <div key={n} style={{ fontSize: 16, fontWeight: 700, color, lineHeight: 1.25, overflowWrap: "anywhere" }}>{n}</div>)}
        <div style={{ fontSize: small ? 14 : 17, fontWeight: 900, color, marginTop: 3, lineHeight: 1 }}>{americanOdds(m.odds[id])}</div>
        <div style={{ fontSize: 15, color: muted, marginTop: 2 }}>{small ? `${(m.odds[id] * ptsFor(c)).toFixed(1)} pts exp` : `${Math.round(m.odds[id] * 100)}% win · HCP ${teamHandicap(m.sides[id], allowance(c), roster)}`}</div>
        {rec && <div style={{ fontSize: 15, color: tint(color, 0.8), marginTop: 2 }}>{recordText(rec)}</div>}
      </div>
    );
  };

  // ── Totals from the board ──────────────────────────────────────────────────
  const board = comps.flatMap(c => saved[c.id].map(m => ({ m, pts: ptsFor(c) })));
  const totalPts = board.reduce((n, b) => n + b.pts, 0);
  const projected = T.list.map(team => {
    const pts = board.reduce((n, b) => n + (b.m.odds[team.id] || 0) * b.pts, 0);
    return { team, pts, share: totalPts ? (pts / totalPts) * 100 : 0 };
  });
  const averages = T.list.filter(t => members[t.id].length).map(team => ({ team, avg: members[team.id].reduce((n, p) => n + handicapOf(p, roster), 0) / members[team.id].length }));
  const strength = (() => {
    if (averages.length < 2) return [];
    const mean = averages.reduce((n, a) => n + a.avg, 0) / averages.length;
    const raw = averages.map(a => ({ ...a, share: Math.max(5, 100 / averages.length + (mean - a.avg) * 4) }));
    const sum = raw.reduce((n, a) => n + a.share, 0);
    return raw.map(a => ({ ...a, share: (a.share / sum) * 100 }));
  })();
  const ranked = [...strength].sort((a, b) => b.share - a.share);

  return (
    <div>
      <div style={{ fontSize:26, fontWeight:900, marginBottom: 4 }}>🃏 Mock Draft</div>
      <div style={{ fontSize: 16, color: muted, marginBottom: 20 }}>Build your mock draft and explore optimal matchups. Nothing saves to the app.</div>

      <div style={box}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
          <div>
            <div style={heading}>Step 1: Assign Players</div>
            <div style={{ fontSize: 16, color: muted, marginTop: 2 }}>Assign everyone to a team before exploring matchups</div>
          </div>
          <SortSelect value={assignSort} onChange={setAssignSort}/>
        </div>
        {unassigned.length > 0 && (
          <div style={{ marginBottom: 12, display: "grid", gridTemplateColumns: `repeat(auto-fill,minmax(${ids.length === 3 ? 240 : 200}px,1fr))`, gap: 6 }}>
            {sorted(unassigned, assignSort).map(name => (
              <div key={name} style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 7px", background: "var(--card)", border: "1px solid rgba(var(--ink-rgb),0.06)", borderRadius: 8 }}>
                <Avatar roster={roster} name={name} size={24}/>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600, lineHeight: 1.1 }}>{name}</div>
                  <div style={{ fontSize: 15, color: muted }}>HCP {handicapOf(name, roster)}</div>
                </div>
                {T.list.map(t => <button key={t.id} aria-label={`${name} to ${t.name}`} onClick={() => assign(name, t.id)} style={{ minWidth: ids.length === 3 ? 42 : 34, minHeight: 40, padding: "2px 4px", background: tint(t.color, 0.15), border: `1px solid ${tint(t.color, 0.35)}`, borderRadius: 6, cursor: "pointer" }}><TeamMark team={t} size={14}/></button>)}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: columns, gap: 8, marginBottom: 10 }}>
          {T.list.map(t => (
            <div key={t.id} style={{ padding: "8px 8px", background: tint(t.color, 0.07), border: `1px solid ${tint(t.color, 0.25)}`, borderRadius: 10, minWidth: 0 }}>
              <div style={{ fontSize: 16, color: t.color, fontWeight: 700, overflowWrap: "anywhere" }}><TeamMark team={t} size={13}/> {t.name}</div>
              <div style={{ fontSize: 15, color: muted, marginBottom: 6 }}>{members[t.id].length} players</div>
              {members[t.id].map(name => (
                <div key={name} style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 3 }}>
                  {ids.length === 2 && <Avatar roster={roster} name={name} size={18}/>}
                  <span style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.15 }}>{name}</span>
                  <button aria-label={`Remove ${name}`} onClick={() => assign(name, null)} style={{ background: "none", border: "none", color: muted, cursor: "pointer", fontSize: 16, minWidth: 28, minHeight: 28 }}>✕</button>
                </div>
              ))}
            </div>
          ))}
        </div>
        <button onClick={() => { update(() => EMPTY); setSel({}); }}
          style={{ width: "100%", minHeight: 42, background: "rgba(255,140,0,0.12)", border: "1px solid rgba(255,140,0,0.35)", borderRadius: 8, color: "var(--amber)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: "pointer" }}>🔄 Reset All Players</button>
      </div>

      <div style={box}>
        <div style={heading}>Step 2: Matchup Explorer</div>
        <div style={{ fontSize: 16, color: muted, margin: "2px 0 12px" }}>Choose a competition, then pick two players on {vs.length > 2 ? "two of the teams" : "one or both teams"} to see odds and suggested pairings.</div>
        {!comps.length ? <div style={{ fontSize: 16, color: muted }}>No team competitions flagged. Set them in Admin, Settings.</div> : (
          <select aria-label="Competition" value={comp?.id || ""} onChange={e => { const v = e.target.value || null; update(() => ({ comp: v })); setSel({}); }} style={{ ...select, width: "100%", minHeight: 46, fontSize: 16, color: "var(--gold)", marginBottom: 10 }}>
            <option value="">Choose a competition</option>
            {comps.map(c => <option key={c.id} value={c.id}>{c.icon || "🏅"} {c.name} · {ptsFor(c)} pts</option>)}
          </select>
        )}
        {comp && meetings.length > 1 && (
          <select aria-label="Teams playing" value={vs.join()} onChange={e => { const v = e.target.value; update(() => ({ vs: v })); setSel({}); }} style={{ ...select, width: "100%", minHeight: 46, fontSize: 16, marginBottom: 10 }}>
            {meetings.map(m => <option key={m.join()} value={m.join()}>{meetingName(m)}</option>)}
          </select>
        )}
        {comp && <>
          {comp.id === SCRAMBLE && <div style={{ marginBottom: 10, padding: "8px 12px", background: "rgba(var(--gold-rgb),0.06)", border: "1px solid rgba(var(--gold-rgb),0.2)", borderRadius: 8, fontSize: 16, color: "var(--soft)" }}>One pairing, three matches: {scramblePts.map(x => `${x.label} ${x.pts}`).join(", ")} pts</div>}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
            <div style={{ fontSize: 16, color: muted }}>Up to two players per team</div>
            <SortSelect value={explorerSort} onChange={setExplorerSort}/>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${vs.length},minmax(0,1fr))`, gap: 8, marginBottom: 16 }}>
            {vs.map(id => {
              const t = T.of(id), chosen = sel[id] || [], taken = vs.filter(o => o !== id).flatMap(o => sel[o] || []);
              return (
                <div key={id} style={{ background: tint(t.color, 0.07), border: `1px solid ${tint(t.color, 0.2)}`, borderRadius: 10, overflow: "hidden", minWidth: 0 }}>
                  <div style={{ padding: "8px 10px", borderBottom: `1px solid ${tint(t.color, 0.2)}`, fontSize: 16, color: t.color, fontWeight: 700, overflowWrap: "anywhere" }}><TeamMark team={t} size={13}/> {t.name}</div>
                  <div style={{ padding: 6, display: "flex", flexDirection: "column", gap: 3, maxHeight: 280, overflowY: "auto" }}>
                    {sorted(members[id].length ? members[id] : everyone, explorerSort).map(name => {
                      const on = chosen.includes(name), used = usedHere.includes(name) || taken.includes(name), s = record(name);
                      const repeat = chosen.length === 1 && !on && pairUsed([chosen[0], name]);
                      return (
                        <button key={name} aria-pressed={on} disabled={used || (!on && chosen.length >= 2)} onClick={() => pick(id, name)}
                          style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 7px", minHeight: 42, borderRadius: 7, textAlign: "left", color: "inherit", fontFamily: "inherit", background: on ? tint(t.color, 0.15) : "rgba(var(--ink-rgb),0.03)", border: `1px solid ${on ? t.color : "rgba(var(--ink-rgb),0.05)"}`, opacity: used ? 0.35 : on || chosen.length < 2 ? 1 : 0.55, cursor: used ? "not-allowed" : "pointer" }}>
                          {vs.length === 2 && <Avatar roster={roster} name={name} size={24}/>}
                          <span style={{ flex: 1, minWidth: 0 }}>
                            <span style={{ display: "block", fontSize: 16, fontWeight: 700, lineHeight: 1.15, color: on ? t.color : "var(--text)" }}>{name}</span>
                            <span style={{ display: "block", fontSize: 15, color: muted }}>HCP {handicapOf(name, roster)}{vs.length === 2 ? ` | ${s.matchWins}W · ${s.matchTies}T · ${s.matchLosses}L` : ""}</span>
                          </span>
                          {on && <span style={{ color: t.color }}>✓</span>}
                          {repeat && <span title="Already paired">⚠️</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          {suggestions?.map((s, i) => {
            const key = (m) => vs.map(id => pairKey(m.sides[id] || [])).join("/");
            const done = saved[comp.id].some(m => Object.keys(m.sides).length === vs.length && key(m) === key(s));
            const clash = !done && Object.values(s.sides).flat().some(n => usedHere.includes(n));
            const full = saved[comp.id].length >= slots;
            return (
              <div key={i} style={{ padding: "10px 12px", background: tint(s.color, 0.05), border: `2px solid ${tint(s.color, 0.25)}`, borderRadius: 10, marginBottom: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 8 }}>
                  <div>
                    <div style={{ fontSize: 16, color: s.color, fontWeight: 800 }}>{s.team && <TeamMark team={s.team} size={14}/>} {s.label}</div>
                    <div style={{ fontSize: 16, color: muted }}>{ptsFor(comp)} pts</div>
                  </div>
                  <button disabled={done || clash || full} onClick={() => saveMatchup(s)}
                    style={{ minHeight: 40, padding: "5px 14px", background: done ? "rgba(var(--good-rgb),0.15)" : "rgba(var(--ink-rgb),0.08)", border: `1px solid ${done ? "rgba(var(--good-rgb),0.3)" : "rgba(var(--ink-rgb),0.15)"}`, borderRadius: 8, color: done ? "var(--good)" : clash ? "var(--bad)" : "var(--text)", fontFamily: "inherit", fontSize: 16, fontWeight: 700, cursor: done || clash || full ? "default" : "pointer", flexShrink: 0 }}>{done ? "✓ Saved" : clash ? "Player used" : full ? "Full" : "+ Save"}</button>
                </div>
                {vs.map(id => pairUsed(s.sides[id], comp.id) && <div key={id} style={warn}>⚠️ {s.sides[id].join(" & ")} have been paired before</div>)}
                <SideGrid ids={vs}>{id => side(s, id, comp)}</SideGrid>
                {s.next && <div style={{ marginTop: 8, padding: "5px 8px", background: "var(--card)", borderRadius: 6, fontSize: 16, color: muted }}>Next best: {s.next.pair.join(" & ")}, {T.of(s.first).name} {americanOdds(s.next.odds)} ({s.next.shift < 0.01 ? "similar" : `${Math.round(s.next.shift * 100)}% shift`})</div>}
              </div>
            );
          })}
          {suggestions?.length === 0 && <div style={{ fontSize: 16, color: muted, textAlign: "center", padding: 10 }}>Not enough players to generate suggestions</div>}
          {!suggestions && vs.some(id => filled(sel[id]).length) && <div style={{ fontSize: 16, color: muted, textAlign: "center", padding: 10 }}>{vs.length > 2 ? "Pick two players on two of the teams" : "Pick two players on at least one team"}</div>}
        </>}
      </div>

      <div style={box}>
        <div style={heading}>📋 Matchup Board</div>
        <div style={{ fontSize: 16, color: muted, margin: "2px 0 14px" }}>{slots} slot{slots !== 1 ? "s" : ""} per competition, based on the teams above</div>
        {comps.map(c => {
          const list = saved[c.id], count = Math.max(slots, list.length);
          return (
            <div key={c.id} style={{ marginBottom: 16 }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6, marginBottom: 6 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: "var(--gold)" }}>{c.icon || "🏅"} {c.name}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 16, color: muted }}>
                  {c.id === SCRAMBLE
                    ? scramblePts.map(x => <span key={x.key}>{x.label} <PtsInput label={`${x.label} points`} value={x.shown} onChange={v => setPts(x.key, v)}/></span>)
                    : <>pts/win <PtsInput label={`${c.name} points`} value={draft.pts[c.id] ?? ptsFor(c)} onChange={v => setPts(c.id, v)}/></>}
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(150px,1fr))", gap: 6 }}>
                {Array.from({ length: count }, (_, i) => {
                  const m = list[i];
                  if (!m) return <div key={i} style={{ border: "1px dashed rgba(var(--ink-rgb),0.12)", borderRadius: 8, display: "grid", placeItems: "center", minHeight: 70, color: "var(--dim)" }}>+</div>;
                  const mids = Object.keys(m.sides), others = list.filter((_, k) => k !== i).flatMap(x => Object.values(x.sides).flat());
                  const conflict = c.id !== SCRAMBLE && Object.values(m.sides).flat().some(n => others.includes(n));
                  const repeat = Object.values(m.sides).some(p => pairUsed(p, c.id));
                  return (
                    <div key={i} style={{ padding: 8, background: "var(--card)", border: `1px solid ${conflict || repeat ? "rgba(var(--gold-rgb),0.45)" : "rgba(var(--ink-rgb),0.08)"}`, borderRadius: 8, position: "relative" }}>
                      <button aria-label="Remove matchup" onClick={() => remove(c.id, i)} style={{ position: "absolute", top: 0, right: 0, width: 34, height: 34, background: "none", border: "none", color: "var(--bad)", cursor: "pointer", fontSize: 16 }}>✕</button>
                      {(conflict || repeat) && <div style={warn}>⚠️ {conflict ? "Player used twice" : "Repeat pair"}</div>}
                      {mids.map((id, k) => <div key={id}>{k > 0 && <div style={{ fontSize: 15, color: "var(--soft)", textAlign: "center", margin: "4px 0" }}>vs</div>}{side(m, id, c, true)}</div>)}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {board.length > 0 && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: muted, marginBottom: 10 }}>📊 Projected Outcum</div>
            <div style={{ display: "grid", gridTemplateColumns: columns, gap: 8, marginBottom: 10 }}>
              {projected.map(({ team: t, pts, share }) => (
                <div key={t.id} style={{ padding: "12px 6px", background: tint(t.color, 0.08), border: `1px solid ${tint(t.color, 0.25)}`, borderRadius: 12, textAlign: "center", color: t.color, minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 700, overflowWrap: "anywhere" }}><TeamMark team={t} size={13}/> {t.name}</div>
                  <div style={{ fontSize: 28, fontWeight: 900, lineHeight: 1.1 }}>{Math.round(share)}%</div>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>{pts.toFixed(1)} pts</div>
                </div>
              ))}
            </div>
            <Bar parts={projected}/>
            <div style={{ fontSize: 16, color: muted, marginTop: 6, textAlign: "center" }}>Based on {board.length} saved matchup{board.length !== 1 ? "s" : ""}</div>
          </div>
        )}

        {strength.length > 1 && (
          <div style={{ marginTop: 12, padding: "12px 14px", background: "var(--card)", border: "1px solid rgba(var(--ink-rgb),0.07)", borderRadius: 10 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: muted, marginBottom: 8 }}>💪 Team Strength (by HCP)</div>
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "2px 12px", fontSize: 16, marginBottom: 4 }}>
              {strength.map(({ team: t, avg }) => <span key={t.id} style={{ color: t.color, fontWeight: 700 }}>{t.name} HCP {avg.toFixed(1)}</span>)}
            </div>
            <Bar parts={strength}/>
            <div style={{ marginTop: 4, fontSize: 16, fontWeight: 600, color: ranked[0].team.color }}>{Math.round(ranked[0].share - ranked[1].share) ? <><TeamMark team={ranked[0].team} size={13}/> {ranked[0].team.name}: {Math.round(ranked[0].share - ranked[1].share)}% stronger on paper</> : "Even on paper"}</div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function MockDraftTab(props) {
  return <MockDraftErrorBoundary><MockDraft {...props}/></MockDraftErrorBoundary>;
}

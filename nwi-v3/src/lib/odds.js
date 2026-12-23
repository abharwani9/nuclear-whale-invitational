// src/lib/odds.js
// Win probability for Matchups, Mock Draft and the projected final score.
import { TEAM_IDS, matchSides, names, outcome } from "./teams";

export function handicapOf(name, roster) {
  const h = parseFloat((roster || []).find(r => r.name === name)?.handicap);
  if (!h || isNaN(h) || h <= 1) return 27; // scratch/plus default
  if (h > 50) return 36;                   // very high handicap default
  return h;
}

// 35% of the lower handicap + 15% of the higher, adjusted by allowance %
export function teamHandicap(players, allowancePct, roster) {
  if (!players?.length) return 18;
  const pct = (allowancePct || 100) / 100;
  const hc = players.map(n => handicapOf(n, roster) * pct).sort((a, b) => a - b);
  if (hc.length === 1) return Math.round(hc[0] * 0.5);
  return Math.round(hc[0] * 0.35 + hc[1] * 0.15);
}

// Win rate weighted by how good the opponents were. compName = null means all-time.
export function winRate(players, compName, ctx) {
  if (!players?.length) return null;
  const { history, rounds, roster, currentYearImported } = ctx;
  let won = 0, total = 0;
  const add = (m) => {
    if (!m.winner || m.type === "heading") return;
    if (compName && !(m.roundName || m.competitionName || "").toLowerCase().includes(compName.toLowerCase().split(" ")[0])) return;
    const mine = TEAM_IDS.find(id => players.some(p => (m[id] || []).includes(p)));
    if (!mine) return;
    const opp = matchSides(m).filter(id => id !== mine).flatMap(id => m[id] || []);
    const oppHcp = opp.length ? opp.reduce((s, n) => s + handicapOf(n, roster), 0) / opp.length : 18;
    const weight = Math.max(0.5, 1 + (18 - oppHcp) / 18);
    const o = outcome(m, mine);
    won += (o === "win" ? 1 : o === "tie" ? 0.5 : 0) * weight;
    total += weight;
  };
  (history || []).forEach(yr => (yr.matches || []).forEach(add));
  if (!currentYearImported) (rounds || []).forEach(r => (r.matchups || []).forEach(add));
  return total >= 2 ? won / total : null;
}

// Chance that side A beats side B, between 0.1 and 0.9.
// Handicap 50% + all-time 25% + this competition 25%, or 75/25 without competition history.
export function pairProb(a, b, allowancePct, compName, ctx) {
  const share = (x, y) => (x === null && y === null ? null : (x ?? 0.5) + (y ?? 0.5) > 0 ? (x ?? 0.5) / ((x ?? 0.5) + (y ?? 0.5)) : 0.5);
  const hcp = 0.5 + (teamHandicap(b, allowancePct, ctx.roster) - teamHandicap(a, allowancePct, ctx.roster)) * 0.03;
  const all = share(winRate(a, null, ctx), winRate(b, null, ctx));
  const comp = compName ? share(winRate(a, compName, ctx), winRate(b, compName, ctx)) : null;
  const p = comp !== null && all !== null ? hcp * 0.5 + all * 0.25 + comp * 0.25 : all !== null ? hcp * 0.75 + all * 0.25 : hcp;
  return Math.max(0.1, Math.min(0.9, p));
}

// { nukes: [players], .. } → { nukes: chance, .. }, adding up to 1.
export function matchOdds(sides, allowancePct, compName, ctx) {
  const ids = Object.keys(sides).filter(id => names(sides[id]).length);
  if (ids.length < 2) return {};
  const prob = (a, b) => pairProb(names(sides[a]), names(sides[b]), allowancePct, compName, ctx);
  if (ids.length === 2) { const p = prob(ids[0], ids[1]); return { [ids[0]]: p, [ids[1]]: 1 - p }; }
  // Three sides: how each does against the other two, scaled to add up to 1.
  const strength = Object.fromEntries(ids.map(id => [id, 0]));
  ids.forEach((a, i) => ids.slice(i + 1).forEach(b => { const p = prob(a, b); strength[a] += p; strength[b] += 1 - p; }));
  const sum = Object.values(strength).reduce((x, y) => x + y, 0);
  return Object.fromEntries(ids.map(id => [id, strength[id] / sum]));
}

export function americanOdds(prob) {
  const p = Math.max(0.05, Math.min(0.95, prob));
  return p >= 0.5 ? `-${Math.round((p / (1 - p)) * 100)}` : `+${Math.round(((1 - p) / p) * 100)}`;
}

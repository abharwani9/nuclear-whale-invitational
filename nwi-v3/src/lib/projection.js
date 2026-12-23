// src/lib/projection.js
// Projected final score: points already won, plus expected points from every match still to
// play. Matches without players yet get a likely lineup from each team's roster.
import { handicapOf, matchOdds } from "./odds";
import { TEAM_IDS, matchSides, names, round1 } from "./teams";

const pairKey = (a, b) => [a, b].sort().join("|");

// Picks `k` players: new partners first, then whoever has played least, then lower handicaps.
function pickGroup(list, k, roster, state) {
  if (!list.length) return [];
  const usage = (n) => state.usage[n] || 0, hcp = (n) => handicapOf(n, roster);
  const use = (group) => { group.forEach(n => { state.usage[n] = usage(n) + 1; }); return group; };
  if (k <= 1) return use([[...list].sort((a, b) => usage(a) - usage(b) || hcp(a) - hcp(b))[0]]);
  const pairs = list.flatMap((a, i) => list.slice(i + 1).map(b => [a, b]));
  if (!pairs.length) return list.slice(0, k);
  const cost = ([a, b]) => (state.pairs.has(pairKey(a, b)) ? 1000 : 0) + (usage(a) + usage(b)) * 10 + hcp(a) + hcp(b);
  const best = [...pairs].sort((x, y) => cost(x) - cost(y))[0];
  state.pairs.add(pairKey(best[0], best[1]));
  return use(best);
}

// membersOf(id) → names on that team; ptsOf(m) → points; compOf(m) → its competition
export function projectScore({ rounds, points, membersOf, ptsOf, compOf, allowances, ctx }) {
  const matches = [...rounds].filter(r => r.type !== "segment").sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).flatMap(r => r.matchups || []);
  const state = Object.fromEntries(TEAM_IDS.map(id => [id, { pairs: new Set(), usage: {} }]));
  matches.forEach(m => TEAM_IDS.forEach(id => {
    const list = names(m[id]);
    list.forEach(n => { state[id].usage[n] = (state[id].usage[n] || 0) + 1; });
    if (list.length >= 2) state[id].pairs.add(pairKey(list[0], list[1]));
  }));

  const total = { ...points };
  let simulatedPts = 0, hasPending = false;
  matches.filter(m => !m.winner).forEach(m => {
    const comp = compOf(m), pts = ptsOf(m), compName = comp?.name || m.competitionName || "";
    const ids = matchSides(m), slots = (id) => Math.max(1, (m[id] || []).length || 2);
    const ready = ids.every(id => names(m[id]).length);
    if (ready) hasPending = true; else simulatedPts += pts;
    // Scrambles use the strength of the whole team.
    const whole = !!comp?.isScramble || /scramble/i.test(compName) || ids.some(id => slots(id) > 2);
    const sides = Object.fromEntries(ids.map(id => {
      const set = names(m[id]);
      return [id, set.length ? set : whole ? membersOf(id) : pickGroup(membersOf(id), slots(id), ctx.roster, state[id])];
    }));
    Object.entries(matchOdds(sides, allowances?.[comp?.id] ?? 100, compName, ctx)).forEach(([id, p]) => { total[id] += pts * p; });
  });
  TEAM_IDS.forEach(id => { total[id] = round1(total[id] || 0); });
  return { points: total, simulatedPts, hasProjected: hasPending || simulatedPts > 0 };
}

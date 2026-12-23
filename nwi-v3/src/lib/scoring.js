// src/lib/scoring.js
// Pure scoring helpers shared by the admin tools. No React, no Firebase.
import { TEAM_IDS, leader, matchPlayers, matchSides, names, sameResult, teamTotals, withResult } from "./teams";

const SCRAMBLE_NAMES = {
  "Front 9": "Front 9 Scramble",
  "Back 9": "Back 9 Scramble",
  "18-Holes": "18-Hole Scramble",
};

export function historyRoundName(m, round) {
  return SCRAMBLE_NAMES[m.subLabel] || m.subLabel || m.competitionName || round?.name || "";
}

export function matchupPoints(m, competitions, meta) {
  const comp = (competitions || []).find(c => c.name === m.competitionName);
  return Number(m.pointsWorth) || Number(meta?.compPts?.[comp?.id]) || 2;
}

// The same players can meet more than once (front 9, back 9, 18 holes), so
// a match is identified by its players AND the round it was played in.
const matchKey = (m) =>
  [...TEAM_IDS.map(id => names(m[id]).sort().join("+")), m.roundName || ""].join("|");

// winner is a team id, or null when the top teams are level
export function scoreMatches(matches) {
  const { points } = teamTotals(matches);
  return { points, winner: leader(points, TEAM_IDS) };
}

// Combine finished matchups from Rounds with what is already in a year's history.
// Returns the merged list plus counts so the admin can see what will happen first.
//   added     – results that were not in history yet
//   already   – results history already had
//   conflicts – same match, different result (history is kept unless preferRounds)
//   pending   – matchups with players but no result
export function mergeRoundResults({ rounds, existing, competitions, meta, preferRounds = false }) {
  const matches = [...(existing || [])];
  const unclaimed = {};
  matches.forEach((m, i) => {
    if (m.type === "heading") return;
    (unclaimed[matchKey(m)] ||= []).push(i);
  });

  let added = 0, already = 0, conflicts = 0, pending = 0;
  const ordered = [...(rounds || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  ordered.forEach(round => (round.matchups || []).forEach(m => {
    if (!matchPlayers(m).length) return;
    if (!m.winner) { pending++; return; }
    const entry = withResult({
      ...Object.fromEntries(matchSides(m).map(id => [id, names(m[id])])),
      roundName: historyRoundName(m, round),
      pointsWorth: matchupPoints(m, competitions, meta),
      ...(m.subLabel ? { subLabel: m.subLabel } : {}),
      ...(m.scrambleGroup ? { scrambleGroup: m.scrambleGroup } : {}),
    }, m.winner, m.tied);
    const queue = unclaimed[matchKey(entry)];
    if (queue?.length) {
      // Each history entry can only account for one matchup.
      const i = queue.shift();
      already++;
      if (!sameResult(matches[i], entry)) {
        conflicts++;
        if (preferRounds) matches[i] = withResult(matches[i], entry.winner, entry.tied);
      }
      return;
    }
    matches.push(entry);
    added++;
  }));

  return { matches, added, already, conflicts, pending, score: scoreMatches(matches) };
}

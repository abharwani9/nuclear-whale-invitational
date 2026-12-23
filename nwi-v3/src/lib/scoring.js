// src/lib/scoring.js
// Pure scoring helpers shared by the admin tools. No React, no Firebase.

const SCRAMBLE_NAMES = {
  "Front 9": "Front 9 Scramble",
  "Back 9": "Back 9 Scramble",
  "18-Holes": "18-Hole Scramble",
};

const names = (list) => (list || []).filter(Boolean);

export function historyRoundName(m, round) {
  return SCRAMBLE_NAMES[m.subLabel] || m.subLabel || m.competitionName || round?.name || "";
}

export function matchupPoints(m, competitions, meta) {
  const comp = (competitions || []).find(c => c.name === m.competitionName);
  return Number(m.pointsWorth) || Number(meta?.compPts?.[comp?.id]) || 2;
}

// The same four players can meet more than once (front 9, back 9, 18 holes), so
// a match is identified by its players AND the round it was played in.
const matchKey = (m) =>
  [names(m.nukes).sort().join("+"), names(m.whales).sort().join("+"), m.roundName || ""].join("|");

export function scoreMatches(matches) {
  let nukes = 0, whales = 0;
  (matches || []).forEach(m => {
    if (!m.winner || m.type === "heading") return;
    const pts = Number(m.pointsWorth) || 0;
    if (m.winner === "nukes") nukes += pts;
    else if (m.winner === "whales") whales += pts;
    else if (m.winner === "tie") { nukes += pts / 2; whales += pts / 2; }
  });
  nukes = Math.round(nukes * 10) / 10;
  whales = Math.round(whales * 10) / 10;
  return { nukes, whales, winner: nukes > whales ? "THE NUKES" : whales > nukes ? "THE WHALES" : "TBD" };
}

// Combine finished matchups from Rounds with what is already in a year's history.
// Returns the merged list plus counts so the admin can see what will happen first.
//   added     – results that were not in history yet
//   already   – results history already had
//   conflicts – same match, different winner (history is kept unless preferRounds)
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
    if (!names(m.nukes).length && !names(m.whales).length) return;
    if (!m.winner) { pending++; return; }
    const entry = {
      nukes: names(m.nukes),
      whales: names(m.whales),
      winner: m.winner,
      roundName: historyRoundName(m, round),
      pointsWorth: matchupPoints(m, competitions, meta),
      ...(m.subLabel ? { subLabel: m.subLabel } : {}),
      ...(m.scrambleGroup ? { scrambleGroup: m.scrambleGroup } : {}),
    };
    const queue = unclaimed[matchKey(entry)];
    if (queue?.length) {
      // Each history entry can only account for one matchup.
      const i = queue.shift();
      already++;
      if (matches[i].winner !== entry.winner) {
        conflicts++;
        if (preferRounds) matches[i] = { ...matches[i], winner: entry.winner };
      }
      return;
    }
    matches.push(entry);
    added++;
  }));

  return { matches, added, already, conflicts, pending, score: scoreMatches(matches) };
}

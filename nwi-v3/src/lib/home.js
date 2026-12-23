// src/lib/home.js
// Picks the one thing worth showing at the top of Home right now.

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const titleCase = (s) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

export function homeHighlight({ meta, rounds = [], history = [], now = new Date() }) {
  if (!meta) return null;
  if (meta.votingOpen === true) return { tab: "superlatives", icon: "🏅", title: "Voting is open", text: "Pick this year's superlatives" };

  // Rounding absorbs the hour gained or lost when the clocks change.
  const days = meta.date ? Math.round((midnight(new Date(`${meta.date}T00:00:00`)) - midnight(now)) / 86400000) : null;
  if (days > 0) return { tab: "countdown", icon: "⏳", title: days === 1 ? "It starts tomorrow" : `${days} days to go`, text: meta.location || "See the countdown" };

  const matches = rounds.flatMap(r => r.matchups || []).filter(m => m.winner || [...(m.nukes || []), ...(m.whales || [])].some(Boolean));
  const left = matches.filter(m => !m.winner).length;
  if (left) return { tab: "matchups", icon: "⚔️", title: `${plural(left, "match", "matches")} still to play`, text: "See the pairings and odds" };
  if (matches.length) return { tab: "leaderboard", icon: "🏆", title: "Every match is in", text: "See the final standings" };
  if (days === 0) return { tab: "schedule", icon: "📅", title: "It's tournament day", text: "See today's schedule" };

  const last = history.filter(h => h.winner && !/^(tbd|tie)$/i.test(h.winner)).sort((a, b) => Number(b.year) - Number(a.year))[0];
  return last ? { tab: "history", icon: "📜", title: `${titleCase(last.winner)} won in ${last.year}`, text: "Look back at past years" } : null;
}

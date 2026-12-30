// src/lib/teams.js
// Teams for each year. Three fixed slots; the admin picks two or three of them and can
// rename or recolor them every year (saved in meta/tournament as `teams`).
// Close Out copies that year's teams into History, so new names and colors never touch old years. The logo does follow:
// a team that still has the same name shows its current logo, or its emoji, in every year.
//
// A match keeps its players under the slot name: { nukes: [..], whales: [..], winner }.
// The slots it has are the sides that play. A tie between only some sides lists them in `tied`.

import { readable } from "./theme";

export const TEAM_IDS = ["nukes", "whales", "invitationals"];

const DEFAULTS = {
  nukes: { name: "Nukes", emoji: "☢️", color: "#ff4500", logo: "" },
  whales: { name: "Whales", emoji: "🐋", color: "#00aaff", logo: "" },
  invitationals: { name: "Invitationals", emoji: "✉️", color: "#40a463", logo: "/teams/invitationals.png" },
};
const OLD_WINNERS = { "THE NUKES": "nukes", "THE WHALES": "whales" };

export const names = (list) => (list || []).filter(n => n && n.trim());
export const round1 = (n) => Math.round(n * 10) / 10;
export const showPts = (n) => { const r = round1(n || 0); return r % 1 === 0 ? String(r) : r.toFixed(1); };
// hex is a color like #ff4500, or one of the shared page colors like var(--gold).
export const tint = (hex, alpha) => {
  if (hex.startsWith("var(")) return `rgba(${hex.slice(0, -1)}-rgb),${alpha})`;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
};

// { count, uneven, list: { nukes: { name, .. }, .. } } → teams ready to show
export function readTeams(config) {
  const byId = {};
  TEAM_IDS.forEach(id => {
    const saved = config?.list?.[id] || {};
    const t = { ...DEFAULTS[id] };
    ["name", "emoji", "logo"].forEach(k => { if (typeof saved[k] === "string" && (saved[k].trim() || k === "logo")) t[k] = saved[k].trim(); });
    if (/^#[0-9a-f]{6}$/i.test(saved.color || "")) t.color = saved.color;
    // While a team uses its emoji, its logo waits here for when it is wanted back.
    t.spare = t.logo ? "" : (typeof saved.spare === "string" && saved.spare.trim()) || DEFAULTS[id].logo;
    byId[id] = { ...t, color: readable(t.color), shirt: t.color, id, label: `${t.emoji} ${t.name}`, full: `THE ${t.name.replace(/^the\s+/i, "").toUpperCase()}` };
  });
  const count = Number(config?.count) === 3 ? 3 : 2;
  return { count, uneven: !!config?.uneven, byId, list: TEAM_IDS.slice(0, count).map(id => byId[id]), of: (id) => byId[id] || null };
}

export function teamsForYear(year, meta, history) {
  if (!meta || Number(year) === Number(meta.year)) return readTeams(meta?.teams);
  const then = readTeams((history || []).find(h => Number(h.year) === Number(year))?.teams), now = readTeams(meta.teams);
  TEAM_IDS.forEach(id => { if (then.byId[id].full === now.byId[id].full) then.byId[id].logo = now.byId[id].logo; });
  return then;
}

// What gets saved with the year and in History.
export const teamsConfig = (T) => ({
  count: T.count, uneven: T.uneven,
  list: Object.fromEntries(TEAM_IDS.map(id => { const { name, emoji, shirt, logo, spare } = T.byId[id]; return [id, { name, emoji, color: shirt, logo, ...(spare ? { spare } : {}) }]; })),
});

// Anyone on a team that isn't playing this year counts as not decided yet.
export function cleanAssignments(assignments, T) {
  const active = T.list.map(t => t.id);
  return Object.fromEntries(Object.entries(assignments || {}).map(([n, t]) => [n, active.includes(t) ? t : "tbd"]));
}

// ── Matches ──────────────────────────────────────────────────────────────────
export function matchSides(m) {
  const sides = TEAM_IDS.filter(id => Array.isArray(m?.[id]));
  return sides.length >= 2 ? sides : ["nukes", "whales"];
}
export const matchPlayers = (m) => TEAM_IDS.flatMap(id => names(m?.[id]));
export const isReady = (m) => matchSides(m).every(id => names(m[id]).length > 0);
export const sideOf = (m, player) => TEAM_IDS.find(id => (m?.[id] || []).includes(player)) || null;
export const emptySides = (ids) => Object.fromEntries(ids.map(id => [id, ["", ""]]));

export const tiedSides = (m) => {
  if (m?.winner !== "tie") return [];
  const some = (m.tied || []).filter(id => TEAM_IDS.includes(id));
  return some.length >= 2 ? some : matchSides(m);
};
// "win", "tie", "loss", or null while there is no result
export function outcome(m, id) {
  if (!m?.winner || m.type === "heading") return null;
  if (m.winner === "tie") return tiedSides(m).includes(id) ? "tie" : "loss";
  return m.winner === id ? "win" : "loss";
}
export function sidePoints(m, id, pts) {
  const o = outcome(m, id);
  return o === "win" ? pts : o === "tie" ? pts / tiedSides(m).length : 0;
}
// The same match with a new result. `tied` is only kept when some sides tied and others lost.
export function withResult(m, winner, tied) {
  const { tied: _old, ...rest } = m;
  const partial = winner === "tie" && tied?.length >= 2 && tied.length < matchSides(m).length;
  return { ...rest, winner: winner || null, ...(partial ? { tied: [...tied] } : {}) };
}
export const sameResult = (a, b) => (a?.winner || null) === (b?.winner || null) && tiedSides(a).join() === tiedSides(b).join();

// Buttons for recording a result, in display order.
export function resultOptions(m, T) {
  const sides = matchSides(m).map(T.of);
  const win = (t) => ({ key: t.id, winner: t.id, label: t.name, emoji: t.emoji, color: t.color });
  const tie = { key: "tie", winner: "tie", label: sides.length > 2 ? "All tie" : "Tie", emoji: "🤝", color: "var(--gold)" };
  if (sides.length === 2) return [win(sides[0]), tie, win(sides[1])];
  const pairs = [[0, 1], [0, 2], [1, 2]].map(([a, b]) => ({
    key: `tie-${a}${b}`, winner: "tie", tied: [sides[a].id, sides[b].id], color: "var(--gold)",
    label: `${sides[a].name} and ${sides[b].name} tie`, emoji: `${sides[a].emoji}${sides[b].emoji}`,
  }));
  return [...sides.map(win), tie, ...pairs];
}
export const isResult = (m, option) => !!m.winner && sameResult(m, withResult(m, option.winner, option.tied));

export function resultLabel(m, T) {
  if (!m.winner) return { text: "Pending", teams: [], color: "var(--dim)" };
  if (m.winner !== "tie") { const t = T.of(m.winner); return { text: t.name, teams: [t], color: t.color }; }
  return { text: "🤝 Tie", teams: m.tied?.length ? tiedSides(m).map(T.of) : [], color: "var(--gold)" };
}

// ── Totals ───────────────────────────────────────────────────────────────────
export function teamTotals(matches, ptsOf = (m) => Number(m.pointsWorth) || 0) {
  const zero = () => Object.fromEntries(TEAM_IDS.map(id => [id, 0]));
  const points = zero(), possible = zero();
  const record = Object.fromEntries(TEAM_IDS.map(id => [id, { w: 0, t: 0, l: 0 }]));
  let total = 0, played = 0;
  (matches || []).forEach(m => {
    if (m.type === "heading") return;
    const pts = ptsOf(m);
    total += pts;
    if (m.winner) played += pts;
    matchSides(m).forEach(id => {
      const o = outcome(m, id);
      if (!o) { possible[id] += pts; return; }
      points[id] += sidePoints(m, id, pts);
      record[id][o === "win" ? "w" : o === "tie" ? "t" : "l"]++;
    });
  });
  // The most each team can still finish with.
  TEAM_IDS.forEach(id => { possible[id] = round1(possible[id] + points[id]); points[id] = round1(points[id]); });
  return { points, possible, record, total, played, left: round1(total - played) };
}
export const hasClinched = (totals, id, ids) => ids.every(o => o === id || totals.points[id] > totals.possible[o]);
export const isEliminated = (totals, id, ids) => ids.some(o => o !== id && totals.points[o] >= totals.possible[id]);

// The team alone in front, or null when it's tied.
export function leader(points, ids) {
  const best = Math.max(...ids.map(id => points[id]));
  const top = ids.filter(id => points[id] === best);
  return top.length === 1 ? top[0] : null;
}

// ── History ──────────────────────────────────────────────────────────────────
export const winnerOf = (h) => (TEAM_IDS.includes(h?.winnerTeam) ? h.winnerTeam : OLD_WINNERS[h?.winner] || null);
export function yearPoints(h) {
  const done = (h.matches || []).filter(m => m.type !== "heading" && m.winner);
  return done.length ? teamTotals(done).points : Object.fromEntries(TEAM_IDS.map(id => [id, Number(h[`${id}_pts`]) || 0]));
}
export const wonTitle = (h, player, drafts) => {
  const w = winnerOf(h);
  return !!w && (drafts || []).find(d => String(d.year) === String(h.year))?.assignments?.[player] === w;
};

// ── Players ──────────────────────────────────────────────────────────────────
export const blankStats = () => ({ ptsWon: 0, ptsAvail: 0, matchWins: 0, matchLosses: 0, matchTies: 0 });
// Adds one match to `stats[name]`. Players missing from `stats` are skipped unless `create`.
export function addMatch(stats, m, pts, { create = false, countPending = false } = {}) {
  if (m.type === "heading") return;
  matchSides(m).forEach(id => names(m[id]).forEach(n => {
    const o = outcome(m, id);
    if (!o && !countPending) return;
    if (!stats[n]) { if (!create) return; stats[n] = blankStats(); }
    stats[n].ptsAvail += pts;
    if (!o) return;
    stats[n].ptsWon += sidePoints(m, id, pts);
    stats[n][o === "win" ? "matchWins" : o === "tie" ? "matchTies" : "matchLosses"]++;
  }));
}
export const tidyStats = (stats) => { Object.values(stats).forEach(st => { st.ptsWon = round1(st.ptsWon); }); return stats; };

// src/lib/golf.js
// Helpers for the in-app golf game: who can be played, and how rounds are ranked.
import { TEAM_IDS, wonTitle } from "./teams";

// The courses you can play. "holes" are hole numbers; the database files anything under 9 holes as "short".
export const PLACES = [
  { id: "owls-6", name: "Owl's Nest", note: "Hole 6, par 4", par: 4, holes: [6], index: [11] },
];

export const toPar = (n) => (n === 0 ? "E" : n > 0 ? `+${n}` : `${n}`);
export const netToPar = (r) => Number(r.net) - Number(r.par);

// Everyone on the roster becomes a golfer, on the team they were last drafted to.
// `ids` are this year's teams; an older team is only used if they were never on one of those.
// Someone who has never been drafted wears the first team's colors.
export function buildGolfers({ roster, drafts, history, stats, ids = TEAM_IDS }) {
  const byYear = [...(drafts || [])].sort((a, b) => Number(b.year) - Number(a.year));
  return (roster || []).filter(p => p.name).map(p => {
    const teams = byYear.map(d => d.assignments?.[p.name]).filter(t => TEAM_IDS.includes(t));
    const team = teams.find(t => ids.includes(t)) || teams[0] || ids[0];
    const titles = (history || []).filter(h => wonTitle(h, p.name, drafts)).map(h => h.year).sort();
    const st = stats?.[p.name];
    return {
      name: p.name, team, handicap: p.handicap ?? "", photo: p.photoURL || "", nickname: p.nickname || "",
      home: p.hometown || "", club: p.favoriteClub || "", strengths: p.strengths || "", weaknesses: p.weaknesses || "", best: p.bestPartOfGame || "",
      record: st ? `${st.matchWins}W ${st.matchTies}T ${st.matchLosses}L` : "", titles: titles.join(", "),
    };
  });
}

// Best net round per person. Rounds are ranked by net score, then gross.
export function leaderboard(rounds, place) {
  const best = {};
  (rounds || []).filter(r => r.place === place && Number.isFinite(netToPar(r))).forEach(r => {
    const who = r.playedBy || r.golfer;
    const cur = best[who];
    if (!cur || netToPar(r) < netToPar(cur) || (netToPar(r) === netToPar(cur) && r.gross < cur.gross)) best[who] = r;
  });
  return Object.values(best).sort((a, b) => netToPar(a) - netToPar(b) || a.gross - b.gross);
}

// Average of each side's best rounds, so the bigger group has no advantage.
export function teamRace(board, teamOf, ids = TEAM_IDS) {
  const avg = (team) => {
    const list = board.filter(r => (teamOf(r.playedBy) || r.team) === team).map(netToPar);
    return list.length ? { players: list.length, score: Math.round(list.reduce((a, b) => a + b, 0) / list.length * 10) / 10 } : { players: 0, score: null };
  };
  return Object.fromEntries(ids.map(id => [id, avg(id)]));
}

// A finished round in the shape the database accepts. A handicap stroke comes off when it covers the hole.
export function makeRound({ place, golfer, strokes, year, now = new Date() }) {
  const handicap = Math.max(0, Math.min(36, Math.round(Number(golfer.handicap)) || 0));
  const nets = strokes.map((s, i) => s - Math.floor(handicap / 18) - (handicap % 18 >= place.index[i] ? 1 : 0)), sum = (a) => a.reduce((x, y) => x + y, 0);
  return {
    id: `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 8)}`, place: place.id, golfer: golfer.name, team: golfer.team, hcp: handicap,
    course: "short", ranked: false, holes: place.holes, strokes, nets, par: place.par, gross: sum(strokes), net: sum(nets), year: Number(year) || now.getFullYear(), playedAt: now.toISOString(),
  };
}

// src/lib/golf.js
// Helpers for the in-app golf game: who can be played, and how rounds are ranked.
import { TEAM_IDS, wonTitle } from "./teams";

export const COURSES = [
  { id: "all", label: "18 holes" },
  { id: "front", label: "Front 9" },
  { id: "back", label: "Back 9" },
];

export const toPar = (n) => (n === 0 ? "E" : n > 0 ? `+${n}` : `${n}`);
export const netToPar = (r) => Number(r.net) - Number(r.par);

// Everyone on the roster becomes a golfer, on the team they were last drafted to.
// `ids` are this year's teams; an older team is only used if they were never on one of those.
export function buildGolfers({ roster, drafts, history, stats, ids = TEAM_IDS }) {
  const byYear = [...(drafts || [])].sort((a, b) => Number(b.year) - Number(a.year));
  return (roster || []).filter(p => p.name).map(p => {
    const teams = byYear.map(d => d.assignments?.[p.name]).filter(t => TEAM_IDS.includes(t));
    const team = teams.find(t => ids.includes(t)) || teams[0];
    if (!team) return null;
    const titles = (history || []).filter(h => wonTitle(h, p.name, drafts)).map(h => h.year).sort();
    const st = stats?.[p.name];
    return {
      name: p.name, team, handicap: p.handicap ?? "", photo: p.photoURL || "", nickname: p.nickname || "",
      home: p.hometown || "", club: p.favoriteClub || "", strengths: p.strengths || "", weaknesses: p.weaknesses || "", best: p.bestPartOfGame || "",
      record: st ? `${st.matchWins}W ${st.matchTies}T ${st.matchLosses}L` : "", titles: titles.join(", "),
    };
  }).filter(Boolean);
}

// Best net round per person. Rounds are ranked by net score, then gross.
export function leaderboard(rounds, course) {
  const best = {};
  (rounds || []).filter(r => r.course === course && r.ranked !== false && Number.isFinite(netToPar(r))).forEach(r => {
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

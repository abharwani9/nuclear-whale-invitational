// src/lib/golf.js
// Helpers for the in-app golf game: who can be played, and how rounds are ranked.
import { TEAM_IDS, wonTitle } from "./teams";
import { handicapOf } from "./odds";
import { perksOf } from "./perks";

// The courses you can play. Their holes are in golf3d/courses.js, which loads with the game.
export const PLACES = [
  { id: "owls", name: "Owl's Nest", note: "Thornton, NH", par: 72, yards: 6447 }, { id: "lochmere", name: "Lochmere", note: "Tilton, NH", par: 72, yards: 6428 },
  { id: "geneva", name: "Grand Geneva", note: "The Brute, WI", par: 72, yards: 6564 }, { id: "wintonbury", name: "Wintonbury Hills", note: "Bloomfield, CT", par: 70, yards: 6283 },
  { id: "pebble", name: "Pebble Beach", note: "California", par: 72, yards: 6828 }, { id: "augusta", name: "Augusta National", note: "Georgia", par: 72, yards: 6365 },
  { id: "standrews", name: "St Andrews", note: "Old Course, Scotland", par: 72, yards: 6376 },
];
export const ROUNDS = [{ id: "all", label: "18 holes" }, { id: "front", label: "Front 9" }, { id: "back", label: "Back 9" }];

export const toPar = (n) => (n === 0 ? "E" : n > 0 ? `+${n}` : `${n}`);
export const netToPar = (r) => Number(r.net) - Number(r.par);

// The team whose shirt a player wears: the one they were last drafted to.
// `ids` are this year's teams; an older team is only used if they were never on one of those.
// Someone who has never been drafted wears the first team's colors.
export function shirtTeam(name, drafts, ids = TEAM_IDS) {
  const teams = [...(drafts || [])].sort((a, b) => Number(b.year) - Number(a.year)).map(d => d.assignments?.[name]).filter(t => TEAM_IDS.includes(t));
  return teams.find(t => ids.includes(t)) || teams[0] || ids[0];
}

// Everyone on the roster becomes a golfer.
export function buildGolfers({ roster, drafts, history, stats, ids = TEAM_IDS }) {
  return (roster || []).filter(p => p.name).map(p => {
    const titles = (history || []).filter(h => wonTitle(h, p.name, drafts)).map(h => h.year).sort();
    const st = stats?.[p.name];
    return {
      name: p.name, team: shirtTeam(p.name, drafts, ids), handicap: handicapOf(p.name, roster), perks: perksOf(p.name, p.golf), look: p.golf?.look || null, photo: p.photoURL || "", nickname: p.nickname || "",
      home: p.hometown || "", club: p.favoriteClub || "", strengths: p.strengths || "", weaknesses: p.weaknesses || "", best: p.bestPartOfGame || "",
      record: st ? `${st.matchWins}W ${st.matchTies}T ${st.matchLosses}L` : "", titles: titles.join(", "),
    };
  });
}

// Best net round per person on one course, for 18 holes, the front 9 or the back 9. Rounds are ranked by net score, then gross.
export function leaderboard(rounds, place, course) {
  const best = {};
  (rounds || []).filter(r => r.place === place && r.course === course && r.ranked !== false && Number.isFinite(netToPar(r))).forEach(r => {
    const who = r.playedBy || r.golfer;
    const cur = best[who];
    if (!cur || netToPar(r) < netToPar(cur) || (netToPar(r) === netToPar(cur) && r.gross < cur.gross)) best[who] = r;
  });
  return Object.values(best).sort((a, b) => netToPar(a) - netToPar(b) || a.gross - b.gross);
}

// Each side's average gross and net, from its players' best rounds, so the bigger group has no advantage.
export function teamRace(board, teamOf, ids = TEAM_IDS) {
  const avg = (team) => {
    const list = board.filter(r => (teamOf(r.playedBy) || r.team) === team), mean = (key) => list.length ? Math.round(list.reduce((sum, r) => sum + Number(r[key]), 0) / list.length * 10) / 10 : null;
    return { players: list.length, gross: mean("gross"), net: mean("net") };
  };
  return Object.fromEntries(ids.map(id => [id, avg(id)]));
}

// Shots a handicap gives back on each hole, spread by the scorecard's handicap ratings.
export const shotsBack = (handicap, index) => { const h = Math.round(handicap); return Math.floor(h / 18) + (h % 18 >= index ? 1 : 0); };

// A finished round in the shape the database accepts. card is the holes played: [{ n, par, index }].
export function makeRound({ place, card, golfer, strokes, year, now = new Date() }) {
  const handicap = Math.max(0, Math.min(36, Math.round(Number(golfer.handicap)) || 0)), sum = (a) => a.reduce((x, y) => x + y, 0);
  const nets = strokes.map((s, i) => s - shotsBack(handicap, card[i].index)), size = strokes.length, course = size === 18 ? "all" : size === 9 ? (card[0].n === 1 ? "front" : "back") : "short";
  return {
    id: `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 8)}`, place: place.id, golfer: golfer.name, team: golfer.team, hcp: handicap,
    course, ranked: course !== "short", holes: card.map(c => c.n), strokes, nets, par: sum(card.map(c => c.par)), gross: sum(strokes), net: sum(nets), year: Number(year) || now.getFullYear(), playedAt: now.toISOString(),
  };
}

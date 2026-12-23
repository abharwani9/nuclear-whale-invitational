// src/lib/golf.js
// Helpers for the in-app golf game: who can be played, and how rounds are ranked.
import { TEAM_IDS, wonTitle } from "./teams";

// The courses you can play. "holes" are the ones built so far. Only 9 and 18 hole rounds go on a leaderboard.
export const PLACES = [
  { id: "owls", name: "Owl's Nest", note: "Hole 6 is ready, the rest is on the way", holes: [6], pars: [4], index: [11] },
];
export const ROUNDS = [{ id: "all", label: "18 holes" }, { id: "front", label: "Front 9" }, { id: "back", label: "Back 9" }];

// What players see when they pick a golfer: [powerup, what it does].
const POWERS = {
  "akash bharwani": ["Glamour Muscles", "One huge drive"], "james curtis": ["Big Dawg", "Random drives go up to 400 yards"], "john hickey": ["Good at Golf", "No powerup needed"],
  "chris vargas": ["Cart Whip", "A better lie after a bad shot"], "patrick mcglew": ["Transfusion", "A drink steadies the next shot"], "francis sirois": ["Quick Draw", "A chance to chip in"],
  "matt sirois": ["Sunday Tiger", "Every shot is a hole in one, solo only"], "will sirois": ["Clinic", "One long putt made easy"], "chuck curtis": ["Mulligan", "One do-over"],
  "jimmy lawless": ["Mr. Consistent", "Dead straight, 100 yards, every club"], "josh pritchard": ["Foot Wedge", "Nudges the ball out of trouble"], "greg domico": ["Flop Shot", "Stops dead on the green"],
  "curt chapin": ["Boat Day", "Skips off the water once"], "spencer ritchie": ["Cart Path Bounce", "50 extra yards off the path"], "matt mcisaac": ["Tomahawk", "A low shot that cuts through wind"], "baby bharwani": ["Poppin' Bottles", "A random big boost"],
};
export const powerOf = (name) => POWERS[String(name || "").trim().toLowerCase()];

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
  const size = place.holes.length, course = size === 18 ? "all" : size === 9 ? (place.holes[0] === 1 ? "front" : "back") : "short";
  return {
    id: `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 8)}`, place: place.id, golfer: golfer.name, team: golfer.team, hcp: handicap,
    course, ranked: course !== "short", holes: place.holes, strokes, nets, par: sum(place.pars), gross: sum(strokes), net: sum(nets), year: Number(year) || now.getFullYear(), playedAt: now.toISOString(),
  };
}

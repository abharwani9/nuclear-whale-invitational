// src/lib/pairing.js
// Setting up matches by tapping players. Pure helpers: no React, no Firebase.
import { TEAM_IDS, matchPlayers, matchSides, names, withResult } from "./teams";

export const SCRAMBLE_PARTS = [["Front 9", 2], ["Back 9", 2], ["18-Holes", 4]];

const count = (picked, id) => names(picked[id]).length;
export const pickedTeams = (picked) => TEAM_IDS.filter(id => count(picked, id));

// Tap to add a player, tap again to take them out. `size` is players a side, `teams` how many teams meet.
export function tapPlayer(picked, id, name, { size, teams }) {
  const list = names(picked[id]);
  if (list.includes(name)) return { ...picked, [id]: list.filter(n => n !== name) };
  if (!canPick(picked, id, { size, teams })) return picked;
  return { ...picked, [id]: [...list, name] };
}
export const canPick = (picked, id, { size, teams }) => {
  const n = count(picked, id);
  if (!n) return pickedTeams(picked).length < teams;
  return n < size;
};
// Drops anyone who has since moved team or been put in another match.
export const stillFree = (picked, isFree) => Object.fromEntries(TEAM_IDS.map(id => [id, names(picked[id]).filter(n => isFree(id, n))]).filter(([, list]) => list.length));
export const uneven = (picked) => new Set(pickedTeams(picked).map(id => count(picked, id))).size > 1;

// What a match stores for its players: only the teams that play, always two spots.
export const toSides = (picked) => Object.fromEntries(pickedTeams(picked).map(id => { const l = names(picked[id]); return [id, l.length < 2 ? [...l, ""] : l]; }));
export const sameTeams = (m, picked) => matchSides(m).join() === pickedTeams(picked).join();
// The same match with other players. If different teams meet, the old result no longer fits.
export function withPlayers(m, picked) {
  const rest = { ...m };
  TEAM_IDS.forEach(id => delete rest[id]);
  const next = { ...rest, ...toSides(picked) };
  return sameTeams(m, picked) ? next : withResult(next, null);
}

// A round's matches in saved order. The three rows of one 9-9-18 scramble are one entry.
export function entriesOf(matchups) {
  const entries = [];
  (matchups || []).forEach((m, index) => {
    const group = m.scrambleGroup && entries.find(e => e.group === m.scrambleGroup);
    if (group) group.rows.push({ m, index });
    else entries.push({ group: m.scrambleGroup || null, key: m.scrambleGroup || m.id || `i${index}`, name: m.competitionName || "", rows: [{ m, index }] });
  });
  return entries;
}
// The same entries by match type, in the order the types are listed.
export function byFormat(matchups, competitions) {
  const order = [...(competitions || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(c => c.name), out = {};
  entriesOf(matchups).forEach(e => { (out[e.name] ||= []).push(e); });
  const place = (n) => { const i = order.indexOf(n); return i < 0 ? 999 : i; };
  return Object.keys(out).sort((a, b) => place(a) - place(b)).map(name => ({ name, entries: out[name] }));
}
export const usedIn = (entries) => new Set(entries.flatMap(e => matchPlayers(e.rows[0].m)));

// The rows to save for one new match. `points` is keyed by scramble part, or "" for an ordinary match.
export function newRows({ picked, comp, points = {}, newId }) {
  const base = (label, fallback) => ({ id: newId(), ...toSides(picked), winner: null, competitionName: comp?.name || "", pointsWorth: points[label] || fallback });
  if (!comp?.isScramble) return [base("", "")];
  const scrambleGroup = `sg_${newId()}`;
  return SCRAMBLE_PARTS.map(([label, worth]) => ({ ...base(label, worth), scrambleGroup, subLabel: label }));
}

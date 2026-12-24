// src/lib/myday.js
// One player's matches: what's next, what's later and how they've done. Pure helpers: no React, no Firebase.
import { TEAM_IDS, matchSides, names, outcome, round1, sideOf, sidePoints } from "./teams";

export const minutes = (t) => { const m = String(t || "").match(/(\d+):(\d+)\s*([ap])?/i); if (!m) return 0; const h = Number(m[1]), p = (m[3] || "").toLowerCase(); return (p ? (h % 12) + (p === "p" ? 12 : 0) : h) * 60 + Number(m[2]); };

// Tee times live in the Schedule. The event that names the round wins; otherwise the day's only tee-off is used.
export function teeOff(round, schedule, scheduleDays) {
  const tees = (schedule || []).filter(e => /\btee\b/i.test(e.event || "")), name = (round.name || "").trim().toLowerCase();
  const named = name && tees.filter(e => new RegExp(`(^|\\W)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\W|$)`).test(e.event.toLowerCase()));
  if (named?.length === 1) return named[0];
  const day = (scheduleDays || [])[Number((round.day || "").match(/\d+/)?.[0]) - 1], that = tees.filter(e => day && e.day === day);
  return that.length === 1 ? that[0] : null;
}

// ptsOf(m) is what a match is worth. A 9-9-18 scramble is three results but one match to play.
export function myDay({ me, rounds, schedule, scheduleDays, ptsOf }) {
  const list = [], record = { w: 0, l: 0, t: 0 }; let points = 0;
  [...(rounds || [])].filter(r => r.type !== "segment").sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).forEach(round => (round.matchups || []).forEach((m, i) => {
    const side = sideOf(m, me); if (!side) return;
    const group = m.scrambleGroup && list.find(x => x.group === m.scrambleGroup), pts = ptsOf(m), o = outcome(m, side);
    const entry = group || { key: m.id || `${round.id}-${i}`, group: m.scrambleGroup || null, round, format: m.competitionName || "", tee: teeOff(round, schedule, scheduleDays), partners: names(m[side]).filter(n => n !== me), against: matchSides(m).filter(id => id !== side && TEAM_IDS.includes(id)).map(id => ({ id, names: names(m[id]) })), worth: 0, won: 0, results: [], left: 0 };
    if (!group) list.push(entry);
    entry.worth = round1(entry.worth + pts);
    if (!o) { entry.left++; return; }
    const got = sidePoints(m, side, pts); entry.won = round1(entry.won + got); points = round1(points + got); entry.results.push({ label: m.subLabel || "", outcome: o }); record[o === "win" ? "w" : o === "tie" ? "t" : "l"]++;
  }));
  const open = list.filter(x => x.left);
  return { next: open[0] || null, later: open.slice(1), finished: list.filter(x => !x.left), record, points, any: list.length > 0 };
}

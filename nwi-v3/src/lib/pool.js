// src/lib/pool.js
// Hole-in-one pool math, shared by the players' page and admin. No React, no Firebase.
// Every year is its own pot: the players in it times that year's buy-in. An ace wins every pot the player bought
// into that nobody has won yet. Skipped a year? You can buy into it later, until someone wins it.
const sum = (list) => list.reduce((a, b) => a + b, 0);
export const isIn = (e, name) => (e?.optedIn || []).includes(name);
export const potOf = (e) => (e?.optedIn || []).length * Number(e?.buyIn || 0);
const lateFor = (e, name) => (e?.late || []).find(l => l.name === name);

export function readPool(entries, winners, currentYear) {
  const years = [...(entries || [])].sort((a, b) => Number(b.year) - Number(a.year)), won = new Set((winners || []).flatMap(w => (w.yearsWon || []).map(Number)));
  const isWon = (year) => won.has(Number(year)), put = sum(years.map(potOf)), paid = sum((winners || []).map(w => Number(w.amount || 0)));
  const skipped = (name) => years.filter(e => Number(e.year) < Number(currentYear) && Number(e.buyIn) > 0 && !isIn(e, name) && !isWon(e.year)).reverse();
  return {
    years, isWon, skipped, put, paid, total: put - paid,
    couldWin: (name, upTo = Infinity) => sum(years.filter(e => isIn(e, name) && !isWon(e.year) && Number(e.year) <= Number(upTo)).map(potOf)),
    boughtIn: (name) => sum(years.filter(e => isIn(e, name)).map(e => Number(e.buyIn || 0))),
    owes: (name) => sum(skipped(name).map(e => Number(e.buyIn))),
    // What buying every skipped year would add: those pots, plus the player's own late money.
    adds: (name) => sum(skipped(name).map(e => potOf(e) + Number(e.buyIn))),
  };
}

const withPlayers = (e, optedIn, late) => { const { late: _old, ...rest } = e; return { ...rest, optedIn, contributions: optedIn.length * Number(e.buyIn || 0), ...(late.length ? { late } : {}) }; };
// Buys a player into skipped years. `at` is when they paid, so an earlier win can't reach back and claim those years.
export const catchUp = (entries, name, years, at) => entries.map(e => (years.map(Number).includes(Number(e.year)) && !isIn(e, name) ? withPlayers(e, [...(e.optedIn || []), name], [...(e.late || []), { name, at }]) : e));
export const takeOut = (e, name) => withPlayers(e, (e.optedIn || []).filter(n => n !== name), (e.late || []).filter(l => l.name !== name));

// Replays the recorded wins in order, so payouts always match who is in each year.
export function settle(entries, winners) {
  const gone = new Set();
  return (winners || []).map(w => {
    const mine = entries.filter(e => { const late = lateFor(e, w.name); return isIn(e, w.name) && potOf(e) > 0 && !gone.has(Number(e.year)) && Number(e.year) <= Number(w.year) && (!late || (w.at || "") > late.at); });
    mine.forEach(e => gone.add(Number(e.year)));
    return { ...w, yearsWon: mine.map(e => Number(e.year)), amount: sum(mine.map(potOf)) };
  });
}

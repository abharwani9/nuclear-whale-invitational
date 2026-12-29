// src/golf3d/quirks.js
// What powerups, traits and drinks do to a round. The round (r) is plain data, so it can be saved after every shot.
import { HOLE, clamp, pathAt, surfaceAt } from "./hole";
import { CLUBS, cleanLie, holeInOne, pathBounce, skillsFor, skipWater, stopAt, swing } from "./physics";
import { POWERUPS } from "../lib/perks";

const far = (a) => Math.hypot(HOLE.pin.x - a.x, HOLE.pin.y - a.y);
export const CART_PASSES = 0.38; // how often the cart girl drives past
const CHIP_IN = 0.13; // a round has about 15 shots from close range, so this averages two chip-ins
export const HUGE = 360; // yards to expect from Glamour Muscles
export const scaresGoose = (perks) => perks.power === "quickdraw" || perks.traits.includes("holster");
// Where the ball ends up once the goose is gone: always short grass. With none in reach, no goose turns up.
export function gooseSpot(from) {
  const mown = (p) => p && ["fairway", "fringe"].includes(surfaceAt(p.x, p.y)), to = cleanLie(from, 40); if (!mown(to)) return null;
  const d = Math.hypot(to.x - from.x, to.y - from.y) || 1, deeper = { x: to.x + (to.x - from.x) / d * 2, y: to.y + (to.y - from.y) / d * 2 };
  return mown(deeper) ? deeper : to; // clear of the edge, so it looks as good as it is
}

// About how many strokes a round each powerup and trait saves (minus) or costs, measured by playing thousands of holes.
const WORTH = { vibes: 20, slicer: 5, bigdawg: 1, hungover: 1, rough: 2, bad: 2, tiger: -5, quickdraw: -2, chipin: -3, nodriver: -2, consistent: -11 };
// A golfer's skills for the round, evened out so a strong powerup doesn't beat a better handicap.
export const skillsOf = (handicap, perks) => skillsFor(handicap, { reach: perks.reach || 0, edge: -[perks.power, ...perks.traits].reduce((n, id) => n + (WORTH[id] || 0), 0) });

// shirt is the team picked for this round, or "" for the golfer's own shirt.
export const newRound = ({ place, length, holes, golfer, shirt = "", perks, random = Math.random }) => ({
  v: 2, place, length, holes, golfer, shirt, i: 0, strokes: [], cur: null, left: 1, used: false, drinks: 0, fx: null, hurt: false, sway: 0, distracted: 0, threeAt: -9,
  lost: perks.traits.includes("nodriver") ? ["DR"] : [], cart: 1 + (random() < 0.5 ? 1 : 0),
});
// Called as each hole starts. A powerup you use comes back once, at the turn.
export function startHole(r) { if (r.cur) return; if (r.i === 9) r.left = 1; r.cur = { x: 0, y: 0, lie: "tee", n: 0, putts: 0, prev: null, toured: false }; }

export const hasClub = (r, i) => !r.lost.includes(CLUBS[i].id);
export function nearestClub(r, i, step = 1) { for (let k = 0; k < CLUBS.length; k++) { const at = (i + step * k + CLUBS.length * 9) % CLUBS.length; if (hasClub(r, at)) return at; } return i; }

// The club the caddie hands over. With that one lost, it's the next one along, but never a putter for a full shot.
export function caddie(r, i) { const at = nearestClub(r, i), putter = CLUBS.length - 1; return at === putter && i !== putter ? nearestClub(r, i, -1) : at; }

// The powerup button: null when there is nothing to press right now.
export function powerButton(r, perks, { lie, club, from }) {
  const p = POWERUPS[perks.power]; if (!p || p.use !== "tap" || r.left < 1) return null;
  const putt = club.id === "PT", ok = { drive: lie === "tee" && HOLE.par > 3 && !putt, trouble: ["rough", "bunker"].includes(lie), putt, after: !!r.cur.prev, short: !putt && lie !== "tee" && far(from) <= 90, full: !putt }[p.when];
  return ok ? { name: p.name, text: p.text, now: p.when === "after" || p.when === "trouble" } : null;
}
export function spend(r) { r.left -= 1; r.used = true; }

function mods(r, perks, { lie, club, power, armed, lefty, random }) {
  const has = (t) => perks.traits.includes(t), putt = club.id === "PT", drive = lie === "tee" && HOLE.par > 3, m = { power: 1, wild: 1, slice: 0, mishit: 1, putt: 1, low: false, side: lefty ? -1 : 1 }, notes = [], times = (k, v) => { m[k] *= v; };
  if (r.fx && !putt) { times("power", r.fx.power); times("wild", r.fx.wild); }
  if (r.hurt) times("power", 0.9);
  if (has("hungover") && r.i < 3 && !r.drinks) { times("wild", 1.45); times("putt", 1.5); times("power", 0.95); }
  if (has("rough") && lie === "rough") { times("power", 0.82); times("wild", 1.7); times("mishit", 1.8); }
  if (has("tight") && r.holes.length - r.i <= 3) { times("wild", 1.5); times("putt", 1.7); }
  if (has("worse") && r.used) { times("wild", 1.35); times("putt", 1.35); }
  if (has("bad")) { times("wild", 1.3); times("putt", 1.25); times("mishit", 1.3); }
  if (has("threeputt") && r.threeAt === r.i - 1) times("putt", 2.4);
  if (r.distracted > 0) { times("wild", 1.7); times("putt", 1.7); notes.push(["Distracted", "Still looking at the cart girl."]); }
  let sour = false;
  if (perks.power === "vibes") {
    sour = random() < 0.45;
    if (sour) { times("wild", 2); times("power", 0.92); times("mishit", 1.6); times("putt", 2.4); notes.push(["Bad vibes", "That one was never going well."]); }
    else { times("wild", 0.5); times("mishit", 0.25); times("putt", 0.5); notes.push(["Good vibes", ""]); }
  }
  if (has("slicer") && !putt && (perks.power !== "vibes" || sour) && random() < 0.72) { m.slice = 4 + random() * 9; if (m.slice > 9) notes.push(["Hard slice!", `It bends hard ${lefty ? "left" : "right"}.`]); }
  if (has("injury") && !r.hurt && !putt && random() < 0.03) { r.hurt = true; times("power", 0.9); notes.push(["Tweaked something", "10% less power from here on."]); }
  if (perks.power === "bigdawg" && drive && club.id === "DR" && random() < 0.35) { m.yards = 320 + random() * 80; times("mishit", 0); notes.push(["BIG DAWG!", "Get out of the way."]); }
  if (perks.power === "bottles" && !putt && power > 0.8 && random() < 0.25) { times("power", 1.15 + random() * 0.25); times("wild", 0.7); notes.push(["Poppin' Bottles!", "A big boost out of nowhere."]); }
  if (armed && perks.power === "muscles") { m.yards = 340 + random() * 40; times("wild", 0.5); times("mishit", 0); m.slice = 0; notes.unshift(["Glamour Muscles", "Suns out. Guns out."]); }
  if (armed && perks.power === "tomahawk") { m.low = true; times("wild", 0.5); times("mishit", 0.3); notes.unshift(["Tomahawk!", "Under the wind."]); }
  return { m, notes };
}

// Works out one shot, with whatever the golfer brings to it. Changes r for anything used up.
export function takeShot(r, perks, { from, lie, club, aim, power, full = 1, hint, miss, skills, wind, armed = false, lefty = false, random = Math.random }) {
  const putt = club.id === "PT", real = power * full, d = far(from), first = r.i === 0 && r.cur.n === 0;
  if (armed) spend(r);
  if (r.distracted > 0 && !putt) r.distracted -= 1;
  if (r.sway > 0 && !putt) r.sway -= 1;
  if (perks.power === "tiger" && first) return { shot: holeInOne({ from, club }), notes: [["Sunday Tiger", ""]], toPin: true };
  if (armed && perks.power === "clinic") return { shot: holeInOne({ from, club }), notes: [["Clinic", "Never in doubt."]], toPin: true };
  if (perks.power === "chipin" && !putt && lie !== "tee" && d < 40 && random() < CHIP_IN) return { shot: holeInOne({ from, club }), notes: [["Chip Magnet!", "Pulled straight into the cup."]], toPin: true };
  if (r.drinks >= 4 && !putt && random() < 0.06) return { shot: { path: [{ ...from, z: 0 }], events: [], final: { ...from }, surface: lie, holed: false, whiff: true, time: 0.6 }, notes: [["Swing and a miss!", "Too many transfusions. The ball never moved."]] };
  if (perks.power === "consistent" && !putt) return { shot: stopAt({ from, aim, yards: Math.max(3, 100 * Math.min(1, real / 0.97)) }), notes: real > 0.95 ? [["Mr. Consistent", "100 yards. Dead straight."]] : [] };
  if (armed && perks.power === "flop") return { shot: stopAt({ from, aim, yards: clamp(hint ? d * power / hint : 90 * power, 2, 95), high: 0.55 }), notes: [["Flop Shot", "Up, down, dead."]] };

  const { m, notes } = mods(r, perks, { lie, club, power, armed, lefty, random });
  // A huge drive goes the full distance and clears the trees, unless the player clearly meant to hit it soft.
  if (m.yards) { m.power = m.yards / Math.max(1, skills.drive * 0.93 * club.share) / 1.09; m.over = true; }
  let shot = swing({ from, lie, club, aim, power: m.yards && real > 0.5 ? 1 : Math.max(0.01, real), miss: m.yards ? miss * 0.4 : miss, skills, wind, random, mods: m });
  if (perks.power === "boatday" && shot.surface === "water") { const skip = skipWater(shot, from); if (skip) { shot = skip; if (perks.traits.includes("sealegs")) r.sway = 2; notes.unshift(["Boat Day!", "Skipped it right across."]); } }
  if (perks.power === "cartpath" && lie === "tee" && HOLE.par > 3 && !shot.kind && !["water", "out"].includes(shot.surface) && (Math.abs(shot.final.x - pathAt(shot.final.y)) < 7 || random() < 0.35)) { const hop = pathBounce(shot); if (hop) { shot = hop; notes.unshift(["Cart Path Bounce!", "50 extra yards."]); } }
  if (r.fx && !putt) { r.fx.left -= 1; if (r.fx.left <= 0) r.fx = null; }
  return { shot, notes };
}

// Cart Whip and Foot Wedge: a better lie, no stroke.
export const betterLie = (perks, from) => cleanLie(from, perks.power === "cartwhip" ? 30 : 14);

// Picking up counts as double par, or one more than the shots already taken if that is worse.
export const pickUpScore = (n) => Math.max(HOLE.par * 2, n + 1);
// Anyone can give up once they have used up par. Some never even need to tee off.
export const mayPickUp = (perks, n) => n >= HOLE.par || perks.traits.includes("pickup");

export function endHole(r, perks, n) {
  const over = n - HOLE.par, notes = [];
  if (r.cur.putts >= 3) { r.threeAt = r.i; if (perks.traits.includes("threeputt")) notes.push("The three-putt demons are awake."); }
  if (over >= 2 && perks.traits.includes("clubthrower")) { const can = CLUBS.filter((c, i) => c.id !== "PT" && hasClub(r, i)); if (can.length > 3) { const gone = can[Math.floor(Math.random() * can.length)]; r.lost.push(gone.id); notes.push(`Threw the ${gone.name}. It's gone for the round.`); } }
  if (r.i === 0 && n === 1 && perks.traits.includes("nwi")) notes.push("\"I haven't played golf since the last NWI.\"");
  r.strokes.push(n); r.i += 1; r.cur = null; return notes;
}

/* ---------- cart girl ---------- */
export function cartComes(r) { return r.i >= r.cart && r.i < r.holes.length - 1; }
export function cartVisit(r, perks, random = Math.random) {
  r.cart = r.i + 2 + (random() < 0.5 ? 1 : 0); const skipped = random() < CART_PASSES; if (perks.traits.includes("distracted")) r.distracted = 3; return skipped;
}
export const CART_LINES = ["The beverage cart just rolled up.", "Cindy is waving a tray of little bottles.", "The cart girl pulled up. Free transfusions."];
export const MENUS = {
  any: [["Single transfusion", 1], ["Double transfusion", 2], ["Pass", 0]], steady: [["Single transfusion", 1], ["Double transfusion", 2], ["Pass", 0]], double: [["Single transfusion (x2)", 2], ["Double transfusion (x4)", 4], ["Pass", 0]],
  big: [["Double transfusion", 2], ["Quadruple transfusion", 4]], dry: [["Water", "Hydrated and annoyingly responsible."], ["Non-alcoholic beer", "Tastes like nothing."]], milk: [["Milk", "Burped and ready to go."]],
};
export function drink(r, perks, [label, n], random = Math.random) {
  if (typeof n === "string") return [label, n]; if (!n) return ["No thanks", "Wise, or a mistake."];
  const cured = perks.traits.includes("hungover") && r.i < 3 && !r.drinks, luck = perks.drinks === "steady" ? 0.5 : random(), big = n > 1; let fx, msg; r.drinks += n;
  if (luck < 0.45) { fx = { left: 4, power: 1.05, wild: 1.3 }; msg = ["Liquid courage", "More power, faster marker, looser aim for a few swings."]; }
  else if (luck < 0.75) { fx = { left: 4, power: 1, wild: 0.7 }; msg = ["Smooth as silk", "Steadier hands for a few swings."]; }
  else { fx = { left: 3, power: 1.1, wild: 1.6 }; msg = ["Hot wheels", "Lots of power, a fast marker and wild aim for a few swings."]; }
  if (big) { const k = n === 2 ? 1.5 : 2.2; fx.left += n === 2 ? 2 : 4; fx.power = 1 + (fx.power - 1) * k; fx.wild = fx.wild < 1 ? fx.wild ** k : 1 + (fx.wild - 1) * k; msg[0] = `${n === 2 ? "Double!" : "Quadruple!"} ${msg[0]}`; }
  r.fx = fx; if (cured) msg[1] = `Hangover cured. ${msg[1]}`; return msg;
}

export const RAGE = [["FURIOUS", "Another perfect shot. Hates it."], ["Absolutely livid", "Pure strike. Wanted to suffer."], ["Pissed off", "Hit it too well again."], ["Seething", "\"Too good. Way too good.\""], ["Steam from the ears", "Flushed it, and knows it."]];
export const TRASH = ["\"Write that one down.\"", "\"You guys are playing for second.\"", "\"Did anybody film that?\"", "\"This course is too easy.\""];
export const CHEER = ["\"That one had character!\"", "\"Loving the walk today.\"", "\"The next one's going in.\"", "\"What a day to be out here.\""];

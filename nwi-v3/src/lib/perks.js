// src/lib/perks.js
// Golf game powerups (players see these), traits (players find out), and cart girl rules.
// secret is a powerup note only admin sees. DEFAULTS are the starting choices; whatever admin saves on a player replaces them.
// Admin > Players can change any of them. Those choices are saved on the player as golf: { power, traits, drinks, look }.

// use "tap" powerups have a button and work once on each nine; "auto" ones happen on their own.
export const POWERUPS = {
  none: { name: "Good at Golf", text: "No powerup needed", use: "none" },
  muscles: { name: "Glamour Muscles", text: "One huge drive", use: "tap", when: "drive" },
  bigdawg: { name: "Big Dawg", text: "Random drives go up to 400 yards", use: "auto" },
  cartwhip: { name: "Cart Whip", text: "A better lie after a bad shot", use: "tap", when: "trouble" },
  vibes: { name: "Vibes", text: "Every shot is either decent or terrible", use: "auto" },
  quickdraw: { name: "Quick Draw", text: "Scares off the goose for a better lie in the rough", use: "auto" },
  chipin: { name: "Chip Magnet", text: "A small chance to chip in from close range", use: "auto" },
  tiger: { name: "Sunday Tiger", text: "", secret: "Makes a hole in one on the first hole. Players don't see this.", use: "auto" },
  clinic: { name: "Clinic", text: "One long putt made easy", use: "tap", when: "putt" },
  mulligan: { name: "Mulligan", text: "One do-over", use: "tap", when: "after" },
  consistent: { name: "Mr. Consistent", text: "Dead straight, 100 yards, every club", use: "auto" },
  footwedge: { name: "Foot Wedge", text: "Nudges the ball out of trouble", use: "tap", when: "trouble" },
  flop: { name: "Flop Shot", text: "Stops dead on the green", use: "tap", when: "short" },
  boatday: { name: "Boat Day", text: "Always skips across water", use: "auto" },
  cartpath: { name: "Cart Path Bounce", text: "Drives off the path get 50 extra yards", use: "auto" },
  tomahawk: { name: "Tomahawk", text: "A low shot that cuts through wind", use: "tap", when: "full" },
  bottles: { name: "Poppin' Bottles", text: "A random big boost", use: "auto" },
};
export const TRAITS = {
  hungover: { name: "Hungover start", text: "First 3 holes: wilder shots and worse putting, until the cart girl brings a drink. A message tells players about the rough night" },
  slicer: { name: "Slices the ball", text: "About 7 in 10 full shots bend right (left if they're left-handed), some of them a lot" },
  nodriver: { name: "No driver in the bag", text: "Driver can't be picked all round" },
  rough: { name: "Bad from the rough", text: "From the rough: shorter, wilder and more mishits" },
  heroball: { name: "Aims at trouble", text: "Their aim keeps drifting toward the nearest water or bunker" },
  tight: { name: "Chokes at the end", text: "Last 3 holes: wilder shots and much harder putting" },
  worse: { name: "Falls apart after their powerup", text: "Once they press their powerup, every shot and putt is harder for the rest of the round", needs: "tap" },
  threeputt: { name: "Three-putt hangover", text: "After a three-putt, putting on the next hole is much harder" },
  bad: { name: "Bad at golf, happy anyway", text: "Every shot is a bit worse, but they say something cheerful after a bad one" },
  injury: { name: "Gets hurt mid-round", text: "Small chance on each shot of an injury that takes 10% off their power for the rest of the round" },
  distracted: { name: "Distracted by the cart girl", text: "The next 3 shots after she visits are wilder" },
  sealegs: { name: "Wobbly after a water skip", text: "After skipping one off the water, their aim sways for the next 2 shots", needs: "boatday" },
  clubthrower: { name: "Throws clubs", text: "A double bogey or worse costs them a random club for the rest of the round" },
  surf: { name: "Surfs out of water", text: "Plays from the water on a surfboard with no penalty" },
  holster: { name: "Shoots at geese", text: "Almost half the time in the rough, they scare off a goose and get a fairway lie. Already part of the Quick Draw powerup" },
  pickup: { name: "Can pick up anytime", text: "Can quit a hole from the first shot. Everyone else has to reach par first" },
  rage: { name: "Rages after good shots", text: "Just for laughs: loses it after a great shot" },
  treehug: { name: "Hugs trees", text: "Just for laughs: hugs any tree they hit" },
  limp: { name: "Limps on the green", text: "Just for laughs: hobbles to the ball" },
  trash: { name: "Talks trash", text: "Just for laughs: chirps after about half their good shots" },
  nap: { name: "Naps on hole 12", text: "Just for laughs: falls asleep on the 12th tee" },
  nwi: { name: "Hasn't played since the last NWI", text: "Just for laughs: says so after the first hole" },
};
// A trait that depends on a powerup does nothing without it. Returns what's missing, or "".
export const traitGap = (id, power) => { const need = TRAITS[id]?.needs; return need === "tap" && POWERUPS[power]?.use !== "tap" ? "Does nothing with this powerup, because it has no button to press" : need === "boatday" && power !== "boatday" ? "Only works with the Boat Day powerup" : ""; };
// How far they hit it. Shorter hitters are more accurate to make up for it, so scores still follow the handicap.
export const REACH = { "-1": "Short", 0: "Average", 1: "Long" };
export const DRINKS = { any: "Anything", double: "Everything is doubled", big: "Doubles or quadruples only", steady: "Drinks always steady them", dry: "Water or non-alcoholic beer", milk: "Milk only" };

const DEFAULTS = {
  "akash bharwani": ["muscles", ["injury", "limp"]], "james curtis": ["bigdawg", ["treehug"], "double"], "john hickey": ["none", ["rage"], "dry"], "chris vargas": ["cartwhip", ["hungover"], "big"],
  "patrick mcglew": ["vibes", ["slicer", "pickup"], "steady"], "francis sirois": ["quickdraw", ["nodriver", "surf"]], "matt sirois": ["tiger", ["nwi"]], "will sirois": ["clinic", []], "chuck curtis": ["mulligan", []],
  "jimmy lawless": ["consistent", []], "josh pritchard": ["footwedge", []], "greg domico": ["flop", [], "dry"], "curt chapin": ["boatday", []], "spencer ritchie": ["cartpath", []], "matt mcisaac": ["tomahawk", []], "baby bharwani": ["bottles", [], "milk"],
};
const SHORT = ["akash bharwani"];
const known = (list) => (Array.isArray(list) ? list : []).filter(t => TRAITS[t]);

export function perksOf(name, golf) {
  const id = String(name || "").trim().toLowerCase(), [power, traits, drinks] = DEFAULTS[id] || [];
  return { power: POWERUPS[golf?.power] ? golf.power : power || "", traits: Array.isArray(golf?.traits) ? known(golf.traits) : traits || [], drinks: DRINKS[golf?.drinks] ? golf.drinks : drinks || "any", reach: golf?.reach != null && REACH[golf.reach] ? Number(golf.reach) : SHORT.includes(id) ? -1 : 0 };
}

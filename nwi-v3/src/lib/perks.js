// src/lib/perks.js
// Golf game powerups (players see these), traits (players find out), and cart girl rules.
// Admin > Players can change any of them. Those choices are saved on the player as golf: { power, traits, drinks, look }.

// use "tap" powerups have a button and work once on each nine; "auto" ones happen on their own.
export const POWERUPS = {
  none: { name: "Good at Golf", text: "No powerup needed", use: "none" },
  muscles: { name: "Glamour Muscles", text: "One huge drive", use: "tap", when: "drive" },
  bigdawg: { name: "Big Dawg", text: "Random drives go up to 400 yards", use: "auto" },
  cartwhip: { name: "Cart Whip", text: "A better lie after a bad shot", use: "tap", when: "trouble" },
  vibes: { name: "Vibes", text: "Every shot is either decent or terrible", use: "auto" },
  quickdraw: { name: "Quick Draw", text: "A chance to chip in", use: "auto" },
  tiger: { name: "Sunday Tiger", text: "Aces the first hole, every time", use: "auto" },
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
  injury: "Can get hurt mid-round", limp: "Limps to the ball on the green", clubthrower: "May lose a club after a double bogey", treehug: "Hugs trees after hitting them",
  rage: "Rages after good shots", hungover: "Hungover for the first 3 holes", slicer: "Slices", nodriver: "Never hits driver", holster: "Shoots at geese", surf: "Plays out of water on a surfboard, no penalty",
  nwi: "\"I haven't played golf since the last NWI\"", heroball: "Aim drifts toward the risky line", trash: "Talks trash", worse: "Gets worse after using their powerup", distracted: "Distracted by the cart girl",
  rough: "Struggles in the rough", tight: "Tightens up on the last holes", sealegs: "Aim sways after a skip off the water", bad: "Bad overall, great attitude", threeputt: "A three-putt makes the next green harder", nap: "Naps around hole 12", pickup: "Can pick up anytime",
};
export const DRINKS = { any: "Anything", double: "Everything is doubled", big: "Doubles or quadruples only", steady: "Drinks always steady them", dry: "Water or non-alcoholic beer", milk: "Milk only" };

const DEFAULTS = {
  "akash bharwani": ["muscles", ["injury", "limp"]], "james curtis": ["bigdawg", ["treehug"], "double"], "john hickey": ["none", ["rage"], "dry"], "chris vargas": ["cartwhip", ["hungover"], "big"],
  "patrick mcglew": ["vibes", ["slicer", "pickup"], "steady"], "francis sirois": ["quickdraw", ["nodriver", "holster", "surf"]], "matt sirois": ["tiger", ["nwi"]], "will sirois": ["clinic", []], "chuck curtis": ["mulligan", []],
  "jimmy lawless": ["consistent", []], "josh pritchard": ["footwedge", []], "greg domico": ["flop", [], "dry"], "curt chapin": ["boatday", []], "spencer ritchie": ["cartpath", []], "matt mcisaac": ["tomahawk", []], "baby bharwani": ["bottles", [], "milk"],
};
const known = (list) => (Array.isArray(list) ? list : []).filter(t => TRAITS[t]);

export function perksOf(name, golf) {
  const [power, traits, drinks] = DEFAULTS[String(name || "").trim().toLowerCase()] || [];
  return { power: POWERUPS[golf?.power] ? golf.power : power || "", traits: Array.isArray(golf?.traits) ? known(golf.traits) : traits || [], drinks: DRINKS[golf?.drinks] ? golf.drinks : drinks || "any" };
}

// Reads lines like "James Curtis: clubthrower, treehug" and returns what to save for each player, on top of what they have.
export function readTraitList(text, roster) {
  const found = [], unknown = [];
  String(text || "").split(/\n/).map(l => l.trim()).filter(Boolean).forEach(line => {
    const [who, rest = ""] = line.split(":"), player = (roster || []).find(p => p.name.trim().toLowerCase() === who.trim().toLowerCase()), add = known(rest.split(",").map(t => t.trim().toLowerCase()));
    if (!player || !add.length) { unknown.push(line); return; }
    const now = perksOf(player.name, player.golf); found.push({ id: player.id, name: player.name, golf: { ...(player.golf || {}), traits: [...new Set([...now.traits, ...add])] } });
  });
  return { found, unknown };
}

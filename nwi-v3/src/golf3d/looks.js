// src/golf3d/looks.js
// How each golfer is modeled, taken from their profile photo. Shirts are the team color unless set here (Baby B.).
// hair: short, buzz, swept, bald. beard: stubble, short, full, mustache. build and arms are widths; 1 is average.
// Skin tones are set by eye: sampling the photo picked up beards and shadows.
const LOOKS = {
  "akash bharwani": { skin: "#b57d57", hair: "short", hairColor: "#15100d", beard: "stubble", build: 1.08, arms: 1.35, sleeveless: true },
  "baby bharwani": { skin: "#c08a62", hair: "bald", size: 0.55, build: 1.15, shirt: "#ffffff" },
  "chris vargas": { skin: "#c08a63", hat: "turban", hatColor: "#cbb27c", hairColor: "#17110e", beard: "full" },
  "chuck curtis": { skin: "#e0a98a", hair: "swept", hairColor: "#a5481c", beard: "short", build: 1.1 },
  "curt chapin": { skin: "#e3b397", hair: "buzz", hairColor: "#33241b" },
  "francis sirois": { skin: "#c98a5e", hair: "swept", hairColor: "#1d1510", beard: "stubble", build: 1.08, arms: 1.35 },
  "greg domico": { skin: "#cf9a78", hair: "short", hairColor: "#1b1512", hat: "cap", hatColor: "#f2f2ee", beard: "stubble", build: 1.06 },
  "james curtis": { skin: "#e0a98a", hair: "short", hairColor: "#9a4a22", hat: "backwards", hatColor: "#3c4a5c", beard: "short" },
  "jimmy lawless": { skin: "#d8a584", hair: "short", hairColor: "#2a1e17", hat: "cap", hatColor: "#f4f4f0", beard: "stubble" },
  "john hickey": { skin: "#dba98a", hair: "short", hairColor: "#6b4a30", hat: "cap", hatColor: "#3b4354", beard: "stubble" },
  "josh pritchard": { skin: "#e2b090", hair: "short", hairColor: "#6a4a2e", hat: "bucket", hatColor: "#b99f6b", glasses: true, build: 1.1 },
  "matt sirois": { skin: "#ddae90", hair: "swept", hairColor: "#1f1713", beard: "stubble" },
  "patrick mcglew": { skin: "#8a5638", hair: "short", hairColor: "#17120f", beard: "stubble", build: 1.24, lefty: true },
  "spencer ritchie": { skin: "#e0b193", hair: "short", hairColor: "#2b201a", hat: "fedora", hatColor: "#a89a80", beard: "mustache" },
  "will sirois": { skin: "#dcab8c", hair: "swept", hairColor: "#3a2d26", hat: "headband", hatColor: "#f4f4f0", beard: "short" },
};
const PLAIN = { skin: "#d9a583", hair: "short", hairColor: "#3d2a1e", hat: "cap" };
// custom is what admin chose in the player builder. It replaces the built-in look.
export const lookOf = (name, custom) => { const base = LOOKS[String(name || "").trim().toLowerCase()] || PLAIN; return { ...base, ...(custom || {}), who: String(name || "").trim().toLowerCase() }; }; // who keeps their face their own

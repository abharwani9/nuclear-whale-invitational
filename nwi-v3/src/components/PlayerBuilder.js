// src/components/PlayerBuilder.js
// Admin: how a player looks and plays in the golf game, with a live 3D preview. Saved on the player as golf.
import { useEffect, useRef, useState } from "react";
import { DRINKS, POWERUPS, REACH, TRAITS, perksOf, traitGap } from "../lib/perks";
import { lookOf } from "../golf3d/looks";

const SKIN = ["#f0c8ae", "#e3b397", "#dba98a", "#cf9a78", "#c08a62", "#b57d57", "#9a6642", "#8a5638", "#6b4028", "#4e2e1d"];
const HAIR = ["#15100d", "#2b201a", "#4a3222", "#6b4a30", "#8f6a42", "#c9a25e", "#e8c98a", "#a5481c", "#7d7f82", "#dcdcd8"];
const CLOTH = ["#ffffff", "#f4f4f0", "#cbb27c", "#b99f6b", "#3b4354", "#17191d", "#c22b2b", "#1f6fd0", "#1f9d55", "#ff5a1f"];
const PANTS = ["#dcd6c6", "#ffffff", "#8a8d92", "#3b4354", "#17191d", "#6b5236", "#c22b2b", "#1f6fd0"];
const EYES = ["#4a2f1d", "#7a5230", "#6b7a3a", "#3f7a4d", "#4b86b4", "#7d8b99"];
const STYLES = {
  face: { oval: "Oval", slim: "Slim", chiseled: "Chiseled", square: "Square jaw", long: "Long", heart: "Pointed chin", round: "Round" }, nose: { small: "Small", "": "Medium", large: "Large" }, brows: { "": "Normal", bushy: "Bushy" },
  hair: { buzz: "Buzz cut", short: "Short", crew: "Crew cut", parted: "Side part", swept: "Swept up", curly: "Curly", afro: "Afro", long: "Long", mullet: "Mullet", bun: "Man bun", receding: "Receding", balding: "Bald on top", bald: "Bald" },
  beard: { "": "None", stubble: "Stubble", short: "Short", goatee: "Goatee", full: "Full", long: "Long", mustache: "Mustache" },
  hat: { "": "None", cap: "Cap", backwards: "Backwards cap", visor: "Visor", bucket: "Bucket", beanie: "Beanie", fedora: "Fedora", headband: "Headband", turban: "Turban" },
  glasses: { "": "None", clear: "Glasses", sun: "Sunglasses" },
};
const TABS = { face: "Face & hair", clothes: "Clothes", body: "Body", play: "Powerup & traits" };
const label = { fontSize: 16, fontWeight: 700, margin: "14px 0 6px" };
const pill = (on) => ({ minHeight: 44, padding: "6px 14px", borderRadius: 10, border: `2px solid ${on ? "var(--gold)" : "rgba(var(--ink-rgb),0.18)"}`, background: on ? "rgba(var(--gold-rgb),0.14)" : "rgba(var(--ink-rgb),0.05)", color: "var(--text)", fontFamily: "inherit", fontSize: 16, fontWeight: 600, cursor: "pointer" });
const select = { width: "100%", minHeight: 46, borderRadius: 8, padding: "8px 12px", background: "var(--field)", color: "var(--text)", border: "1px solid rgba(var(--ink-rgb),0.2)", fontFamily: "inherit", fontSize: 16 };

const Pills = ({ name, list, value, onPick }) => <><div style={label}>{name}</div><div role="group" aria-label={name} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{Object.entries(list).map(([id, text]) => <button key={id} type="button" aria-pressed={(value || "") === id} style={pill((value || "") === id)} onClick={() => onPick(id)}>{text}</button>)}</div></>;
const Swatches = ({ name, list, value, onPick }) => <><div style={label}>{name}</div><div role="group" aria-label={name} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>{list.map(c => <button key={c} type="button" aria-label={`${name} ${c}`} aria-pressed={value === c} onClick={() => onPick(c)} style={{ width: 40, height: 40, borderRadius: 10, background: c, border: `3px solid ${value === c ? "var(--gold)" : "rgba(var(--ink-rgb),0.2)"}`, cursor: "pointer" }}/>)}<input type="color" aria-label={`${name}, any color`} value={value || "#888888"} onChange={e => onPick(e.target.value)} style={{ width: 48, height: 40, padding: 2, borderRadius: 10, border: "1px solid rgba(var(--ink-rgb),0.3)", background: "none", cursor: "pointer" }}/></div></>;
const Slide = ({ name, value, min, max, onPick }) => <label style={{ display: "block" }}><span style={{ ...label, display: "block" }}>{name}</span><input type="range" min={min} max={max} step="0.02" value={value} onChange={e => onPick(Number(e.target.value))} style={{ width: "100%", height: 32, accentColor: "var(--gold)" }}/></label>;

// Reads skin and hair color from a face-cropped copy of the photo. It runs on this device; the photo isn't sent anywhere new.
export async function colorsFrom(photo) {
  const url = /\/image\/upload\//.test(photo) ? photo.replace("/image/upload/", "/image/upload/c_thumb,g_face,z_0.85,w_120,h_144,f_jpg/") : photo, img = new Image(); img.crossOrigin = "anonymous";
  await new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = url; });
  const c = document.createElement("canvas"); c.width = 120; c.height = 144; const pen = c.getContext("2d", { willReadFrequently: true }); pen.drawImage(img, 0, 0, 120, 144);
  const pixels = (x, y, w, h) => { const d = pen.getImageData(x, y, w, h).data, out = []; for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2]]); return out; }, bright = (p) => p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11;
  const rgb = (hex) => [1, 3, 5].map(k => parseInt(hex.slice(k, k + 2), 16)), nearest = (list, off) => list.reduce((best, c) => off(rgb(c)) < off(rgb(best)) ? c : best);
  const at = (list, part) => list.sort((a, b) => bright(a) - bright(b))[Math.floor((list.length - 1) * part)];
  // Light in photos varies a lot, so brightness is pulled toward the middle. The numbers were fitted to 14 golfers' photos.
  const face = pixels(36, 50, 48, 40), skin = face.filter(([r, g, b]) => r > g && g > b * 0.9 && r - b > 14), tone = 94 + 0.43 * bright(at(skin.length > 200 ? skin : face, 0.85));
  const top = at(pixels(38, 6, 44, 16), 0.3), hat = top[2] > top[0] + 6; // bluish means a hat, not hair
  return { skin: nearest(SKIN, c => Math.abs(bright(c) - tone)), ...(hat ? {} : { hairColor: nearest(HAIR, c => Math.hypot(...c.map((v, k) => v - top[k]))) }) };
}

export default function PlayerBuilder({ name, photo, golf, team, start = "face", onChange }) {
  const canvas = useRef(null), studio = useRef(null), [note, setNote] = useState(""), [tab, setTab] = useState(start), look = lookOf(name, golf?.look), perks = perksOf(name, golf), key = JSON.stringify(look), tag = (name || "").trim().split(" ").pop().toUpperCase();
  const save = (change) => onChange({ ...(golf || {}), ...change }), dress = (change) => save({ look: { ...look, ...change } });
  const now = useRef(null); now.current = { team: team.shirt, badge: team, name: tag, look, zoom: { face: -0.5, play: 0 }[tab] ?? 1 };
  useEffect(() => {
    let gone = false;
    import("../golf3d/golfer").then(({ createStudio }) => { if (!gone && canvas.current) { studio.current = createStudio(canvas.current, now.current); return studio.current.ready; } }).catch(() => setNote("This device can't show the 3D preview. You can still change and save everything."));
    return () => { gone = true; studio.current?.dispose(); studio.current = null; };
  }, []);
  useEffect(() => { studio.current?.set(now.current); }, [key, tag, team, tab]);

  const match = async () => { setNote("Reading the photo…"); try { dress(await colorsFrom(photo)); setNote("Colors picked from the photo. Light and hats can fool it, so check the skin and hair."); } catch (e) { setNote("Couldn't read that photo. Pick the colors below."); } };
  return (
    <div>
      <canvas ref={canvas} aria-label={`3D preview of ${name || "this player"}`} style={{ position: "sticky", top: 0, zIndex: 2, width: "100%", height: 270, display: "block", borderRadius: 12, background: "linear-gradient(#8fb6d8,#5c8a4a)" }}/>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
        <button type="button" disabled={!photo} style={{ ...pill(false), opacity: photo ? 1 : 0.45 }} onClick={match}>Match colors to photo</button>
        {golf?.look && <button type="button" style={pill(false)} onClick={() => { setNote("Back to the built-in look. Powerup and traits are unchanged."); const { look: gone, ...rest } = golf; onChange(Object.keys(rest).length ? rest : null); }}>Undo look changes</button>}
      </div>
      {(note || !photo) && <div role="status" style={{ fontSize: 16, marginTop: 8, color: "var(--text)" }}>{note || "Add a profile photo to match colors from it."}</div>}

      <div role="tablist" aria-label="What to change" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 14 }}>{Object.entries(TABS).map(([id, text]) => <button key={id} type="button" role="tab" aria-selected={tab === id} style={{ ...pill(tab === id), fontWeight: 800 }} onClick={() => setTab(id)}>{text}</button>)}</div>

      {tab === "face" && <>
        <Swatches name="Skin" list={SKIN} value={look.skin} onPick={skin => dress({ skin })}/>
        <Pills name="Face shape" list={STYLES.face} value={look.face || "oval"} onPick={face => dress({ face })}/>
        <Slide name="Face fullness (left is leaner)" value={look.cheeks || 1} min={0.8} max={1.3} onPick={cheeks => dress({ cheeks })}/>
        <Pills name="Hair" list={STYLES.hair} value={look.hair} onPick={hair => dress({ hair })}/>
        <Swatches name="Hair color" list={HAIR} value={look.hairColor} onPick={hairColor => dress({ hairColor })}/>
        <Pills name="Beard" list={STYLES.beard} value={look.beard} onPick={beard => dress({ beard })}/>
        <Pills name="Eyebrows" list={STYLES.brows} value={look.brows} onPick={brows => dress({ brows })}/>
        <Swatches name="Eye color" list={EYES} value={look.eyes || EYES[0]} onPick={eyes => dress({ eyes })}/>
        <Pills name="Nose" list={STYLES.nose} value={look.nose} onPick={nose => dress({ nose })}/>
      </>}
      {tab === "clothes" && <>
        <Pills name="Shirt" list={{ team: "Team color and logo", own: "Own color, no logo" }} value={look.shirt ? "own" : "team"} onPick={v => dress({ shirt: v === "own" ? look.shirt || "#ffffff" : "" })}/>
        <div style={{ fontSize: 16, marginTop: 6, color: "var(--soft)" }}>{look.shirt ? "They wear this color every round, unless someone picks a team before teeing off." : `Now: ${team.name}. It follows the team they were last drafted to, using the color and logo in Settings.`}</div>
        <Swatches name="Own shirt color" list={CLOTH} value={look.shirt || team.shirt} onPick={shirt => dress({ shirt })}/>
        <Pills name="Sleeves" list={{ "": "Sleeves", off: "No sleeves" }} value={look.sleeveless ? "off" : ""} onPick={v => dress({ sleeveless: !!v })}/>
        <Pills name="Pants" list={{ "": "Long pants", on: "Shorts" }} value={look.shorts ? "on" : ""} onPick={v => dress({ shorts: !!v })}/>
        <Swatches name="Pants color" list={PANTS} value={look.pants || PANTS[0]} onPick={pants => dress({ pants })}/>
        <Swatches name="Shoe color" list={CLOTH} value={look.shoes || "#1d2128"} onPick={shoes => dress({ shoes })}/>
        <Pills name="Hat" list={STYLES.hat} value={look.hat} onPick={hat => dress({ hat })}/>
        <Swatches name="Hat color" list={CLOTH} value={look.hatColor || team.shirt} onPick={hatColor => dress({ hatColor })}/>
        <Pills name="Glasses" list={STYLES.glasses} value={look.glasses === true ? "clear" : look.glasses} onPick={glasses => dress({ glasses })}/>
        <div style={label}>Extras</div>
        <div role="group" aria-label="Extras" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{Object.entries({ chain: "Gold chain", watch: "Watch", earring: "Earring", cigar: "Cigar" }).map(([id, text]) => <button key={id} type="button" aria-pressed={!!look[id]} style={pill(!!look[id])} onClick={() => dress({ [id]: !look[id] })}>{text}</button>)}</div>
      </>}
      {tab === "body" && <>
        <Pills name="Plays" list={{ "": "Right-handed", left: "Left-handed" }} value={look.lefty ? "left" : ""} onPick={v => dress({ lefty: !!v })}/>
        <div style={{ fontSize: 16, marginTop: 6, color: "var(--soft)" }}>{look.lefty ? "Slices, shanks and late swings go left." : "Slices, shanks and late swings go right."}</div>
        <Slide name="Height" value={look.size || 1} min={0.5} max={1.15} onPick={size => dress({ size })}/>
        <Slide name="Overall build" value={look.build || 1} min={0.8} max={1.4} onPick={build => dress({ build })}/>
        <Slide name="Shoulders" value={look.shoulders || 1} min={0.85} max={1.25} onPick={shoulders => dress({ shoulders })}/>
        <Slide name="Belly" value={look.belly || 1 + ((look.build || 1) - 1) * 0.9} min={0.8} max={1.8} onPick={belly => dress({ belly })}/>
        <Slide name="Arms" value={look.arms || 1} min={0.8} max={1.6} onPick={arms => dress({ arms })}/>
        <Slide name="Legs" value={look.legs || 1 + ((look.build || 1) - 1) * 0.5} min={0.8} max={1.35} onPick={legs => dress({ legs })}/>
      </>}
      {tab === "play" && <>
        <label><span style={{ ...label, display: "block" }}>Powerup (players see this)</span><select style={select} value={perks.power} onChange={e => save({ power: e.target.value })}>{!perks.power && <option value="">Choose one</option>}{Object.entries(POWERUPS).map(([id, p]) => <option key={id} value={id}>{p.name}{p.text && `: ${p.text}`}</option>)}</select></label>
        {POWERUPS[perks.power]?.secret && <div style={{ fontSize: 16, marginTop: 6, color: "var(--soft)" }}>{POWERUPS[perks.power].secret}</div>}
        <div style={label}>Hidden traits (players never see this list)</div>
        <div role="group" aria-label="Hidden traits" style={{ display: "grid", gap: 6 }}>{Object.entries(TRAITS).map(([id, t]) => { const on = perks.traits.includes(id), gap = on && traitGap(id, perks.power); return <label key={id} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 48, padding: "4px 8px", borderRadius: 10, background: on ? "rgba(var(--gold-rgb),0.1)" : "none", cursor: "pointer" }}><input type="checkbox" checked={on} onChange={e => save({ traits: e.target.checked ? [...perks.traits, id] : perks.traits.filter(x => x !== id) })} style={{ width: 22, height: 22, flexShrink: 0, accentColor: "var(--gold)" }}/><span style={{ lineHeight: 1.25 }}><b style={{ display: "block", fontSize: 16 }}>{t.name}</b><span style={{ fontSize: 16, color: "var(--soft)" }}>{t.text}.</span>{gap && <span style={{ display: "block", fontSize: 16, color: "#ffb84d" }}>{gap}.</span>}</span></label>; })}</div>
        <label><span style={{ ...label, display: "block" }}>How far they hit it</span><select style={select} value={perks.reach} onChange={e => save({ reach: Number(e.target.value) })}>{[-1, 0, 1].map(k => <option key={k} value={k}>{REACH[k]}</option>)}</select><div style={{ fontSize: 16, marginTop: 6, color: "var(--soft)" }}>Scores still follow the handicap. Shorter hitters are more accurate.</div></label>
        <label><span style={{ ...label, display: "block" }}>From the cart girl</span><select style={select} value={perks.drinks} onChange={e => save({ drinks: e.target.value })}>{Object.entries(DRINKS).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
      </>}
    </div>
  );
}

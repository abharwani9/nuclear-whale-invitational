// src/components/PlayerBuilder.js
// Admin: how a player looks and plays in the golf game, with a live 3D preview. Saved on the player as golf.
import { useEffect, useRef, useState } from "react";
import { DRINKS, POWERUPS, TRAITS, perksOf } from "../lib/perks";
import { lookOf } from "../golf3d/looks";

const SKIN = ["#f0c8ae", "#e3b397", "#dba98a", "#cf9a78", "#c08a62", "#b57d57", "#9a6642", "#8a5638", "#6b4028", "#4e2e1d"];
const HAIR = ["#15100d", "#2b201a", "#4a3222", "#6b4a30", "#8f6a42", "#c9a25e", "#e8c98a", "#a5481c", "#7d7f82", "#dcdcd8"];
const CLOTH = ["#ffffff", "#f4f4f0", "#cbb27c", "#b99f6b", "#3b4354", "#17191d", "#c22b2b", "#1f6fd0", "#1f9d55", "#ff5a1f"];
const STYLES = {
  hair: { short: "Short", buzz: "Buzz cut", swept: "Swept", long: "Long", bald: "Bald" }, beard: { "": "None", stubble: "Stubble", short: "Short", full: "Full", mustache: "Mustache" },
  hat: { "": "None", cap: "Cap", backwards: "Backwards cap", bucket: "Bucket", fedora: "Fedora", headband: "Headband", turban: "Turban" },
};
const label = { fontSize: 14, fontWeight: 700, margin: "14px 0 6px" };
const pill = (on) => ({ minHeight: 44, padding: "6px 14px", borderRadius: 10, border: `2px solid ${on ? "#ffd700" : "rgba(255,255,255,0.18)"}`, background: on ? "rgba(255,215,0,0.14)" : "rgba(255,255,255,0.05)", color: "#fff", fontFamily: "inherit", fontSize: 15, fontWeight: 600, cursor: "pointer" });
const select = { width: "100%", minHeight: 46, borderRadius: 8, padding: "8px 12px", background: "#1a2035", color: "#fff", border: "1px solid rgba(255,255,255,0.2)", fontFamily: "inherit", fontSize: 16 };

const Pills = ({ name, list, value, onPick }) => <><div style={label}>{name}</div><div role="group" aria-label={name} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{Object.entries(list).map(([id, text]) => <button key={id} type="button" aria-pressed={(value || "") === id} style={pill((value || "") === id)} onClick={() => onPick(id)}>{text}</button>)}</div></>;
const Swatches = ({ name, list, value, onPick }) => <><div style={label}>{name}</div><div role="group" aria-label={name} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>{list.map(c => <button key={c} type="button" aria-label={`${name} ${c}`} aria-pressed={value === c} onClick={() => onPick(c)} style={{ width: 40, height: 40, borderRadius: 10, background: c, border: `3px solid ${value === c ? "#ffd700" : "rgba(255,255,255,0.2)"}`, cursor: "pointer" }}/>)}<input type="color" aria-label={`${name}, any color`} value={value || "#888888"} onChange={e => onPick(e.target.value)} style={{ width: 48, height: 40, padding: 2, borderRadius: 10, border: "1px solid rgba(255,255,255,0.3)", background: "none", cursor: "pointer" }}/></div></>;
const Slide = ({ name, value, min, max, onPick }) => <label style={{ display: "block" }}><span style={{ ...label, display: "block" }}>{name}</span><input type="range" min={min} max={max} step="0.02" value={value} onChange={e => onPick(Number(e.target.value))} style={{ width: "100%", height: 32, accentColor: "#ffd700" }}/></label>;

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

export default function PlayerBuilder({ name, photo, golf, onChange }) {
  const canvas = useRef(null), studio = useRef(null), [note, setNote] = useState(""), look = lookOf(name, golf?.look), perks = perksOf(name, golf), key = JSON.stringify(look), tag = (name || "").trim().split(" ").pop().toUpperCase();
  const save = (change) => onChange({ ...(golf || {}), ...change }), dress = (change) => save({ look: { ...look, ...change } });
  const now = useRef(null); now.current = { team: "#ff5a1f", name: tag, look };
  useEffect(() => {
    let gone = false;
    import("../golf3d/scene").then(({ createStudio }) => { if (!gone && canvas.current) studio.current = createStudio(canvas.current, now.current); }).catch(() => setNote("This device can't show the 3D preview. You can still change and save everything."));
    return () => { gone = true; studio.current?.dispose(); studio.current = null; };
  }, []);
  useEffect(() => { studio.current?.set(now.current); }, [key, tag]);

  const match = async () => { setNote("Reading the photo…"); try { dress(await colorsFrom(photo)); setNote("Colors picked from the photo. Light and hats can fool it, so check the skin and hair."); } catch (e) { setNote("Couldn't read that photo. Pick the colors below."); } };
  return (
    <div>
      <canvas ref={canvas} aria-label={`3D preview of ${name || "this player"}`} style={{ position: "sticky", top: 0, zIndex: 2, width: "100%", height: 250, display: "block", borderRadius: 12, background: "linear-gradient(#8fb6d8,#5c8a4a)" }}/>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
        <button type="button" disabled={!photo} style={{ ...pill(false), opacity: photo ? 1 : 0.45 }} onClick={match}>Match colors to photo</button>
        {golf && <button type="button" style={pill(false)} onClick={() => { setNote("Back to the built-in version."); onChange(null); }}>Undo all changes</button>}
      </div>
      {(note || !photo) && <div role="status" style={{ fontSize: 14, marginTop: 8, color: "rgba(255,255,255,0.75)" }}>{note || "Add a profile photo to match colors from it."}</div>}

      <Swatches name="Skin" list={SKIN} value={look.skin} onPick={skin => dress({ skin })}/>
      <Pills name="Hair" list={STYLES.hair} value={look.hair} onPick={hair => dress({ hair })}/>
      <Swatches name="Hair color" list={HAIR} value={look.hairColor} onPick={hairColor => dress({ hairColor })}/>
      <Pills name="Beard" list={STYLES.beard} value={look.beard} onPick={beard => dress({ beard })}/>
      <Pills name="Hat" list={STYLES.hat} value={look.hat} onPick={hat => dress({ hat })}/>
      {look.hat && <Swatches name="Hat color" list={CLOTH} value={look.hatColor || "#ff5a1f"} onPick={hatColor => dress({ hatColor })}/>}
      <Pills name="Shirt" list={{ team: "Team color", own: "Own color" }} value={look.shirt ? "own" : "team"} onPick={v => dress({ shirt: v === "own" ? look.shirt || "#ffffff" : "" })}/>
      {look.shirt && <Swatches name="Shirt color" list={CLOTH} value={look.shirt} onPick={shirt => dress({ shirt })}/>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        <button type="button" aria-pressed={!!look.glasses} style={pill(!!look.glasses)} onClick={() => dress({ glasses: !look.glasses })}>Glasses</button>
        <button type="button" aria-pressed={!!look.sleeveless} style={pill(!!look.sleeveless)} onClick={() => dress({ sleeveless: !look.sleeveless })}>No sleeves</button>
      </div>
      <Slide name="Body width" value={look.build || 1} min={0.8} max={1.4} onPick={build => dress({ build })}/>
      <Slide name="Arm size" value={look.arms || 1} min={0.8} max={1.6} onPick={arms => dress({ arms })}/>
      <Slide name="Height" value={look.size || 1} min={0.5} max={1.15} onPick={size => dress({ size })}/>

      <label><span style={{ ...label, display: "block" }}>Powerup (players see this)</span><select style={select} value={perks.power} onChange={e => save({ power: e.target.value })}>{!perks.power && <option value="">Choose one</option>}{Object.entries(POWERUPS).map(([id, p]) => <option key={id} value={id}>{p.name}: {p.text}</option>)}</select></label>
      <div style={label}>Hidden traits (never shown to players)</div>
      <div role="group" aria-label="Hidden traits" style={{ display: "grid", gap: 2 }}>{Object.entries(TRAITS).map(([id, text]) => <label key={id} style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44, fontSize: 15, cursor: "pointer" }}><input type="checkbox" checked={perks.traits.includes(id)} onChange={e => save({ traits: e.target.checked ? [...perks.traits, id] : perks.traits.filter(t => t !== id) })} style={{ width: 22, height: 22, accentColor: "#ffd700" }}/>{text}</label>)}</div>
      <label><span style={{ ...label, display: "block" }}>From the cart girl</span><select style={select} value={perks.drinks} onChange={e => save({ drinks: e.target.value })}>{Object.entries(DRINKS).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
    </div>
  );
}

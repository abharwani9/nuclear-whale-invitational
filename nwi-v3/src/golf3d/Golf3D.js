// src/golf3d/Golf3D.js
// The 3D test hole: aim, three-tap swing, and scoring around the scene.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HOLE, clamp, height } from "./hole";
import { lookOf } from "./looks";
import { CLUBS, LIE, holeInOne, pickClub, powerToPin, preview, readPutt, skillsFor, swing } from "./physics";
import { createScene } from "./scene";

const PIN = HOLE.pin, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const NAMES = { "-3": "Albatross!", "-2": "Eagle!", "-1": "Birdie!", 0: "Par", 1: "Bogey", 2: "Double bogey", 3: "Triple bogey" };
// Cloudinary finds the face in a profile photo and crops to the whole head, hat included.
const faceOf = (photo) => /\/image\/upload\//.test(photo || "") ? photo.replace("/image/upload/", "/image/upload/c_thumb,g_face,z_0.7,w_80,h_96/c_scale,w_240,f_jpg,q_auto/") : "";
// The read is how far a straight putt would miss, so the player aims that far the other way.
const score = (strokes) => { const n = strokes - HOLE.par; return n === 0 ? "E" : n > 0 ? `+${n}` : `${n}`; };
const readText = (miss) => { const inches = Math.abs(miss) * 36, by = inches < 18 ? `${Math.max(2, Math.round(inches / 2) * 2)} in` : `${Math.round(inches / 6) / 2} ft`; return inches < 2.5 ? "Straight at the hole" : `Breaks ${miss > 0 ? "right" : "left"}. Aim ${by} ${miss > 0 ? "left" : "right"} of the hole`; };
const pickWind = () => { const mph = 2 + Math.floor(Math.random() * 11), a = Math.random() * 6.28; return { mph, x: Math.sin(a) * mph * 0.49, y: Math.cos(a) * mph * 0.49 }; };
const panel = { background: "rgba(7,10,16,0.72)", border: "1px solid rgba(255,255,255,0.16)", borderRadius: 12, color: "#fff" };
const button = { minHeight: 48, borderRadius: 12, border: "1px solid rgba(255,255,255,0.3)", background: "rgba(7,10,16,0.72)", color: "#fff", fontFamily: "inherit", fontSize: 17, fontWeight: 800, cursor: "pointer", touchAction: "manipulation" };
const fire = { ...button, border: "none", background: "linear-gradient(#ff7a3d,#e24a10)" };

let audio = null;
function sound(kind) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); if (!kind) return;
    const now = audio.currentTime, noise = (len, vol, freq) => { const n = Math.floor(audio.sampleRate * len), b = audio.createBuffer(1, n, audio.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3; const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain(); s.buffer = b; f.type = "lowpass"; f.frequency.value = freq; g.gain.value = vol; s.connect(f).connect(g).connect(audio.destination); s.start(); };
    const tone = (a, b, len, vol, wait = 0, type = "sine") => { const o = audio.createOscillator(), g = audio.createGain(); o.type = type; o.frequency.setValueAtTime(a, now + wait); o.frequency.exponentialRampToValueAtTime(b, now + wait + len); g.gain.setValueAtTime(vol, now + wait); g.gain.exponentialRampToValueAtTime(0.0001, now + wait + len); o.connect(g).connect(audio.destination); o.start(now + wait); o.stop(now + wait + len); };
    if (kind === "hit") { noise(0.07, 0.5, 4200); tone(950, 240, 0.06, 0.18, 0, "triangle"); } else if (kind === "putt") tone(700, 420, 0.05, 0.16, 0, "triangle"); else if (kind === "bounce") noise(0.05, 0.12, 700); else if (kind === "tree") noise(0.16, 0.35, 1800);
    else if (kind === "splash") noise(0.6, 0.5, 900); else if (kind === "cup") { tone(520, 520, 0.09, 0.16); tone(780, 780, 0.16, 0.16, 0.09); } else if (kind === "frog") [0, 0.17].forEach(w => tone(150, 95, 0.14, 0.3, w, "sawtooth"));
  } catch (e) { /* no sound on this device */ }
}

function Game({ golfer, team, onDone, onAgain, onExit }) {
  const canvas = useRef(null), box = useRef(null), fill = useRef(null), mark = useRef(null), hold = useRef(null), g = useRef(null);
  const [ui, setUi] = useState({ stage: "tour", strokes: 0, club: 0, lie: "tee", to: HOLE.yards });
  const latest = useRef(onDone); latest.current = onDone;
  const [wind] = useState(pickWind), [toast, setToast] = useState(null), [failed, setFailed] = useState(false), [aimDeg, setAimDeg] = useState(0);

  const say = useCallback((title, more = "", ms = 1900) => { setToast({ title, more }); clearTimeout(g.current.toastTimer); g.current.toastTimer = setTimeout(() => setToast(null), ms); }, []);

  useEffect(() => {
    let world; const look = lookOf(golfer.name);
    try { world = createScene(canvas.current, { team: team.color, name: golfer.name.split(" ").pop().toUpperCase(), look, wind }); } catch (e) { console.error("3D could not start:", e); setFailed(true); return; }
    const skills = skillsFor(golfer.hcp);
    const s = g.current = { world, skills, stage: "tour", from: { x: 0, y: 0 }, lie: "tee", club: 0, aim: 0, strokes: 0, t: 0, tour: 0, power: 0, acc: 1, swing: 0 };
    const show = () => setUi({ stage: s.stage, strokes: s.strokes, club: s.club, lie: s.lie, to: dist(s.from, PIN), rise: height(PIN.x, PIN.y) - height(s.from.x, s.from.y), hint: s.hint, read: s.read, windTo: Math.atan2(wind.x, wind.y) - s.aim, result: s.result, met: s.met });
    const refresh = () => {
      const club = CLUBS[s.club], at = { from: s.from, lie: s.lie, club, skills }; s.putting = club.id === "PT"; s.hint = powerToPin(at);
      // The bar stretches to suit each putt, so short ones are not over in a blink.
      s.full = s.putting ? clamp(s.hint * 1.6, 0.03, 1) : 1; if (s.putting) s.hint /= s.full;
      if (s.putting) { const d = dist(s.from, PIN); s.spot = { x: s.from.x + Math.sin(s.aim) * d, y: s.from.y + Math.cos(s.aim) * d }; } else s.spot = preview({ ...at, aim: s.aim, power: s.hint || 1 }).final;
      world.aimAt(s.spot, s.from, s.putting);
    };
    const address = (snap) => {
      s.stage = "aim"; s.club = pickClub({ from: s.from, lie: s.lie, skills }); s.aim = s.lie === "tee" ? Math.atan2(2, 240) : Math.atan2(PIN.x - s.from.x, PIN.y - s.from.y);
      s.swing = 0; s.power = 0; world.place(s.from, s.aim, CLUBS[s.club].id); world.ballAt({ ...s.from, z: height(s.from.x, s.from.y) }); world.man.greet(false); world.pullFlag(s.lie === "green" && dist(s.from, PIN) < 12); s.read = null; world.showRead(null);
      if (s.lie === "green" || s.lie === "fringe") { s.read = readPutt({ from: s.from, skills }); world.showRead(s.from); } refresh(); s.snap = snap; setAimDeg(0); show();
    };
    s.turn = (by) => { if (s.stage !== "aim") return; s.aim += by; s.aimed = true; if (s.putting) refresh(); world.turn(s.from, s.aim); setAimDeg(d => d + by * 180 / Math.PI); };
    s.settle = () => { if (s.aimed && s.stage === "aim") { s.aimed = false; refresh(); show(); } };
    s.change = (step) => { if (s.stage !== "aim") return; s.club = (s.club + step + CLUBS.length) % CLUBS.length; world.place(s.from, s.aim, CLUBS[s.club].id); refresh(); show(); };
    const strike = () => {
      const club = CLUBS[s.club], miss = s.putting ? 0 : clamp((0.06 - s.acc) / 0.3, -1, 1);
      s.stage = "strike"; s.back = s.putting ? -0.12 - s.power * 0.45 : -0.6 - s.power * 2.1; s.clock = 0; s.miss = miss;
      s.shot = look.ace ? holeInOne({ from: s.from, club }) : swing({ from: s.from, lie: s.lie, club, aim: s.aim, power: Math.max(0.01, s.power * s.full), miss, skills, wind }); s.said = 0; world.aimAt(null); show(); if (look.ace) s.aim = Math.atan2(PIN.x - s.from.x, PIN.y - s.from.y);
    };
    s.tap = () => {
      sound();
      if (s.stage === "tour") address(true);
      else if (s.stage === "aim") { s.settle(); s.stage = "power"; s.power = 0; s.up = true; show(); }
      else if (s.stage === "power") { if (s.power < 0.02) return; if (s.putting) strike(); else { s.stage = "acc"; s.acc = 1; s.wait = 0.25; show(); } }
      else if (s.stage === "acc" && s.wait <= 0) strike();
    };
    const landed = () => {
      const { shot } = s, old = s.from; s.strokes++;
      if (shot.holed) return done();
      if (shot.surface === "water" || shot.surface === "out") { s.strokes++; say(shot.surface === "water" ? "In the pond" : "Out of bounds", "One penalty stroke. Play it again.", 2300); }
      else {
        s.from = shot.final; s.lie = shot.surface; const left = dist(s.from, PIN);
        if (s.lie === "green" && left < 0.5) { s.strokes++; say("Tap-in"); return done(); }
        const past = shot.kind ? (Math.abs(s.miss) < 0.35 ? "Just bad luck." : s.miss > 0 ? "Struck late." : "Struck early.") : Math.abs(s.miss) > 0.55 && !s.putting ? (s.miss > 0 ? "Struck late, so it went right." : "Struck early, so it went left.") : "";
        say({ top: "Topped it!", chunk: "Chunked it!", shank: "SHANK!" }[shot.kind] || LIE[s.lie].label, past || (s.lie === "green" ? `${Math.round(left * 3)} feet to the hole` : `${Math.round(dist(old, s.from))} yards. ${Math.round(left)} to go`));
      }
      if (s.strokes >= HOLE.par + 6) { s.picked = true; return done(); }
      s.stage = "rest"; s.clock = 0; show();
    };
    const done = () => { s.stage = "done"; const d = s.strokes - HOLE.par; s.result = { title: s.picked ? "Picked up" : s.strokes === 1 ? "HOLE IN ONE!" : NAMES[d] || `${d} over`, good: d <= 0 && !s.picked }; show(); if (!look.ace) setTimeout(() => latest.current?.({ strokes: [s.strokes] }), 900); };

    const resize = () => { const r = box.current.getBoundingClientRect(); world.resize(r.width, r.height); };
    const watch = new ResizeObserver(resize); watch.observe(box.current); resize();
    let last = performance.now(), id = 0;
    const frame = (now) => {
      id = requestAnimationFrame(frame); const dt = Math.min(0.05, (now - last) / 1000); last = now; s.t += dt;
      if (s.stage === "tour") { s.tour += dt / 6.5; if (s.tour < 1) world.view("tour", { u: s.tour, dt }, s.tour < 0.01); else { if (!s.met) { s.met = true; s.snap = true; world.man.greet(true); show(); } const u = (s.tour - 1) * 6.5 / 3; world.view("hello", { u, aim: s.aim, dt }, s.snap); s.snap = false; if (u >= 1) address(true); } }
      if (s.stage === "power") { const speed = s.putting ? 0.34 : 0.78; s.power += (s.up ? speed : -speed) * dt; if (s.power >= 1) { s.power = 1; s.up = false; } if (s.power <= 0) { s.stage = "aim"; s.power = 0; show(); } s.swing = s.putting ? -0.12 - s.power * 0.45 : -s.power * 2.7; }
      if (s.stage === "acc") { s.wait -= dt; if (s.wait <= 0) s.acc -= dt * 0.95; if (s.acc <= -0.24) strike(); }
      if (s.stage === "strike") { s.clock += dt; const down = s.putting ? 0.28 : 0.17, u = Math.min(1, s.clock / down); s.swing = s.back * (1 - u * u); if (u >= 1) { sound(s.putting ? "putt" : "hit"); try { navigator.vibrate?.(18); } catch (e) { /* not allowed */ } s.stage = "flight"; s.clock = 0; s.heading = s.aim; show(); } }
      if (s.stage === "flight") {
        s.clock += dt; const k = s.clock * 60, { path, events } = s.shot, i = Math.min(path.length - 1, Math.floor(k)), a = path[i], b = path[Math.min(path.length - 1, i + 1)], f = Math.min(1, k - i), p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
        s.swing = s.putting ? Math.min(0.5, -s.back * 0.9 * Math.min(1, s.clock / 0.35)) : 2.75 * (1 - Math.exp(-s.clock * 6));
        while (s.said < events.length && events[s.said].at <= k) { const e = events[s.said++]; sound(e.type === "bounce" ? (e.hard > 3 ? "bounce" : "") : e.type); if (e.type === "splash") { world.splashAt(p); if (dist(p, { x: -7, y: 33 }) < 16) setTimeout(() => sound("frog"), 350); } if (e.type === "tree") say("Hit a tree"); }
        world.ballAt(p, s.putting ? 0 : k, path); if (!s.putting && s.clock > 1.15) world.hideMan();
        if (s.putting) world.view("address", { from: { x: s.from.x + (p.x - s.from.x) * 0.55, y: s.from.y + (p.y - s.from.y) * 0.55 }, aim: s.aim, putting: true, dt });
        else if (s.clock > 0.45) { const left = dist(p, s.shot.final); if (left > 6) { const want = Math.atan2(s.shot.final.x - p.x, s.shot.final.y - p.y); s.heading += Math.atan2(Math.sin(want - s.heading), Math.cos(want - s.heading)) * Math.min(1, dt * 1.5); } world.view("flight", { p, heading: s.heading, back: clamp(5 + s.clock * 6, 5, clamp(dist(s.from, s.shot.final) * 0.12, 6, 17)), dt }); }
        if (i >= path.length - 1) { s.clock = 0; landed(); }
      }
      if (s.stage === "rest") { s.clock += dt; if (s.clock > 1.7) address(true); }
      if (s.stage === "aim" || s.stage === "power" || s.stage === "acc" || s.stage === "strike") { world.view("address", { from: s.from, aim: s.aim, putting: s.putting, spot: s.spot, dt }, s.snap); s.snap = false; }
      world.man.pose(s.swing || 0, s.putting); world.draw(s.t, dt);
      if (fill.current) { fill.current.style.width = `${s.power * 100}%`; mark.current.style.left = `${clamp(s.acc, 0, 1) * 100}%`; mark.current.style.opacity = s.stage === "acc" ? 1 : 0; hold.current.style.left = `${s.power * 100}%`; hold.current.style.opacity = s.stage === "acc" ? 1 : 0; }
    };
    s.aim = Math.atan2(2, 240); world.place(s.from, s.aim, "DR"); world.ballAt({ ...s.from, z: height(0, 0) });
    id = requestAnimationFrame(frame); show();
    if (window.__golfTest) window.__golf = s;
    const key = e => { if (e.code === "Space") { e.preventDefault(); if (!e.repeat) s.tap(); } else if (e.key === "ArrowLeft") { s.turn(-0.012); s.settle(); } else if (e.key === "ArrowRight") { s.turn(0.012); s.settle(); } };
    window.addEventListener("keydown", key);
    return () => { cancelAnimationFrame(id); clearTimeout(s.toastTimer); watch.disconnect(); window.removeEventListener("keydown", key); world.dispose(); };
  }, [golfer, team, wind, say]);

  const drag = useRef(null);
  const down = e => { if (g.current?.stage === "tour") { g.current.tap(); return; } drag.current = e.clientX; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = e => { if (drag.current === null) return; g.current.turn((e.clientX - drag.current) * (g.current.putting ? 0.0011 : 0.0019)); drag.current = e.clientX; };
  const up = () => { drag.current = null; g.current?.settle(); };

  if (failed) return <div style={{ margin: "auto", padding: 24, textAlign: "center", fontSize: 18 }}>This phone couldn't start the 3D view. Close other apps and try again.<button style={{ ...button, display: "block", margin: "18px auto", padding: "0 22px" }} onClick={onExit}>Back to NWI</button></div>;
  const club = CLUBS[ui.club], aiming = ui.stage === "aim", swinging = ui.stage === "power" || ui.stage === "acc", putting = club.id === "PT", rise = Math.round((ui.rise || 0) * 3);
  const away = ui.lie === "green" ? `${Math.round(ui.to * 3)} ft` : `${Math.round(ui.to)} yd`;
  return (
    <div ref={box} style={{ position: "relative", flex: 1, overflow: "hidden", userSelect: "none", WebkitUserSelect: "none" }}>
      <canvas ref={canvas} aria-label="3D golf hole" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", touchAction: "none", display: "block" }}/>
      <div style={{ position: "absolute", left: 10, right: 10, top: 10, display: "flex", gap: 8, pointerEvents: "none" }}>
        <div style={{ ...panel, padding: "6px 12px", lineHeight: 1.15, minWidth: 0, borderLeft: `4px solid ${team.color}` }}><div style={{ fontSize: 18, fontWeight: 900, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{golfer.name}</div><div style={{ fontSize: 15 }}><b style={{ color: "#ffd700" }}>{ui.stage === "done" ? score(ui.strokes) : "E"}</b> · {ui.stage === "done" ? `${ui.strokes} ${ui.strokes === 1 ? "shot" : "shots"}` : `Shot ${ui.strokes + (ui.stage === "flight" || ui.stage === "strike" ? 0 : 1)}`}</div></div>
        <div style={{ ...panel, padding: "6px 10px", lineHeight: 1.15, flex: 1, whiteSpace: "nowrap" }}><div style={{ fontSize: 18, fontWeight: 900 }}>{away}{Math.abs(rise) > 1 && <span style={{ fontSize: 14, fontWeight: 600, opacity: 0.85 }} aria-label={`${Math.abs(rise)} feet ${rise > 0 ? "uphill" : "downhill"}`}> {rise > 0 ? "↑" : "↓"}{Math.abs(rise)} ft</span>}</div><div style={{ fontSize: 14, opacity: 0.8 }}>Hole {HOLE.number}, par {HOLE.par}</div></div>
        <div style={{ ...panel, padding: "6px 10px", textAlign: "center", lineHeight: 1.15 }}><div aria-hidden="true" style={{ fontSize: 19, fontWeight: 900, transform: `rotate(${ui.windTo || 0}rad)` }}>↑</div><div style={{ fontSize: 14 }}>{wind.mph} mph</div></div>
        <button aria-label="Leave the hole" onClick={onExit} style={{ ...button, width: 48, pointerEvents: "auto" }}>✕</button>
      </div>
      {toast && ui.stage !== "done" && <div role="status" style={{ position: "absolute", left: 20, right: 20, top: "22%", textAlign: "center", pointerEvents: "none" }}><div style={{ ...panel, display: "inline-block", padding: "10px 20px" }}><div style={{ fontSize: 26, fontWeight: 900, color: "#ffd700" }}>{toast.title}</div>{toast.more && <div style={{ fontSize: 16 }}>{toast.more}</div>}</div></div>}
      {aiming && putting && ui.read != null && <div style={{ position: "absolute", left: 10, right: 10, top: 74, display: "flex", justifyContent: "center", pointerEvents: "none" }}><div style={{ ...panel, padding: "6px 14px", textAlign: "center", lineHeight: 1.25 }}><div style={{ fontSize: 18, fontWeight: 800, color: "#ffd700" }}>{readText(ui.read)}</div><div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 14, marginTop: 2 }}>Flat<span aria-hidden="true" style={{ width: 60, height: 6, borderRadius: 3, background: "linear-gradient(90deg,#19d65a,#ffd91f,#ff2418)" }}/>Steep</div><div style={{ fontSize: 14, opacity: 0.85 }}>White lines run downhill</div></div></div>}
      {ui.stage === "tour" && <div style={{ position: "absolute", left: 16, right: 16, bottom: 24, textAlign: "center", pointerEvents: "none", textShadow: "0 2px 10px #000" }}><div style={{ fontSize: 34, fontWeight: 900 }}>{ui.met ? golfer.name : `${HOLE.course}, hole ${HOLE.number}`}</div><div style={{ fontSize: 18 }}>{ui.met ? `Handicap ${golfer.hcp ?? "–"}` : `${HOLE.yards} yards. Clear the pond, then the bunkers. Tap to start.`}</div></div>}
      {ui.stage === "done" && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 20, background: "rgba(3,5,9,0.45)" }}><div style={{ ...panel, background: "#0d1524", padding: 24, width: "100%", maxWidth: 340, textAlign: "center", display: "grid", gap: 12 }}>{golfer.face && <img src={golfer.face} alt="" crossOrigin="anonymous" style={{ width: 84, height: 100, borderRadius: "50%", objectFit: "cover", margin: "0 auto", border: `3px solid ${team.color}` }}/>}<div style={{ fontSize: 40, fontWeight: 900, color: ui.result.good ? "#4ade80" : "#ffd700" }}>{ui.result.title}</div><div style={{ fontSize: 19 }}>{golfer.name}: {ui.strokes} on a par {HOLE.par}</div><button style={{ ...fire, minHeight: 54, fontSize: 20 }} onClick={onAgain}>Play it again</button><button style={button} onClick={onExit}>Back to NWI</button></div></div>}
      {(aiming || swinging || ui.stage === "strike") && <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "26px 12px 12px", background: "linear-gradient(transparent,rgba(5,8,14,0.85) 45%)", display: "grid", gap: 8, pointerEvents: "none" }}>
        <div style={{ textAlign: "center", fontSize: 15, textShadow: "0 1px 4px #000" }}>{aiming ? (aimDeg && Math.abs(aimDeg) > 0.4 ? `Aimed ${Math.abs(aimDeg).toFixed(0) === "0" ? "slightly" : `${Math.abs(aimDeg).toFixed(0)}°`} ${aimDeg > 0 ? "right" : "left"}` : putting ? "Slide to aim. The yellow line is your aim, not the path." : "Slide the picture to aim") : ui.stage === "power" ? (putting ? "Tap at the gold line" : "Tap for power") : ui.stage === "acc" ? "Tap when the marker reaches the white line" : ""}</div>
        <div style={{ position: "relative", height: 26, borderRadius: 13, background: "#0b1220", border: "1px solid rgba(255,255,255,0.35)", overflow: "hidden" }}>
          <div ref={fill} style={{ position: "absolute", inset: "0 auto 0 0", width: 0, background: "linear-gradient(90deg,#3ddc84,#ffd23d 70%,#ff5d6c)", backgroundSize: "100vw 100%" }}/>
          {!putting && <><div style={{ position: "absolute", left: "2%", width: "8%", top: 0, bottom: 0, background: "rgba(255,255,255,0.35)" }}/><div style={{ position: "absolute", left: "calc(6% - 1px)", width: 3, top: 0, bottom: 0, background: "#fff" }}/></>}
          {ui.hint && ui.hint < 1 && <div style={{ position: "absolute", left: `calc(${ui.hint * 100}% - 2px)`, width: 4, top: 0, bottom: 0, background: "#ffd700", boxShadow: "0 0 0 1px #000" }}/>}
          <div ref={hold} style={{ position: "absolute", width: 3, top: 0, bottom: 0, background: "#8fb4ff", opacity: 0 }}/><div ref={mark} style={{ position: "absolute", width: 7, marginLeft: -3, top: 0, bottom: 0, borderRadius: 3, background: "#fff", boxShadow: "0 0 10px #fff", opacity: 0 }}/>
        </div>
        <div style={{ display: "flex", gap: 8, pointerEvents: "auto" }}>
          <button aria-label="Longer club" disabled={!aiming} style={{ ...button, width: 48 }} onClick={() => g.current.change(-1)}>‹</button>
          <div style={{ ...panel, flex: "0 0 92px", display: "grid", placeContent: "center", textAlign: "center", lineHeight: 1.1 }}><div style={{ fontSize: 17, fontWeight: 800 }}>{club.name}</div><div style={{ fontSize: 14, opacity: 0.8 }}>{LIE[ui.lie].label}</div></div>
          <button aria-label="Shorter club" disabled={!aiming} style={{ ...button, width: 48 }} onClick={() => g.current.change(1)}>›</button>
          <button style={{ ...fire, flex: 1, minHeight: 58, fontSize: 24 }} onPointerDown={e => { e.preventDefault(); g.current.tap(); }} onClick={e => { if (e.detail === 0) g.current.tap(); }}>{ui.stage === "power" ? (putting ? "Hit" : "Set power") : ui.stage === "acc" ? "Strike" : "Swing"}</button>
        </div>
      </div>}
    </div>
  );
}

export default function Golf3D({ golfer: p, T, onDone, onExit }) {
  const [round, setRound] = useState(0);
  const golfer = useMemo(() => ({ name: p.name, hcp: p.handicap, face: faceOf(p.photo) }), [p.name, p.handicap, p.photo]);
  return (
    <div role="dialog" aria-label="NWI Golf" style={{ position: "fixed", inset: 0, zIndex: 2500, background: "#07090e", color: "#fff", display: "flex", flexDirection: "column", padding: "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)" }}>
      <Game key={round} golfer={golfer} team={T.of(p.team) || T.list[0]} onDone={onDone} onAgain={() => setRound(n => n + 1)} onExit={onExit}/>
    </div>
  );
}

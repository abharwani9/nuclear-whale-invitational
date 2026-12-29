// src/golf3d/Golf3D.js
// A round in 3D: aim, three-tap swing, scenes between shots, and the scorecard. The round is saved after every shot.
import { useCallback, useEffect, useRef, useState } from "react";
import { cardOf } from "./courses";
import { BOX, BUNKERS, GREEN, HOLE, PONDS, TREES, centerAt, clamp, floatAt, height, loadMap, pathAt, pondOut, setHole, surfaceAt, topAt, waterFrom } from "./hole";
import { lookOf } from "./looks";
import { loadBody } from "./person";
import { CLUBS, LIE, dropSpot, pickClub, powerToPin, preview, reach, readPutt, smartLine, downhillRush } from "./physics";
import { CART_LINES, CHEER, HUGE, MENUS, RAGE, TRASH, betterLie, caddie, cartComes, cartVisit, drink, endHole, gooseSpot, mayPickUp, nearestClub, pickUpScore, powerButton, scaresGoose, skillsOf, spend, startHole, takeShot } from "./quirks";
import { createScene } from "./scene";
import { shotsBack, toPar } from "../lib/golf";

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), any = (list) => list[Math.floor(Math.random() * list.length)], sum = (list) => list.reduce((a, b) => a + b, 0);
const NAMES = { "-3": "Albatross!", "-2": "Eagle!", "-1": "Birdie!", 0: "Par", 1: "Bogey", 2: "Double bogey", 3: "Triple bogey" };
// Cloudinary finds the face in a profile photo and crops to the whole head, hat included.
const faceOf = (photo) => /\/image\/upload\//.test(photo || "") ? photo.replace("/image/upload/", "/image/upload/c_thumb,g_face,z_0.7,w_80,h_96/c_scale,w_240,f_jpg,q_auto/") : "";
// The read is how far a straight putt would miss, so the player aims that far the other way.
const readText = (miss) => { const inches = Math.abs(miss) * 36, by = inches < 18 ? `${Math.max(2, Math.round(inches / 2) * 2)} in` : `${Math.round(inches / 6) / 2} ft`; return inches < 2.5 ? "Straight at the hole" : `Breaks ${miss > 0 ? "right" : "left"}. Aim ${by} ${miss > 0 ? "left" : "right"} of the hole`; };
const pickWind = () => { const mph = 2 + Math.floor(Math.random() * 11), a = Math.random() * 6.28; return { mph, x: Math.sin(a) * mph * 0.49, y: Math.cos(a) * mph * 0.49 }; };
const panel = { background: "rgba(7,10,16,0.72)", border: "1px solid rgba(255,255,255,0.16)", borderRadius: 12, color: "#fff" };
const button = { minHeight: 48, borderRadius: 12, border: "1px solid rgba(255,255,255,0.3)", background: "rgba(7,10,16,0.72)", color: "#fff", fontFamily: "inherit", fontSize: 17, fontWeight: 800, cursor: "pointer", touchAction: "manipulation" };
const fire = { ...button, border: "none", background: "linear-gradient(#ff7a3d,#e24a10)" };

let audio = null;
function sound(kind) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (kind === "ready") return; if (audio.state === "suspended") audio.resume(); if (!kind) return;
    const now = audio.currentTime, noise = (len, vol, freq) => { const n = Math.floor(audio.sampleRate * len), b = audio.createBuffer(1, n, audio.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3; const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain(); s.buffer = b; f.type = "lowpass"; f.frequency.value = freq; g.gain.value = vol; s.connect(f).connect(g).connect(audio.destination); s.start(); };
    const tone = (a, b, len, vol, wait = 0, type = "sine") => { const o = audio.createOscillator(), g = audio.createGain(); o.type = type; o.frequency.setValueAtTime(a, now + wait); o.frequency.exponentialRampToValueAtTime(b, now + wait + len); g.gain.setValueAtTime(vol, now + wait); g.gain.exponentialRampToValueAtTime(0.0001, now + wait + len); o.connect(g).connect(audio.destination); o.start(now + wait); o.stop(now + wait + len); };
    if (kind === "hit") { noise(0.07, 0.5, 4200); tone(950, 240, 0.06, 0.18, 0, "triangle"); } else if (kind === "putt") tone(700, 420, 0.05, 0.16, 0, "triangle"); else if (kind === "bounce") noise(0.05, 0.12, 700); else if (kind === "tree") noise(0.16, 0.35, 1800);
    else if (kind === "splash") noise(0.6, 0.5, 900); else if (kind === "bang") { noise(0.35, 0.9, 2600); tone(160, 50, 0.2, 0.4, 0, "square"); } else if (kind === "cup") { tone(520, 520, 0.09, 0.16); tone(780, 780, 0.16, 0.16, 0.09); } else if (kind === "frog") [0, 0.17].forEach(w => tone(150, 95, 0.14, 0.3, w, "sawtooth"));
  } catch (e) { /* no sound on this device */ }
}

// How long each scene between shots lasts, in seconds. A tap skips it.
const LONG = { rage: 2, hug: 3.2, limp: 3.4, bang: 2.6, whip: 2.4, kick: 1.1, nap: 3.2 };

function Game({ r, golfer, perks, team, onSave, onHole, onExit, onLost }) {
  const canvas = useRef(null), box = useRef(null), fill = useRef(null), mark = useRef(null), hold = useRef(null), g = useRef(null);
  const tags = useRef([]), where = useRef(null), middle = useRef(null);
  const [ui, setUi] = useState(() => ({ stage: "tour", strokes: r.cur.n, club: 0, lie: "tee", to: HOLE.yards }));
  const calls = useRef({}); calls.current = { onSave, onHole, onLost };
  const [wind] = useState(pickWind), [toast, setToast] = useState(null), [failed, setFailed] = useState(false), [aimDeg, setAimDeg] = useState(0), [sure, setSure] = useState(-1); // sure: the shot count when they first tapped Pick up

  const say = useCallback((title, more = "", ms = 1900) => { setToast({ title, more }); clearTimeout(g.current.toastTimer); g.current.toastTimer = setTimeout(() => setToast(null), ms); }, []);

  useEffect(() => {
    let world; const look = lookOf(golfer.name, golfer.look), el = canvas.current, PIN = HOLE.pin, has = (t) => perks.traits.includes(t), first = golfer.name.split(" ")[0];
    try { world = createScene(el, { team: team.shirt, badge: team, name: golfer.name.split(" ").pop().toUpperCase(), look, wind }); } catch (e) { console.error("3D could not start:", e); setFailed(true); return; }
    const skills = skillsOf(golfer.hcp, perks), cur = r.cur;
    const s = g.current = { reach: null, world, skills, r, stage: "tour", from: { x: cur.x, y: cur.y }, lie: cur.lie, club: 0, aim: 0, strokes: cur.n, t: 0, tour: 0, power: 0, acc: 1, swing: 0, queue: [], armed: false, fast: 1, busy: 0 };
    // A round saved behind the stakes picks up at the nearest spot in play.
    if (surfaceAt(s.from.x, s.from.y) === "out") { s.from = dropSpot({ path: [] }, s.from); s.lie = surfaceAt(s.from.x, s.from.y); }
    const keep = () => { Object.assign(cur, { x: s.from.x, y: s.from.y, lie: s.lie, n: s.strokes }); calls.current.onSave(); };
    const show = () => setUi({ stage: s.stage, strokes: s.strokes, club: s.club, lie: s.lie, to: dist(s.from, PIN), rise: height(PIN.x, PIN.y) - floatAt(s.from.x, s.from.y), hint: s.hint, read: s.read, windTo: Math.atan2(wind.x, wind.y) - s.aim, result: s.result, met: s.met, scene: s.scene?.kind, armed: s.armed, power: s.stage === "aim" ? powerButton(r, perks, { lie: s.lie, club: CLUBS[s.club], from: s.from }) : null, menu: s.menu, marks: s.stage === "fly" ? s.marks : null, reach: s.reach });
    const refresh = () => {
      const club = CLUBS[s.club], huge = s.armed && perks.power === "muscles", at = { from: s.from, lie: s.lie, club, skills: huge ? { ...skills, drive: HUGE / club.share } : skills }, left = dist(s.from, PIN); s.putting = club.id === "PT"; s.hundred = perks.power === "consistent" && !s.putting; s.hint = s.hundred ? (left <= 100 ? left / 100 * 0.97 : null) : huge ? null : powerToPin(at);
      // The bar stretches to suit each putt, so short ones are not over in a blink.
      s.full = s.putting ? clamp(s.hint * 1.6, 0.03, 1) : 1; if (s.putting) s.hint /= s.full;
      if (s.putting || s.hundred) { const d = s.putting ? left : Math.min(100, left); s.spot = { x: s.from.x + Math.sin(s.aim) * d, y: s.from.y + Math.cos(s.aim) * d }; } else s.spot = preview({ ...at, aim: s.aim, power: s.hint || 1 }).final;
      world.aimAt(s.spot, s.from, s.putting);
    };
    // Long shots start aimed down the middle, the rest at the flag.
    const lineUp = () => { const reach = skills.drive * LIE[s.lie].power, left = dist(s.from, PIN); if (left < reach + 12 || HOLE.par === 3) return Math.atan2(PIN.x - s.from.x, PIN.y - s.from.y); if (!["tee", "fairway", "rough", "water"].includes(s.lie) || perks.power === "consistent") { const y = Math.min(s.from.y + reach, GREEN.y - 20); return Math.atan2(centerAt(y) - s.from.x, y - s.from.y); } const plan = smartLine({ from: s.from, lie: s.lie, skills, clubs: (s.lie === "tee" ? [0, 1, 2] : [1, 2, 3]).filter(i => nearestClub(r, i) === i) }); if (plan) { s.club = plan.club; return plan.aim; } return Math.atan2(PIN.x - s.from.x, PIN.y - s.from.y); };
    const address = (snap) => {
      if (!s.groggy && has("hungover") && r.i < 3 && !r.drinks && !s.strokes) { s.groggy = true; if (r.i) say("Still hungover", `${first} needs a drink from the cart girl.`, 2800); else say("Super hungover", `Rough night. ${first} is going to need a minute.`, 3200); }
      s.scene = null; s.stage = "aim"; s.armed = false; s.club = caddie(r, pickClub({ from: s.from, lie: s.lie, skills })); s.aim = lineUp();
      s.swing = 0; s.power = 0; world.place(s.from, s.aim, CLUBS[s.club].id); world.ballAt({ ...s.from, z: floatAt(s.from.x, s.from.y) }); world.man.greet(false); world.pullFlag(s.lie === "green" && dist(s.from, PIN) < 12); s.read = null; world.showRead(null);
      if (s.lie === "green" || s.lie === "fringe") { s.read = readPutt({ from: s.from, skills }); world.showRead(s.from); } refresh(); s.snap = snap; setAimDeg(0); show();
    };
    s.turn = (by) => { if (s.stage !== "aim") return; s.aim += by; s.aimed = true; s.busy = performance.now() + 700; if (s.putting) refresh(); world.turn(s.from, s.aim); setAimDeg(d => d + by * 180 / Math.PI); };
    s.settle = () => { if (s.aimed && s.stage === "aim") { s.aimed = false; refresh(); show(); } };
    s.change = (step) => { if (s.stage !== "aim" && s.stage !== "fly") return; s.club = nearestClub(r, s.club + step, step); s.armed = false; world.place(s.from, s.aim, CLUBS[s.club].id); refresh(); if (s.fly) { measure(); Object.assign(s.fly, { go: null, x: s.reach.x, y: s.reach.y }); } show(); };

    /* Fly over: look around the hole, then come back to the same shot. */
    // Where the chosen club comes down at full power, and what's there. The first label is always this one.
    const measure = () => {
      const club = CLUBS[s.club], d = Math.min(100, dist(s.from, PIN)), at = s.hundred ? { x: s.from.x + Math.sin(s.aim) * d, y: s.from.y + Math.cos(s.aim) * d, yards: d } : reach({ from: s.from, lie: s.lie, club, aim: s.aim, skills }), on = surfaceAt(at.x, at.y), bad = { water: "water", bunker: "bunker", out: "out of bounds" }[on];
      s.reach = { ...at, bad }; s.marks[0] = { x: at.x, y: at.y, up: 1, color: "#fff", back: bad ? "#b3261e" : "#c2410c", text: `${club.name} ${Math.round(at.yards)}${bad ? `, ${bad}` : ""}` };
    };
    s.flyOver = () => {
      if (s.stage !== "aim") return; s.settle(); s.stage = "fly"; s.armed = false; const toPin = Math.atan2(PIN.x - s.from.x, PIN.y - s.from.y), left = dist(s.from, PIN), ahead = (b) => Math.cos(Math.atan2(b.x - s.from.x, b.y - s.from.y) - toPin) > 0.62 && dist(s.from, b) < left + 40;
      s.marks = [null, { x: PIN.x, y: PIN.y, up: 3.4, text: `Pin ${Math.round(left)}`, color: "#07090e", back: "#ffd700" }, { ...s.from, up: 1.5, text: "Your ball", color: "#07090e", back: "#fff" }, ...waterFrom(s.from, toPin).filter(w => w.d < left + 40).map(w => ({ ...w, up: 1, back: "rgba(18,86,160,0.92)", text: `Water ${Math.round(w.d)}` })), ...BUNKERS.filter(ahead).map(b => ({ ...b, up: 1, text: `Bunker ${Math.round(dist(s.from, b))}` }))];
      s.fly = { x: s.from.x, y: s.from.y, dir: toPin, tilt: 0.55, far: clamp(left * 0.45, 45, 110), go: 0 }; world.fly(true); measure(); show();
    };
    s.flyTo = (what) => { const f = s.fly; if (!f) return; f.go = null; if (what === "pin") Object.assign(f, { x: PIN.x, y: PIN.y, far: 65 }); if (what === "ball") Object.assign(f, { x: s.from.x, y: s.from.y, far: 65 }); if (what === "turn") f.dir += Math.PI / 4; if (what === "tilt") f.tilt = f.tilt > 1 ? 0.55 : 1.5; if (what === "in") f.far = Math.max(22, f.far / 1.45); if (what === "out") f.far = Math.min(420, f.far * 1.45); };
    // Slides the ground with the finger. Two fingers also zoom and turn.
    s.flyDrag = (dx, dy, zoom = 1, twist = 0) => {
      const f = s.fly; if (!f) return; f.go = null; f.far = clamp(f.far * zoom, 22, 420); f.dir -= twist; const k = f.far * 2 * Math.tan(0.506) / el.clientHeight, side = -dx * k, on = dy * k / Math.max(0.45, Math.sin(f.tilt));
      f.x = clamp(f.x + Math.cos(f.dir) * side + Math.sin(f.dir) * on, BOX.x0, BOX.x1); f.y = clamp(f.y - Math.sin(f.dir) * side + Math.cos(f.dir) * on, BOX.y0, BOX.y1);
    };
    s.land = () => { if (s.stage !== "fly") return; s.fly = null; s.reach = null; s.stage = "aim"; s.snap = true; world.fly(false); refresh(); show(); };
    const flying = (dt) => {
      const f = s.fly, w = el.clientWidth, h = el.clientHeight, y0 = s.from.y;
      // It glides to the green by itself until the player takes over.
      if (f.go !== null) { f.go = Math.min(1, f.go + dt / clamp(dist(s.from, PIN) / 75, 2.5, 6)); const u = f.go * f.go * (3 - 2 * f.go); f.y = y0 + (PIN.y - y0) * u; f.x = (s.from.x + (centerAt(f.y) - s.from.x) * Math.min(1, u * 4)) * (1 - u ** 6) + PIN.x * u ** 6; if (f.go >= 1) f.go = null; }
      world.view("fly", { ...f, dt }, false); world.aimAt(s.reach, { x: s.reach.x, y: s.reach.y - f.far * 1.6 }, false);
      const mid = middle.current && world.spotOn(f.x, f.y, 0); if (mid) middle.current.style.transform = `translate(${mid.x * w}px,${mid.y * h}px) translate(-50%,-50%)`;
      const text = `${Math.round(dist(f, s.from))} yd from the ball, ${Math.round(dist(f, PIN))} to the pin`; if (where.current && where.current.textContent !== text) where.current.textContent = text;
      const put = []; s.marks.forEach((m, i) => { const tag = tags.current[i]; if (!tag) return; const p = world.spotOn(m.x, m.y, m.up), x = p && p.x * w, y = p && p.y * h, on = p && x > 34 && x < w - 34 && y > 84 && y < h - 170 && !put.some(q => Math.abs(q.x - x) < 78 && Math.abs(q.y - y) < 27); if (on) { put.push({ x, y }); tag.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; } tag.style.opacity = on ? 1 : 0; });
    };

    /* Scenes: what the golfer does between shots. */
    const act = (kind, more = {}) => s.queue.push({ kind, t: 0, ...more });
    const begin = () => {
      const c = s.scene = s.queue.shift(); if (!c) return false; s.stage = "scene"; s.snap = true; world.aimAt(null); world.showRead(null); world.putAway(); const b = s.from, toPin = Math.atan2(PIN.x - b.x, PIN.y - b.y), stand = world.stand; c.dir = toPin; c.x = b.x; c.y = b.y;
      if (c.kind === "rage") { stand(b.x, b.y, toPin); say(...any(RAGE), 2000); }
      if (c.kind === "hug") { const tree = c.tree, d = Math.atan2(tree.x - c.at.x, tree.y - c.at.y); c.dir = d; const gap = (tree.bush ? 0.42 : 0.3) * world.man.size; world.hug(tree); c.x = tree.x - Math.sin(d) * gap; c.y = tree.y - Math.cos(d) * gap; stand(c.x, c.y, d); say("Hit a tree!", `${first} is upset, and hugs it. "Sorry, buddy."`, 3100); }
      if (c.kind === "limp") { const d = dist(c.at, b), k = Math.min(d, 7) / (d || 1); c.a = { x: b.x + (c.at.x - b.x) * k, y: b.y + (c.at.y - b.y) * k }; c.dir = Math.atan2(b.x - c.a.x, b.y - c.a.y); say("Limping", `${first} hobbles over to the ball.`, 2600); }
      if (c.kind === "bang") { world.prop("goose").put(b.x + 0.5, b.y + 0.4, 0, 0); c.dir = toPin; c.x = b.x - Math.sin(toPin) * 2.4; c.y = b.y - Math.cos(toPin) * 2.4; stand(c.x, c.y, toPin); }
      if (c.kind === "whip") say(...c.say, 2200);
      if (c.kind === "kick") { c.x = b.x - Math.sin(toPin) * 0.45; c.y = b.y - Math.cos(toPin) * 0.45; stand(c.x, c.y, toPin); }
      if (c.kind === "nap") { stand(1.2, -1, 0.4, 0.17); c.dir = 0.4; c.x = 0.85; c.y = -1.85; say("Nap time", `${first} is out cold on the tee. Zzz.`, 3000); }
      show(); return true;
    };
    const play = (dt) => {
      const c = s.scene, man = world.man, t = c.t += dt, long = LONG[c.kind], u = Math.min(1, t / long), up = topAt, cam = (o) => { world.view("act", { x: c.x, y: c.y, dir: c.dir, far: 3.4, dt, ...o }, s.snap); s.snap = false; };
      if (c.kind === "rage") { man.act("rage", t); cam({ far: 2.7, up: 1.8 }); }
      if (c.kind === "hug") { man.act("hug", t); cam({ far: 3, off: 1.45, up: 1.6, mid: 1.1 }); }
      if (c.kind === "limp") { const v = Math.min(1, u * 1.15); c.x = c.a.x + (s.from.x - c.a.x) * v * 0.94; c.y = c.a.y + (s.from.y - c.a.y) * v * 0.94; world.stand(c.x, c.y, c.dir); man.act("limp", v < 1 ? t : 0); cam({ far: 4.2, off: 0.9 }); }
      if (c.kind === "bang") { man.act("bang", t); if (t > 0.95 && !c.shot) { c.shot = true; sound("bang"); say("BANG! (into the air)", "The goose is gone, and the ball hops onto the short grass.", 1700); } const v = Math.max(0, t - 1.05); world.prop("goose").put(s.from.x + 0.5 + v * 1.6, s.from.y + 0.4 - v * 0.8, v * v * 2.2, t); if (t > 1.05) { const k = Math.min(1, v / 1.1), x = s.from.x + (c.to.x - s.from.x) * k, y = s.from.y + (c.to.y - s.from.y) * k; world.ballAt({ x, y, z: up(x, y) + Math.sin(k * Math.PI) * 1.6 }); } c.x = s.from.x - Math.sin(c.dir) * 1.1; c.y = s.from.y - Math.cos(c.dir) * 1.1; cam({ far: 5.6, off: 1.15, up: 2, mid: 1.25 }); }
      if (c.kind === "whip") { const a = t * 3.6, k = 3.2, x = s.from.x + Math.cos(a) * k, y = s.from.y + Math.sin(a) * k; world.prop("cart").put(x, y, -a, t); world.seat(world.prop("cart")); man.act("drive", t); c.x = s.from.x; c.y = s.from.y; cam({ far: 9, off: 0.7, up: 3.4, mid: 0.6 }); }
      if (c.kind === "kick") { man.act("kick", t); if (t > 0.42) { const v = Math.min(1, (t - 0.42) / 0.45); world.ballAt({ x: s.from.x + (c.to.x - s.from.x) * v, y: s.from.y + (c.to.y - s.from.y) * v, z: up(s.from.x + (c.to.x - s.from.x) * v, s.from.y + (c.to.y - s.from.y) * v) }); } cam({ far: 3.6, off: 1, up: 1.4, mid: 0.6 }); }
      if (c.kind === "nap") { man.act("nap", t); cam({ far: 5.2, off: 1.5, up: 1.9, mid: 0.3 }); }
      if (u >= 1) after();
    };
    const after = () => {
      const c = s.scene; if (c?.to) { s.from = c.to; s.lie = surfaceAt(c.to.x, c.to.y); keep(); } world.man.act(); s.scene = null;
      if (begin()) return; if (s.finish) return card(); if (s.next) { const go = s.next; s.next = null; return go(); } address(true);
    };

    /* The cart girl drives up the path to the tee. */
    const cartGirl = () => { s.stage = "cart"; s.clock = 0; s.snap = true; s.skipped = cartVisit(r, perks); s.told = false; s.menu = null; keep(); world.stand(0, 0, pathAt(20) > 0 ? 0.9 : -0.9); show(); };
    const cartMoves = (dt) => {
      const side = Math.sign(pathAt(10)), stop = { x: side * 3.4, y: 3.2 }, dry = [14, 26, 38, 52].every(y => pondOut(pathAt(y), y) > 2), a = dry ? { x: pathAt(52), y: 52 } : { x: side * 34, y: 8 }; s.clock += dt; const cart = world.prop("girl"), t = s.clock; let x, y, way;
      if (s.skipped) { const b = { x: pathAt(-20), y: -30 }, u = t / 4.6; x = a.x + (b.x - a.x) * u; y = a.y + (b.y - a.y) * u; way = Math.atan2(b.x - a.x, b.y - a.y); if (t > 1.6 && !s.told) { s.told = true; say("Skipped you", golfer.name === "Jimmy Lawless" ? "The cart girl drove off because Jimmy was hitting on her. That's you." : "The cart girl has skipped you because Jimmy was hitting on her.", 3200); } if (u >= 1) { cart.hide(); return address(true); } }
      else { const u = Math.min(1, t / 3.2), v = 1 - (1 - u) ** 2; x = a.x + (stop.x - a.x) * v; y = a.y + (stop.y - a.y) * v; way = Math.atan2(stop.x - a.x, stop.y - a.y); if (u >= 1 && !s.menu) { s.menu = { line: any(CART_LINES), list: MENUS[perks.drinks] || MENUS.any }; show(); } }
      cart.put(x, y, way, s.t); world.man.act("drive", 0); const mid = { x: s.skipped ? x * 0.5 : x * 0.55, y: s.skipped ? y * 0.5 : y * 0.45 };
      world.view("act", { ...mid, dir: Math.PI, off: side * 0.35, far: s.skipped ? 11 : 8.5 + Math.max(0, 5 - t * 2), up: 2.6, mid: s.menu ? -0.4 : 0.8, dt }, s.snap); s.snap = false;
    };
    s.order = (item) => { if (!s.menu) return; const said = drink(r, perks, item); s.menu = null; keep(); say(...said, 2600); address(true); };

    /* Powerup button and picking up. */
    s.use = () => {
      const p = s.stage === "aim" && powerButton(r, perks, { lie: s.lie, club: CLUBS[s.club], from: s.from }); if (!p) return;
      if (!p.now) { s.armed = !s.armed; refresh(); return show(); }
      if (perks.power === "mulligan") { spend(r); const b = cur.prev; s.from = { x: b.x, y: b.y }; s.lie = b.lie; s.strokes = b.n; cur.putts = b.putts; cur.prev = null; keep(); say("Mulligan!", "That never happened."); return address(true); }
      const to = betterLie(perks, s.from); if (!to) return say("Too far gone", "No better lie nearby.");
      spend(r); act(perks.power === "cartwhip" ? "whip" : "kick", { to, say: ["Cart Whip!", "The ball ends up somewhere nicer. Funny how that works."] }); if (perks.power !== "cartwhip") say("Foot Wedge", "Nobody saw that."); begin();
    };
    s.pickUp = () => { if (s.stage !== "aim") return; s.skippedHole = !s.strokes; s.strokes = pickUpScore(s.strokes); s.picked = true; finish(false); };

    const strike = () => {
      const club = CLUBS[s.club], miss = s.putting ? 0 : clamp((0.06 - s.acc) / 0.3, -1, 1);
      s.stage = "strike"; s.back = s.putting ? -0.12 - s.power * 0.45 : -0.6 - s.power * 2.1; s.clock = 0; s.fast = 1; s.miss = miss; cur.prev = { x: s.from.x, y: s.from.y, lie: s.lie, n: s.strokes, putts: cur.putts };
      const out = takeShot(r, perks, { from: s.from, lie: s.lie, club, aim: s.aim, power: s.power, full: s.full, hint: s.hint, miss, skills, wind, armed: s.armed, lefty: !!look.lefty }); s.shot = out.shot; s.notes = out.notes; s.armed = false; s.said = 0; world.aimAt(null);
      if (out.toPin) s.aim = Math.atan2(PIN.x - s.from.x, PIN.y - s.from.y); if (s.putting) cur.putts += 1; show();
    };
    // Sea Legs sway the aim. Hero Ball pulls it toward the nearest trouble.
    const pull = () => { if (s.putting) return 0; if (r.sway > 0) return "sway"; if (!has("heroball")) return 0; let best = 0, near = 0.5; [...PONDS, ...BUNKERS].forEach(p => { if (p.y < s.from.y + 40) return; const a = Math.atan2(p.x - s.from.x, p.y - s.from.y) - s.aim; if (Math.abs(a) < near && Math.abs(a) > 0.02) { near = Math.abs(a); best = Math.sign(a); } }); return best * 0.03; };
    s.tap = () => {
      sound();
      if (s.stage === "tour") toTee();
      else if (s.stage === "scene") after();
      else if (s.stage === "flight") s.fast = 8; // plays the rest of the shot at speed
      else if (s.stage === "rest") s.clock = 9;
      else if (s.stage === "aim") { s.settle(); s.stage = "power"; s.power = 0; s.up = true; s.pull = pull(); s.aim0 = s.aim; s.clock = 0; if (s.pull && s.pull !== "sway" && Math.random() < 0.4) say("Hero Ball", "\"I can carry that.\"", 1200); show(); }
      else if (s.stage === "power") { if (s.power < 0.02) return; if (s.putting) strike(); else { s.stage = "acc"; s.acc = 1; s.wait = 0.25; show(); } }
      else if (s.stage === "acc" && s.wait <= 0) strike();
    };
    const toTee = () => { cur.toured = true; keep(); s.met = true; s.next = cartComes(r) ? cartGirl : null; if (r.i === 11 && has("nap")) { act("nap"); if (begin()) return; } if (s.next) { const go = s.next; s.next = null; return go(); } address(true); };
    const landed = () => {
      const { shot } = s, old = s.from, lay = s.lie, hit = shot.events.find(e => e.type === "tree"); s.strokes++; const good = shot.holed || (s.putting ? dist(shot.final, PIN) < 2.7 : ["fairway", "green", "fringe"].includes(shot.surface) && !shot.kind && !shot.whiff);
      if (hit && has("treehug")) act("hug", { tree: TREES[hit.tree], at: old });
      if (shot.holed) return finish(good);
      if (shot.surface === "water" && has("surf")) { s.from = { x: shot.final.x, y: shot.final.y }; s.lie = "water"; if (!shot.whiff) say("Surf's Up!", `${first} grabs a board and plays it from the water. No penalty.`, 2600); }
      else if (shot.surface === "water" || shot.surface === "out") { s.strokes++; s.from = dropSpot(shot, old); s.lie = dist(s.from, old) < 0.1 ? lay : surfaceAt(s.from.x, s.from.y); say(shot.surface === "water" ? "In the water" : "Out of bounds", `One penalty stroke. Dropped next to where it went ${shot.surface === "water" ? "in" : "out"}. Now hitting ${s.strokes + 1}.`, 2800); }
      else {
        s.from = { x: shot.final.x, y: shot.final.y }; s.lie = shot.surface; const left = dist(s.from, PIN);
        if (s.lie === "green" && left < 0.5) { s.strokes++; say("Tap-in"); return finish(good); }
        const past = shot.kind ? (Math.abs(s.miss) < 0.35 ? "Just bad luck." : s.miss > 0 ? "Struck late." : "Struck early.") : Math.abs(s.miss) > 0.55 && !s.putting && !s.hundred ? `Struck ${s.miss > 0 ? "late" : "early"}, so it went ${s.miss > 0 === !look.lefty ? "right" : "left"}.` : "";
        if (!shot.whiff) say({ top: "Topped it!", chunk: "Chunked it!", shank: "SHANK!" }[shot.kind] || LIE[s.lie].label, past || (good && has("trash") && Math.random() < 0.5 ? any(TRASH) : has("bad") && !good ? any(CHEER) : s.lie === "green" ? `${Math.round(left * 3)} feet to the hole` : `${Math.round(dist(old, s.from))} yards. ${Math.round(left)} to go`));
        if (good && has("rage")) act("rage");
        if (scaresGoose(perks) && s.lie === "rough" && Math.random() < 0.45) { const to = gooseSpot(s.from); if (to) act("bang", { to }); }
        if (has("limp") && s.lie === "green") act("limp", { at: old });
      }
      if (s.strokes >= HOLE.par + 6) { s.picked = true; s.queue = []; return finish(false); }
      keep(); s.stage = "rest"; s.clock = 0; show();
    };
    // Scenes play before the card, so a holed putt still gets its reaction.
    const finish = (good) => { s.finish = true; if (good && has("rage")) act("rage"); s.notes2 = endHole(r, perks, s.strokes); calls.current.onSave(); s.stage = "rest"; s.clock = s.queue.length ? 0.9 : 1.1; if (!s.queue.length) card(); else show(); };
    const card = () => { s.stage = "done"; const d = s.strokes - HOLE.par; s.result = { title: s.picked ? (s.skippedHole ? "Skipped it" : "Picked up") : s.strokes === 1 ? "HOLE IN ONE!" : NAMES[d] || `${d} over`, good: d <= 0 && !s.picked, notes: s.notes2 }; show(); };
    s.done = () => calls.current.onHole();

    const resize = () => { if (!box.current) return; const b = box.current.getBoundingClientRect(); world.resize(b.width, b.height); };
    const watch = new ResizeObserver(resize); watch.observe(box.current); resize();
    const lost = () => calls.current.onLost(); el.addEventListener("webglcontextlost", lost); // phones drop the picture when the app sits in the background
    const warm = setTimeout(() => sound("ready"), 300); // starting the sound is slow the first time, so it isn't left to the first tap
    let last = performance.now(), id = 0;
    const frame = (now) => {
      id = requestAnimationFrame(frame);
      // Nothing much moves while the player lines up a shot, so the picture is drawn less often to keep the phone or laptop cool.
      const calm = (s.stage === "aim" && now > s.busy) || s.stage === "done" || (s.stage === "cart" && !!s.menu); if (!calm) s.calmFrom = now; if (calm && now - s.calmFrom > 400 && now - last < (now - s.calmFrom > 45000 ? 95 : 30)) return;
      world.pace(now - last, calm); const dt = Math.min(0.05, (now - last) / 1000) * (s.stage === "flight" ? s.fast : 1); last = now; s.t += dt;
      if (s.stage === "tour") { s.tour += dt / 5; if (s.tour < 1) world.view("tour", { u: s.tour, dt }, s.tour < 0.01); else if (r.i > 0) toTee(); else { if (!s.met) { s.met = true; s.snap = true; world.man.greet(true); show(); } const u = (s.tour - 1) * 5 / 3; world.view("hello", { u, aim: s.aim, dt }, s.snap); s.snap = false; if (u >= 1) toTee(); } }
      if (s.stage === "scene") play(dt);
      if (s.stage === "fly") flying(dt);
      if (s.stage === "cart") cartMoves(dt);
      const quick = r.fx ? r.fx.wild ** 0.4 : 1;
      if ((s.stage === "power" || s.stage === "acc") && s.pull) { s.clock += dt; s.aim = s.pull === "sway" ? s.aim0 + Math.sin(s.clock * 3.4) * 0.09 : s.aim + s.pull * dt; world.turn(s.from, s.aim); }
      if (s.stage === "power") { const speed = s.putting ? 0.34 : 0.78 * quick; s.power += (s.up ? speed : -speed) * dt; if (s.power >= 1) { s.power = 1; s.up = false; } if (s.power <= 0) { s.stage = "aim"; s.power = 0; show(); } s.swing = s.putting ? -0.12 - s.power * 0.45 : -s.power * 2.7; }
      if (s.stage === "acc") { s.wait -= dt; if (s.wait <= 0) s.acc -= dt * 0.95 * quick; if (s.acc <= -0.24) strike(); }
      if (s.stage === "strike") { s.clock += dt; const down = s.putting ? 0.28 : 0.17, u = Math.min(1, s.clock / down); s.swing = s.back * (1 - u * u); if (u >= 1) { if (!s.shot.whiff) sound(s.putting ? "putt" : "hit"); try { navigator.vibrate?.(18); } catch (e) { /* not allowed */ } s.stage = "flight"; s.clock = 0; s.heading = s.aim; if (s.notes.length) say(...s.notes[0], 2000); show(); } }
      if (s.stage === "flight") {
        if (s.putting && !s.shot.whiff) { const want = downhillRush(s.shot.path, Math.floor(s.clock * 60)); s.rush = s.clock ? s.rush + (want - s.rush) * Math.min(1, dt * 5) : want; } else s.rush = 1;
        s.clock += dt * s.rush; const k = s.clock * 60, { path, events } = s.shot, i = Math.min(path.length - 1, Math.floor(k)), a = path[i], b = path[Math.min(path.length - 1, i + 1)], f = Math.min(1, k - i), p = s.shot.whiff ? { ...s.from, z: floatAt(s.from.x, s.from.y) } : { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
        s.swing = s.putting ? Math.min(0.5, -s.back * 0.9 * Math.min(1, s.clock / 0.35)) : 2.75 * (1 - Math.exp(-s.clock * 6));
        while (s.said < events.length && events[s.said].at <= k) { const e = events[s.said++]; sound(e.type === "bounce" ? (e.hard > 3 ? "bounce" : "") : e.type === "skip" ? "splash" : e.type); if (e.type === "splash" || e.type === "skip") { world.splashAt(p); if (HOLE.frog && dist(p, HOLE.frog) < 18) setTimeout(() => sound("frog"), 350); } if (e.type === "tree") say("Hit a tree"); if (e.type === "house") { sound("tree"); say("Hit a building!"); } }
        if (s.shot.whiff) { if (s.clock > 1.2) { s.clock = 0; landed(); } }
        else {
          world.ballAt(p, s.putting ? 0 : Math.min(k, path.length - 1), path); if (!s.putting && s.clock > 1.15) world.hideMan();
          if (s.putting) { // the camera follows the ball, easing to the side to go around the golfer
            const gone = dist(p, s.from) * 0.55, around = 0.6 * world.man.hand * clamp((gone - 0.4) / 1.6, 0, 1); if (gone > 2.3) world.hideMan();
            world.view("address", { from: { x: s.from.x + (p.x - s.from.x) * 0.55 + Math.cos(s.aim) * around, y: s.from.y + (p.y - s.from.y) * 0.55 - Math.sin(s.aim) * around }, aim: s.aim, putting: true, dt });
          }
          else if (s.clock > 0.45) { const left = dist(p, s.shot.final); if (left > 6) { const want = Math.atan2(s.shot.final.x - p.x, s.shot.final.y - p.y); s.heading += Math.atan2(Math.sin(want - s.heading), Math.cos(want - s.heading)) * Math.min(1, dt * 1.5); } world.view("flight", { p, heading: s.heading, back: clamp(5 + s.clock * 6, 5, clamp(dist(s.from, s.shot.final) * 0.12, 6, 17)), dt }); }
          if (i >= path.length - 1) { s.clock = 0; landed(); }
        }
      }
      if (s.stage === "rest") { s.clock += dt; if (s.clock > (s.queue.length ? 1.1 : 1.7) && !begin()) address(true); }
      if (s.stage === "aim" || s.stage === "power" || s.stage === "acc" || s.stage === "strike") { world.view("address", { from: s.from, aim: s.aim, putting: s.putting, spot: s.spot, dt }, s.snap); s.snap = false; }
      if (s.stage !== "scene" && s.stage !== "cart") { world.man.pose(s.swing || 0, s.putting); if (s.lie === "water" && ["aim", "power", "acc", "strike", "flight"].includes(s.stage)) world.surf(s.from, s.aim, s.t); } world.draw(s.t, dt);
      if (fill.current) { fill.current.style.width = `${s.power * 100}%`; mark.current.style.left = `${clamp(s.acc, 0, 1) * 100}%`; mark.current.style.opacity = s.stage === "acc" ? 1 : 0; hold.current.style.left = `${s.power * 100}%`; hold.current.style.opacity = s.stage === "acc" ? 1 : 0; }
    };
    s.aim = lineUp(); world.place(s.from, s.aim, CLUBS[nearestClub(r, 0)].id); world.ballAt({ ...s.from, z: floatAt(s.from.x, s.from.y) }); if (cur.toured) address(true); // back where they left off
    id = requestAnimationFrame(frame); show();
    if (window.__golfTest) window.__golf = s;
    const key = e => { if (e.target.tagName === "BUTTON") return; if (e.code === "Space") { e.preventDefault(); if (!e.repeat) s.tap(); } else if (e.key === "ArrowLeft") { s.turn(-0.012); s.settle(); } else if (e.key === "ArrowRight") { s.turn(0.012); s.settle(); } };
    window.addEventListener("keydown", key);
    return () => { cancelAnimationFrame(id); clearTimeout(warm); clearTimeout(s.toastTimer); watch.disconnect(); window.removeEventListener("keydown", key); el.removeEventListener("webglcontextlost", lost); world.dispose(); };
  }, [r, golfer, perks, team, wind, say]);

  const drag = useRef(null), fingers = useRef(new Map());
  const down = e => { if (["tour", "scene", "flight", "rest"].includes(g.current?.stage)) { g.current.tap(); return; } if (g.current?.stage === "fly") { fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); e.currentTarget.setPointerCapture?.(e.pointerId); return; } drag.current = e.clientX; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const flyMove = e => {
    const list = fingers.current, was = list.get(e.pointerId), now = { x: e.clientX, y: e.clientY }; if (!was) return; const other = [...list].find(([id]) => id !== e.pointerId)?.[1]; list.set(e.pointerId, now);
    if (!other) return g.current.flyDrag(now.x - was.x, now.y - was.y);
    const a = { x: was.x - other.x, y: was.y - other.y }, b = { x: now.x - other.x, y: now.y - other.y }, turn = Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x);
    g.current.flyDrag((now.x - was.x) / 2, (now.y - was.y) / 2, Math.hypot(a.x, a.y) / Math.max(20, Math.hypot(b.x, b.y)), Math.atan2(Math.sin(turn), Math.cos(turn)));
  };
  const move = e => { if (g.current?.stage === "fly") return flyMove(e); if (drag.current === null) return; g.current.turn((e.clientX - drag.current) * (g.current.putting ? 0.0011 : 0.0019)); drag.current = e.clientX; };
  const up = e => { fingers.current.delete(e.pointerId); drag.current = null; g.current?.settle(); };

  if (failed) return <div style={{ margin: "auto", padding: 24, textAlign: "center", fontSize: 18 }}>This phone couldn't start the 3D view. Your round is saved. Close other apps and try again.<button style={{ ...button, display: "block", margin: "18px auto", padding: "0 22px" }} onClick={onExit}>Back to NWI</button></div>;
  const club = CLUBS[ui.club], aiming = ui.stage === "aim", swinging = ui.stage === "power" || ui.stage === "acc", putting = club.id === "PT", rise = Math.round((ui.rise || 0) * 3);
  const doneHoles = r.strokes.slice(0, ui.stage === "done" ? undefined : r.holes.indexOf(HOLE.number)), pars = cardOf(r.place, r.holes), total = toPar(sum(doneHoles) - sum(pars.slice(0, doneHoles.length).map(c => c.par))), lastHole = HOLE.number === r.holes[r.holes.length - 1];
  const away = ui.lie === "green" ? `${Math.round(ui.to * 3)} ft` : `${Math.round(ui.to)} yd`;
  return (
    <div ref={box} style={{ position: "relative", flex: 1, overflow: "hidden", userSelect: "none", WebkitUserSelect: "none" }}>
      <canvas ref={canvas} aria-label="3D golf hole" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", touchAction: "none", display: "block" }}/>
      <div style={{ position: "absolute", left: 10, right: 10, top: 10, display: "flex", gap: 8, pointerEvents: "none" }}>
        <div style={{ ...panel, padding: "6px 12px", lineHeight: 1.15, minWidth: 0, borderLeft: `4px solid ${team.shirt}` }}><div style={{ fontSize: 18, fontWeight: 900, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{golfer.name}</div><div style={{ fontSize: 15 }}><b style={{ color: "#ffd700" }}>{total}</b> · {ui.stage === "done" ? `${ui.strokes} ${ui.strokes === 1 ? "shot" : "shots"}` : `Shot ${ui.strokes + 1}`}</div></div>
        <div style={{ ...panel, padding: "6px 10px", lineHeight: 1.15, flex: 1, whiteSpace: "nowrap" }}><div style={{ fontSize: 18, fontWeight: 900 }}>{away}{Math.abs(rise) > 1 && <span style={{ fontSize: 14, fontWeight: 600, opacity: 0.85 }} aria-label={`${Math.abs(rise)} feet ${rise > 0 ? "uphill" : "downhill"}`}> {rise > 0 ? "↑" : "↓"}{Math.abs(rise)} ft</span>}</div><div style={{ fontSize: 14, opacity: 0.8 }}>Hole {HOLE.number}, par {HOLE.par}</div></div>
        <div style={{ ...panel, padding: "6px 10px", textAlign: "center", lineHeight: 1.15 }}><div aria-hidden="true" style={{ fontSize: 19, fontWeight: 900, transform: `rotate(${ui.windTo || 0}rad)` }}>↑</div><div style={{ fontSize: 14, whiteSpace: "nowrap" }}>{wind.mph} mph</div></div>
        <button aria-label="Leave and save the round" onClick={onExit} style={{ ...button, width: 48, pointerEvents: "auto" }}>✕</button>
      </div>
      {toast && ui.stage !== "done" && <div role="status" style={{ position: "absolute", left: 20, right: 20, top: ui.stage === "scene" ? 84 : "22%", textAlign: "center", pointerEvents: "none" }}><div style={{ ...panel, display: "inline-block", padding: "10px 20px" }}><div style={{ fontSize: 26, fontWeight: 900, color: "#ffd700" }}>{toast.title}</div>{toast.more && <div style={{ fontSize: 16 }}>{toast.more}</div>}</div></div>}
      {aiming && putting && ui.read != null && <div style={{ position: "absolute", left: 10, right: 10, top: 74, display: "flex", justifyContent: "center", pointerEvents: "none" }}><div style={{ ...panel, padding: "6px 14px", textAlign: "center", lineHeight: 1.25 }}><div style={{ fontSize: 18, fontWeight: 800, color: "#ffd700" }}>{readText(ui.read)}</div><div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, fontSize: 14, marginTop: 2 }}>Flat<span aria-hidden="true" style={{ width: 60, height: 6, borderRadius: 3, background: "linear-gradient(90deg,#19d65a,#ffd91f,#ff2418)" }}/>Steep</div><div style={{ fontSize: 14, opacity: 0.85 }}>White lines run downhill</div></div></div>}
      {aiming && ui.lie !== "green" && <button onClick={() => g.current.flyOver()} style={{ ...button, position: "absolute", right: 10, top: 74, padding: "4px 14px", minHeight: 44, fontSize: 16 }}>Fly over</button>}
      {ui.stage === "fly" && ui.marks && <>
        <div aria-hidden="true" style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}><div ref={middle} style={{ position: "absolute", left: 0, top: 0, fontSize: 30, fontWeight: 400, lineHeight: 1, textShadow: "0 0 4px #000" }}>+</div>{ui.marks.map((m, i) => <div key={i} ref={x => { tags.current[i] = x; }} style={{ position: "absolute", left: 0, top: 0, opacity: 0, padding: "2px 8px", borderRadius: 8, fontSize: 15, fontWeight: 800, whiteSpace: "nowrap", color: m.color || "#fff", background: m.back || "rgba(7,10,16,0.8)" }}>{m.text}</div>)}</div>
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "26px 12px 12px", background: "linear-gradient(transparent,rgba(5,8,14,0.85) 45%)", display: "grid", gap: 8, pointerEvents: "none" }}>
          <div style={{ textAlign: "center", textShadow: "0 1px 4px #000", lineHeight: 1.25 }}><div ref={where} style={{ fontSize: 18, fontWeight: 800, color: "#ffd700", minHeight: 22 }}/><div style={{ fontSize: 15 }}>Drag to move. Two fingers zoom and turn.</div></div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6,minmax(0,1fr))", gap: 6, pointerEvents: "auto" }}>{[["ball", "Ball"], ["pin", "Green"], ["turn", "Turn"], ["tilt", "Tilt"], ["out", "−", "Zoom out"], ["in", "+", "Zoom in"]].map(([id, text, name]) => <button key={id} aria-label={name} onClick={() => g.current.flyTo(id)} style={{ ...button, padding: 0, fontSize: name ? 24 : 16 }}>{text}</button>)}</div>
          <div style={{ display: "flex", gap: 8, pointerEvents: "auto" }}>
            <button aria-label="Longer club" style={{ ...button, width: 48 }} onClick={() => g.current.change(-1)}>‹</button>
            <div aria-live="polite" style={{ ...panel, flex: "0 0 92px", display: "grid", placeContent: "center", textAlign: "center", lineHeight: 1.1 }}><div style={{ fontSize: 17, fontWeight: 800 }}>{club.name}</div><div style={{ fontSize: 16, color: "#ffd700" }}>{Math.round(ui.reach?.yards || 0)} yd</div></div>
            <button aria-label="Shorter club" style={{ ...button, width: 48 }} onClick={() => g.current.change(1)}>›</button>
            <button onClick={() => g.current.land()} style={{ ...fire, flex: 1, minHeight: 58, padding: "0 6px", fontSize: 18, lineHeight: 1.1 }}>Back to my shot</button>
          </div>
        </div>
      </>}
      {ui.stage === "tour" && <div style={{ position: "absolute", left: 16, right: 16, bottom: 24, textAlign: "center", pointerEvents: "none", textShadow: "0 2px 10px #000" }}><div style={{ fontSize: 34, fontWeight: 900 }}>{ui.met ? golfer.name : `Hole ${HOLE.number}${HOLE.name ? `: ${HOLE.name}` : ""}`}</div><div style={{ fontSize: 18 }}>{ui.met ? `Handicap ${golfer.hcp}` : `${HOLE.course}. Par ${HOLE.par}, ${HOLE.yards} yards. Tap to start.`}</div></div>}
      {(ui.stage === "flight" || ui.stage === "scene") && <div style={{ position: "absolute", left: 0, right: 0, bottom: 18, textAlign: "center", fontSize: 15, opacity: 0.85, pointerEvents: "none", textShadow: "0 1px 4px #000" }}>Tap to {ui.stage === "flight" ? "fast forward" : "skip"}</div>}
      {ui.scene === "rage" && <div aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "radial-gradient(circle,rgba(255,0,0,0.12) 35%,rgba(200,0,0,0.6))", animation: "nwiRage 0.35s infinite alternate" }}/>}
      <style>{"@keyframes nwiRage{from{opacity:.55}to{opacity:1}}"}</style>
      {ui.stage === "cart" && ui.menu && <div style={{ position: "absolute", left: 12, right: 12, bottom: 16, display: "grid", gap: 8 }}><div style={{ ...panel, background: "rgba(13,21,36,0.94)", padding: 14, display: "grid", gap: 8 }}><div style={{ fontSize: 22, fontWeight: 900 }}>Cart girl!</div><div style={{ fontSize: 16 }}>{ui.menu.line}</div>{ui.menu.list.map(item => <button key={item[0]} style={button} onClick={() => g.current.order(item)}>{item[0]}</button>)}</div></div>}
      {ui.stage === "done" && <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 14, background: "rgba(3,5,9,0.45)", overflowY: "auto" }}><div style={{ ...panel, background: "#0d1524", padding: 18, width: "100%", maxWidth: 380, textAlign: "center", display: "grid", gap: 10 }}><div style={{ fontSize: 36, fontWeight: 900, lineHeight: 1.05, color: ui.result.good ? "#4ade80" : "#ffd700" }}>{ui.result.title}</div><div style={{ fontSize: 18 }}>{ui.strokes} on a par {HOLE.par}. {total === "E" ? "Even par" : total} for the round.</div>{ui.result.notes.map(n => <div key={n} style={{ fontSize: 18, fontWeight: 700, color: "#ffd700" }}>{n}</div>)}<Card r={r} golfer={golfer}/><button style={{ ...fire, minHeight: 54, fontSize: 20 }} onClick={() => g.current.done()}>{lastHole ? "Finish the round" : "Next hole"}</button></div></div>}
      {(aiming || swinging || ui.stage === "strike") && <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "26px 12px 12px", background: "linear-gradient(transparent,rgba(5,8,14,0.85) 45%)", display: "grid", gap: 8, pointerEvents: "none" }}>
        {aiming && (ui.power || mayPickUp(perks, ui.strokes)) && <div style={{ display: "flex", gap: 8, justifyContent: "center", pointerEvents: "auto" }}>
          {ui.power && <button aria-pressed={!!ui.armed} onClick={() => g.current.use()} style={{ ...button, padding: "4px 16px", lineHeight: 1.15, fontSize: 16, border: "2px solid #ffd700", background: ui.armed ? "#ffd700" : "rgba(7,10,16,0.8)", color: ui.armed ? "#07090e" : "#ffd700" }}>{ui.power.name}{ui.armed ? ": ready" : ""}</button>}
          {mayPickUp(perks, ui.strokes) && <button onClick={() => (sure === ui.strokes ? g.current.pickUp() : setSure(ui.strokes))} style={{ ...button, padding: "4px 14px", fontSize: 16, ...(sure === ui.strokes ? { background: "#fff", color: "#07090e" } : null) }}>{sure === ui.strokes ? `Take ${pickUpScore(ui.strokes)}? Tap again` : "Pick up?"}</button>}
        </div>}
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

// The scorecard so far. A circle is under par, a square is over.
function Card({ r, golfer }) {
  const card = cardOf(r.place, r.holes), nines = card.length > 9 ? [card.slice(0, 9), card.slice(9)] : [card], cell = { padding: "4px 0", fontSize: 14, textAlign: "center", width: "8.5%" };
  return <div style={{ display: "grid", gap: 8 }}>{nines.map((nine, k) => { const made = r.strokes.slice(k * 9, k * 9 + 9); return (
    <table key={nine[0].n} style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", fontVariantNumeric: "tabular-nums" }}><tbody>
      <tr style={{ opacity: 0.7 }}><th scope="row" style={{ ...cell, width: "13%", textAlign: "left", fontWeight: 400 }}>Hole</th>{nine.map(c => <td key={c.n} style={cell}>{c.n}</td>)}<td style={{ ...cell, width: "10%" }}>{nines.length > 1 ? (k ? "In" : "Out") : "Tot"}</td></tr>
      <tr style={{ opacity: 0.7 }}><th scope="row" style={{ ...cell, textAlign: "left", fontWeight: 400 }}>Par</th>{nine.map(c => <td key={c.n} style={cell}>{c.par}</td>)}<td style={cell}>{sum(nine.map(c => c.par))}</td></tr>
      <tr><th scope="row" aria-label={golfer.name} style={{ ...cell, textAlign: "left" }}>Score</th>{nine.map((c, i) => { const n = made[i], d = n - c.par; return <td key={c.n} style={cell}>{n ? <span style={{ display: "inline-block", minWidth: 22, lineHeight: "20px", fontWeight: 800, border: `1px solid ${d < 0 ? "#4ade80" : d > 0 ? "rgba(255,255,255,0.45)" : "transparent"}`, borderRadius: d < 0 ? 11 : 3, color: d < 0 ? "#4ade80" : "#fff" }}>{n}</span> : "·"}</td>; })}<td style={{ ...cell, fontWeight: 800 }}>{made.length ? sum(made) : ""}</td></tr>
    </tbody></table>); })}</div>;
}

function Final({ r, golfer, team, onDone }) {
  const card = cardOf(r.place, r.holes), gross = sum(r.strokes), par = sum(card.map(c => c.par)), net = gross - sum(card.map(c => shotsBack(Math.min(36, golfer.hcp), c.index)));
  return (
    <div style={{ flex: 1, overflowY: "auto", display: "grid", placeItems: "center", padding: 14 }}><div style={{ width: "100%", maxWidth: 400, textAlign: "center", display: "grid", gap: 14 }}>
      {golfer.face && <img src={golfer.face} alt="" crossOrigin="anonymous" style={{ width: 84, height: 100, borderRadius: "50%", objectFit: "cover", margin: "0 auto", border: `3px solid ${team.shirt}` }}/>}
      <div><div style={{ fontSize: 30, fontWeight: 900 }}>{golfer.name}</div><div style={{ fontSize: 17, opacity: 0.8 }}>{HOLE.course}</div></div>
      <div style={{ fontSize: 52, fontWeight: 900, lineHeight: 1, color: "#ffd700" }}>{toPar(gross - par)}</div>
      <div style={{ fontSize: 18 }}>{gross} gross, {net} net ({toPar(net - par)})</div>
      <Card r={r} golfer={golfer}/>
      <button style={{ ...fire, minHeight: 56, fontSize: 21 }} onClick={onDone}>Done</button>
    </div></div>
  );
}

// Lays out the hole the round is on. over means every hole is played.
const open = (r, n = 0) => { const over = r.strokes.length >= r.holes.length; setHole(r.place, r.holes[Math.min(r.i, r.holes.length - 1)]); if (!over) startHole(r); return { n, over }; };

// round is the saved round (see quirks.newRound). onSave runs after every shot, onDone when the last card is closed.
export default function Golf3D(props) {
  const place = props.round.place, [map, setMap] = useState(""), load = useCallback(() => { setMap(""); Promise.all([loadMap(place), loadBody()]).then(() => setMap("ready"), () => setMap("failed")); }, [place]);
  useEffect(load, [load]);
  if (map === "ready") return <Round {...props}/>;
  return <div role="dialog" aria-label="NWI Golf" style={{ position: "fixed", inset: 0, zIndex: 2500, background: "#07090e", color: "#fff", display: "grid", placeContent: "center", gap: 14, textAlign: "center", padding: 24, fontSize: 18 }}>
    {map ? <>Couldn't load the course. Your round is saved. Check your connection.<button style={{ ...fire, minHeight: 52 }} onClick={load}>Try again</button><button style={button} onClick={props.onExit}>Back to NWI</button></> : "Walking to the first tee..."}
  </div>;
}

function Round({ golfer: p, round: r, T, onSave, onDone, onExit }) {
  const [now, setNow] = useState(() => open(r)), timer = useRef(0);
  // Laying out a hole takes a moment, so the message goes up first and the tap feels instant.
  const next = useCallback(() => { setNow(was => ({ n: was.n, waiting: true })); clearTimeout(timer.current); timer.current = setTimeout(() => setNow(was => open(r, was.n + 1)), 60); }, [r]); useEffect(() => () => clearTimeout(timer.current), []);
  const team = T.of(r.shirt) || T.of(p.team) || T.list[0];
  // Fixed for the whole round, so a change in admin can't restart a hole that is being played.
  const [golfer] = useState(() => ({ name: p.name, hcp: p.handicap, face: faceOf(p.photo), look: r.shirt ? { ...p.look, shirt: "" } : p.look })), [perks] = useState(p.perks), [side] = useState(team);
  // The picture can only be rebuilt while the app is on screen.
  const lost = useCallback(() => { const again = () => { if (document.hidden) return; document.removeEventListener("visibilitychange", again); next(); }; if (document.hidden) document.addEventListener("visibilitychange", again); else again(); }, [next]);
  return (
    <div role="dialog" aria-label="NWI Golf" style={{ position: "fixed", inset: 0, zIndex: 2500, background: "#07090e", color: "#fff", display: "flex", flexDirection: "column", padding: "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)" }}>
      {now.waiting ? <div style={{ margin: "auto", fontSize: 18 }}>Walking to the next tee...</div> : now.over ? <Final r={r} golfer={golfer} team={side} onDone={onDone}/> : <Game key={now.n} r={r} golfer={golfer} perks={perks} team={side} onSave={onSave} onHole={next} onExit={onExit} onLost={lost}/>}
    </div>
  );
}

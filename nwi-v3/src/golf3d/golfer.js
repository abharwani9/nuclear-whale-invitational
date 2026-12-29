// src/golf3d/golfer.js
// Models a golfer from their look (see looks.js), plus the turning preview used in admin. Yards; the golfer faces +x.
// The body comes from person.js. Here it gets clothes, hair, a hat and a club, and learns to swing.
import {
  ACESFilmicToneMapping, Bone, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera, Quaternion, SRGBColorSpace, Scene, Skeleton, SkinnedMesh, SphereGeometry, TorusGeometry, Vector2, Vector3, WebGLRenderer,
} from "three";
import { curve, eyeMaterial, hairMaterial, loadBody, person, rounder, skinMaterial, surface } from "./person";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function label(text, color) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 128; const g = c.getContext("2d");
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle"; let size = 84; do { g.font = `900 ${size}px 'Barlow Condensed',Arial`; size -= 4; } while (g.measureText(text).width > 236 && size > 20);
  g.fillText(text, 128, 68); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
// The team's logo on a white patch. Teams without a logo, or one that won't load, get their emoji.
function patch({ logo, emoji }) {
  const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace;
  const round = () => { g.clearRect(0, 0, 256, 256); g.fillStyle = "#ffffff"; g.beginPath(); g.arc(128, 128, 124, 0, 7); g.fill(); }, plain = () => { round(); g.fillStyle = "#000000"; g.font = "150px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(emoji || "", 128, 140); t.needsUpdate = true; };
  if (!logo) { plain(); return t; }
  const img = new Image(); img.crossOrigin = "anonymous"; img.onerror = plain;
  img.onload = () => {
    const small = document.createElement("canvas"), n = 128, s = small.getContext("2d", { willReadFrequently: true }); small.width = small.height = n; let x0 = 0, y0 = 0, x1 = n, y1 = n;
    try { // trim the empty border many logos have
      s.drawImage(img, 0, 0, n, n); const px = s.getImageData(0, 0, n, n).data, solid = []; for (let i = 0; i < n * n; i++) if (px[i * 4 + 3] > 40) solid.push(i); const xs = solid.map(i => i % n), ys = solid.map(i => Math.floor(i / n));
      if (solid.length > 40) [x0, y0, x1, y1] = [xs.reduce((a, b) => Math.min(a, b)), ys[0], xs.reduce((a, b) => Math.max(a, b)) + 1, ys[ys.length - 1] + 1];
    } catch (e) { /* the logo's site doesn't allow reading it, so use it whole */ }
    const fx = img.width / n, fy = img.height / n, sw = (x1 - x0) * fx, sh = (y1 - y0) * fy, k = 232 / Math.hypot(sw, sh), w = sw * k, h = sh * k; round(); g.drawImage(img, x0 * fx, y0 * fy, sw, sh, 128 - w / 2, 128 - h / 2, w, h); t.needsUpdate = true;
  };
  img.src = logo; return t;
}

/* ---------- hair ---------- */
// These work on directions from the middle of the head: d.x is forward, d.y up, and turn is 0 at the nose, 1.57 at the ears, 3.14 at the back.
const grain = (d, k) => Math.sin(d.x * k + d.y * k * 0.7) * Math.sin(d.z * k * 1.1 + 1.7) * Math.sin(d.y * k * 0.9 + d.x * 3 + 0.6);
const round = (d) => Math.atan2(Math.abs(d.z), d.x);
const LINE = [[0, 0.6], [0.42, 0.6], [0.72, 0.5], [0.98, 0.34], [1.16, 0.02], [1.3, -0.08], [1.42, 0.2], [1.72, 0.22], [1.95, -0.2], [2.3, -0.46], [3.15, -0.52]];
const BACK = [[0, 0.8], [0.3, 0.84], [0.6, 0.93], [0.85, 0.72], [1.05, 0.34], ...LINE.slice(4)]; // a receding hairline
const STYLES = {
  buzz: (d) => 0.0032 + 0.001 * smooth(0.3, 0.8, d.y),
  short: (d, top) => mix(0.006, 0.017, top) + grain(d, 19) * 0.003,
  crew: (d, top) => mix(0.0035, 0.016 + 0.012 * smooth(-0.1, 0.7, d.x), top) + grain(d, 26) * 0.003,
  parted: (d, top) => mix(0.008, 0.022 + 0.009 * d.z + 0.008 * smooth(0, 0.7, d.x), top) - 0.015 * Math.exp(-(((d.z + 0.42) / 0.05) ** 2)) * top * smooth(-0.35, 0.1, d.x),
  swept: (d, top) => mix(0.007, 0.02 + 0.026 * smooth(-0.2, 0.75, d.x), top) + 0.0035 * Math.sin(d.z * 30) * top,
  curly: (d, top) => mix(0.012, 0.03, top) + Math.abs(grain(d, 17)) * 0.022 + grain(d, 31) * 0.007,
  afro: (d) => 0.05 + 0.014 * smooth(0, 0.8, d.y) + grain(d, 34) * 0.005,
  long: (d, top) => mix(0.013, 0.02, top) + 0.0025 * Math.sin(d.z * 26) - 0.01 * Math.exp(-((d.z / 0.05) ** 2)) * top * smooth(-0.4, 0.1, d.x),
  mullet: (d, top) => mix(0.006, 0.021, top) + grain(d, 21) * 0.004 + 0.016 * smooth(2.1, 2.9, round(d)) * smooth(0.4, -0.2, d.y),
  bun: (d, top) => mix(0.005, 0.009, top) + 0.0015 * Math.sin(d.z * 40),
  receding: (d, top) => mix(0.006, 0.01, top) + grain(d, 21) * 0.002,
  balding: (d) => 0.0085 + grain(d, 21) * 0.0025,
};
const CHEEK = [[0, -0.24], [0.3, -0.24], [0.5, -0.3], [0.8, -0.3], [1.05, -0.12], [1.2, 0.05], [1.36, 0.06]];
// How thickly a beard grows at a spot on the face, 0 to 1.
const growth = (beard, at) => (s) => {
  if (s.ear > 0.05) return 0; const { y } = s.d, over = smooth(at.mouth.y + 0.002, at.mouth.y + 0.007, s.y) * smooth(Math.max(at.tip.y - 0.006, at.mouth.y + 0.022), Math.max(at.tip.y - 0.012, at.mouth.y + 0.016), s.y) * smooth(0.04, 0.028, Math.abs(s.z)); if (beard === "mustache") return over;
  return Math.max(over, smooth(0.02, -0.07, y - curve(CHEEK, s.turn)) * smooth(1.5, 1.36, s.turn) * smooth(-1.25, -1.1, y) * (beard === "goatee" ? smooth(0.55, 0.42, s.turn) : 1) * (1 - smooth(0.4, 0.62, s.lip)));
};
const BEARDS = { stubble: 0.0022, short: 0.006, goatee: 0.009, full: 0.015, long: 0.021, mustache: 0.0115 };

const growthBall = (r) => { const g = new SphereGeometry(r, 18, 14), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.05 * Math.sin(p.getY(i) / r * 9 + p.getX(i) / r * 5); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } g.computeVertexNormals(); return g; };

// Adds rings in between so the outline is a curve.
const eased = (r, more = 4) => { const out = []; for (let i = 0; i < r.length - 1; i++) for (let j = 0; j < more; j++) { const [a, b, c, d] = [r[Math.max(0, i - 1)], r[i], r[i + 1], r[Math.min(r.length - 1, i + 2)]], t = j / more; out.push([0, 1, 2, 3, 4, 5].map(k => { const [w, x, y, z] = [a, b, c, d].map(v => v[k] ?? 2); return 0.5 * (2 * x + (y - w) * t + (2 * w - 5 * x + 4 * y - z) * t * t + (3 * x - w - 3 * y + z) * t ** 3); })); } out.push(r[r.length - 1]); return out; };
function loft(rings, around = 16) {
  const pos = [], idx = [], n = rings.length, power = (v, k) => Math.sign(v) * Math.abs(v) ** (2 / k);
  rings.forEach(([y, x, z, rx, rz, k = 2]) => { for (let i = 0; i < around; i++) { const a = i / around * Math.PI * 2; pos.push(x + power(Math.cos(a), k) * rx, y, z + power(Math.sin(a), k) * rz); } });
  for (let k = 0; k < n - 1; k++) for (let i = 0; i < around; i++) { const a = k * around + i, b = k * around + (i + 1) % around, c = a + around, d = b + around; idx.push(a, c, b, b, c, d); }
  [0, n - 1].forEach(k => { const [y, x, z] = rings[k], mid = pos.length / 3; pos.push(x, y, z); for (let i = 0; i < around; i++) { const a = k * around + i, b = k * around + (i + 1) % around; if (k) idx.push(a, mid, b); else idx.push(a, b, mid); } });
  const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
}


// Works out where everything is on this head, in the terms the hair and beard shapes use.
function mapHead(q) {
  const { P, joint: J, share } = q, HEAD = [q.B("head")], eye = J["l-eye"].clone().add(J["r-eye"]).multiplyScalar(0.5), eyeZ = Math.abs(J["l-eye"].z), on = [], ears = q.moved("earsOut"), lips = q.moved("lipsFull"), chinSet = q.moved("chinBone");
  let crown = -9, back = 9, nose = -1, width = 0, chin = 9; new Set(q.tris.skin.length ? Array.from(q.tris.skin, r => q.tris.ref[r]) : []).forEach(i => { if (share(i, HEAD) < 0.5) return; on.push(i); const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; crown = Math.max(crown, y); if (y > eye.y - 0.02) back = Math.min(back, x); if (nose < 0 || x > P[nose * 3]) if (Math.abs(z) < 0.02) nose = i; if (y > eye.y + 0.03) width = Math.max(width, Math.abs(z)); });
  chinSet.forEach((v, i) => { if (v > 0.35) chin = Math.min(chin, P[i * 3 + 1]); }); let my = 0, mx = 0, mw = 0; lips.forEach((v, i) => { if (v > 0.5) { my += P[i * 3 + 1] * v; mx += P[i * 3] * v; mw += v; } }); const mouth = new Vector3(mx / mw, my / mw, 0), tip = new Vector3(P[nose * 3], P[nose * 3 + 1], 0), front = eye.x + 0.017, mid = (front + back) / 2, deep = (front - back) / 2, browY = eye.y + 0.0225, hairY = browY + (crown - browY) * 0.5;
  const scale = [[chin - 0.02, -1.12], [chin, -1], [mouth.y, -0.5], [tip.y - 0.012, -0.27], [eye.y, 0.115], [browY, 0.31], [hairY, 0.6], [crown, 1]], level = (y) => { for (let i = 1; i < scale.length; i++) if (y <= scale[i][0] || i === scale.length - 1) { const [a, u] = scale[i - 1], [b, v] = scale[i]; return clamp(u + (v - u) * (y - a) / (b - a), -1.25, 1); } return 1; };
  const spots = new Map(); on.forEach(i => { const x = P[i * 3], y = level(P[i * 3 + 1]), z = P[i * 3 + 2], turn = Math.atan2(Math.abs(z) / width, (x - mid) / deep), flat = Math.sqrt(Math.max(0, 1 - y * y)); spots.set(i, { d: new Vector3(Math.cos(turn) * flat, y, Math.sign(z) * Math.sin(turn) * flat), turn, ear: ears.get(i) || 0, lip: lips.get(i) || 0, x, y: P[i * 3 + 1], z }); });
  let lobe = null; ears.forEach((v, i) => { const y = P[i * 3 + 1]; if (v > 0.45 && P[i * 3 + 2] > 0 && (!lobe || y < lobe.y)) lobe = new Vector3(P[i * 3], y, P[i * 3 + 2]); });
  return { spots, eye, eyeZ, crown, back, width, chin, mouth, tip, mid, deep, browY, hairY, lobe };
}
const SWEEP = { swept: [-0.9, 0.35, 0], parted: [0.1, 0.1, -0.9], short: [0.35, 0, 0.1], crew: [0.45, 0.3, 0], long: [-0.3, -0.5, 0], mullet: [-0.6, -0.3, 0], bun: [-0.8, 0.2, 0], receding: [-0.5, -0.1, 0] };

function dressHead({ add, head, m, skull, q, at, look, wear, shirtColor }) {
  const { hair = "short", hat, beard } = look, hairColor = new Color(look.hairColor || "#2a1e17"), skinColor = new Color(look.skin || "#d9a583"), hatMat = surface({ color: look.hatColor || shirtColor, roughness: 0.9, side: DoubleSide }, { colors: "diffuseColor.rgb*=.95+.1*n3(at*vec3(900.,900.,900.));" + (hat === "cap" || hat === "backwards" ? "float pa=abs(sin(atan(at.z,at.x)*3.+1.5708));diffuseColor.rgb*=1.-.3*smoothstep(.05,.015,pa)*step(.05,at.y);" : ""), bumps: "normal=bumped(-vViewPosition,normal,n3(at*900.)*.0003);" }), black = m("#15161a", 0.4), covered = ["cap", "backwards", "bucket", "fedora", "beanie", "turban"].includes(hat), spots = at.spots;
  // One coat of hair: long(spot) is its length and full(spot) how thickly it grows there.
  const coat = (long, full, layers, color, sweep, opts) => {
    const L = new Map(), D = new Map(); spots.forEach((s, i) => { const f = full(s); if (f > 0.02) { D.set(i, f); L.set(i, long(s)); } }); const tris = q.pick(q.tris.skin, i => D.has(i)), dense = (i) => D.get(i) || 0; if (!tris.length) return;
    const geo = q.shape(tris, { layer: { count: layers, dense, at: (i, h) => { const l = (L.get(i) || 0) * smooth(0, 0.35, dense(i)), s = spots.get(i), c = sweep && s ? sweep(s) : [0, 0, 0], k = l * h, b = k * h; const under = covered && s ? 0.02 * smooth(0.34, 0.46, s.d.y) : 0; return [0, 1, 2].map(a => q.N[i * 3 + a] * (k + 0.0006 - under) + c[a] * b); } } }); wear(geo, hairMaterial(color, opts), false);
  };
  if (hair !== "bald") {
    const grow = STYLES[hair] || STYLES.short, line = hair === "receding" ? BACK : LINE, lift = { swept: 1.15, afro: 1, curly: 1.1 }[hair] || 0.95, way = SWEEP[hair] || [0, 0, 0], kinky = hair === "afro" || hair === "curly";
    const edge = (s) => s.ear > 0.05 ? 0 : smooth(-0.035, 0.05, s.d.y - curve(line, s.turn)) * (hair === "balding" ? smooth(0.6, 0.48, s.d.y + (s.d.x > 0 ? s.d.x * 0.5 : 0)) : 1);
    const long = (s) => { const v = Math.max(0.0035, grow(s.d, smooth(0.3, 0.75, s.d.y)) * lift); return covered && s.d.y > 0.1 ? Math.min(v, 0.004) : hat === "headband" ? Math.min(v, 0.007 + 0.03 * smooth(0.62, 0.8, s.d.y)) : v; };
    coat(long, edge, hair === "buzz" ? 6 : kinky ? 20 : 15, hair === "buzz" ? hairColor.clone().lerp(skinColor, 0.12) : hairColor, (s) => { const top = smooth(0.35, 0.75, s.d.y); return [way[0] * top - 0.15 * (1 - top), way[1] * top - 0.75 * (1 - top), way[2] * top]; }, { fine: kinky ? 6 : 9, curl: kinky ? 1 : 0.2 });
    const lock = surface({ color: hairColor, roughness: 0.6, side: DoubleSide }, { colors: "float lk=n3(at*vec3(230.,14.,230.));diffuseColor.rgb*=.45+.9*lk;", bumps: "normal=bumped(-vViewPosition,normal,n3(at*vec3(230.,14.,230.))*.004);" });
    if (hair === "long") add(skull, loft([[0.07, -0.056, 0, 0.056, 0.098], [0, -0.07, 0, 0.056, 0.108], [-0.09, -0.08, 0, 0.044, 0.11], [-0.17, -0.09, 0, 0.032, 0.1], [-0.215, -0.092, 0, 0.012, 0.08]], 26), lock, 0, 0, 0);
    if (hair === "mullet") add(skull, loft([[-0.02, -0.066, 0, 0.05, 0.08], [-0.09, -0.074, 0, 0.044, 0.082], [-0.15, -0.082, 0, 0.03, 0.074], [-0.18, -0.086, 0, 0.01, 0.055]], 24), lock, 0, 0, 0);
    if (hair === "bun" && !covered) { add(skull, growthBall(0.042), lock, -0.105, 0.1, 0); add(skull, new TorusGeometry(0.022, 0.006, 8, 18).rotateY(Math.PI / 2 + 0.6), black, -0.082, 0.082, 0); }
  }
  if (BEARDS[beard]) {
    const t = BEARDS[beard], rough = beard === "stubble", grows = growth(beard, at), full = (s) => grows(s) * (rough ? 0.34 : 1);
    coat((s) => rough ? 0.0014 : (s.d.y > -0.45 && s.turn < 0.5 ? Math.max(0.007, t * 0.6) : t + grain(s.d, 24) * 0.002) * mix(0.6, 1, smooth(0, -0.5, s.d.y)) + ({ full: 0.012, long: 0.06, goatee: 0.01 }[beard] || 0) * smooth(-0.7, -1, s.d.y) * smooth(0.9, 0.3, s.turn), full, rough ? 4 : beard === "long" ? 22 : 13, rough ? hairColor.clone().lerp(skinColor, 0.42) : hairColor, () => [0.1, -0.8, 0], { fine: 10 });
  }
   const thick = look.brows === "bushy" ? 0.0052 : 0.0034; coat(() => (look.brows === "bushy" ? 0.0062 : 0.0036), (s) => { if (s.d.x < 0) return 0; const u = (Math.abs(s.z) - at.eyeZ + 0.021) / 0.05; if (u < -0.08 || u > 1.05) return 0; const mid = at.browY - 0.0015 + 0.0058 * Math.sin(clamp(u, 0, 1) * 2.5) - 0.0045 * u; return smooth(thick * 1.5, thick * 0.45, Math.abs(s.y - mid)) * smooth(-0.08, 0.1, u) * smooth(1.05, 0.7, u) * 0.8; }, 6, hair === "bald" && !look.hairColor ? "#2a1e17" : hairColor, (s) => [0.1, 0.25, Math.sign(s.z) * 1.1], { fine: 12 });

  const shell = (r, tall) => new SphereGeometry(r, 48, 24, 0, 6.2832, 0, tall), hatBox = new Group(); if (hat) skull.add(hatBox); const on = (...x) => add(hatBox, ...x);
  if (hat === "cap" || hat === "backwards") {
    const h = new Group(), piece = (...x) => add(h, ...x); piece(loft(eased([[0.045, 0, 0, 0.122, 0.109, 2.2], [0.09, 0, 0, 0.12, 0.107, 2.2], [0.125, -0.002, 0, 0.105, 0.095, 2.1], [0.148, -0.004, 0, 0.076, 0.07], [0.16, -0.006, 0, 0.034, 0.032], [0.163, -0.006, 0, 0.004, 0.004]]), 48), hatMat, 0, 0, 0); piece(new SphereGeometry(0.009, 8, 6), hatMat, -0.006, 0.164, 0);
    const brim = new BufferGeometry(), pos = [], idx = []; for (let i = 0; i <= 20; i++) { const a = (i / 20 - 0.5) * 2.3, drop = 0.02 * (Math.sin(a) ** 2); [[0.104, 0.092, 0.058], [0.106 + 0.082 * Math.cos(a) ** 0.6, 0.096, 0.05 - 0.022 * Math.cos(a)]].forEach(([rx, rz, y]) => pos.push(rx * Math.max(0.3, Math.cos(a)) + (rx > 0.107 ? 0.004 : 0), y - drop, rz * Math.sin(a))); if (i < 20) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); } }
    brim.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); brim.setIndex(idx); brim.computeVertexNormals(); piece(brim, Object.assign(hatMat.clone(), { side: DoubleSide }), 0, 0, 0); if (hat === "backwards") h.rotation.y = Math.PI; hatBox.add(h);
  }
  if (hat === "visor") { on(new CylinderGeometry(0.126, 0.1275, 0.04, 48, 1, true), Object.assign(hatMat.clone(), { side: DoubleSide }), 0, 0.066, 0).scale.set(1, 1, 0.92); on(new CylinderGeometry(0.1, 0.1, 0.008, 26), hatMat, 0.092, 0.05, 0).scale.set(1, 1, 0.92); }
  if (hat === "bucket") { on(loft([[0.05, 0, 0, 0.123, 0.114], [0.11, 0, 0, 0.113, 0.106], [0.156, 0, 0, 0.102, 0.096], [0.164, 0, 0, 0.09, 0.085]], 28), hatMat, 0, 0, 0); on(new CylinderGeometry(0.122, 0.185, 0.045, 30, 1, true), Object.assign(hatMat.clone(), { side: DoubleSide }), 0, 0.04, 0).scale.z = 0.94; }
  if (hat === "fedora") { on(loft([[0.05, 0, 0, 0.124, 0.112], [0.12, 0, 0, 0.114, 0.1], [0.175, 0.004, 0, 0.1, 0.078], [0.182, 0.004, 0, 0.08, 0.058]], 28), hatMat, 0, 0, 0); on(new CylinderGeometry(0.122, 0.125, 0.026, 28), black, 0, 0.07, 0).scale.z = 0.91; on(new CylinderGeometry(0.195, 0.195, 0.008, 34), hatMat, 0, 0.052, 0).scale.z = 0.9; }
  if (hat === "beanie") { on(shell(0.124, 1.45), hatMat, -0.004, 0.042, 0).scale.set(1, 1.08, 0.92); on(new CylinderGeometry(0.127, 0.127, 0.034, 30), hatMat, -0.004, 0.056, 0).scale.z = 0.92; }
  if (hat === "headband") on(new CylinderGeometry(0.1265, 0.1275, 0.03, 48, 1, true), Object.assign(hatMat.clone(), { side: DoubleSide }), -0.003, 0.062, 0).scale.set(1, 1, 0.92);
  if (hat === "turban") { const d = new Vector3(), wrap = new SphereGeometry(1, 72, 60), w = wrap.attributes.position; // folds that cross in a V over the forehead
    for (let i = 0; i < w.count; i++) { d.fromBufferAttribute(w, i); const fold = Math.abs(Math.sin((d.y * 1.5 - Math.abs(d.z) * 1.1 * (d.x > 0 ? 1 : 0.4)) * 7.5)), k = 1 + 0.055 * fold ** 0.6; w.setXYZ(i, d.x * 0.136 * k, Math.max(-0.052 + 0.03 * Math.max(0, d.x) - 0.012 * (1 - Math.abs(d.z)), d.y * 0.108 * k), d.z * 0.122 * k); }
    wrap.computeVertexNormals(); on(wrap, hatMat, -0.012, 0.096, 0); }


  if (look.glasses) {
    const dark = look.glasses === "sun", x = at.eye.x + 0.027, y = at.eye.y - 0.002, w = at.eyeZ; const set = new Group(); head.add(set); set.position.copy(head.userData.from).negate();
    [-1, 1].forEach(s => { if (dark) add(set, new SphereGeometry(0.0235, 18, 14), new MeshStandardMaterial({ color: "#0b0d12", roughness: 0.1, metalness: 0.4 }), x - 0.003, y, s * w).scale.set(0.24, 0.82, 1.14); else { add(set, new TorusGeometry(0.0225, 0.002, 8, 30).rotateY(Math.PI / 2), black, x, y, s * w).scale.set(1, 0.86, 1.1); const glass = add(set, new CylinderGeometry(0.0222, 0.0222, 0.0006, 26).rotateZ(Math.PI / 2), new MeshStandardMaterial({ color: "#ffffff", transparent: true, opacity: 0.12, roughness: 0.05 }), x, y, s * w); glass.scale.set(1, 0.86, 1.1); glass.castShadow = false; }
      const from = new Vector3(x, y + 0.006, s * (w + 0.024)), to = new Vector3(at.mid - 0.006, y + 0.008, s * (at.width + 0.003)), arm = add(set, new CylinderGeometry(0.0018, 0.0018, from.distanceTo(to), 6), black, 0, 0, 0); arm.position.copy(from).add(to).multiplyScalar(0.5); arm.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), to.sub(from).normalize()); }); add(set, new CylinderGeometry(0.0018, 0.0018, w * 2 - 0.044, 6).rotateX(Math.PI / 2), black, x + 0.001, y + 0.005, 0);
  }
  const local = (v) => v.clone().sub(head.userData.from);
  if (look.earring && at.lobe) { const p = local(at.lobe); add(head, new SphereGeometry(0.0045, 12, 10), new MeshStandardMaterial({ color: "#ffe9a3", metalness: 0.8, roughness: 0.18 }), p.x + 0.002, p.y + 0.003, p.z + 0.002); }
  if (look.cigar) { const c = new Group(), p = local(at.mouth); c.position.set(p.x - 0.004, p.y, 0.013); c.rotation.set(0, -0.35, -0.1); head.add(c); add(c, new CylinderGeometry(0.007, 0.006, 0.075, 12).rotateZ(Math.PI / 2), m("#5b3a20", 0.9), 0.036, 0, 0); add(c, new SphereGeometry(0.007, 10, 8), new MeshStandardMaterial({ color: "#ff7a2a", emissive: "#c23c00" }), 0.074, 0, 0).scale.x = 0.5; }
}

/* ---------- body ---------- */
const DOWN = new Vector3(0, -1, 0), AHEAD = new Vector3(1, 0, 0), SIDE = new Vector3(0, 0, 1);
// Turns "this way is down the limb, this way is forward" into a rotation.
const frame = (down, ahead) => { const y = down.clone().negate().normalize(), x = ahead.clone().addScaledVector(y, -ahead.dot(y)).normalize(); return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y))); };

// Shape sliders: build is overall width; shoulders, belly, arms and legs change one part. 1 is average.
// The team's color and logo go on the shirt unless the look has its own shirt color.
export function golfer({ color, name, look, badge }) {
  const g = new Group(), body = new Group(), chest = new Group(), hinge = new Group(), arms = new Group(), wrist = new Group(), mirror = new Group(), size = look.size || 1, shirtColor = look.shirt || color;
  const m = (c, r = 0.8) => new MeshStandardMaterial({ color: c, roughness: r, side: DoubleSide }), dark = m("#1d2128", 0.55), white = m("#f6f6f2", 0.6), shoes = m(look.shoes || "#1d2128", 0.5), gold = new MeshStandardMaterial({ color: "#e9b93c", metalness: 0.8, roughness: 0.25 }), steel = new MeshStandardMaterial({ color: "#d5dade", metalness: 0.75, roughness: 0.25 });
  const add = (parent, geo, mat, x, y, z) => { const o = new Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  const q = person(look), J = q.joint, at = mapHead(q), hip = J["l-upper-leg"].clone().add(J["r-upper-leg"]).multiplyScalar(0.5), waist = new Vector3(hip.x, hip.y + 0.085, 0), belt = hip.y + 0.105;
  if (look.lefty) mirror.scale.z = -1; mirror.add(body); g.add(mirror); body.add(chest, hinge);

  // Bones sit inside the moving groups below; the body follows them.
  const bones = {}, inverse = {}, tie = (key, parent, from, turn = new Quaternion()) => { const b = new Bone(); parent.add(b); bones[key] = b; inverse[key] = new Matrix4().compose(from, turn, new Vector3(1, 1, 1)).invert(); };
  const aim = (o, down, ahead) => o.quaternion.copy(frame(down, ahead));

  // Legs: feet planted, knees a little bent. Each leg turns at the hip so they can walk, and bends at the knee.
  const reachOf = (s) => J[`${s}-upper-leg`].distanceTo(J[`${s}-knee`]) + J[`${s}-knee`].distanceTo(J[`${s}-ankle`]), spread = 0.2 * hip.y, hipZ = Math.abs(J["l-upper-leg"].z), foot = J["l-ankle"].y, longest = reachOf("l") * 0.982, hipY = foot + Math.sqrt(longest ** 2 - (spread - hipZ) ** 2 - 0.07 ** 2);
  const legs = [-1, 1].map(s => {
    const k = s > 0 ? "r" : "l", K = s > 0 ? "R" : "L", [h, n, a, toe] = ["upper-leg", "knee", "ankle", "foot-2"].map(x => J[`${k}-${x}`]), L1 = h.distanceTo(n), L2 = n.distanceTo(a), limb = new Group(), thigh = new Group(), shin = new Group(), ankle = new Group(); limb.position.set(-0.1, hipY, s * hipZ); body.add(limb); limb.add(thigh); thigh.add(shin); shin.add(ankle);
    const to = new Vector3(0.07, foot - hipY, s * (spread - hipZ)), far = Math.min(to.length(), (L1 + L2) * 0.999), dir = to.clone().normalize(), pole = new Vector3(1, 0, s * 0.3); pole.addScaledVector(dir, -pole.dot(dir)).normalize(); const along = (L1 ** 2 - L2 ** 2 + far ** 2) / (2 * far), knee = dir.clone().multiplyScalar(along).addScaledVector(pole, Math.sqrt(Math.max(0, L1 ** 2 - along ** 2)));
    aim(thigh, knee, pole); shin.position.y = -L1; const q1 = frame(to.clone().sub(knee), pole); shin.quaternion.copy(thigh.quaternion).invert().multiply(q1); ankle.position.y = -L2; ankle.quaternion.copy(q1).invert().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -s * 0.2)); limb.userData = { shin, rest: shin.quaternion.clone() };
    tie("th" + K, thigh, h, frame(n.clone().sub(h), AHEAD)); tie("sh" + K, shin, n, frame(a.clone().sub(n), AHEAD)); const point = toe.clone().sub(a); point.y = 0; tie("ft" + K, ankle, a, frame(DOWN, point));
    const shoe = new Group(), f = hip.y; shoe.position.set(0.075 * f, -foot, 0); shoe.scale.set(f * 0.98, f, f * 1.02); ankle.add(shoe);
    add(shoe, loft([[0.004, 0, 0, 0.138, 0.047, 2.5], [0.012, 0, 0, 0.146, 0.052, 2.6], [0.03, 0, 0, 0.146, 0.052, 2.6], [0.034, 0, 0, 0.142, 0.049, 2.6]], 30), white, 0, 0, 0);
    add(shoe, loft([[0.03, 0.002, 0, 0.142, 0.05, 2.6], [0.05, 0, 0, 0.139, 0.05, 2.5], [0.066, -0.006, 0, 0.128, 0.047, 2.3], [0.08, -0.03, 0, 0.1, 0.043, 2.2], [0.098, -0.056, 0, 0.072, 0.041], [0.118, -0.07, 0, 0.056, 0.04], [0.124, -0.071, 0, 0.05, 0.036]], 30), shoes, 0, 0, 0); [0, 1, 2].forEach(i => { add(shoe, new CapsuleGeometry(0.003, 0.034, 3, 6).rotateX(Math.PI / 2), white, 0.03 - i * 0.02, 0.078 + i * 0.0085, 0); });
    return limb;
  });
  const flex = (leg, k) => { leg.userData.shin.quaternion.copy(leg.userData.rest).multiply(new Quaternion().setFromAxisAngle(SIDE, -k)); };

  // The trunk hinges at the waist, with the spine sharing the bend. The head sits on a neck that takes half its turn.
  const pelvis = new Group(), middle = new Object3D(), neck = new Object3D(), head = new Group(), LEAN = -0.36; pelvis.position.set(-0.1, hipY, 0); pelvis.rotation.z = -0.13; body.add(pelvis, middle); tie("hips", pelvis, new Vector3(hip.x, hip.y, 0));
  chest.position.set(-0.1 + 0.085 * Math.sin(0.13), hipY + 0.084, 0); chest.rotation.z = LEAN; tie("mid", middle, waist); tie("chest", chest, waist);
  neck.position.copy(J.neck).sub(waist); neck.position.z = 0; head.position.copy(J.head).sub(waist); head.position.z = 0; chest.add(neck, head); tie("neck", neck, new Vector3(J.neck.x, J.neck.y, 0)); head.userData.from = new Vector3(J.head.x, J.head.y, 0); tie("head", head, head.userData.from);
  // Hats and long hair are made for a standard head, then fitted to this one.
  const skull = new Group(); skull.position.set(at.mid, at.eye.y - 0.0155, 0).sub(head.userData.from); skull.scale.set((at.deep + 0.011) / 0.121, (at.crown - at.eye.y + 0.026) / 0.166, (at.width + 0.011) / 0.109); head.add(skull);

  // Arms are fixed at the shoulders and bend at the elbow to reach the grip.
  const limbs = [], sleeves = new Group(); body.add(sleeves); hinge.add(arms); arms.add(wrist);
  const mid = J["l-shoulder"].clone().add(J["r-shoulder"]).multiplyScalar(0.5).sub(waist).applyAxisAngle(SIDE, LEAN).add(chest.position), SZ = Math.abs(J["r-shoulder"].z); hinge.position.set(mid.x + 0.073, mid.y + 0.024, 0); hinge.rotation.z = 0.52;
  const WRAP = 1.02, across = new Quaternion().setFromAxisAngle(SIDE, -WRAP), PALM = 0.082 * (hip.y > 0.8 ? 1 : hip.y);
  [-1, 1].forEach(s => {
    const k = s > 0 ? "r" : "l", K = s > 0 ? "R" : "L", [a, e, w, f2, f3, f5] = ["shoulder", "elbow", "hand", "finger-2-1", "finger-3-1", "finger-5-1"].map(x => J[`${k}-${x}`]), upper = new Group(), fore = new Group(), hand = new Group(), twist = new Object3D(), L1 = a.distanceTo(e), L2 = e.distanceTo(w); sleeves.add(upper, fore, hand); fore.add(twist);
    tie("up" + K, upper, a, frame(e.clone().sub(a), AHEAD)); const low = frame(w.clone().sub(e), AHEAD); tie("fo" + K, fore, e, low); tie("tw" + K, twist, e, low); tie("ha" + K, hand, w, frame(f3.clone().sub(w), f2.clone().sub(f5)));
    const line = new Vector3(0, -1, s * 0.12).normalize().multiplyScalar((L1 + L2) * 0.95), rest = line.clone().normalize().applyQuaternion(hinge.quaternion).applyQuaternion(new Quaternion().setFromAxisAngle(SIDE, LEAN).invert()); limbs.push({ s, upper, fore, hand, twist, joint: a.clone().sub(waist), line, rest, restQ: new Quaternion().setFromUnitVectors(DOWN, rest), L1, L2 });
    if (look.watch && s > 0) { const wr = 0.03; add(fore, loft([[-L2 + 0.045, 0, 0, wr, wr + 0.002], [-L2 + 0.025, 0, 0, wr - 0.001, wr + 0.001]], 22), dark, 0, 0, 0); add(fore, new CylinderGeometry(0.017, 0.017, 0.009, 22).rotateX(Math.PI / 2), gold, 0, -L2 + 0.035, wr + 0.003); }
  });
  const ARM = limbs[0].L1 + limbs[0].L2, GRIP = Math.sqrt((ARM * 0.985 + PALM * 0.75) ** 2 - SZ ** 2) - 0.012;

  /* skin, hair and clothes */
  let skeleton = null; const worn = [], wear = (geo, mat, shadow = true) => { const o = new SkinnedMesh(geo, mat); o.castShadow = shadow; o.receiveShadow = true; o.frustumCulled = false; worn.push(o); return o; };
  const bare = new Color(look.skin || "#d9a583"), lipTone = bare.clone().lerp(new Color("#9c3f3a"), 0.42), flush = new Color("#c0392b"), tone = new Color(), HL = [q.B("haL")], SH = J["r-shoulder"], EL = J["r-elbow"], ARMS = q.sets.arms.concat(HL, [q.B("haR")]), LEGS = q.sets.legs, sleeve = look.sleeveless ? 0 : 0.7, knees = J["l-knee"].y;
  const armAt = (i) => { const d = EL.clone().sub(SH), v = new Vector3(q.P[i * 3] - SH.x, q.P[i * 3 + 1] - SH.y, Math.abs(q.P[i * 3 + 2]) - SH.z); return v.dot(d) / d.lengthSq(); };
  const shade = look.beard === "stubble" ? growth("stubble", at) : null, beardTone = new Color(look.hairColor || "#2a1e17"); const paint = (i) => { const s = at.spots.get(i); tone.copy(bare); if (q.share(i, HL) > 0.62) return [0.9, 0.9, 0.87]; if (s) { tone.lerp(lipTone, smooth(0.22, 0.6, s.lip) * 0.9); const cheek = Math.exp(-(((s.d.y + 0.17) / 0.17) ** 2) - ((s.turn - 0.72) / 0.3) ** 2), nose = Math.exp(-(((s.x - at.tip.x) / 0.016) ** 2) - ((s.y - at.tip.y) / 0.016) ** 2 - (s.z / 0.018) ** 2); tone.lerp(flush, cheek * 0.075 + nose * 0.09 + s.ear * 0.05); const socket = Math.exp(-(((s.y - at.eye.y) / 0.014) ** 2) - ((Math.abs(s.z) - at.eyeZ) / 0.021) ** 2); if (s.d.x > 0) tone.multiplyScalar(1 - socket * 0.2); if (shade) tone.lerp(beardTone, shade(s) * 0.42); } return [tone.r, tone.g, tone.b]; };
  const collar = J.neck.y - 0.004, shown = q.pick(q.tris.skin, i => { const y = q.P[i * 3 + 1]; if (q.share(i, LEGS.concat([q.B("ftL"), q.B("ftR"), q.B("hips")])) > 0.5) return !!look.shorts && y < knees + 0.14; if (q.share(i, ARMS) > 0.5) return look.sleeveless || armAt(i) > sleeve - 0.2; return y > collar - (look.sleeveless ? 0.16 : 0.07); });
  const capped = ["cap", "backwards", "bucket", "fedora", "beanie", "turban"].includes(look.hat); wear(q.shape(shown, { color: paint, offset: (i) => { // skin under clothes sits a little deeper so none shows through
    const s = at.spots.get(i), y = q.P[i * 3 + 1]; let k = 0; if (s) k = capped ? 0.02 * smooth(0.34, 0.46, s.d.y) : 0; else if (!look.sleeveless) k = q.share(i, ARMS) > 0.5 ? 0.012 * smooth(sleeve - 0.04, sleeve - 0.16, armAt(i)) : y > hip.y + 0.2 ? 0.012 * smooth(collar - 0.05, collar - 0.09, y) : 0;
    return [-q.N[i * 3] * k, -q.N[i * 3 + 1] * k, -q.N[i * 3 + 2] * k]; } }), skinMaterial()); wear(q.shape(q.pick(q.tris.lash, i => q.P[i * 3 + 1] > at.eye.y + 0.001)), new MeshStandardMaterial({ color: "#17110d", roughness: 0.9, side: DoubleSide, transparent: true, opacity: 0.5 }), false);
  ["l", "r"].forEach(k => { const c = q.middle(q.tris.eyes[k]); let r = 0; q.tris.eyes[k].forEach(i => { r += Math.hypot(q.P[i * 3] - c.x, q.P[i * 3 + 1] - c.y, q.P[i * 3 + 2] - c.z) / q.tris.eyes[k].length; }); const e = add(head, new SphereGeometry(r * 0.985, 28, 20).rotateZ(-Math.PI / 2), eyeMaterial(look.eyes || "#4a2f1d"), c.x - head.userData.from.x, c.y - head.userData.from.y, c.z); e.castShadow = false; });
  dressHead({ add, head, m, skull, q, at, look, wear, shirtColor });

  q.suit(); const logo = badge && !look.shirt ? patch(badge) : null, lettering = name ? label(name, new Color(shirtColor).getHSL({}).l > 0.72 ? "#20242c" : "#ffffff") : null, none = label("", "#fff"), flip = look.lefty ? -1 : 1, cy = SH.y - 0.02, armLine = EL.clone().sub(SH);
  const trimColor = new Color(shirtColor).lerp(new Color("#ffffff"), 0.72), cloth = "float fade=1.-smoothstep(2.,9.,length(vViewPosition));vec3 w=at*vec3(8.,12.,8.);float big=n3(w+n3(at*5.)*2.2)*.55+n3(w*2.3+4.)*.3;";
  const uniforms = { S: { value: SH }, A: { value: armLine }, L2: { value: armLine.lengthSq() }, trimTone: { value: trimColor }, back: { value: lettering || none }, crest: { value: logo || none }, has: { value: new Vector2(lettering ? 1 : 0, logo ? 1 : 0) } };
  const head1 = "uniform vec3 S;uniform vec3 A;uniform float L2;uniform vec3 trimTone;uniform sampler2D back;uniform sampler2D crest;uniform vec2 has;vec4 stamp(sampler2D t,vec2 u){return all(greaterThan(u,vec2(0.)))&&all(lessThan(u,vec2(1.)))?texture2D(t,u):vec4(0.);}";
  const n1 = (v) => `(${v.toFixed(4)})`, shirt = q.pick(q.tris.cloth, i => q.P[i * 3 + 1] > belt - 0.05 && (q.share(i, ARMS) < 0.4 || armAt(i) < sleeve + 0.25));
  wear(rounder(q.shape(shirt, { mark: (i) => [q.share(i, ARMS), 0], offset: (i) => { const y = q.P[i * 3 + 1], a = q.share(i, ARMS), t = armAt(i), o = a > 0.4 ? mix(0.015, 0.024, smooth(0.2, 0.7, t)) : mix(0.007, 0.018, smooth(belt - 0.01, belt + 0.07, y)) * mix(1, 0.35, smooth(collar - 0.08, collar - 0.02, y)); return [q.N[i * 3] * o, q.N[i * 3 + 1] * o * 0.5 - (a > 0.4 ? 0.004 : 0.01 * smooth(belt + 0.12, belt + 0.05, y)), q.N[i * 3 + 2] * o]; } })), surface({ color: shirtColor, roughness: 0.88, side: DoubleSide }, { uniforms, head: head1,
    colors: `vec3 v=vec3(at.x,at.y,abs(at.z))-S;float t=dot(v,A)/L2,r=length(v-A*t);bool arm=mark.x>.5&&t>.12;
      if(at.y<${n1(belt)}||(arm&&t>${n1(sleeve || 0.7)})||at.y>${n1(collar + 0.016)}-(at.x-${n1(J.neck.x)})*.62)discard;${look.sleeveless ? `if(abs(at.z)>S.z*.9)discard;` : ""}
      ${look.sleeveless ? "" : `if(arm&&t>${n1(sleeve - 0.075)})diffuseColor.rgb=trimTone;`}
      vec4 k=vec4(0.);if(way.x<-.15&&!arm)k=stamp(back,vec2(.5+at.z*${n1(flip / 0.27)},(at.y-${n1(cy - (logo ? 0.2 : 0.12))})/.135+.5))*has.x;if(way.x<-.15&&!arm)k=mix(k,stamp(crest,vec2(.5+at.z*${n1(flip / 0.125)},(at.y-${n1(cy - 0.065)})/.125+.5)),has.y*step(k.a,.05));
      if(way.x>.1&&!arm)k=mix(k,stamp(crest,vec2(.5-(at.z+.088)*${n1(flip / 0.078)},(at.y-${n1(cy - 0.095)})/.078+.5)),has.y);
      if(arm&&abs(way.z)>.35)k=stamp(crest,vec2(.5+(v.x-A.x*t)*sign(at.z)*${n1(flip / 0.08)},.5-(t-.36)*sqrt(L2)/.08))*has.y;
      diffuseColor.rgb=mix(diffuseColor.rgb,k.rgb,k.a);diffuseColor.rgb*=.93+.12*n3(at*vec3(620.,620.,620.));`,
    bumps: `${cloth}float pull=sin((at.y*46.+abs(at.z)*30.)+n3(at*9.)*5.)*smoothstep(${n1(belt + 0.17)},${n1(belt)},at.y);normal=bumped(-vViewPosition,normal,big*.014+pull*.0011+n3(at*780.)*.0002*fade);` }));
  // How far down and out from the top of the collar a spot is, measured from the neck.
  if (!look.sleeveless) { const nx = J.neck.x, up = collar + 0.03, far = (i) => { const x = q.P[i * 3] - nx, z = q.P[i * 3 + 2]; return up - x * 0.62 - q.P[i * 3 + 1] + Math.max(0, Math.hypot(x, z) - 0.068) * 0.8; }, around = q.pick(q.tris.skin, i => { const d = far(i); return d > -0.04 && d < 0.1 && q.share(i, ARMS) < 0.5; });
    wear(rounder(q.shape(around, { mark: (i) => [far(i), 0], offset: (i) => { const d = far(i), o = 0.005 + 0.025 * smooth(0, 0.03, d); return [q.N[i * 3] * o, q.N[i * 3 + 1] * o + 0.005, q.N[i * 3 + 2] * o]; } })), surface({ color: trimColor, roughness: 0.88, side: DoubleSide }, { colors: `vec2 cr=vec2(at.x-${n1(nx)},at.z);float ct=mark.x;if(ct<0.||ct>.04+.016*smoothstep(0.,.07,cr.x)||(cr.x>0.&&abs(at.z)<.004+ct*.34))discard;diffuseColor.rgb*=(.93+.12*n3(at*620.))*(1.-.25*smoothstep(.004,.0,abs(ct-.034-.016*smoothstep(0.,.07,cr.x))));`, bumps: "normal=bumped(-vViewPosition,normal,n3(at*780.)*.0002);" })); }
  const pants = q.pick(q.tris.cloth, i => q.P[i * 3 + 1] < belt + 0.05 && q.share(i, ARMS) < 0.4 && q.P[i * 3 + 1] > (look.shorts ? knees - 0.04 : foot - 0.08)), low = look.shorts ? knees + 0.035 : foot + 0.012;
  wear(rounder(q.shape(pants, { offset: (i) => { const y = q.P[i * 3 + 1], o = mix(0.02, 0.0125, smooth(knees, belt, y)) + (look.shorts ? 0.014 * smooth(belt - 0.12, knees, y) : 0.005 * smooth(knees, foot, y)); return [q.N[i * 3] * o, 0, q.N[i * 3 + 2] * o]; } })), surface({ color: look.pants || "#dcd6c6", roughness: 0.9, side: DoubleSide }, {
    colors: `if(at.y>${n1(belt + 0.012)}||at.y<${n1(low)})discard;float band=step(${n1(belt - 0.026)},at.y);diffuseColor.rgb=mix(diffuseColor.rgb*(.92+.13*n3(at*vec3(500.,900.,500.))),vec3(.022,.024,.03),band);
      float seam=smoothstep(.0022,.0008,abs(at.x-${n1(hip.x + 0.006)}-(at.y-${n1(knees)})*.02))*step(at.y,${n1(belt - 0.03)});diffuseColor.rgb*=1.-.35*seam;`,
    bumps: `${cloth}float knee=sin(at.y*95.+n3(at*14.)*5.)*(exp(-pow((at.y-${n1(knees)})/.05,2.))+.9*exp(-pow((at.y-${n1(foot + 0.05)})/.05,2.)));normal=bumped(-vViewPosition,normal,(big*.012+knee*.0016)*(1.-band)+n3(at*700.)*.0002*fade);` }));
  if (look.shorts) wear(q.shape(q.pick(q.tris.cloth, i => q.share(i, LEGS.concat([q.B("ftL"), q.B("ftR")])) > 0.4 && q.P[i * 3 + 1] < foot + 0.13), { offset: (i) => [q.N[i * 3] * 0.004, 0, q.N[i * 3 + 2] * 0.004] }), surface({ color: "#f4f4f0", roughness: 0.95, side: DoubleSide }, { colors: `if(at.y>${n1(foot + 0.085)})discard;`, bumps: "normal=bumped(-vViewPosition,normal,sin(at.y*900.)*.0002);" }));

  // Collar, buttons, buckle and chain follow the chest.
  const list = Object.keys(bones), order = q.tris.bones; skeleton = new Skeleton(order.map(k => bones[k]), order.map(k => inverse[k])); if (list.length !== order.length) throw new Error("bones"); worn.forEach(o => { mirror.add(o); o.bind(skeleton, new Matrix4()); });
  const front = (y, z = 0) => { let x = -9; q.tris.cloth.forEach(r => { const i = q.tris.ref[r]; if (Math.abs(q.P[i * 3 + 1] - y) < 0.022 && Math.abs(q.P[i * 3 + 2] - z) < 0.03) x = Math.max(x, q.P[i * 3]); }); return x; }, onChest = (geo, mat, x, y, z) => add(chest, geo, mat, x - waist.x, y - waist.y, z);
  const nx = J.neck.x; if (!look.sleeveless) {
    [0.06, 0.105, 0.15].forEach(d => { const y = collar - d, x = front(y); onChest(new SphereGeometry(0.0052, 10, 8), white, x + 0.0165, y, 0).scale.x = 0.5; }); }
  add(chest, new BoxGeometry(0.006, 0.03, 0.036), steel, front(belt - 0.01) - waist.x + 0.0155, belt - 0.008 - waist.y, 0);
  if (look.chain) { const c = onChest(new TorusGeometry(0.076, 0.0042, 8, 48).rotateX(Math.PI / 2), gold, nx + 0.022, collar + 0.002, 0); c.scale.set(1.1, 1, 1.02); c.rotation.z = -0.62; }

  // Bends both arms to where the hands are. apart: how far the hands spread when not holding a club. stride: arms swinging in a walk.
  const v = () => new Vector3(), S = v(), E = v(), D = v(), P = v(), K = v(), W = v(), clubQ = new Quaternion(), hold = new Quaternion(), turned = new Quaternion(), step = new Quaternion(), half = new Quaternion(), hands = limbs.map(() => v()); let armed = false; // armed: holding the shotgun, with the hands further apart
  // Where each wrist goes so the shaft lies across the fingers, one hand below the other.
  const place = (l, i) => hands[i].set(Math.sin(WRAP) * PALM, Math.cos(WRAP) * PALM, l.s * 0.021).applyQuaternion(clubQ).add(W).addScaledVector(P.copy(DOWN).applyQuaternion(clubQ), armed ? (l.s < 0 ? 0.3 : 0) : l.s < 0 ? 0 : 0.078);
  const bend = (apart = 0, stride = 0, hug = false) => {
    [chest, hinge, arms, wrist].forEach(o => o.updateMatrix()); const gripping = wrist.visible && !hug; hold.copy(hinge.quaternion).multiply(arms.quaternion); clubQ.copy(hold).multiply(wrist.quaternion);
    middle.position.copy(chest.position); middle.quaternion.copy(pelvis.quaternion).slerp(chest.quaternion, 0.5); neck.quaternion.identity().slerp(head.quaternion, 0.5);
    if (gripping) { // the hands can only go as far as both arms reach
      W.copy(wrist.position).applyQuaternion(hold).add(hinge.position);
      for (let n = 0; n < 8; n++) limbs.forEach((l, i) => { S.copy(l.joint).applyMatrix4(chest.matrix); place(l, i); D.copy(hands[i]).sub(S); const most = (l.L1 + l.L2) * 0.995, far = D.length(); if (far > most) W.addScaledVector(D.normalize(), most - far); });
      wrist.position.copy(W).sub(hinge.position).applyQuaternion(turned.copy(hold).invert());
    }
    limbs.forEach((l, i) => {
      S.copy(l.joint).applyMatrix4(chest.matrix);
      if (gripping) { place(l, i); E.copy(hands[i]); l.hand.quaternion.copy(clubQ).multiply(across); }
      else if (hug) E.set(0.44, hinge.position.y + (l.s > 0 ? 0.02 : -0.06), l.s * 0.1);
      else { step.setFromAxisAngle(SIDE, l.s * stride); turned.setFromAxisAngle(AHEAD, -l.s * apart); E.copy(l.line).applyQuaternion(turned).applyQuaternion(hold).applyQuaternion(step).add(S); }
      D.copy(E).sub(S); const far = clamp(D.length(), 0.12, (l.L1 + l.L2) * 0.999); D.normalize(); E.copy(S).addScaledVector(D, far);
      // Elbows rest back and out, and hang down in front once the hands are high.
      const high = smooth(-0.3, 0.15, E.y - S.y); if (hug) P.set(0.1, 0, l.s); else P.set(mix(-0.6, 0.55, high), mix(-0.35, -1, high), l.s * mix(0.5, 0.3, high)).applyQuaternion(chest.quaternion); P.addScaledVector(D, -P.dot(D)).normalize();
      const along = (l.L1 ** 2 - l.L2 ** 2 + far ** 2) / (2 * far); K.copy(S).addScaledVector(D, along).addScaledVector(P, Math.sqrt(Math.max(0, l.L1 ** 2 - along ** 2)));
      D.copy(K).sub(S).normalize(); P.copy(D).applyQuaternion(turned.copy(chest.quaternion).invert()); l.upper.position.copy(S); l.upper.quaternion.copy(chest.quaternion).multiply(turned.setFromUnitVectors(l.rest, P)).multiply(l.restQ);
      P.copy(E).sub(K).normalize(); l.fore.position.copy(K); l.fore.quaternion.setFromUnitVectors(D, P).multiply(l.upper.quaternion); l.hand.position.copy(E); if (!gripping) l.hand.quaternion.copy(l.fore.quaternion);
      half.copy(l.fore.quaternion).invert().multiply(l.hand.quaternion); if (half.w < 0) half.set(-half.x, -half.y, -half.z, -half.w); half.x = half.z = 0; if (half.lengthSq() < 0.01) half.identity(); half.normalize(); l.twist.quaternion.identity().slerp(half, 0.55);
    });
  };
  wrist.position.y = -GRIP;
  const shaft = add(wrist, new CylinderGeometry(0.0062, 0.0046, 1, 10).translate(0, -0.5, 0), steel, 0, 0, 0), grip = add(wrist, new CylinderGeometry(0.0135, 0.0105, 0.29, 14), dark, 0, -0.09, 0);
  const wood = add(wrist, new SphereGeometry(0.06, 24, 16), m("#14161a", 0.22), 0.03, 0, 0), iron = add(wrist, new CylinderGeometry(0.043, 0.043, 0.014, 22).rotateX(Math.PI / 2), steel, 0.03, 0, 0);
  // A shotgun for scaring geese, pointing along the shaft, with the back hand on the trigger. Made the first time it's needed.
  let gun = null, flash = null; const shotgun = () => {
    if (gun) return gun; gun = new Group(); wrist.add(gun); const walnut = m("#6b3f22", 0.5), blued = new MeshStandardMaterial({ color: "#23272d", metalness: 0.6, roughness: 0.35 }), tube = (r, a, b, z, mat) => add(gun, new CylinderGeometry(r, r, b - a, 12), mat, 0, -(a + b) / 2, z);
    [-0.011, 0.011].forEach(z => tube(0.0105, 0.06, 0.78, z, blued)); add(gun, new BoxGeometry(0.05, 0.15, 0.036), blued, 0, -0.03, 0); add(gun, new CapsuleGeometry(0.021, 0.17, 4, 10), walnut, -0.02, -0.29, 0).scale.set(0.9, 1, 1.15);
    const stock = add(gun, new BoxGeometry(0.062, 0.31, 0.036), walnut, -0.035, 0.17, 0); stock.rotation.z = 0.13; add(gun, new BoxGeometry(0.1, 0.02, 0.04), dark, -0.055, 0.325, 0).rotation.z = 0.13; add(gun, new TorusGeometry(0.02, 0.003, 6, 14), blued, -0.036, -0.03, 0);
    flash = new Group(); flash.position.y = -0.84; gun.add(flash); const fire = new MeshBasicMaterial({ color: "#ffd873" }); [[0.06, 0], [0.042, -0.08], [0.026, -0.14]].forEach(([r, y]) => { const f = new Mesh(new SphereGeometry(r, 10, 8), fire); f.position.y = y; flash.add(f); }); return gun;
  };
  const arm = (on) => { if (on) shotgun(); if (gun) gun.visible = on; armed = on; const isWood = held === "DR" || held === "3W"; shaft.visible = grip.visible = !on; wood.visible = !on && isWood; iron.visible = !on && !isWood; };
  wood.scale.set(1.12, 0.58, 0.96); iron.scale.set(1.1, 0.76, 1);

  const reach = () => { // stretch the club to the ground, whatever the pose
    const y = hinge.position.y - GRIP * Math.cos(0.52), len = (y - 0.045) / Math.cos(0.52); shaft.scale.y = len; wood.position.y = iron.position.y = -len; return hinge.position.x + Math.sin(0.52) * (GRIP + len);
  };
  const LOOK = -0.2; const toBall = reach() * size + 0.03; g.scale.setScalar(size); let held = "DR", met = false;
  const man = {
    group: g, toBall, size, face: () => { g.updateMatrixWorld(true); return head.localToWorld(new Vector3(at.eye.x, at.eye.y, 0).sub(head.userData.from)); }, hand: look.lefty ? -1 : 1, // hand: -1 stands on the other side of the ball
    greet(on) { met = on; head.rotation.z = on ? 0.42 : LOOK; neck.quaternion.identity().slerp(head.quaternion, 0.5); },
    club(id) { held = id; const isWood = id === "DR" || id === "3W"; wrist.visible = !!id; grip.visible = true; wood.visible = isWood; iron.visible = !isWood; bend(); },
    // turn: radians of the arms around the shoulders. Negative is the backswing, positive the follow-through.
    pose(turn, putt) {
      arms.rotation.x = turn; wrist.position.set(0, -GRIP + (putt ? 0 : 0.09 * smooth(1.2, 2.7, Math.abs(turn))), 0); wrist.rotation.x = putt ? 0 : clamp(turn < 0 ? turn * 0.5 : turn * 0.36, -1.45, 0.95);
      chest.rotation.y = putt ? 0 : clamp(turn * -0.42, -0.95, 1.25) * -1; body.rotation.y = putt ? 0 : clamp(turn, -0.4, 2.2) * 0.22; head.rotation.y = -chest.rotation.y * (turn > 1.2 ? 0.2 : 0.95); if (!met) head.rotation.z = turn > 1.2 ? mix(LOOK, 0.12, smooth(1.2, 2.2, turn)) : LOOK; bend();
    },
    // Acting between shots. Call with no kind to stand ready again.
    act(kind, t = 0) {
      let stride = 0; const apart = { walk: 0.1, limp: 0.14, kick: 0.5, nap: 0.5, drive: 0.12 }[kind] || 0;
      // Start from standing ready, so nothing is left over from the swing or the last scene.
      met = !!kind; arms.rotation.x = wrist.rotation.x = 0; wrist.position.set(0, -GRIP, 0); hinge.rotation.z = 0.52; chest.rotation.set(0, 0, LEAN); body.rotation.set(0, 0, 0); body.position.set(0, 0, 0); pelvis.rotation.z = kind ? -0.03 : -0.13; head.rotation.set(0, 0, kind ? 0 : LOOK); legs.forEach(l => { l.rotation.set(0, 0, 0); flex(l, 0); }); wrist.visible = !!held && kind !== "hug"; if (armed !== (kind === "bang")) arm(kind === "bang");
      if (!kind) { bend(); return; }
      if (kind === "hug") { chest.rotation.z = -0.06; head.rotation.set(0.16 + Math.sin(t * 2.4) * 0.05, -1.05, 0); body.rotation.x = Math.sin(t * 2.4) * 0.025; } // cheek on the trunk, swaying a little
      if (kind === "rage") { const beat = Math.abs(Math.sin(t * 7)); hinge.rotation.z = 0.5 + beat * 1.5; chest.rotation.z = -0.5 + beat * 0.4; head.rotation.set(Math.sin(t * 34) * 0.12, Math.sin(t * 27) * 0.25, 0.3); body.position.y = Math.max(0, Math.sin(t * 14)) * 0.06; }
      if (kind === "walk" || kind === "limp") { legs.forEach((l, i) => { l.rotation.x = i ? 0.1 : -0.1; }); const k = t * (kind === "limp" ? 5 : 7), bad = kind === "limp" ? 1 : 0; wrist.visible = false; hinge.rotation.z = 0.15; chest.rotation.z = -0.1; legs[0].rotation.z = Math.sin(k) * 0.45; legs[1].rotation.z = -Math.sin(k) * (bad ? 0.12 : 0.45); flex(legs[0], Math.max(0, Math.cos(k)) * 0.85); flex(legs[1], Math.max(0, -Math.cos(k)) * (bad ? 0.1 : 0.85)); stride = Math.sin(k) * (bad ? 0.2 : 0.4); body.position.y = -Math.abs(Math.sin(k)) * (bad ? 0.07 : 0.02); body.rotation.x = bad ? Math.max(0, Math.sin(k)) * 0.26 : 0; }
      if (kind === "bang") { // raises the gun, fires into the air at 0.95 s, and rides the kick
        const up = smooth(0.1, 0.75, t), kick = t > 0.95 ? Math.exp(-(t - 0.95) * 7) : 0; wrist.visible = true; wrist.position.set(0, -GRIP * mix(0.62, 0.5, up) + kick * 0.05, 0.05); hinge.rotation.z = mix(1.05, 2.3, up) + kick * 0.16; chest.rotation.set(0, 0, 0.02 + kick * 0.07); head.rotation.z = 0.3 * up; flash.visible = t > 0.95 && t < 1.06;
      }
      if (kind === "kick") { wrist.visible = false; hinge.rotation.z = 0.3; chest.rotation.z = -0.15; legs[1].rotation.z = Math.sin(clamp(t * 4, 0, 4.7)) * -0.7 * (t < 0.4 ? 1 : -1); }
      if (kind === "nap") { wrist.visible = false; hinge.rotation.z = 0.25; chest.rotation.z = Math.sin(t * 2) * 0.03; head.rotation.set(0.25, 0, 0); g.rotation.z = Math.PI / 2; }
      if (kind === "drive") { wrist.visible = false; hinge.rotation.z = 1.02; chest.rotation.z = -0.02; pelvis.rotation.z = 0; body.position.y = -hipY + 0.62; legs.forEach((l, i) => { l.rotation.set(i ? 0.12 : -0.12, 0, 1.32); flex(l, 1.25); }); head.rotation.set(0, Math.sin(t * 1.3) * 0.5, 0.05); }
      bend(apart, stride, kind === "hug");
    },
  };
  man.club("DR"); return man;
}

function backdrop() { const c = document.createElement("canvas"); c.width = 4; c.height = 256; const g = c.getContext("2d"), f = g.createLinearGradient(0, 0, 0, 256); [[0, "#8fb6d8"], [0.55, "#b9cfd6"], [0.7, "#8aa777"], [1, "#4f7a40"]].forEach(([at, tone]) => f.addColorStop(at, tone)); g.fillStyle = f; g.fillRect(0, 0, 4, 256); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t; }
// Turns a golfer slowly on a stand, for the player builder in admin.
export function createStudio(canvas, { team, badge, name, look, zoom = 0 }) {
  let gone = false, still = null; const dots = Math.min(2, window.devicePixelRatio || 1); const renderer = new WebGLRenderer({ canvas, antialias: true }), scene = Object.assign(new Scene(), { background: backdrop() }), camera = new PerspectiveCamera(30, 1, 0.1, 50), key = new DirectionalLight("#fff3df", 2.6), rim = new DirectionalLight("#bcd6ff", 1.1); let man = null, id = 0, eyes = 1.55, wants = null, ready = false, turn = -0.5, goal = zoom, out = zoom; // -0.5 is the face, 0 is head and chest, 1 is head to toe
  renderer.toneMapping = ACESFilmicToneMapping; scene.add(new HemisphereLight("#dfeaff", "#6b6250", 1.7), key, rim); key.position.set(3, 4, 2); rim.position.set(-3, 3, -2);
  const clear = () => { if (!man) return; scene.remove(man.group); man.group.traverse(x => { x.geometry?.dispose(); if (x.material) { x.material.map?.dispose(); x.material.dispose(); } }); };
  const set = (next) => { goal = next.zoom; wants = next; if (!ready) return; clear(); man = golfer({ color: next.team, badge: next.badge, name: next.name, look: next.look }); man.club("DR"); man.greet(true); man.group.scale.setScalar(next.zoom > 0 ? next.look.size || 1 : 1); scene.add(man.group); eyes = man.face().y; };
  const frame = () => { id = requestAnimationFrame(frame); turn += 0.006;  const w = canvas.clientWidth, h = canvas.clientHeight; if (canvas.width !== Math.floor(w * dots) || canvas.height !== Math.floor(h * dots)) { renderer.setPixelRatio(dots); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); } const a = still ?? Math.sin(turn) * 1.1; out += (goal - out) * 0.12; const far = out < 0 ? mix(2.2, 1.15, clamp(-out * 2, 0, 1)) : mix(2.2, 3.9, out); camera.position.set(Math.cos(a) * far + 0.1, mix(eyes + 0.06, 1.35, clamp(out, 0, 1)), Math.sin(a) * far); camera.lookAt(0.08, out < 0 ? mix(eyes - 0.17, eyes - 0.02, clamp(-out * 2, 0, 1)) : mix(eyes - 0.17, 0.86, out), 0); renderer.render(scene, camera); };
  set({ team, badge, name, look, zoom }); frame(); const started = loadBody().then(() => { if (gone) return; ready = true; set(wants); });
  return { set, ready: started, get man() { return man; }, hold(a) { still = a; }, dispose() { gone = true; cancelAnimationFrame(id); clear(); scene.background.dispose(); renderer.dispose(); renderer.forceContextLoss(); } };
}

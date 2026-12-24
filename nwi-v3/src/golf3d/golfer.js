// src/golf3d/golfer.js
// Models a golfer from their look (see looks.js), plus the turning preview used in admin. Yards; the golfer faces +x.
import {
  ACESFilmicToneMapping, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, DirectionalLight, DoubleSide, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, SRGBColorSpace, Scene, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, WebGLRenderer,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const curve = (points, at) => { for (let i = 1; i < points.length; i++) if (at <= points[i][0]) { const [a, u] = points[i - 1], [b, v] = points[i]; return mix(u, v, smooth(a, b, at)); } return points[points.length - 1][1]; };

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

/* ---------- head ---------- */
const round = (d) => Math.atan2(Math.abs(d.z), d.x); // 0 at the nose, 1.57 at the ears, 3.14 at the back
// w and h are the head's width and height, jaw is how much it narrows toward the chin, hollow is how far the cheeks go in.
const FACES = {
  oval: { w: 0.87, h: 1.04, jaw: 0.15, chin: 0, hollow: 0.002 }, slim: { w: 0.81, h: 1.06, jaw: 0.17, chin: 0.002, hollow: 0.0035 }, chiseled: { w: 0.87, h: 1.04, jaw: 0.05, chin: 0.005, hollow: 0.005 },
  square: { w: 0.91, h: 1.02, jaw: -0.06, chin: 0.004, hollow: 0.0015 }, long: { w: 0.84, h: 1.13, jaw: 0.12, chin: 0.004, hollow: 0.003 }, heart: { w: 0.9, h: 1.03, jaw: 0.32, chin: 0.002, hollow: 0.002 }, round: { w: 0.98, h: 0.98, jaw: 0.08, chin: -0.004, hollow: -0.001 },
};
const faceOf = (look) => FACES[look.face] || FACES.oval;
// Where the head's surface is in a direction. A ball is pressed flat at the face and temples, and drawn down into a jaw and chin.
// look.cheeks is how full the face is; 1 is average.
const boneOf = (look) => { const f = faceOf(look), plump = (look.cheeks || 1) - 1; return (d) => {
  const low = Math.max(0, -d.y), front = Math.max(0, d.x), turn = round(d); let x = d.x * 0.114, y = d.y * 0.134 * f.h, z = d.z * 0.1 * f.w;
  z = Math.sign(z) * Math.min(Math.abs(z), 0.091 * f.w + (Math.abs(z) - 0.091 * f.w) * 0.35);
  z *= 1 - f.jaw * smooth(0.02, 0.85, low) + plump * 0.5 * smooth(-0.1, 0.55, low); // the jaw narrows from the cheekbones down
  const cheek = Math.exp(-(((d.y + 0.38) / 0.2) ** 2) - ((turn - 0.95) / 0.3) ** 2) * (plump * 0.02 - f.hollow); z += Math.sign(d.z) * cheek; x += cheek * 0.4;
  if (x > 0.092) x = 0.092 + (x - 0.092) * 0.5; // a flat face, not a ball
  x += low * (0.024 + front * 0.016 + f.chin) - low ** 2 * Math.max(0, -d.x) * -0.03; y -= low ** 3 * front * 0.012; if (y < -0.122 * f.h) y = -0.122 * f.h + (y + 0.122 * f.h) * 0.3;
  if (d.x < 0) x -= 0.008 * smooth(-0.2, 0.5, d.y); // back of the skull
  return new Vector3(x, y, z);
}; };
const grain = (d, k) => Math.sin(d.x * k + d.y * k * 0.7) * Math.sin(d.z * k * 1.1 + 1.7) * Math.sin(d.y * k * 0.9 + d.x * 3 + 0.6);

// Hair and beards are a second skin over the skull: thick where they grow, tucked just inside it where they don't.
function growth(bone, thick, sag = 0, streaks = 1) {
  const ball = new SphereGeometry(1, 80, 56); ball.deleteAttribute("uv"); ball.deleteAttribute("normal"); const geo = mergeVertices(ball, 1e-5), p = geo.attributes.position, shade = new Float32Array(p.count * 3), d = new Vector3();
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize(); const t = thick(d, round(d)), q = bone(d).addScaledVector(d, t > 0 ? t : -0.007); if (sag && t > 0) q.y -= sag * smooth(-0.35, -0.95, d.y) * Math.max(0.2, d.x + 0.2);
    p.setXYZ(i, q.x, q.y, q.z); const c = 0.88 + 0.16 * streaks * Math.sin(Math.atan2(d.z, d.y + 0.3) * 46 + d.x * 5) * Math.sin(d.x * 9 + 1) + grain(d, 23) * 0.12; shade.set([c, c, c], i * 3);
  }
  geo.setAttribute("color", new BufferAttribute(shade, 3)); geo.computeVertexNormals(); return geo;
}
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
const BEARDS = { stubble: 0.0022, short: 0.006, goatee: 0.009, full: 0.015, long: 0.021, mustache: 0.0115 };

function modelHead({ add, head, m, skin, look, shirtColor }) {
  const { hair = "short", hat, beard } = look, bone = boneOf(look), f = faceOf(look), hairColor = new Color(look.hairColor || "#2a1e17"), skinColor = new Color(look.skin || "#d9a583"), hatMat = m(look.hatColor || shirtColor, 0.85), black = m("#15161a", 0.4), covered = ["cap", "backwards", "bucket", "fedora", "beanie", "turban"].includes(hat);
  const spot = (y, turn, side = 1, lift = 0) => { const flat = Math.sqrt(1 - y * y), d = new Vector3(Math.cos(turn) * flat, y, side * Math.sin(turn) * flat); return bone(d).addScaledVector(d, lift); };
  const put = (geo, mat, p, parent = head) => add(parent, geo, mat, p.x, p.y, p.z), fuzz = (c) => new MeshStandardMaterial({ color: c, roughness: 0.92, vertexColors: true, side: DoubleSide });
  const ball = new SphereGeometry(1, 56, 42); ball.deleteAttribute("uv"); ball.deleteAttribute("normal"); const skull = mergeVertices(ball, 1e-5), p = skull.attributes.position, d = new Vector3();
  for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).normalize(); const q = bone(d), turn = round(d); q.addScaledVector(d, 0.004 * Math.exp(-(((d.y - 0.27) / 0.1) ** 2)) * smooth(0.75, 0.3, turn) - 0.005 * Math.exp(-(((d.y - 0.1) / 0.1) ** 2) - ((turn - 0.36) / 0.17) ** 2) + 0.004 * Math.exp(-(((d.y + 0.12) / 0.13) ** 2) - ((turn - 0.72) / 0.22) ** 2)); p.setXYZ(i, q.x, q.y, q.z); } // brow, eye sockets, cheekbones
  skull.computeVertexNormals(); add(head, skull, skin, 0, 0, 0);

  const big = { small: 0.8, large: 1.35 }[look.nose] || 1, face = bone(new Vector3(1, 0, 0)).x, shade = (k) => m(skinColor.clone().multiplyScalar(k), 0.7);
  add(head, loft([[0.03, face - 0.004, 0, 0.006, 0.0075], [0.008, face + 0.004 * big, 0, 0.008, 0.009], [-0.014, face + 0.012 * big, 0, 0.0115, 0.013 * big], [-0.026, face + 0.009 * big, 0, 0.012, 0.0165 * big], [-0.034, face + 0.002, 0, 0.007, 0.012 * big]], 14), skin, 0, 0, 0);
  [-1, 1].forEach(s => {
    const ear = put(new SphereGeometry(0.024, 14, 10), skin, spot(0.02, 1.62, s, 0.002)); ear.scale.set(0.72, 1.25, 0.42); ear.rotation.y = s * 0.35; put(new SphereGeometry(0.013, 10, 8), shade(0.78), spot(0.02, 1.56, s, 0.009)).scale.set(0.7, 1.3, 0.4);
    const eye = spot(0.115, 0.36, s, -0.0085); put(new SphereGeometry(0.0165, 16, 12), m("#f7f5f0", 0.35), eye).scale.set(0.75, 0.62, 1.05); put(new SphereGeometry(0.0078, 12, 10), m(look.eyes || "#4a2f1d", 0.3), eye.clone().add(new Vector3(0.0085, 0, -s * 0.0006))).scale.set(0.6, 1, 1); put(new SphereGeometry(0.0042, 10, 8), black, eye.clone().add(new Vector3(0.0118, 0, -s * 0.0006))).scale.set(0.6, 1, 1);
    const lid = put(new SphereGeometry(0.0172, 16, 8, 0, 6.2832, 0, 1.12), shade(0.88), eye.clone().add(new Vector3(0.0003, 0.0002, 0))); lid.scale.set(0.82, 0.7, 1.1);
    const brow = put(new CapsuleGeometry(look.brows === "bushy" ? 0.0062 : 0.0038, 0.026, 4, 8).rotateX(Math.PI / 2), m(hairColor, 0.95), spot(0.31, 0.37, s, 0.0045)); brow.scale.x = 0.7; brow.rotation.set(s * 0.12, -s * 0.34, 0);
  });
  const lip = m(skinColor.clone().lerp(new Color("#a04a44"), 0.38), 0.6); [[-0.47, 0.0033, 0.036], [-0.535, 0.0042, 0.027]].forEach(([y, r, w]) => { put(new CapsuleGeometry(r, w, 4, 8).rotateX(Math.PI / 2), lip, spot(y, 0, 1, -0.0006)).scale.x = 0.7; });

  if (hair !== "bald") {
    const grow = STYLES[hair] || STYLES.short, line = hair === "receding" ? BACK : LINE;
    const geo = growth(bone, (d, turn) => { const edge = smooth(0, 0.05, d.y - curve(line, turn)) * (hair === "balding" ? smooth(0.6, 0.5, d.y + (d.x > 0 ? d.x * 0.5 : 0)) : 1); if (edge < 0.02) return 0; const t = grow(d, smooth(0.3, 0.75, d.y)); return edge * (covered && d.y > 0.12 ? Math.min(t, 0.004) : hat === "headband" ? Math.min(t, 0.007 + 0.03 * smooth(0.62, 0.8, d.y)) : t); }, 0, ["afro", "curly"].includes(hair) ? 0.15 : 1);
    add(head, geo, fuzz(hair === "buzz" ? hairColor.clone().lerp(skinColor, 0.3) : hairColor), 0, 0, 0); const solid = fuzz(hairColor); solid.vertexColors = false;
    if (hair === "long") add(head, loft([[0.07, -0.056, 0, 0.056, 0.098], [0, -0.07, 0, 0.056, 0.108], [-0.09, -0.08, 0, 0.044, 0.11], [-0.17, -0.09, 0, 0.032, 0.1], [-0.215, -0.092, 0, 0.012, 0.08]], 22), solid, 0, 0, 0);
    if (hair === "mullet") add(head, loft([[-0.02, -0.066, 0, 0.05, 0.08], [-0.09, -0.074, 0, 0.044, 0.082], [-0.15, -0.082, 0, 0.03, 0.074], [-0.18, -0.086, 0, 0.01, 0.055]], 20), solid, 0, 0, 0);
    if (hair === "bun" && !covered) { add(head, growthBall(0.042), solid, -0.105, 0.1, 0); add(head, new TorusGeometry(0.022, 0.006, 8, 18).rotateY(Math.PI / 2 + 0.6), black, -0.082, 0.082, 0); }
  }
  if (BEARDS[beard]) {
    const t = BEARDS[beard], under = beard !== "mustache", lipHair = beard !== "stubble" ? Math.max(0.008, t * 0.6) : t;
    const geo = growth(bone, (d, turn) => {
      const over = smooth(-0.405, -0.375, d.y) * smooth(-0.22, -0.26, d.y) * smooth(0.46, 0.38, turn), mouth = smooth(-0.62, -0.57, d.y) * smooth(0.36, 0.28, turn), cheek = under ? smooth(0, -0.05, d.y - curve(CHEEK, turn)) * smooth(1.42, 1.34, turn) * (1 - mouth) * (beard === "goatee" ? smooth(0.5, 0.42, turn) : 1) * smooth(-1, -0.95, d.y) : 0;
      const v = Math.max(over * lipHair, cheek * (t + (t > 0.004 ? grain(d, 24) * 0.0025 : 0)) * mix(0.55, 1, smooth(0, -0.5, d.y))); return v < 0.0006 ? 0 : v;
    }, { full: 0.03, long: 0.13, goatee: 0.014 }[beard] || 0);
    add(head, geo, fuzz(beard === "stubble" ? hairColor.clone().lerp(skinColor, 0.5) : hairColor), 0, 0, 0);
  }

  const shell = (r, tall) => new SphereGeometry(r, 30, 14, 0, 6.2832, 0, tall), hatBox = new Group(); hatBox.scale.z = f.w + 0.05; hatBox.position.y = (f.h - 1) * 0.1; if (hat) head.add(hatBox); const on = (...x) => add(hatBox, ...x);
  if (hat === "cap" || hat === "backwards") {
    const h = new Group(), piece = (...x) => add(h, ...x); piece(loft([[0.045, -0.006, 0, 0.122, 0.109, 2.2], [0.09, -0.004, 0, 0.121, 0.108, 2.3], [0.13, -0.002, 0, 0.106, 0.096, 2.3], [0.155, -0.004, 0, 0.076, 0.07, 2.1], [0.167, -0.006, 0, 0.034, 0.032]], 30), hatMat, 0, 0, 0); piece(new SphereGeometry(0.009, 8, 6), hatMat, -0.006, 0.169, 0);
    const brim = new BufferGeometry(), pos = [], idx = []; for (let i = 0; i <= 20; i++) { const a = (i / 20 - 0.5) * 2.3, drop = 0.02 * (Math.sin(a) ** 2); [[0.104, 0.092, 0.058], [0.106 + 0.082 * Math.cos(a) ** 0.6, 0.096, 0.05]].forEach(([rx, rz, y]) => pos.push(rx * Math.max(0.3, Math.cos(a)) + (rx > 0.107 ? 0.004 : 0), y - drop, rz * Math.sin(a))); if (i < 20) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); } }
    brim.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); brim.setIndex(idx); brim.computeVertexNormals(); piece(brim, Object.assign(hatMat.clone(), { side: DoubleSide }), 0, 0, 0); if (hat === "backwards") h.rotation.y = Math.PI; hatBox.add(h);
  }
  if (hat === "visor") { on(new CylinderGeometry(0.119, 0.121, 0.04, 30, 1, true), Object.assign(hatMat.clone(), { side: DoubleSide }), 0, 0.066, 0).scale.set(1, 1, 0.92); on(new CylinderGeometry(0.1, 0.1, 0.008, 26), hatMat, 0.092, 0.05, 0).scale.set(1, 1, 0.92); }
  if (hat === "bucket") { on(loft([[0.05, 0, 0, 0.123, 0.114], [0.11, 0, 0, 0.113, 0.106], [0.156, 0, 0, 0.102, 0.096], [0.164, 0, 0, 0.09, 0.085]], 28), hatMat, 0, 0, 0); on(new CylinderGeometry(0.122, 0.185, 0.045, 30, 1, true), Object.assign(hatMat.clone(), { side: DoubleSide }), 0, 0.04, 0).scale.z = 0.94; }
  if (hat === "fedora") { on(loft([[0.05, 0, 0, 0.124, 0.112], [0.12, 0, 0, 0.114, 0.1], [0.175, 0.004, 0, 0.1, 0.078], [0.182, 0.004, 0, 0.08, 0.058]], 28), hatMat, 0, 0, 0); on(new CylinderGeometry(0.122, 0.125, 0.026, 28), black, 0, 0.07, 0).scale.z = 0.91; on(new CylinderGeometry(0.195, 0.195, 0.008, 34), hatMat, 0, 0.052, 0).scale.z = 0.9; }
  if (hat === "beanie") { on(shell(0.124, 1.45), hatMat, -0.004, 0.042, 0).scale.set(1, 1.08, 0.92); on(new CylinderGeometry(0.127, 0.127, 0.034, 30), hatMat, -0.004, 0.056, 0).scale.z = 0.92; }
  if (hat === "headband") on(new CylinderGeometry(0.1185, 0.12, 0.03, 30, 1, true), Object.assign(hatMat.clone(), { side: DoubleSide }), -0.003, 0.062, 0).scale.set(1, 1, 0.92);
  if (hat === "turban") { const wrap = new SphereGeometry(1, 72, 60), w = wrap.attributes.position; // folds that cross in a V over the forehead
    for (let i = 0; i < w.count; i++) { d.fromBufferAttribute(w, i); const fold = Math.abs(Math.sin((d.y * 1.5 - Math.abs(d.z) * 1.1 * (d.x > 0 ? 1 : 0.4)) * 7.5)), k = 1 + 0.055 * fold ** 0.6; w.setXYZ(i, d.x * 0.136 * k, Math.max(-0.052 + 0.03 * Math.max(0, d.x) - 0.012 * (1 - Math.abs(d.z)), d.y * 0.108 * k), d.z * 0.122 * k); }
    wrap.computeVertexNormals(); on(wrap, hatMat, -0.012, 0.096, 0); }

  if (look.glasses) {
    const dark = look.glasses === "sun", x = face + 0.014; [-1, 1].forEach(s => { if (dark) add(head, new SphereGeometry(0.0225, 16, 12), new MeshStandardMaterial({ color: "#0b0d12", roughness: 0.12, metalness: 0.3 }), x - 0.003, 0.014, s * 0.034).scale.set(0.25, 0.8, 1.1); else add(head, new TorusGeometry(0.0215, 0.0028, 8, 26).rotateY(Math.PI / 2), black, x, 0.014, s * 0.034).scale.set(1, 0.88, 1.08);
      const arm = add(head, new CylinderGeometry(0.0022, 0.0022, 0.1, 6).rotateZ(Math.PI / 2), black, x - 0.052, 0.018, s * 0.082 * f.w); arm.rotation.y = s * 0.24; }); add(head, new CylinderGeometry(0.0025, 0.0025, 0.022, 6).rotateX(Math.PI / 2), black, x + 0.001, 0.018, 0);
  }
  if (look.earring) put(new SphereGeometry(0.0058, 10, 8), new MeshStandardMaterial({ color: "#ffe9a3", metalness: 0.7, roughness: 0.2 }), spot(-0.2, 1.6, 1, 0.012));
  if (look.cigar) { const c = new Group(); c.position.copy(spot(-0.5, 0.18, 1, 0)); c.rotation.set(0, -0.35, -0.1); head.add(c); add(c, new CylinderGeometry(0.007, 0.006, 0.075, 10).rotateZ(Math.PI / 2), m("#5b3a20", 0.9), 0.036, 0, 0); add(c, new SphereGeometry(0.007, 10, 8), new MeshStandardMaterial({ color: "#ff7a2a", emissive: "#c23c00" }), 0.074, 0, 0).scale.x = 0.5; }
}
const growthBall = (r) => { const g = new SphereGeometry(r, 18, 14), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + 0.05 * Math.sin(p.getY(i) / r * 9 + p.getX(i) / r * 5); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); } g.computeVertexNormals(); return g; };

/* ---------- body ---------- */
// A limb or torso through a stack of rings: [y, x, z, front-to-back radius, side radius, squareness]. 2 is an oval; higher is boxier.
function loft(rings, around = 16) {
  const pos = [], idx = [], n = rings.length, power = (v, k) => Math.sign(v) * Math.abs(v) ** (2 / k);
  rings.forEach(([y, x, z, rx, rz, k = 2]) => { for (let i = 0; i < around; i++) { const a = i / around * Math.PI * 2; pos.push(x + power(Math.cos(a), k) * rx, y, z + power(Math.sin(a), k) * rz); } });
  for (let k = 0; k < n - 1; k++) for (let i = 0; i < around; i++) { const a = k * around + i, b = k * around + (i + 1) % around, c = a + around, d = b + around; idx.push(a, c, b, b, c, d); }
  [0, n - 1].forEach(k => { const [y, x, z] = rings[k], mid = pos.length / 3; pos.push(x, y, z); for (let i = 0; i < around; i++) { const a = k * around + i, b = k * around + (i + 1) % around; if (k) idx.push(a, mid, b); else idx.push(a, b, mid); } });
  const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
}

// Shape sliders: build is overall width; shoulders, belly, arms and legs change one part. 1 is average.
// The team's color and logo go on the shirt unless the look has its own shirt color.
export function golfer({ color, name, look, badge }) {
  const g = new Group(), body = new Group(), chest = new Group(), hinge = new Group(), arms = new Group(), wrist = new Group();
  const m = (c, r = 0.8) => new MeshStandardMaterial({ color: c, roughness: r, side: DoubleSide }), shirtColor = look.shirt || color, wide = look.build || 1, big = look.arms || 1, size = look.size || 1, sh = (look.shoulders || 1) * (1 + (wide - 1) * 0.55), belly = look.belly || 1 + (wide - 1) * 0.9, gut = belly - 1, leg = look.legs || 1 + (wide - 1) * 0.5, waist = 1 + (wide - 1) * 0.8 + gut * 0.35;
  const shirt = m(shirtColor, 0.85), trim = m(new Color(shirtColor).lerp(new Color("#ffffff"), 0.72), 0.85), skin = m(look.skin || "#d9a583", 0.62), pants = m(look.pants || "#dcd6c6", 0.9), dark = m("#1d2128", 0.6), white = m("#f6f6f2", 0.6), shoes = m(look.shoes || "#1d2128", 0.6), gold = new MeshStandardMaterial({ color: "#e9b93c", metalness: 0.75, roughness: 0.25 }), steel = new MeshStandardMaterial({ color: "#d5dade", metalness: 0.7, roughness: 0.3 });
  const add = (parent, geo, mat, x, y, z) => { const o = new Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };

  // Legs bend at the knee, with a thigh, calf and cuff. Shorts stop above the knee. Each leg turns at the hip so they can walk.
  const legs = [-1, 1].map(s => {
    const limb = new Group(); limb.position.set(-0.1, 0.92, s * 0.092 * mix(1, waist, 0.75)); body.add(limb); const at = (y, x, z, rx, rz, k) => [y, x, s * z, rx * leg, rz * leg, k];
    const thigh = [at(0.07, 0, 0, 0.098 * mix(1, waist, 0.5), 0.084 * mix(1, waist, 0.5), 2.4), at(-0.06, 0.016, 0.01, 0.116 * mix(1, waist, 0.4), 0.088 * mix(1, waist, 0.4), 2.4), at(-0.14, 0.052, 0.026, 0.106, 0.087, 2.4), at(-0.22, 0.088, 0.044, 0.091, 0.08, 2.4)];
    if (look.shorts) {
      add(limb, loft([...thigh, at(-0.36, 0.15, 0.074, 0.088, 0.08, 2.4), at(-0.385, 0.152, 0.078, 0.084, 0.076, 2.4)], 20), pants, 0, 0, 0);
      add(limb, loft([at(-0.33, 0.145, 0.072, 0.066, 0.06), at(-0.42, 0.176, 0.084, 0.059, 0.055), at(-0.47, 0.182, 0.09, 0.057, 0.052), at(-0.53, 0.162, 0.094, 0.055, 0.05), at(-0.61, 0.13, 0.1, 0.06, 0.054), at(-0.72, 0.1, 0.108, 0.046, 0.042), at(-0.86, 0.085, 0.115, 0.036, 0.034)], 18), skin, 0, 0, 0);
      add(limb, loft([at(-0.77, 0.092, 0.111, 0.043, 0.04), at(-0.87, 0.085, 0.115, 0.042, 0.039)], 18), white, 0, 0, 0);
    } else add(limb, loft([...thigh, at(-0.38, 0.165, 0.08, 0.071, 0.065, 2.3), at(-0.46, 0.18, 0.09, 0.069, 0.063, 2.2), at(-0.54, 0.16, 0.095, 0.068, 0.061), at(-0.62, 0.128, 0.101, 0.069, 0.062), at(-0.74, 0.1, 0.109, 0.061, 0.055, 2.2), at(-0.84, 0.086, 0.115, 0.06, 0.054, 2.2), at(-0.852, 0.086, 0.115, 0.053, 0.048)], 20), pants, 0, 0, 0);
    const shoe = new Group(); shoe.position.set(0.12, -0.92, s * 0.118); limb.add(shoe);
    add(shoe, loft([[0.01, 0, 0, 0.142, 0.05, 2.6], [0.028, 0, 0, 0.144, 0.051, 2.6]], 24), white, 0.03, 0, 0); add(shoe, loft([[0.028, 0.004, 0, 0.14, 0.048, 2.6], [0.055, 0, 0, 0.132, 0.046, 2.5], [0.078, -0.035, 0, 0.09, 0.041], [0.1, -0.06, 0, 0.054, 0.037]], 24), shoes, 0.03, 0, 0);
    return limb;
  });
  add(body, loft([[0.82, -0.075, 0, 0.05 * waist, 0.09 * waist, 2.2], [0.86, -0.088, 0, 0.088 * waist, 0.14 * waist, 2.4], [0.92, -0.1, 0, 0.11 * waist, 0.162 * waist, 2.5], [0.99, -0.1, 0, 0.12 * waist, 0.158 * waist, 2.5], [1.03, -0.087, 0, 0.112 * waist, 0.15 * waist, 2.5]], 26), pants, 0, 0, 0);

  // One shirt from belt to collar: flat chest, square shoulders, narrower at the waist. The belly hangs over the front.
  const front = 0.118 * waist, hang = gut * 0.055;
  chest.position.set(-0.09, 1.0, 0); chest.rotation.z = -0.36; body.add(chest, hinge);
  add(chest, loft([[0.026, 0, 0, front + 0.002, 0.154 * waist, 2.5], [0.06, 0, 0, front + 0.002, 0.154 * waist, 2.5]], 26), dark, 0, 0, 0); add(chest, new CylinderGeometry(0.018, 0.018, 0.012, 4).rotateZ(Math.PI / 2), steel, front + 0.003, 0.043, 0);
  add(chest, loft([[0.05, hang * 0.6, 0, front + 0.005 + Math.max(0, hang * 0.6), 0.158 * waist, 2.5], [0.12, hang, 0, front + 0.006 + Math.max(0, hang), 0.158 * waist, 2.5], [0.22, 0.004 + hang * 0.7, 0, 0.12 * mix(1, waist, 0.8) + Math.max(0, hang * 0.7), mix(0.158 * waist, 0.178 * sh, 0.45), 2.6], [0.32, 0.008, 0, 0.128 * mix(1, wide, 0.7), 0.185 * sh, 2.8], [0.4, 0.004, 0, 0.126 * mix(1, wide, 0.6), 0.2 * sh, 2.8], [0.46, -0.006, 0, 0.112, 0.206 * sh, 2.6], [0.505, -0.012, 0, 0.094, 0.182 * sh, 2.4], [0.535, -0.01, 0, 0.078, 0.128, 2.2], [0.562, 0, 0, 0.063, 0.082]], 32), shirt, 0, 0, 0);
  add(chest, loft([[0.55, 0.002, 0, 0.0665, 0.084], [0.576, 0.006, 0, 0.0585, 0.066], [0.579, 0.006, 0, 0.055, 0.062]], 26), trim, 0, 0, 0); add(chest, new CylinderGeometry(0.047, 0.055, 0.17, 20), skin, 0.008, 0.61, 0);
  const placket = add(chest, new BoxGeometry(0.006, 0.13, 0.03), trim, 0.119 * mix(1, wide, 0.65) + 0.004, 0.465, 0); placket.rotation.z = 0.17; [0.505, 0.46, 0.415].forEach((y, i) => add(chest, new SphereGeometry(0.0055, 8, 6), dark, 0.115 * mix(1, wide, 0.65) + 0.004 + i * 0.0075, y, 0));
  const flat = (map, w, h, parent, x, y, z, turn) => { const o = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map, transparent: true, toneMapped: false, color: "#e9e9e9" })); o.position.set(x, y, z); o.rotation.y = turn; if (look.lefty) o.scale.x = -1; parent.add(o); return o; };
  const logo = badge && !look.shirt ? patch(badge) : null, rear = -0.121 * mix(1, wide, 0.7) - 0.004;
  if (name) flat(label(name, new Color(shirtColor).getHSL({}).l > 0.72 ? "#20242c" : "#ffffff"), 0.26, 0.13, chest, Math.min(rear, -0.12 * mix(1, waist, 0.8) - 0.003), logo ? 0.255 : 0.34, 0, -Math.PI / 2);
  if (logo) { flat(logo, 0.125, 0.125, chest, rear - 0.002, 0.385, 0, -Math.PI / 2); flat(logo, 0.08, 0.08, chest, 0.133 * mix(1, wide, 0.65) + 0.004, 0.4, -0.085 * sh, Math.PI / 2 + 0.12).rotation.order = "YXZ"; }
  if (look.chain) { const c = add(chest, new TorusGeometry(0.078, 0.005, 8, 40).rotateX(Math.PI / 2), gold, 0.026, 0.553, 0); c.scale.set(1.12, 1, 1.05); c.rotation.z = -0.5; }
  const head = new Group(); head.position.set(0.03, 0.7, 0); chest.add(head);
  modelHead({ add, head, m, skin, look, shirtColor });

  // The hinge carries the club; its down direction points at the hands and ball. The arms are fixed at the shoulders and bend at the elbow to reach the grip.
  hinge.position.set(0.14, 1.42, 0); hinge.rotation.z = 0.52; hinge.add(arms); chest.updateMatrix(); hinge.updateMatrix();
  const DOWN = new Vector3(0, -1, 0), limbs = [], sleeves = new Group(); body.add(sleeves);
  [-1, 1].forEach(s => {
    const from = new Vector3(-0.075, 0.015, s * 0.186 * sh), line = new Vector3(0, -0.6, s * 0.022).sub(from), len = line.length(), upper = new Group(), fore = new Group(), hand = new Group(), b = big, f = 1 + (big - 1) * 0.6;
    const L1 = 0.515 * len, L2 = 0.465 * len, joint = from.clone().applyMatrix4(hinge.matrix).applyMatrix4(chest.matrix.clone().invert()); // where the shoulder sits on the chest
    line.multiplyScalar(0.95); const rest = line.clone().normalize().applyQuaternion(hinge.quaternion).applyQuaternion(chest.quaternion.clone().invert());
    sleeves.add(upper, fore, hand); limbs.push({ s, upper, fore, hand, joint, line, rest, restQ: new Quaternion().setFromUnitVectors(DOWN, rest), L1, L2 });
    add(upper, new SphereGeometry(1, 18, 14).scale(0.062 * b, 0.062 * b, 0.056 * b), look.sleeveless ? skin : shirt, 0, 0, 0);
    if (look.sleeveless) add(upper, loft([[0.052, -0.008, 0, 0.03 * b, 0.03 * b], [0.03, 0, 0, 0.058 * b, 0.054 * b], [-0.03, 0, 0, 0.07 * b, 0.063 * b], [-0.13 * len, 0, 0, 0.058 * b, 0.053 * b], [-0.25 * len, 0.004, 0, 0.061 * b, 0.05 * b], [-0.38 * len, 0, 0, 0.046 * f, 0.044 * f]], 20), skin, 0, 0, 0);
    else { add(upper, loft([[0.056, -0.008, 0, 0.034 * b, 0.032 * b, 2.2], [0.034, 0, 0, 0.064 * b, 0.057 * b, 2.3], [-0.03, 0, 0, 0.073 * b, 0.064 * b, 2.4], [-0.16 * len, 0, 0, 0.068 * b, 0.061 * b, 2.4], [-0.36 * len, 0, 0, 0.067 * b, 0.062 * b, 2.3]], 22), shirt, 0, 0, 0); add(upper, loft([[-0.345 * len, 0, 0, 0.069 * b, 0.064 * b, 2.3], [-0.375 * len, 0, 0, 0.069 * b, 0.064 * b, 2.3]], 22), trim, 0, 0, 0); }
    if (logo && !look.sleeveless) flat(logo, 0.085, 0.085, upper, 0, -0.15 * len, s * (0.0645 * b + 0.003), s > 0 ? 0 : Math.PI);
    add(upper, loft([[-0.3 * len, 0, 0, 0.047 * f, 0.044 * f], [-0.45 * len, 0, 0, 0.041 * f, 0.04 * f], [-L1, 0, 0, 0.04 * f, 0.039 * f]], 18), skin, 0, 0, 0);
    add(fore, new SphereGeometry(0.0405 * f, 16, 12), skin, 0, 0, 0); // the elbow
    add(fore, loft([[0, 0, 0, 0.04 * f, 0.039 * f], [-0.1 * len, 0.004, 0, 0.044 * f, 0.04 * f], [-0.26 * len, 0, 0, 0.034 * f, 0.031 * f], [-0.43 * len, 0, 0, 0.024, 0.027], [-L2, 0, 0, 0.024, 0.027]], 18), skin, 0, 0, 0);
    if (look.watch && s > 0) { add(fore, loft([[-0.355 * len, 0, 0, 0.0315, 0.0325], [-0.39 * len, 0, 0, 0.031, 0.032]], 18), dark, 0, 0, 0); add(fore, new CylinderGeometry(0.018, 0.018, 0.01, 18).rotateX(Math.PI / 2), gold, 0, -0.372 * len, 0.034); }
    // Hands wrap the grip, one below the other. The lead hand wears the glove.
    const palm = s < 0 ? white : skin; add(hand, new SphereGeometry(0.0265, 14, 10), palm, 0, 0, 0); add(hand, loft([[0, 0, 0, 0.025, 0.028, 2.3], [-0.032, 0.006, 0, 0.034, 0.04, 2.6], [-0.07, 0.008, 0, 0.034, 0.039, 2.6], [-0.1, 0.006, 0, 0.022, 0.028, 2.3]], 16), palm, 0, 0, 0).rotation.y = 0.2;
  });
  // Bends both arms to where the hands are. apart: how far the hands spread when not holding a club. stride: arms swinging in a walk.
  const v = () => new Vector3(), S = v(), E = v(), D = v(), P = v(), K = v(), W = v(), clubQ = new Quaternion(), hold = new Quaternion(), turned = new Quaternion(), step = new Quaternion(), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);
  const bend = (apart = 0, stride = 0) => {
    [chest, hinge, arms, wrist].forEach(o => o.updateMatrix()); const gripping = wrist.visible; hold.copy(hinge.quaternion).multiply(arms.quaternion); clubQ.copy(hold).multiply(wrist.quaternion);
    if (gripping) { // the hands can only go as far as both arms reach
      W.copy(wrist.position).applyQuaternion(hold).add(hinge.position);
      for (let n = 0; n < 6; n++) limbs.forEach(l => { S.copy(l.joint).applyMatrix4(chest.matrix); D.copy(W).sub(S); const most = (l.L1 + l.L2) * 0.99 + 0.02; if (D.length() > most) W.copy(S).addScaledVector(D.normalize(), most); });
      wrist.position.copy(W).sub(hinge.position).applyQuaternion(turned.copy(hold).invert());
    }
    limbs.forEach(l => {
      S.copy(l.joint).applyMatrix4(chest.matrix);
      if (gripping) { l.hand.quaternion.copy(hold).slerp(clubQ, 0.65); E.copy(W).addScaledVector(P.copy(DOWN).applyQuaternion(clubQ), l.s < 0 ? -0.008 : 0.036).addScaledVector(D.copy(DOWN).applyQuaternion(l.hand.quaternion), -0.048); }
      else { step.setFromAxisAngle(Z, l.s * stride); turned.setFromAxisAngle(X, -l.s * apart); E.copy(l.line).applyQuaternion(turned).applyQuaternion(hold).applyQuaternion(step).add(S); }
      D.copy(E).sub(S); const far = clamp(D.length(), 0.12, (l.L1 + l.L2) * 0.999); D.normalize(); E.copy(S).addScaledVector(D, far);
      // Elbows rest back and out, and hang down in front once the hands are high.
      const high = smooth(-0.3, 0.15, E.y - S.y); P.set(mix(-0.6, 0.55, high), mix(-0.35, -1, high), l.s * mix(0.5, 0.3, high)).applyQuaternion(chest.quaternion); P.addScaledVector(D, -P.dot(D)).normalize();
      const along = (l.L1 ** 2 - l.L2 ** 2 + far ** 2) / (2 * far); K.copy(S).addScaledVector(D, along).addScaledVector(P, Math.sqrt(Math.max(0, l.L1 ** 2 - along ** 2)));
      D.copy(K).sub(S).normalize(); P.copy(D).applyQuaternion(turned.copy(chest.quaternion).invert()); l.upper.position.copy(S); l.upper.quaternion.copy(chest.quaternion).multiply(turned.setFromUnitVectors(l.rest, P)).multiply(l.restQ);
      P.copy(E).sub(K).normalize(); l.fore.position.copy(K); l.fore.quaternion.setFromUnitVectors(D, P).multiply(l.upper.quaternion); l.hand.position.copy(E); if (!gripping) l.hand.quaternion.copy(l.fore.quaternion);
    });
  };
  wrist.position.y = -0.62; arms.add(wrist);
  const shaft = add(wrist, new CylinderGeometry(0.009, 0.007, 1, 6).translate(0, -0.5, 0), steel, 0, 0, 0), grip = add(wrist, new CylinderGeometry(0.016, 0.013, 0.26, 8), dark, 0, -0.05, 0);
  const wood = add(wrist, new SphereGeometry(0.065, 14, 10), dark, 0.03, 0, 0), iron = add(wrist, new CylinderGeometry(0.045, 0.045, 0.018, 12).rotateX(Math.PI / 2), steel, 0.03, 0, 0);
  wood.scale.set(1.25, 0.65, 0.9); iron.scale.set(1.1, 0.8, 1); 
  // A left-handed golfer is the mirror image. Lettering and logos are flipped back so they still read.
  const mirror = new Group(); if (look.lefty) mirror.scale.z = -1; mirror.add(body); g.add(mirror);
 
  const reach = () => { // stretch the club to the ground, whatever the pose
    const y = 1.42 - 0.62 * Math.cos(0.52), len = (y - 0.05) / Math.cos(0.52); shaft.scale.y = len; wood.position.y = iron.position.y = -len; return 0.14 + Math.sin(0.52) * (0.62 + len);
  };
  // Bent arms that wrap around a tree trunk. Made the first time they are needed.
  let wrap = null; const wrapArms = () => {
    wrap = new Group(); body.add(wrap);
    [-1, 1].forEach(s => {
      const path = new CatmullRomCurve3([[-0.05, 1.42, 0.175 * sh], [0.1, 1.39, 0.31], [0.3, 1.36, 0.33], [0.48, 1.38, 0.24], [0.57, 1.41, s > 0 ? 0.07 : 0.11]].map(([x, y, z]) => new Vector3(x, y + (s > 0 ? 0.03 : -0.05), z * s))), part = (a, b) => new CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map(u => path.getPoint(mix(a, b, u))));
      add(wrap, new TubeGeometry(part(0.02, 0.97), 24, 0.04 * mix(1, big, 0.5), 12), skin, 0, 0, 0);
      const top = path.getPoint(0), hand = path.getPoint(1), bare = look.sleeveless; add(wrap, new SphereGeometry(0.066 * big, 16, 12), bare ? skin : shirt, top.x, top.y, top.z); add(wrap, new TubeGeometry(part(0, 0.42), 14, (bare ? 0.054 : 0.066) * big, 14), bare ? skin : shirt, 0, 0, 0);
      if (!bare) add(wrap, new TubeGeometry(part(0.4, 0.43), 3, 0.068 * big, 14), trim, 0, 0, 0); add(wrap, new SphereGeometry(0.044, 14, 10), s < 0 ? white : skin, hand.x, hand.y, hand.z).scale.set(0.7, 0.9, 1.25);
    });
  };
  const toBall = reach() * size + 0.03; g.scale.setScalar(size); let held = "DR";
  const man = {
    group: g, toBall, size, hand: look.lefty ? -1 : 1, // hand: -1 stands on the other side of the ball
    greet(on) { head.rotation.z = on ? 0.42 : 0; },
    club(id) { held = id; const isWood = id === "DR" || id === "3W"; wrist.visible = !!id; grip.visible = true; wood.visible = isWood; iron.visible = !isWood; bend(); },
    // turn: radians of the arms around the shoulders. Negative is the backswing, positive the follow-through.
    pose(turn, putt) {
      arms.rotation.x = turn; wrist.position.set(0, -0.62 + (putt ? 0 : 0.09 * smooth(1.2, 2.7, Math.abs(turn))), 0); wrist.rotation.x = putt ? 0 : clamp(turn < 0 ? turn * 0.5 : turn * 0.36, -1.45, 0.95);
      chest.rotation.y = putt ? 0 : clamp(turn * -0.42, -0.95, 1.25) * -1; body.rotation.y = putt ? 0 : clamp(turn, -0.4, 2.2) * 0.22; head.rotation.y = -chest.rotation.y * (turn > 1.2 ? 0.2 : 0.95); bend();
    },
    // Acting between shots. Call with no kind to stand ready again.
    act(kind, t = 0) {
      let stride = 0; const apart = { walk: 0.42, limp: 0.42, kick: 0.6, nap: 0.7, drive: 0.12 }[kind] || 0;
      // Start from standing ready, so nothing is left over from the swing or the last scene.
      arms.rotation.x = wrist.rotation.x = 0; wrist.position.set(0, -0.62, 0); hinge.rotation.z = 0.52; chest.rotation.set(0, 0, -0.36); body.rotation.set(0, 0, 0); body.position.set(0, 0, 0); head.rotation.set(0, 0, 0); legs.forEach(l => l.rotation.set(0, 0, 0)); wrist.visible = !!held; arms.visible = sleeves.visible = kind !== "hug";
      if (kind === "hug" && !wrap) wrapArms(); if (wrap) wrap.visible = kind === "hug"; if (!kind) { bend(); return; }
      if (kind === "hug") { chest.rotation.z = -0.06; head.rotation.set(0.16 + Math.sin(t * 2.4) * 0.05, -1.05, 0); body.rotation.x = Math.sin(t * 2.4) * 0.025; } // cheek on the trunk, swaying a little
      if (kind === "rage") { const beat = Math.abs(Math.sin(t * 7)); hinge.rotation.z = 0.5 + beat * 1.5; chest.rotation.z = -0.5 + beat * 0.4; head.rotation.set(Math.sin(t * 34) * 0.12, Math.sin(t * 27) * 0.25, 0.3); body.position.y = Math.max(0, Math.sin(t * 14)) * 0.06; }
      if (kind === "walk" || kind === "limp") { const k = t * (kind === "limp" ? 5 : 7), bad = kind === "limp" ? 1 : 0; wrist.visible = false; hinge.rotation.z = 0.15; chest.rotation.z = -0.1; legs[0].rotation.z = Math.sin(k) * 0.45; legs[1].rotation.z = -Math.sin(k) * (bad ? 0.12 : 0.45); stride = Math.sin(k) * (bad ? 0.2 : 0.4); body.position.y = -Math.abs(Math.sin(k)) * (bad ? 0.07 : 0.02); body.rotation.x = bad ? Math.max(0, Math.sin(k)) * 0.26 : 0; }
      if (kind === "bang") { wrist.visible = false; hinge.rotation.z = 2.35 + Math.exp(-((t * 9) % 6)) * 0.25; chest.rotation.z = 0.02; head.rotation.z = 0.35; }
      if (kind === "kick") { wrist.visible = false; hinge.rotation.z = 0.3; chest.rotation.z = -0.15; legs[1].rotation.z = Math.sin(clamp(t * 4, 0, 4.7)) * -0.7 * (t < 0.4 ? 1 : -1); }
      if (kind === "nap") { wrist.visible = false; hinge.rotation.z = 0.25; chest.rotation.z = Math.sin(t * 2) * 0.03; head.rotation.set(0.25, 0, 0); g.rotation.z = Math.PI / 2; }
      if (kind === "drive") { wrist.visible = false; hinge.rotation.z = 1.02; chest.rotation.z = -0.02; head.rotation.set(0, Math.sin(t * 1.3) * 0.5, 0.05); }
      bend(apart, stride);
    },
  };
  return man;
}

// Turns a golfer slowly on a stand, for the player builder in admin.
export function createStudio(canvas, { team, badge, name, look, zoom = 0 }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true }), scene = new Scene(), camera = new PerspectiveCamera(30, 1, 0.1, 50), key = new DirectionalLight("#fff3df", 2.6), rim = new DirectionalLight("#bcd6ff", 1.1); let man = null, id = 0, turn = -0.5, goal = zoom, out = zoom; // -0.5 is the face, 0 is head and chest, 1 is head to toe
  renderer.toneMapping = ACESFilmicToneMapping; scene.add(new HemisphereLight("#dfeaff", "#6b6250", 1.7), key, rim); key.position.set(3, 4, 2); rim.position.set(-3, 3, -2);
  const clear = () => { if (!man) return; scene.remove(man.group); man.group.traverse(x => { x.geometry?.dispose(); if (x.material) { x.material.map?.dispose(); x.material.dispose(); } }); };
  const set = (next) => { goal = next.zoom; clear(); man = golfer({ color: next.team, badge: next.badge, name: next.name, look: next.look }); man.club("DR"); man.greet(true); man.group.scale.setScalar(next.zoom > 0 ? next.look.size || 1 : 1); scene.add(man.group); };
  const frame = () => { id = requestAnimationFrame(frame); turn += 0.006; const w = canvas.clientWidth, h = canvas.clientHeight; if (canvas.width !== Math.round(w * 2) || canvas.height !== Math.round(h * 2)) { renderer.setPixelRatio(2); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); } const a = Math.sin(turn) * 1.1; out += (goal - out) * 0.12; const far = mix(2.4, 4, out); camera.position.set(Math.cos(a) * far + 0.1, mix(1.7, 1.35, out), Math.sin(a) * far); camera.lookAt(0.08, mix(1.42, 0.88, out), 0); renderer.render(scene, camera); };
  set({ team, badge, name, look, zoom }); frame();
  return { set, dispose() { cancelAnimationFrame(id); clear(); renderer.dispose(); renderer.forceContextLoss(); } };
}

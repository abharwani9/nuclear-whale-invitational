// src/golf3d/scenery.js
// What stands on and around the course: trees with real-looking leaves, and the buildings, roads, parked cars and
// bridges from the course map. Heights come from the ground in hole.js. Ground position (x, y, up) becomes (x, up, -y).
import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DataTexture, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, Object3D, RGBAFormat, RepeatWrapping, SRGBColorSpace } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HOLE, HOUSES, LOTS, ROADS, SPANS, THEME, bunkerIn, fairwayIn, greensIn, landHeight, levelAt, pondOut, seeded, teeIn } from "./hole";

const mix = (a, b, t) => a + (b - a) * t;
const canvas = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; };

/* ---------- trees ---------- */
// Leaves are drawn in gray and colored per tree. The strip along the bottom is solid, for trunks.
const LEAF = 256, STRIP = 12;
function leafTexture(pine) {
  const [, g] = canvas(LEAF, LEAF), r = seeded(pine ? 5 : 11), gray = v => `rgb(${v},${v},${v})`;
  if (pine) {
    const twig = (x0, y0, x1, y1, len, n) => { g.strokeStyle = gray(80); g.lineWidth = 2.4; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); const a = Math.atan2(y1 - y0, x1 - x0);
      for (let i = 0; i < n; i++) { const u = r(), s = r() < 0.5 ? 1 : -1, b = a + s * (0.5 + r() * 0.7), l = len * (0.6 + r() * 0.5), x = mix(x0, x1, u), y = mix(y0, y1, u); g.strokeStyle = gray(Math.round(105 + r() * 150)); g.lineWidth = 1.5 + r() * 1.1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); g.stroke(); } };
    twig(128, 4, 128, 226, 26, 420); for (let i = 0; i < 9; i++) { const y = 20 + i * 20, w = 96 * Math.sin((i + 2) / 12 * Math.PI) + 18; [-1, 1].forEach(s => twig(128, y, 128 + s * w, y + 30, 17, 130)); }
  } else for (let i = 0; i < 900; i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * 104, x = 128 + Math.cos(a) * d, y = 122 + Math.sin(a) * d * 0.95, l = 4.5 + r() * 5.5, v = Math.round(110 + 70 * (i / 900) + r() * 65);
    g.save(); g.translate(x, y); g.rotate(r() * 6.28); g.fillStyle = gray(v); g.beginPath(); g.ellipse(0, 0, l, l * 0.5, 0, 0, 7); g.fill(); g.restore();
  }
  g.fillStyle = "#fff"; g.fillRect(0, LEAF - STRIP, LEAF, STRIP);
  // Clear pixels keep a leaf color, so edges don't go dark when the picture shrinks with distance.
  const data = g.getImageData(0, 0, LEAF, LEAF).data, out = new Uint8Array(LEAF * LEAF * 4);
  for (let y = 0; y < LEAF; y++) for (let x = 0; x < LEAF; x++) { const a = (y * LEAF + x) * 4, b = ((LEAF - 1 - y) * LEAF + x) * 4, v = data[a + 3] > 60 ? data[a] : 150; out[b] = out[b + 1] = out[b + 2] = v; out[b + 3] = data[a + 3]; }
  const t = new DataTexture(out, LEAF, LEAF, RGBAFormat); t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.colorSpace = SRGBColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t;
}
const textures = {};
// Both sides of a leaf are lit alike; otherwise every card seen from behind would be black.
const evenLit = (m) => { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;"); }; return m; };
export const leafMat = (pine, extra = {}) => evenLit(new MeshStandardMaterial({ map: (textures[pine ? "p" : "l"] ||= leafTexture(pine)), vertexColors: true, alphaTest: 0.36, side: DoubleSide, roughness: 0.9, ...extra }));
export const forgetLeaves = () => Object.keys(textures).forEach(k => { textures[k].dispose(); delete textures[k]; });

const SOLID = [0.5, STRIP / 2 / LEAF];
const solid = (geo, hex, dark = 1) => { const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, c = new Color(hex), col = new Float32Array(n * 3), uv = g.attributes.uv ? g.attributes.uv.array : new Float32Array(n * 2); for (let i = 0; i < n; i++) { col.set([c.r * dark, c.g * dark, c.b * dark], i * 3); uv[i * 2] = SOLID[0]; uv[i * 2 + 1] = SOLID[1]; } g.setAttribute("uv", new BufferAttribute(uv, 2)); g.setAttribute("color", new BufferAttribute(col, 3)); return g; };
// Far-off trees use the same shapes with a third of the leaves, each a bit bigger, and plainer insides.
let far = false;
export const lighter = (shape) => { far = true; try { return shape(); } finally { far = false; } };
const ball = (r) => new IcosahedronGeometry(r, far ? 0 : 1);
// Collects leafy cards. Each points its light the way the whole crown faces, so a tree is lit as one round shape.
function cards() {
  const pos = [], nor = [], uv = [], col = []; let n = 0;
  return {
    add(corners, normals, shades) {
      if (far) { if (n++ % 3) return; const mid = [0, 1, 2].map(k => corners.reduce((a, c) => a + c[k] / 4, 0)); corners = corners.map(c => c.map((v, k) => mid[k] + (v - mid[k]) * 1.5)); }
      [0, 1, 2, 0, 2, 3].forEach(i => { pos.push(...corners[i]); nor.push(...normals[i]); uv.push(...[[0, 0.05], [1, 0.05], [1, 1], [0, 1]][i]); col.push(shades[i], shades[i], shades[i]); }); },
    done() { const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3)); g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2)); g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3)); return g; },
  };
}
const unit = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
function crown(box, puffs, each, seed) {
  const r = seeded(seed);
  puffs.forEach(([cx, cy, cz, rad]) => { for (let i = 0; i < each; i++) {
    const a = r() * 6.28, b = Math.acos(1 - 2 * r()), k = 0.62 + r() * 0.36, px = cx + Math.sin(b) * Math.cos(a) * rad * k, py = cy + Math.cos(b) * rad * k * 0.86, pz = cz + Math.sin(b) * Math.sin(a) * rad * k, s = rad * (0.42 + r() * 0.22), t = r() * 3.14, e = (r() - 0.5) * 1.5;
    const u = [Math.cos(t) * s, 0, Math.sin(t) * s], v = [-Math.sin(t) * Math.sin(e) * s, Math.cos(e) * s, Math.cos(t) * Math.sin(e) * s], corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([m, n]) => [px + u[0] * m + v[0] * n, py + v[1] * n, pz + u[2] * m + v[2] * n]);
    const normals = corners.map(([x, y, z]) => unit((x - cx) * 0.6 + x * 0.6, (y - 0.55) * 0.9 + 0.12, (z - cz) * 0.6 + z * 0.6)), shades = corners.map(([x, y, z]) => Math.min(1.05, 0.34 + 0.46 * Math.hypot(x - cx, y - cy, z - cz) / rad + 0.45 * (y - 0.45)));
    box.add(corners, normals, shades);
  } });
}
// Trees are one yard tall here and stretched to size.
export function leafyShape() {
  const box = cards(), puffs = [[0, 0.7, 0, 0.24], [0.15, 0.57, 0.05, 0.17], [-0.14, 0.6, -0.06, 0.18], [0.02, 0.84, 0.01, 0.15], [-0.04, 0.53, 0.15, 0.16], [0.05, 0.56, -0.16, 0.16]]; crown(box, puffs, 10, 3);
  const limbs = puffs.slice(1).map(([x, y, z]) => { const l = Math.hypot(x, y - 0.32, z), g = new CylinderGeometry(0.004, 0.009, l, 5).translate(0, l / 2, 0); g.rotateZ(-Math.atan2(Math.hypot(x, z), y - 0.32)); g.rotateY(-Math.atan2(z, x)); return solid(g.translate(0, 0.32, 0), "#8d7f6c"); });
  return mergeGeometries([solid(new CylinderGeometry(0.013, 0.026, 0.56, 7).translate(0, 0.26, 0), "#9a8c78"), ...(far ? [] : limbs), ...puffs.slice(0, 3).map(([x, y, z, r]) => solid(ball(r * 0.6).translate(x, y, z), "#fff", 0.2)), box.done()]);
}
export function bushShape() {
  const box = cards(), puffs = [[0, 0.6, 0, 0.27], [0.17, 0.52, 0.06, 0.2], [-0.16, 0.54, -0.05, 0.2], [0, 0.5, 0.17, 0.19], [0.04, 0.5, -0.17, 0.19]]; crown(box, puffs, 9, 8);
  return mergeGeometries([...puffs.map(([x, y, z, r]) => solid(ball(r * 0.66).translate(x, y, z), "#fff", 0.3)), box.done()]);
}
// Georgia pines are nearly all trunk with the needles bunched up top; Monterey's are lower and broader.
export const bareTrunks = () => HOLE.courseId === "augusta" || HOLE.courseId === "pebble";
function tallPine() {
  const box = cards(), low = HOLE.courseId === "pebble", r = seeded(12), puffs = [[0, low ? 0.86 : 0.93, 0, 0.09]]; for (let i = 0; i < 11; i++) { const u = i / 10, a = i * 2.4 + r(), out = (0.05 + 0.11 * Math.sin(0.5 + u * 2.3)) * (0.8 + r() * 0.4); puffs.push([Math.cos(a) * out, (low ? 0.44 : 0.56) + u * (low ? 0.4 : 0.33), Math.sin(a) * out, 0.075 + 0.035 * Math.sin(u * 3)]); } crown(box, puffs, 8, 17);
  const limbs = puffs.slice(1).map(([x, y, z]) => { const l = Math.hypot(x, z) * 1.05, g = new CylinderGeometry(0.0025, 0.005, l, 5).translate(0, l / 2, 0); g.rotateZ(-1.3); g.rotateY(-Math.atan2(z, x)); return solid(g.translate(0, y - 0.03, 0), "#7d6450"); });
  return mergeGeometries([solid(new CylinderGeometry(0.007, 0.018, 0.92, 7).translate(0, 0.45, 0), "#c79a78"), ...(far ? [] : limbs), box.done()]);
}
export function pineShape() {
  if (bareTrunks()) return tallPine(); const box = cards(), r = seeded(4), rows = 11;
  for (let i = 0; i < rows; i++) {
    const u = i / (rows - 1), y = 0.17 + u * 0.74, reach = 0.215 * (1 - u) ** 0.85 + 0.025, n = u > 0.8 ? 4 : 7;
    for (let k = 0; k < n; k++) {
      const a = (k + (i % 2) * 0.5 + r() * 0.35) / n * 6.283, l = reach * (0.85 + r() * 0.3), drop = l * (0.42 - u * 0.3), w = l * 0.52, cx = Math.cos(a), cz = Math.sin(a), up = 0.03 + (1 - u) * 0.02;
      const corners = [[cx * l - cz * w, y - drop, cz * l + cx * w], [cx * l + cz * w, y - drop, cz * l - cx * w], [cz * w, y + up, -cx * w], [-cz * w, y + up, cx * w]];
      box.add(corners, corners.map(([x, , z], j) => unit(j < 2 ? x : cx * 0.4, 0.075 + u * 0.05, j < 2 ? z : cz * 0.4)), j4(0.95 + u * 0.15, 0.42 + u * 0.25));
    }
  }
  [0, 1.57].forEach(a => { const x = Math.cos(a) * 0.03, z = Math.sin(a) * 0.03; box.add([[-x * 0.7, 0.9, -z * 0.7], [x * 0.7, 0.9, z * 0.7], [x * 0.25, 1, z * 0.25], [-x * 0.25, 1, -z * 0.25]], Array(4).fill([0, 1, 0]), [0.75, 0.75, 0.9, 0.9]); });
  return mergeGeometries([solid(new CylinderGeometry(0.004, 0.02, 0.94, 7).translate(0, 0.45, 0), "#6b5442"), box.done()]);
}
const j4 = (tip, root) => [tip, tip, root, root];

// Far trees are flat pictures of a tree, crossed so they look right from any side.
export function farTrees(list) {
  const group = new Group(), o = new Object3D(), c = new Color();
  [true, false].forEach(pine => {
    const some = list.filter(t => t.pine === pine); if (!some.length) return; const [, g] = canvas(128, 128), r = seeded(pine ? 21 : 22);
    const tall = bareTrunks(); for (let i = 0; i < 1500; i++) { const u = r(), y = 6 + u * 112, w = pine ? 5 + u * 42 : 52 * Math.sqrt(Math.max(0, 1 - ((y - 58) / 54) ** 2)), x = 64 + (r() * 2 - 1) * (pine && tall ? (u > 0.55 ? 2 : 10 + 26 * Math.sin(u / 0.55 * 2.8)) : w) * (0.75 + r() * 0.25), light = 60 + 130 * (1 - u) * (0.5 + 0.5 * r()) + (x < 64 ? 28 : 0); g.fillStyle = `rgb(${light},${light},${light})`; g.beginPath(); if (pine) { g.moveTo(x, y - 4); g.lineTo(x + 5, y + 4); g.lineTo(x - 5, y + 4); } else g.arc(x, y, 2 + r() * 3, 0, 7); g.fill(); }
    const px = g.getImageData(0, 0, 128, 128).data, out = new Uint8Array(128 * 128 * 4); for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) { const a = (y * 128 + x) * 4, b = ((127 - y) * 128 + x) * 4; out[b] = out[b + 1] = out[b + 2] = px[a + 3] > 80 ? px[a] : 90; out[b + 3] = px[a + 3]; }
    const map = new DataTexture(out, 128, 128, RGBAFormat); map.generateMipmaps = true; map.minFilter = LinearMipmapLinearFilter; map.magFilter = LinearFilter; map.colorSpace = SRGBColorSpace; map.needsUpdate = true;
    const pos = [], uv = [], nor = []; [0, 1.05, 2.1].forEach(a => { const x = Math.cos(a) * 0.5, z = Math.sin(a) * 0.5; [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]].forEach(([s, t]) => { pos.push(x * s, t, z * s); uv.push((s + 1) / 2, t); nor.push(...unit(x * s, 0.7, z * s)); }); });
    const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); geo.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2)); geo.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
    const mesh = new InstancedMesh(geo, evenLit(new MeshStandardMaterial({ map, alphaTest: 0.35, side: DoubleSide, roughness: 1 })), some.length);
    some.forEach((t, i) => { const w = t.tall * (THEME.links ? 1.4 : pine ? 0.5 : 0.85); o.position.set(t.x, t.h, -t.y); o.scale.set(w, t.tall, w); o.rotation.y = t.tint * 6; o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, pine ? c.setHSL(0.27, 0.34, 0.2 + t.tint * 0.09) : c.setHSL(0.215 + t.tint * 0.045, 0.45, 0.25 + t.tint * 0.1)); });
    group.add(mesh);
  });
  return group;
}

/* ---------- buildings ---------- */
// How each course's buildings look: wall colors, roof colors, and how steep the roofs are.
const STYLE = {
  owls: { walls: ["#8a7b68", "#77806f", "#a39783", "#6d5f52", "#8f8f88"], roofs: ["#3b3d40", "#4a4541", "#34383a"], pitch: 0.75, club: ["#c9c2b2", "#3a4044"], porch: true },
  lochmere: { walls: ["#e9e6dc", "#d8d3c4", "#a9b3b4", "#b8ab92"], roofs: ["#4c4e50", "#5a524a", "#3f4245"], pitch: 0.62, club: ["#ece8dd", "#4b5054"], porch: true, barn: "#7c3428" },
  wintonbury: { walls: ["#efece3", "#e2dccb", "#cdd2cf", "#d9cfb6"], roofs: ["#4d4f52", "#5b5650", "#43474b"], pitch: 0.7, club: ["#efebe0", "#54585b"], porch: true, barn: "#7c3428" },
  geneva: { walls: ["#8b6f55", "#7b6350", "#9b8468"], roofs: ["#5a5048", "#4b443e"], pitch: 0.28, club: ["#8a6c50", "#53493f"], big: ["#7a5f49", "#4d443c"], flat: true },
  pebble: { walls: ["#f1e9da", "#e8dcc6", "#d9c9ad", "#efe7dc", "#a08e76"], roofs: ["#a2563a", "#8f4a34", "#b0654a", "#6b5a4a"], pitch: 0.4, club: ["#f4ede0", "#a3563b"], porch: true, hip: 0.6 },
  augusta: { walls: ["#f6f5f0", "#efeee8"], roofs: ["#4b5450", "#5b5f5c", "#46504a"], pitch: 0.5, club: ["#fbfaf5", "#5b6460"], porch: true, cupola: true, hip: 0.6, barn: "#e8e6dc" },
  standrews: { walls: ["#a79c89", "#b6ab97", "#958b7b", "#c2b8a4", "#d8d2c4"], roofs: ["#4a4d54", "#565860", "#3f4249"], pitch: 0.95, club: ["#b9a988", "#4c4f57"], big: ["#cfc6b4", "#5a5c63"], stone: true },
};
// A wall one storey high and one window wide, repeated along every building.
function wallTexture(stone) {
  const [c, g] = canvas(128, 128), r = seeded(9); g.fillStyle = "#f2f2f2"; g.fillRect(0, 0, 128, 128);
  if (stone) for (let y = 0; y < 128; y += 11) for (let x = (y % 22 ? -8 : 0); x < 128; x += 18) { const v = 205 + r() * 50; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + 1, y + 1, 16.4, 9.6); }
  else for (let y = 0; y < 128; y += 8) { g.fillStyle = "rgba(0,0,0,.13)"; g.fillRect(0, y, 128, 1.6); g.fillStyle = "rgba(255,255,255,.35)"; g.fillRect(0, y + 1.6, 128, 1.4); }
  g.fillStyle = stone ? "#d9d4c8" : "#ffffff"; g.fillRect(36, 34, 56, 66); const glass = g.createLinearGradient(40, 38, 88, 96); glass.addColorStop(0, "#7e97aa"); glass.addColorStop(0.45, "#33424f"); glass.addColorStop(1, "#1d2730"); g.fillStyle = glass; g.fillRect(41, 39, 46, 56);
  g.fillStyle = "#f7f7f4"; g.fillRect(62, 39, 4, 56); g.fillRect(41, 65, 46, 4); g.fillStyle = "rgba(0,0,0,.35)"; g.fillRect(36, 34, 56, 3); g.fillStyle = "#e8e6df"; g.fillRect(32, 98, 64, 5); g.fillStyle = "rgba(0,0,0,.3)"; g.fillRect(32, 103, 64, 3);
  return tile(c);
}
function roofTexture(clay) {
  const [c, g] = canvas(128, 128), r = seeded(3);
  for (let y = 0; y < 128; y += clay ? 16 : 10) for (let x = (y / (clay ? 16 : 10) % 2 && !clay ? -8 : 0); x < 128; x += clay ? 12 : 16) { const v = 190 + r() * 65; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, y, 17, 17); if (clay) { const s = g.createLinearGradient(x, 0, x + 12, 0); s.addColorStop(0, "rgba(0,0,0,.5)"); s.addColorStop(0.5, "rgba(255,255,255,.2)"); s.addColorStop(1, "rgba(0,0,0,.5)"); g.fillStyle = s; g.fillRect(x, y, 12, 16); } g.fillStyle = "rgba(0,0,0,.33)"; g.fillRect(x, y, 17, 1.8); if (!clay) g.fillRect(x, y, 1.2, 10); }
  return tile(c);
}
const tile = (c) => { const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t; };

const area = (r) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const inRing = (r, x, y) => { let odd = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) odd = !odd; return odd; };
// Splits a footprint into the few overlapping rectangles that cover it, so an L-shaped house gets crossing roofs.
function wings(ring) {
  let long = 0, a = 0; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > long) { long = l; a = Math.atan2(q[1] - p[1], q[0] - p[0]); } });
  const c = Math.cos(a), s = Math.sin(a), flat = ring.map(([x, y]) => [x * c + y * s, -x * s + y * c]), steps = (k) => { const v = flat.map(p => p[k]).sort((x, y) => x - y), out = [v[0]]; v.forEach(x => { if (x - out[out.length - 1] > 1.1) out.push(x); }); return out; }, X = steps(0), Y = steps(1), total = Math.abs(area(ring));
  const open = X.slice(1).map((x, i) => Y.slice(1).map((y, j) => inRing(flat, (x + X[i]) / 2, (y + Y[j]) / 2))), left = open.map(col => col.slice()), size = (i, j) => (X[i + 1] - X[i]) * (Y[j + 1] - Y[j]); let sum = 0; open.forEach((col, i) => col.forEach((v, j) => { if (v) sum += size(i, j); }));
  if (X.length > 14 || Y.length > 14 || Math.abs(sum - total) > total * 0.16) return null; const out = []; let todo = sum;
  while (todo > total * 0.05 && out.length < 9) {
    let best = null; for (let i0 = 0; i0 < X.length - 1; i0++) for (let j0 = 0; j0 < Y.length - 1; j0++) { let jMax = Y.length - 1; for (let i1 = i0; i1 < X.length - 1; i1++) { let j = j0; while (j < jMax && open[i1][j]) j++; jMax = j; if (j === j0) break; let gain = 0; for (let i = i0; i <= i1; i++) for (let k = j0; k < jMax; k++) if (left[i][k]) gain += size(i, k); if (!best || gain > best.gain) best = { gain, i0, i1: i1 + 1, j0, j1: jMax }; } }
    if (!best || best.gain < 1) break; for (let i = best.i0; i < best.i1; i++) for (let j = best.j0; j < best.j1; j++) left[i][j] = false; todo -= best.gain;
    const w = X[best.i1] - X[best.i0], d = Y[best.j1] - Y[best.j0], mx = (X[best.i0] + X[best.i1]) / 2, my = (Y[best.j0] + Y[best.j1]) / 2; out.push({ x: mx * c - my * s, y: mx * s + my * c, turn: w >= d ? a : a + Math.PI / 2, long: Math.max(w, d), wide: Math.min(w, d) });
  }
  return out;
}

// Walls, roofs and trim are gathered into three big shapes, so a whole village is only a few draws.
function builder() {
  const parts = { wall: [], roof: [], trim: [] }, c = new Color();
  const tri = (kind, points, uvs, color, dark = 1) => { c.set(color); parts[kind].push({ points, uvs, r: c.r * dark, g: c.g * dark, b: c.b * dark }); };
  const quad = (kind, a, b, d, e, uvs, color, dark) => { tri(kind, [a, b, d], [uvs[0], uvs[1], uvs[2]], color, dark); tri(kind, [a, d, e], [uvs[0], uvs[2], uvs[3]], color, dark); };
  const box = (x, y, turn, long, wide, lo, hi, color) => { const k = Math.cos(turn), s = Math.sin(turn), P = (u, v, h) => [x + u * k - v * s, h, -(y + u * s + v * k)], l = long / 2, w = wide / 2, f = [[-l, -w], [l, -w], [l, w], [-l, w]], z = [[0, 0], [0, 0], [0, 0], [0, 0]]; f.forEach((p, i) => { const q = f[(i + 1) % 4]; quad("trim", P(...p, lo), P(...q, lo), P(...q, hi), P(...p, hi), z, color); }); quad("trim", P(...f[0], hi), P(...f[1], hi), P(...f[2], hi), P(...f[3], hi), z, color); };
  const done = (mats) => { const group = new Group(); Object.keys(parts).forEach(kind => { const list = parts[kind]; if (!list.length) return; const pos = new Float32Array(list.length * 9), uv = new Float32Array(list.length * 6), col = new Float32Array(list.length * 9); list.forEach((t, i) => { t.points.forEach((p, j) => { pos.set(p, i * 9 + j * 3); uv.set(t.uvs[j], i * 6 + j * 2); col.set([t.r, t.g, t.b], i * 9 + j * 3); }); }); const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(pos, 3)); g.setAttribute("uv", new BufferAttribute(uv, 2)); g.setAttribute("color", new BufferAttribute(col, 3)); g.computeVertexNormals(); const m = new Mesh(g, mats[kind]); m.castShadow = m.receiveShadow = true; group.add(m); }); return group; };
  return { tri, quad, box, done };
}
// Walls in the shade still catch light from the sky and grass.
const skyLit = (m) => { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "outgoingLight+=diffuseColor.rgb*vec3(.20,.20,.19);\n#include <opaque_fragment>"); }; return m; };
export function buildings() {
  const style = STYLE[HOLE.courseId] || STYLE.wintonbury, b = builder(), storey = 3.3, bay = 3.6;
  HOUSES.forEach((h, n) => {
    const rnd = seeded(n * 131 + Math.round(Math.abs(h.ring[0][0] * 7 + h.ring[0][1] * 3)) + 5), pick = (list) => list[Math.floor(rnd() * list.length)], club = h.kind === 1, big = h.kind === 2, shed = h.kind === 3, a = area(h.ring), ring = a < 0 ? h.ring.slice().reverse() : h.ring, size = Math.abs(a);
    let [wall, roof] = club ? style.club : big && style.big ? style.big : shed && style.barn ? [style.barn, pick(style.roofs)] : [pick(style.walls), pick(style.roofs)]; if (HOLE.courseId === "standrews" && big && size > 1400 && size < 1530) [wall, roof] = ["#a2543f", "#4a4d54"]; // the red sandstone hall behind the 18th
    const ground = ring.map(([x, y]) => landHeight(x, y)), lo = Math.min(...ground) - 1, top = Math.max(...ground) + h.tall, floors = Math.max(1, Math.round((top - lo - 1) / storey)), P = (x, y, z) => [x, z, -y];
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), u = shed ? 0.001 : Math.max(1, Math.round(l / bay)), v = shed ? [0, 0.1] : [-(1 / h.tall) * floors, floors]; if (l < 0.3) return; const plain = !shed && l < 2.2; b.quad("wall", P(...p, lo), P(...q, lo), P(...q, top), P(...p, top), plain ? [[0, v[0]], [0.1, v[0]], [0.1, v[1]], [0, v[1]]] : [[0, v[0]], [u, v[0]], [u, v[1]], [0, v[1]]], wall); });
    const list = wings(ring), clay = 3.2; if (!list || (style.flat && big)) { // round or flat-topped buildings: a sloped edge around a flat top
      const m = ring.length, inset = style.flat && big ? 0.6 : Math.min(3.4, Math.sqrt(size) * 0.16), rise = style.flat && big ? 0.5 : inset * style.pitch * 1.2, edge = (d) => ring.map((p, i) => { const e = ring[(i + m - 1) % m], f = ring[(i + 1) % m], n1 = norm(e, p), n2 = norm(p, f), k = 1 / Math.max(0.45, 1 + n1[0] * n2[0] + n1[1] * n2[1]); return [p[0] + (n1[0] + n2[0]) * d * k, p[1] + (n1[1] + n2[1]) * d * k]; }), out = edge(0.5), mid = edge(-inset);
      ring.forEach((_, i) => { const j = (i + 1) % m, l = Math.hypot(out[j][0] - out[i][0], out[j][1] - out[i][1]) / clay; b.quad("roof", P(...out[i], top - 0.1), P(...out[j], top - 0.1), P(...mid[j], top + rise), P(...mid[i], top + rise), [[0, 0], [l, 0], [l, 1], [0, 1]], roof); });
      const cx = mid.reduce((s, p) => s + p[0] / m, 0), cy = mid.reduce((s, p) => s + p[1] / m, 0); mid.forEach((p, i) => b.tri("roof", [P(cx, cy, top + rise), P(...p, top + rise), P(...mid[(i + 1) % m], top + rise)], [[0, 0], [2, 0], [2, 2]], roof, 0.9));
    } else list.forEach((w, i) => { // a pitched roof over each wing
      const over = shed ? 0.3 : 0.6, L = w.long / 2 + over, W = w.wide / 2 + over, rise = Math.min(7, (w.wide / 2) * style.pitch * (big && !style.big ? 0.6 : 1)), hip = rnd() < (style.hip ?? 0.25) || club && !!style.hip, back = hip ? Math.min(L * 0.95, W) : 0, c = Math.cos(w.turn), s = Math.sin(w.turn), Q = (u, v, z) => P(w.x + u * c - v * s, w.y + u * s + v * c, z), eave = top - over * style.pitch * 0.7 + i * 0.02, ridge = top + rise + i * 0.02, lu = L * 2 / clay, lv = Math.hypot(W, rise) / clay, r0 = back / clay;
      [1, -1].forEach(k => b.quad("roof", Q(-L * k, -W * k, eave), Q(L * k, -W * k, eave), Q((L - back) * k, 0, ridge), Q((-L + back) * k, 0, ridge), [[0, 0], [lu, 0], [lu - r0, lv], [r0, lv]], roof));
      [1, -1].forEach(k => { if (hip) b.tri("roof", [Q(L * k, -W * k, eave), Q(L * k, W * k, eave), Q((L - back) * k, 0, ridge)], [[0, 0], [W * 2 / clay, 0], [W / clay, lv]], roof, 0.94); else { const e = (w.long / 2) * k, f = w.wide / 2; b.tri("wall", [Q(e, -f * k, top - 0.02), Q(e, f * k, top - 0.02), Q(e, 0, ridge - 0.12)], [[0, 0], [0.12, 0], [0.06, 0.1]], wall, 0.97); [1, -1].forEach(t => b.quad("trim", Q(L * k, -W * t, eave - 0.22), Q(L * k, -W * t, eave), Q(L * k, 0, ridge), Q(L * k, 0, ridge - 0.22), [[0, 0], [0, 0], [0, 0], [0, 0]], "#ece9e0")); } });
      if (i === 0 && !shed && !big && rnd() < 0.8) [-1, 1].slice(0, style.stone ? 2 : 1).forEach(k => { const u = (w.long / 2 - 0.9) * k; b.box(w.x + u * c, w.y + u * s, w.turn, 0.9, 1.3, top, ridge + 1.1, style.stone ? wall : "#8a5a48"); });
      if (club && i === 0 && style.cupola) { b.box(w.x, w.y, w.turn, 3.6, 3.6, ridge - 1.4, ridge + 2, "#fbfaf5"); b.box(w.x, w.y, w.turn, 4.2, 4.2, ridge + 2, ridge + 2.25, "#fbfaf5"); [0, 1, 2, 3].forEach(k => { const t = w.turn + k * Math.PI / 2, d = 2.1, A = [w.x + d * (Math.cos(t) - Math.sin(t)), w.y + d * (Math.sin(t) + Math.cos(t))], B = [w.x + d * (Math.cos(t) + Math.sin(t)), w.y + d * (Math.sin(t) - Math.cos(t))]; b.tri("roof", [P(...B, ridge + 2.25), P(...A, ridge + 2.25), P(w.x, w.y, ridge + 4.6)], [[0, 0], [1, 0], [0.5, 1]], roof); }); }
    });
    // A clubhouse has a porch with posts along its long sides, and a flag out front.
    if (club && style.porch) { const deep = 3, posts = []; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 9) return; const [nx, ny] = norm(p, q), hi = lo + 1 + Math.min(h.tall * 0.62, 3.9), O = (u, d) => [p[0] + (q[0] - p[0]) * u + nx * d, p[1] + (q[1] - p[1]) * u + ny * d]; if (inRing(ring, ...O(0.5, deep))) return; b.quad("roof", P(...O(0, deep + 0.4), hi - 0.5), P(...O(1, deep + 0.4), hi - 0.5), P(...O(1, 0), hi + 0.5), P(...O(0, 0), hi + 0.5), [[0, 0], [l / clay, 0], [l / clay, 1], [0, 1]], roof); const k = Math.max(2, Math.round(l / 4.2)); for (let j = 0; j <= k; j++) posts.push([...O(j / k, deep), hi - 0.4]); }); posts.forEach(([x, y, hi]) => b.box(x, y, 0, 0.34, 0.34, landHeight(x, y) - 0.5, hi, "#fbfaf5")); }
    if (club) { const p = ring.reduce((m, q) => (q[1] < m[1] ? q : m)), x = p[0] + 5, y = p[1] - 6, g = landHeight(x, y); b.box(x, y, 0, 0.14, 0.14, g, g + 11, "#f4f4f0"); b.box(x + 1.3, y, 0, 2.4, 0.06, g + 9.4, g + 10.9, HOLE.courseId === "standrews" ? "#24509c" : "#b3262e"); }
  });
  const flat = { vertexColors: true, roughness: 0.92, side: DoubleSide };
  return b.done({ wall: skyLit(new MeshStandardMaterial({ ...flat, map: wallTexture(style.stone) })), roof: new MeshStandardMaterial({ ...flat, map: roofTexture(HOLE.courseId === "pebble") }), trim: skyLit(new MeshStandardMaterial(flat)) });
}
const norm = (p, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l]; }; // points out of the building

/* ---------- roads, parked cars, bridges ---------- */
export function roads() {
  const group = new Group(), pos = [], col = [], c = new Color(), rnd = seeded(31), o = new Object3D(), cars = [];
  const clear = (x, y) => Math.max(fairwayIn(x, y), greensIn(x, y), bunkerIn(x, y), teeIn(x, y)) < -1 && pondOut(x, y) > 1, face = (list, hex) => { c.set(hex); list.forEach(p => { pos.push(p[0], p[2], -p[1]); col.push(c.r, c.g, c.b); }); };
  ROADS.forEach(({ line, wide }) => { let last = null, run = 0; for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i], l = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.ceil(l / 5)), nx = (by - ay) / (l || 1), ny = -(bx - ax) / (l || 1);
    for (let k = i === 1 ? 0 : 1; k <= n; k++) { const x = ax + (bx - ax) * k / n, y = ay + (by - ay) * k / n; if (!clear(x, y)) { last = null; continue; } const row = [-1, 1].map(s => { const u = x + nx * s * wide / 2, v = y + ny * s * wide / 2; return [u, v, Math.max(landHeight(u, v), landHeight(x, y) - 0.4) + 0.14]; }); if (last) { face([last[0], last[1], row[1], last[0], row[1], row[0]], "#55565a"); if (wide > 5.5 && run++ % 2) { const m = (r, t) => [r[0][0] + (r[1][0] - r[0][0]) * t, r[0][1] + (r[1][1] - r[0][1]) * t, (r[0][2] + r[1][2]) / 2 + 0.03]; face([m(last, 0.485), m(last, 0.515), m(row, 0.515), m(last, 0.485), m(row, 0.515), m(row, 0.485)], "#d9c36a"); } } last = row; }
  } });
  LOTS.forEach(ring => { let long = 0, a = 0; ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > long) { long = l; a = Math.atan2(q[1] - p[1], q[0] - p[0]); } });
    const k = Math.cos(a), s = Math.sin(a), turned = ring.map(([x, y]) => [x * k + y * s, -x * s + y * k]), xs = turned.map(p => p[0]), ys = turned.map(p => p[1]), back = (u, v) => [u * k - v * s, u * s + v * k], x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), step = Math.max(2.5, Math.sqrt((x1 - x0) * (y1 - y0) / 900));
    for (let u = x0; u < x1; u += step) for (let v = y0; v < y1; v += step) { if (!inRing(turned, u + step / 2, v + step / 2) || !clear(...back(u, v))) continue; const q = [[u, v], [u + step, v], [u + step, v + step], [u, v + step]].map(([m, n]) => { const p = back(m, n); return [...p, landHeight(...p) + 0.13]; }); face([q[0], q[1], q[2], q[0], q[2], q[3]], "#5d5e61"); }
    for (let v = y0 + 3; v < y1 - 2 && cars.length < 170; v += 9.5) for (let u = x0 + 2; u < x1 - 2 && cars.length < 170; u += 3.1) { const p = back(u, v); if (rnd() < 0.55 && inRing(turned, u, v - 2.6) && inRing(turned, u, v + 2.6) && clear(...p)) cars.push([...p, a + Math.PI / 2 + (rnd() < 0.5 ? Math.PI : 0)]); }
  });
  if (pos.length) { const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute("color", new BufferAttribute(new Float32Array(col), 3)); g.computeVertexNormals(); const m = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: DoubleSide })); m.receiveShadow = true; group.add(m); }
  if (cars.length) {
    const shape = [[4.7, 0.62, 2, 0, 0.72, "#ffffff"], [2.6, 0.62, 1.75, -0.2, 1.3, "#2a333c"], [2.1, 0.08, 1.6, -0.2, 1.62, "#ffffff"]].map(([l, h, w, x, y, hex]) => plainColor(new BoxGeometry(l, h, w).translate(x, y, 0), hex)), wheels = [[1.45, 0.92], [1.45, -0.92], [-1.45, 0.92], [-1.45, -0.92]].map(([x, z]) => plainColor(new CylinderGeometry(0.36, 0.36, 0.24, 10).rotateX(Math.PI / 2).translate(x, 0.36, z), "#17181a"));
    const mesh = new InstancedMesh(mergeGeometries([...shape, ...wheels]), new MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.25 }), cars.length), paint = ["#f2f2f0", "#c4c8cc", "#22262b", "#6e757d", "#9b2c2c", "#2c4a75", "#dfe2e4", "#3c4a3e"]; mesh.castShadow = true;
    cars.forEach(([x, y, t], i) => { o.position.set(x, landHeight(x, y) + 0.13, -y); o.rotation.set(0, t, 0); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, c.set(paint[Math.floor(rnd() * paint.length)])); }); group.add(mesh);
  }
  SPANS.forEach(s => group.add(footbridge(s)));
  return group;
}
const plainColor = (geo, hex) => { const g = geo.toNonIndexed(), c = new Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3); for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3); g.setAttribute("color", new BufferAttribute(col, 3)); g.deleteAttribute("uv"); return g; };
// kind 1 is the old stone Swilcan Bridge, 2 is one of Augusta's grassy stone bridges, anything else is a plain wooden one.
function footbridge({ x, y, turn, long, kind }) {
  const g = new Group(), L = long / 2 + 1.5, ends = [-1, 1].map(s => landHeight(x + Math.sin(turn) * L * s, y + Math.cos(turn) * L * s)), stone = new MeshStandardMaterial({ color: kind === 1 ? "#a89f8e" : "#9a9184", roughness: 1, side: DoubleSide }), deck = kind === 2 ? new MeshStandardMaterial({ color: "#5c8b3a", roughness: 1 }) : kind === 1 ? stone : new MeshStandardMaterial({ color: "#8a6a4a", roughness: 0.9 }), wide = kind === 1 ? 2.6 : 2.4, rise = kind ? long * 0.09 : 0.25, n = 14, base = Math.min(pondOut(x, y) < 6 ? levelAt(x, y) - 0.5 : 99, landHeight(x, y) - 0.4, ...ends), up = (u) => mix(ends[0], ends[1], (u + 1) / 2) + 0.12 + rise * (1 - u * u);
  for (let i = 0; i < n; i++) { const a = -1 + i * 2 / n, b = a + 2 / n, m = (a + b) / 2, tilt = Math.atan2(up(b) - up(a), (b - a) * L), len = Math.hypot(up(b) - up(a), (b - a) * L) + 0.06, put = (geo, mat, px, py) => { const o = new Mesh(geo, mat); o.position.set(m * L, py, px); o.rotation.z = tilt; o.castShadow = o.receiveShadow = true; g.add(o); };
    put(new BoxGeometry(len, 0.22, wide), deck, 0, up(m)); if (kind) [-1, 1].forEach(s => { put(new BoxGeometry(len, 0.55, 0.32), stone, s * wide / 2, up(m) + 0.3); const under = kind === 1 ? Math.max(0, 1 - Math.abs(m) * 1.9) : (Math.abs(Math.sin(m * 4.7)) ** 0.6) * 0.85, full = up(m) - base; put(new BoxGeometry(len, full * (1 - under * 0.75), 0.3), stone, s * wide / 2, up(m) - full * (1 - under * 0.75) / 2); }); else if (i % 3 === 1) [-1, 1].forEach(s => put(new BoxGeometry(0.12, 1.1, 0.12), deck, s * wide / 2, up(m) + 0.55)); if (!kind) [-1, 1].forEach(s => put(new BoxGeometry(len, 0.1, 0.1), deck, s * wide / 2, up(m) + 1.05)); }
  g.position.set(x, 0, -y); g.rotation.y = Math.PI / 2 - turn; return g;
}

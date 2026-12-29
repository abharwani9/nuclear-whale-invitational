// src/golf3d/person.js
// A lifelike person built from the MakeHuman base body (makehumancommunity.org, released as CC0), shaped by a look
// from looks.js. The file public/golf/body.bin holds the body, its shape controls and how it follows the bones.
// Yards; the person faces +x, y is up and their right hand is at +z.
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, Data3DTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RedFormat, RepeatWrapping, SRGBColorSpace, Uint16BufferAttribute, Uint8BufferAttribute, Vector3 } from "three";

const YD = 0.109361, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const curve = (points, at) => { for (let i = 1; i < points.length; i++) if (at <= points[i][0]) { const [a, u] = points[i - 1], [b, v] = points[i]; return mix(u, v, smooth(a, b, at)); } return points[points.length - 1][1]; };

let body = null, loading = null;
export function readBody(buffer) {
  const size = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size))), at = 4 + size, view = (Kind, [from, n]) => new Kind(buffer, at + from, n), morph = {};
  Object.entries(head.morph).forEach(([name, [i, d]]) => { morph[name] = [view(Uint16Array, i), view(Int16Array, d)]; });
  body = { bones: head.bones, joints: head.joints, eyes: head.eyes, step: head.step, pos: view(Int16Array, head.pos), wi: view(Uint8Array, head.wi), ww: view(Uint8Array, head.ww), ref: view(Uint16Array, head.ref), uv: view(Uint16Array, head.uv), skin: view(Uint16Array, head.tri.skin), lash: view(Uint16Array, head.tri.lash), cloth: view(Uint16Array, head.tri.cloth), morph };
  return body;
}
// Fetched once; the scene and the player builder wait for it.
export function loadBody() { return (loading ||= fetch(`${process.env.PUBLIC_URL || ""}/golf/body.bin`).then(r => { if (!r.ok) throw new Error(`body ${r.status}`); return r.arrayBuffer(); }).then(readBody).catch(e => { loading = null; throw e; })); }

/* ---------- shape ---------- */
const FACES = {
  oval: { oval: 0.55 }, slim: { faceThin: 0.55, cheekHollow: 0.45, long: 0.12 }, chiseled: { chinBone: 0.5, chinWide: 0.45, cheekBone: 0.6, cheekHollow: 0.5, chinOut: 0.35, faceThin: 0.35 },
  square: { square: 0.8, chinWide: 0.6, chinBone: 0.3 }, long: { long: 0.65, chinLong: 0.3 }, heart: { heart: 0.65, chinNarrow: 0.5, cheekBone: 0.3 }, round: { round: 0.7, faceFat: 0.14 },
};
// Everyone gets their own small differences in nose, eyes, chin and mouth, the same every time.
const PAIRS = [["noseWide", "noseNarrow"], ["noseLong", "noseSmall"], ["noseHump", "noseSmall"], ["mouthWide", "mouthNarrow"], ["lipsFull", "lipsThin"], ["eyesBig", "eyesSmall"], ["browLow", "browHigh"], ["chinLong", "chinShort"], ["chinWide", "chinNarrow"], ["eyesApart", "cheekBone"]];
function amounts(look) {
  const w = { old: 0.28, smile: 0.45, earsOut: 0.05 }, more = (k, v) => { w[k] = (w[k] || 0) + v; }; let s = 7; for (const c of String(look.who || "")) s = (s * 31 + c.charCodeAt(0)) >>> 0;
  if (look.who) PAIRS.forEach(([a, b]) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; const v = ((s >>> 16) & 255) / 255 * 2 - 1; more(v > 0 ? a : b, Math.abs(v) * 0.42); });
  Object.entries(FACES[look.face] || FACES.oval).forEach(([k, v]) => more(k, v));
  const full = (look.cheeks || 1) - 1; if (full > 0) { more("faceFat", full * 1.7); more("cheekFull", full); more("chins", full * 0.8); } else { more("faceThin", -full * 1.6); more("cheekHollow", -full * 1.6); }
  if (look.nose === "large") { more("noseBig", 0.7); more("noseLong", 0.35); more("noseWide", 0.3); } if (look.nose === "small") more("noseSmall", 0.8);
  if (look.female) { more("female", 1); w.old = 0; } if ((look.size || 1) < 0.72) { more("kid", 0.85); w.old = 0; }
  return w;
}

export function person(look) {
  const { pos, step, ref, wi, ww, morph, bones } = body, n = pos.length / 3, P = new Float32Array(n * 3), B = (name) => bones.indexOf(name), share = (i, names) => { let v = 0; for (let k = 0; k < 4; k++) if (names.includes(wi[i * 4 + k])) v += ww[i * 4 + k]; return v / 255; };
  for (let i = 0; i < P.length; i++) P[i] = pos[i];
  const sets = { arms: ["upR", "foR", "twR", "upL", "foL", "twL"].map(B), trunk: ["hips", "mid", "chest"].map(B), legs: ["thR", "shR", "thL", "shL"].map(B), head: ["head"].map(B), neck: ["neck"].map(B) };
  const push = (name, w, on) => { if (!w || !morph[name]) return; const [I, D] = morph[name]; for (let k = 0; k < I.length; k++) { const i = I[k], v = on ? w * on(i) : w; P[i * 3] += D[k * 3] * v; P[i * 3 + 1] += D[k * 3 + 1] * v; P[i * 3 + 2] += D[k * 3 + 2] * v; } };
  Object.entries(amounts(look)).forEach(([k, v]) => push(k, clamp(v, -1, 1)));
  // Width sliders move the body between slim, heavy and muscular, one part at a time. The face only follows its own settings.
  const wide = (look.build || 1) - 1, gut = (look.belly || 1 + wide * 0.9) - 1, arm = (look.arms || 1) - 1, leg = (look.legs || 1 + wide * 0.5) - 1, sh = (look.shoulders || 1) - 1, plump = (v, set) => push(v > 0 ? "heavy" : "thin", Math.min(1.7, Math.abs(v) * (v > 0 ? 2.8 : 2.6)), i => share(i, set));
  plump(gut, sets.trunk); plump(leg, sets.legs); plump(wide * 0.6, sets.arms); plump(wide * 0.6, sets.neck); push("muscle", clamp(arm * 1.5 + 0.15, -0.6, 1.3), i => share(i, sets.arms)); push("muscle", clamp(sh * 3 + arm * 0.5 + 0.2, -0.8, 1.4), i => share(i, [B("chest"), B("neck")])); push("muscle", 0.15, i => share(i, sets.legs));

  let floor = 1e9; body.joints["l-foot-2"].forEach(i => { floor = Math.min(floor, P[i * 3 + 1]); });
  for (let i = 0; i < n; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; P[i * 3] = z * step * YD; P[i * 3 + 1] = (y - floor) * step * YD; P[i * 3 + 2] = -x * step * YD; }
  const middle = (list) => { const m = new Vector3(); list.forEach(i => { m.x += P[i * 3]; m.y += P[i * 3 + 1]; m.z += P[i * 3 + 2]; }); return m.multiplyScalar(1 / list.length); }, joint = {}; Object.keys(body.joints).forEach(k => { joint[k] = middle(body.joints[k]); });
  if (sh) ["l", "r"].forEach(s => { const move = joint[`${s}-shoulder`].z * sh * 0.5; for (let i = 0; i < n; i++) { const v = share(i, (s === "l" ? ["upL", "foL", "twL", "haL"] : ["upR", "foR", "twR", "haR"]).map(B)); if (v) P[i * 3 + 2] += move * v; } ["shoulder", "elbow", "hand", "finger-2-1", "finger-3-1", "finger-5-1"].forEach(k => { joint[`${s}-${k}`].z += move; }); });

  const normals = (tris, out = new Float32Array(n * 3)) => {
    for (let t = 0; t < tris.length; t += 3) { const [a, b, c] = [ref[tris[t]] * 3, ref[tris[t + 1]] * 3, ref[tris[t + 2]] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; [a, b, c].forEach(i => { out[i] += x; out[i + 1] += y; out[i + 2] += z; }); }
    for (let i = 0; i < n; i++) { const l = Math.hypot(out[i * 3], out[i * 3 + 1], out[i * 3 + 2]) || 1; out[i * 3] /= l; out[i * 3 + 1] /= l; out[i * 3 + 2] /= l; } return out;
  };
  const N = normals(body.skin);
  // Builds a drawable shape from some of the body's triangles. at(i) may move a corner; extra adds per-corner values.
  const shape = (tris, { offset, color, layer, mark } = {}) => {
    const map = new Map(), order = [], index = new Array(tris.length); for (let k = 0; k < tris.length; k++) { let v = map.get(tris[k]); if (v === undefined) { v = order.length; map.set(tris[k], v); order.push(tris[k]); } index[k] = v; }
    const L = layer ? layer.count : 1, m = order.length, p = new Float32Array(m * L * 3), q = new Float32Array(m * L * 3), uv = new Float32Array(m * L * 2), si = new Uint16Array(m * L * 4), sw = new Uint8Array(m * L * 4), col = color ? new Float32Array(m * L * 3) : null, fur = layer ? new Float32Array(m * L * 2) : null, all = [];
    for (let l = 0; l < L; l++) { const h = L > 1 ? l / (L - 1) : 0; order.forEach((r, j) => {
      const i = ref[r], k = l * m + j; let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; if (offset) { const o = offset(i); x += o[0]; y += o[1]; z += o[2]; } if (layer) { const o = layer.at(i, h); x += o[0]; y += o[1]; z += o[2]; fur[k * 2] = h; fur[k * 2 + 1] = layer.dense(i); }
      p.set([x, y, z], k * 3); q.set([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], k * 3); uv.set(mark ? mark(i) : [body.uv[r * 2] / 65535, body.uv[r * 2 + 1] / 65535], k * 2); for (let b = 0; b < 4; b++) { si[k * 4 + b] = wi[i * 4 + b]; sw[k * 4 + b] = ww[i * 4 + b]; } if (col) col.set(color(i), k * 3);
    }); index.forEach(v => all.push(v + l * m)); }
    const g = new BufferGeometry(); g.setAttribute("position", new BufferAttribute(p, 3)); g.setAttribute("normal", new BufferAttribute(q, 3)); g.setAttribute("uv", new BufferAttribute(uv, 2)); g.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4)); g.setAttribute("skinWeight", new Uint8BufferAttribute(sw, 4, true)); if (col) g.setAttribute("color", new BufferAttribute(col, 3)); if (fur) g.setAttribute("fur", new BufferAttribute(fur, 2)); g.setIndex(all); return g;
  };
  // Cloth starts as a smooth suit around the body: relaxed until muscles no longer show, then eased outward.
  const suit = () => {
    const tris = body.cloth, near = new Map(); for (let t = 0; t < tris.length; t += 3) for (let k = 0; k < 3; k++) { const a = ref[tris[t + k]], b = ref[tris[t + (k + 1) % 3]]; (near.get(a) || near.set(a, new Set()).get(a)).add(b); (near.get(b) || near.set(b, new Set()).get(b)).add(a); }
    const list = [...near.keys()], next = new Float32Array(P.length); for (let r = 0; r < 5; r++) { list.forEach(i => { let x = 0, y = 0, z = 0; const s = near.get(i); s.forEach(j => { x += P[j * 3]; y += P[j * 3 + 1]; z += P[j * 3 + 2]; }); next[i * 3] = mix(P[i * 3], x / s.size, 0.55); next[i * 3 + 1] = mix(P[i * 3 + 1], y / s.size, 0.2); next[i * 3 + 2] = mix(P[i * 3 + 2], z / s.size, 0.55); }); list.forEach(i => { P[i * 3] = next[i * 3]; P[i * 3 + 1] = next[i * 3 + 1]; P[i * 3 + 2] = next[i * 3 + 2]; }); }
    normals(tris, N); return list;
  };
  const pick = (tris, test) => { const out = []; for (let t = 0; t < tris.length; t += 3) if (test(ref[tris[t]]) || test(ref[tris[t + 1]]) || test(ref[tris[t + 2]])) out.push(tris[t], tris[t + 1], tris[t + 2]); return out; };
  return { P, N, n, joint, share, B, sets, shape, suit, pick, middle, tris: body, moved: (name) => { const [I, D] = morph[name], out = new Map(); let most = 1; for (let k = 0; k < I.length; k++) most = Math.max(most, Math.hypot(D[k * 3], D[k * 3 + 1], D[k * 3 + 2])); for (let k = 0; k < I.length; k++) out.set(I[k], Math.hypot(D[k * 3], D[k * 3 + 1], D[k * 3 + 2]) / most); return out; } };
}

// Cuts every triangle into four and rounds them to the normals, so clothes have no visible corners.
export function rounder(g) {
  const get = (k) => g.attributes[k], p = Array.from(get("position").array), q = Array.from(get("normal").array), uv = Array.from(get("uv").array), si = Array.from(get("skinIndex").array), sw = Array.from(get("skinWeight").array), src = g.index.array, out = [], made = new Map(), big = p.length / 3;
  const half = (a, b) => {
    const key = a < b ? a * big + b : b * big + a, have = made.get(key); if (have !== undefined) return have; const m = p.length / 3, A = a * 3, B = b * 3; let wa = 0, wb = 0; for (let k = 0; k < 3; k++) { const d = p[B + k] - p[A + k]; wa += d * q[A + k]; wb -= d * q[B + k]; }
    let l = 0; const nn = []; for (let k = 0; k < 3; k++) { p.push((p[A + k] + p[B + k]) / 2 - (wa * q[A + k] + wb * q[B + k]) / 8); nn[k] = q[A + k] + q[B + k]; l += nn[k] ** 2; } l = Math.sqrt(l) || 1; q.push(nn[0] / l, nn[1] / l, nn[2] / l); uv.push((uv[a * 2] + uv[b * 2]) / 2, (uv[a * 2 + 1] + uv[b * 2 + 1]) / 2);
    const w = {}; for (let k = 0; k < 4; k++) { w[si[a * 4 + k]] = (w[si[a * 4 + k]] || 0) + sw[a * 4 + k]; w[si[b * 4 + k]] = (w[si[b * 4 + k]] || 0) + sw[b * 4 + k]; } const top = Object.entries(w).sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((s, x) => s + x[1], 0) || 1; const parts = [0, 1, 2, 3].map(k => top[k] ? Math.round(top[k][1] / sum * 255) : 0); parts[0] += 255 - parts[0] - parts[1] - parts[2] - parts[3]; for (let k = 0; k < 4; k++) { si.push(top[k] ? +top[k][0] : 0); sw.push(parts[k]); } // the shares must add up exactly or the cloth ripples
    made.set(key, m); return m;
  };
  for (let t = 0; t < src.length; t += 3) { const [a, b, c] = [src[t], src[t + 1], src[t + 2]], x = half(a, b), y = half(b, c), z = half(c, a); out.push(a, x, z, x, b, y, z, y, c, x, y, z); }
  g.dispose(); const n = new BufferGeometry(); n.setAttribute("position", new BufferAttribute(new Float32Array(p), 3)); n.setAttribute("normal", new BufferAttribute(new Float32Array(q), 3)); n.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2)); n.setAttribute("skinIndex", new Uint16BufferAttribute(si, 4)); n.setAttribute("skinWeight", new Uint8BufferAttribute(sw, 4, true)); n.setIndex(out); return n;
}

/* ---------- surfaces ---------- */
// A block of random values, looked up smoothly. Much quicker for a phone than working noise out for every dot on screen.
let block = null;
function specks() {
  if (block) return block; const n = 64, d = new Uint8Array(n * n * n); let s = 4242; for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; d[i] = s >>> 24; }
  block = new Data3DTexture(d, n, n, n); block.format = RedFormat; block.wrapS = block.wrapT = block.wrapR = RepeatWrapping; block.minFilter = block.magFilter = LinearFilter; block.unpackAlignment = 1; block.needsUpdate = true; return block;
}
export const NOISE3 = `
  uniform highp sampler3D speck;float n3(vec3 p){return texture(speck,p*.015625).r;}
  vec3 bumped(vec3 at,vec3 n,float h){vec3 sx=dFdx(at),sy=dFdy(at),r1=cross(sy,n),r2=cross(n,sx);float d=dot(sx,r1);vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2);return normalize(abs(d)*n-g);}`;
// A standard material with extra shading that knows where on the resting body each spot is (at) and which way it faces (way).
export function surface(options, { uniforms = {}, colors = "", bumps = "", glow = "", head = "" }) {
  const m = new MeshStandardMaterial(options); m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { speck: { value: specks() } }); s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 at;varying vec3 way;varying vec2 mark;").replace("#include <begin_vertex>", "#include <begin_vertex>\nat=position;way=normal;mark=uv;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 at;varying vec3 way;varying vec2 mark;${head}${NOISE3}`).replace("#include <color_fragment>", `#include <color_fragment>\n${colors}`).replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${bumps}`).replace("#include <opaque_fragment>", `${glow}\n#include <opaque_fragment>`);
  }; m.customProgramCacheKey = () => colors + bumps + glow; return m;
}
export const skinMaterial = () => surface({ vertexColors: true, roughness: 0.56 }, {
  colors: "float mott=n3(at*70.)*.5+n3(at*190.)*.5;diffuseColor.rgb*=vec3(.97,.91,.88)+vec3(.10,.16,.17)*mott;diffuseColor.rgb*=1.-.10*step(.80,n3(at*420.));",
  bumps: "float near1=1.-smoothstep(1.2,5.,length(vViewPosition));normal=normalize(mix(normal,bumped(-vViewPosition,normal,(n3(at*900.)*.00022+n3(at*330.)*.0003)),near1*.8));",
  glow: "float rim=pow(1.-saturate(dot(normal,normalize(vViewPosition))),2.6);outgoingLight+=diffuseColor.rgb*vec3(.42,.15,.09)*rim;",
});

let strands = null;
function strandTexture() {
  if (strands) return strands; const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), px = g.createImageData(256, 256); let s = 99; for (let i = 0; i < 65536; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; px.data[i * 4] = s >>> 24; px.data[i * 4 + 1] = (s >>> 16) & 255; px.data[i * 4 + 2] = (s >>> 8) & 255; px.data[i * 4 + 3] = 255; }
  g.putImageData(px, 0, 0); strands = new CanvasTexture(c); strands.wrapS = strands.wrapT = RepeatWrapping; strands.minFilter = LinearMipmapLinearFilter; strands.magFilter = LinearFilter; return strands;
}
// Hair is many thin layers over the skin, each showing only the strands long enough to reach it.
export function hairMaterial(color, { fine = 9, curl = 0 } = {}) {
  const m = new MeshStandardMaterial({ color, roughness: 0.82, side: DoubleSide, alphaToCoverage: true }); m.onBeforeCompile = (s) => {
    s.uniforms.strands = { value: strandTexture() }; s.uniforms.speck = { value: specks() }; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 fur;varying vec2 vFur;varying vec2 vHair;varying vec3 at;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvFur=fur;vHair=uv;at=position;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vFur;varying vec2 vHair;varying vec3 at;uniform sampler2D strands;${NOISE3}`)
      .replace("#include <color_fragment>", `vec4 st=texture2D(strands,vHair*${fine.toFixed(1)}+${curl.toFixed(2)}*vec2(sin(vFur.x*7.+at.y*90.),cos(vFur.x*7.+at.z*90.))*.012);float lock=n3(at*vec3(95.,30.,95.)),reach=st.r*.72+lock*.42;
        float left=min(reach*vFur.y-vFur.x*.98,(vFur.y*1.7+.06-st.g)*.6),soft=clamp(left/max(fwidth(left),.02)+.5,0.,1.);if(vFur.y<.02||soft<.06)discard;diffuseColor.a=soft;diffuseColor.rgb*=(.52+.72*vFur.x)*(.72+.5*st.b)*(.78+.44*lock);`)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal=normalize(normal+(vec3(st.r,st.g,st.b)-.5)*.55);");
  }; m.customProgramCacheKey = () => `hair${fine}${curl}`; return m;
}
export const hue = (c) => new Color(c);
let eyeMaps = {};
// An eye seen from its pole: pupil, a streaked iris with a dark edge, then the white with faint veins.
export function eyeMaterial(color) {
  if (!eyeMaps[color]) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 256; const g = c.getContext("2d"), tone = new Color(color), css = (k, w = 0) => { const q = tone.clone().multiplyScalar(k).lerp(new Color("#fff"), w); return `#${q.getHexString()}`; }; g.fillStyle = "#e6dfd6"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 50; i++) { g.strokeStyle = "rgba(170,60,50,.14)"; g.beginPath(); const x = Math.random() * 256; g.moveTo(x, 120); g.lineTo(x + 8 * Math.random(), 70); g.stroke(); } const edge = 43; g.fillStyle = css(1); g.fillRect(0, 0, 256, edge);
    for (let i = 0; i < 420; i++) { g.strokeStyle = i % 2 ? css(1.9, 0.12) : css(0.45); g.globalAlpha = 0.35; g.beginPath(); const x = i / 420 * 256; g.moveTo(x, 13); g.lineTo(x + Math.sin(i) * 2, edge - 3 - (i % 7)); g.stroke(); } g.globalAlpha = 1; const ring = g.createLinearGradient(0, edge - 9, 0, edge + 3); ring.addColorStop(0, "rgba(10,8,6,0)"); ring.addColorStop(0.7, "rgba(10,8,6,.85)"); ring.addColorStop(1, "rgba(10,8,6,0)"); g.fillStyle = ring; g.fillRect(0, edge - 9, 256, 12); g.fillStyle = "#050404"; g.fillRect(0, 0, 256, 15);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; eyeMaps[color] = t;
  }
  return new MeshStandardMaterial({ map: eyeMaps[color], roughness: 0.12 });
}

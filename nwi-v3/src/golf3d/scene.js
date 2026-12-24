// src/golf3d/scene.js
// Draws the hole, golfer and ball with Three.js. Ground position (x, y, up) becomes (x, up, -y).
import {
  ACESFilmicToneMapping, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry,
  DataTexture, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, LinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, RGBAFormat, RingGeometry, Scene, ShaderMaterial, SphereGeometry,
  SRGBColorSpace, Sprite, SpriteMaterial, TorusGeometry, Vector3, WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BOX, GREEN, HOLE, PONDS, THEME, TREES, beyond, bunkerIn, centerAt, clamp, fairwayIn, floatAt, greenIn, greensIn, height, levelAt, pathAt, pondOut, seeded, slope, surfaceAt, teeIn, topAt } from "./hole";

let X0, X1, Y0, Y1; // the ground drawn: the hole and a margin around it
const SKY = "#8fc1ea", HAZE = "#c3d8e4";
const at = (x, y, up = 0) => new Vector3(x, height(x, y) + up, -y);
const NOISE = `
  float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}`;

// Distance to each edge, one dot per yard. The graphics chip smooths it, so edges stay crisp up close.
function edgeMap() {
  const w = X1 - X0, h = Y1 - Y0, data = new Uint8Array(w * h * 4), pack = yards => clamp(Math.round(128 + yards * 16), 0, 255);
  const shade = new Float32Array(w * h);
  TREES.forEach(t => { const r = t.wide * 1.25; for (let y = Math.floor(t.y - r); y <= t.y + r; y++) for (let x = Math.floor(t.x - r); x <= t.x + r; x++) { const i = (y - Y0) * w + x - X0; if (i >= 0 && i < shade.length) shade[i] = Math.max(shade[i], 1 - Math.hypot(x - t.x, y - t.y) / r); } });
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = X0 + i + 0.5, y = Y0 + j + 0.5, k = (j * w + i) * 4;
    data[k] = pack(Math.max(fairwayIn(x, y), teeIn(x, y))); data[k + 1] = pack(greensIn(x, y)); data[k + 2] = pack(bunkerIn(x, y)); data[k + 3] = 255 - shade[j * w + i] * 130;
  }
  const map = new DataTexture(data, w, h, RGBAFormat);
  map.minFilter = map.magFilter = LinearFilter; map.needsUpdate = true;
  return map;
}

function ground() {
  const nx = Math.round((X1 - X0) / 1.35), ny = Math.round((Y1 - Y0) / 1.35), geo = new PlaneGeometry(1, 1, nx, ny), pos = geo.attributes.position, bank = new Float32Array(pos.count);
  for (let j = 0, i = 0; j <= ny; j++) for (let k = 0; k <= nx; k++, i++) { const x = X0 + (X1 - X0) * k / nx, y = Y1 - (Y1 - Y0) * j / ny; const h = height(x, y); pos.setXYZ(i, x, h, -y); bank[i] = pondOut(x, y) < 9 ? h - levelAt(x, y) : 9; }
  geo.setAttribute("bank", new BufferAttribute(bank, 1)); geo.computeVertexNormals();
  const mat = new MeshStandardMaterial({ roughness: 0.95 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.edges = { value: edgeMap() };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float bank;varying float vBank;varying float vUp;varying vec3 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt=position;vBank=bank;vUp=normal.y;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying float vBank;varying float vUp;varying vec3 vAt;uniform sampler2D edges;${NOISE}`)
      .replace("#include <color_fragment>", `
        vec2 g=vec2(vAt.x,-vAt.z);
        vec4 e=texture2D(edges,(g-vec2(${X0.toFixed(1)},${Y0.toFixed(1)}))/vec2(${(X1 - X0).toFixed(1)},${(Y1 - Y0).toFixed(1)}));
        vec3 d=(e.rgb*255.-128.)/16.;
        float fade=1.-smoothstep(25.,140.,length(vViewPosition)),fine=noise(g*22.)*.6+noise(g*55.)*.4,broad=noise(g*.12)*.6+noise(g*.5)*.4;
        d+=(noise(g*3.)-.5)*.35;
        vec3 rough=mix(${THEME.links ? "vec3(.13,.15,.045),vec3(.24,.21,.08)" : "vec3(.035,.10,.02),vec3(.075,.165,.03)"},broad)*(1.+(fine-.5)*.9*fade);
        float stripe=smoothstep(-.12,.12,sin((g.x+g.y*.18)*.62))*.5+smoothstep(-.12,.12,sin((g.y-g.x*.18)*.42))*.5;
        vec3 fair=mix(vec3(.075,.21,.03),vec3(.12,.29,.045),stripe)*(1.+(fine-.5)*.4*fade)*(.92+broad*.16);
        vec3 green=mix(vec3(.13,.34,.07),vec3(.165,.40,.09),smoothstep(-.2,.2,sin(g.x*1.5)))*(1.+(fine-.5)*.16*fade);
        vec3 sand=vec3(.80,.70,.50)*(.9+.12*noise(g*vec2(3.,14.)))*(1.+(fine-.5)*.25*fade);
        vec3 col=mix(rough,rough*1.45,smoothstep(-2.4,-1.9,d.r));
        col=mix(col,fair,smoothstep(-.12,.12,d.r));
        col=mix(col,mix(vec3(.085,.24,.035),vec3(.10,.27,.04),fine),smoothstep(-2.5,-2.2,d.g));
        col=mix(col,green,smoothstep(-.08,.08,d.g));
        col=mix(col,vec3(.07,.15,.03),smoothstep(-.5,-.2,d.b));
        col=mix(col,sand,smoothstep(-.06,.1,d.b));
        col=mix(col,vec3(.27,.21,.14)*(.6+.8*noise(vec2(g.x+g.y,vAt.y*2.5)*.7)),smoothstep(.84,.66,vUp+(noise(g*.6)-.5)*.12)*step(d.r,-.5)*step(d.g,-1.)*step(d.b,-1.)*${THEME.sea && !THEME.links ? "1." : "0."});
        col=mix(col,vec3(.10,.085,.05),1.-smoothstep(.05,.7,vBank+(noise(g*1.5)-.5)*.4));
        diffuseColor.rgb=col*(.35+.65*smoothstep(.45,1.,e.a));`);
  };
  const mesh = new Mesh(geo, mat); mesh.receiveShadow = true; return mesh;
}

function paint(geo, hex, vary = 0) {
  const c = new Color(hex), n = geo.attributes.position.count, out = new Float32Array(n * 3), p = geo.attributes.position;
  geo.computeBoundingBox(); const { min, max } = geo.boundingBox;
  for (let i = 0; i < n; i++) { const k = 1 - vary + vary * 2 * ((p.getY(i) - min.y) / (max.y - min.y || 1)); out.set([c.r * k, c.g * k, c.b * k], i * 3); }
  geo.setAttribute("color", new BufferAttribute(out, 3)); return geo;
}
const plain = (geo) => { const g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute("uv"); return g; };
function rag(geo, amount, seed) { const r = seeded(seed), p = geo.attributes.position, seen = {}; for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(3)).join(); const m = (seen[k] ||= [r() - 0.5, r() - 0.5, r() - 0.5]); p.setXYZ(i, p.getX(i) + m[0] * amount, p.getY(i) + m[1] * amount * 0.5, p.getZ(i) + m[2] * amount); } geo.computeVertexNormals(); return geo; }

// Trees are one yard tall here and stretched to size.
function pineShape() {
  const parts = [paint(plain(new CylinderGeometry(0.012, 0.025, 0.3, 6)).translate(0, 0.12, 0), "#4a3626")];
  for (let i = 0; i < 6; i++) { const u = i / 6; parts.push(paint(rag(plain(new ConeGeometry(0.2 * (1 - u * 0.8), 0.3 - u * 0.09, 11, 1, false)), 0.035, i + 1).translate(0, 0.25 + u * 0.72, 0), i % 2 ? "#24502c" : "#1d4527", 0.4)); }
  return mergeGeometries(parts);
}
function leafyShape() {
  const parts = [paint(plain(new CylinderGeometry(0.016, 0.03, 0.5, 6)).translate(0, 0.22, 0), "#b9b2a3")];
  [[0, 0.68, 0, 0.25], [0.14, 0.58, 0.05, 0.18], [-0.13, 0.6, -0.06, 0.19], [0.02, 0.84, 0.02, 0.17], [-0.03, 0.56, 0.14, 0.17], [0.05, 0.6, -0.15, 0.17]].forEach(([x, y, z, r], i) =>
    parts.push(paint(rag(plain(new IcosahedronGeometry(r, 1)), 0.07, i + 20).translate(x, y, z), "#4c7a2c", 0.35)));
  return mergeGeometries(parts);
}
function forest() {
  const group = new Group(), o = new Object3D(), c = new Color(), stand = [], ghosts = []; let hidden = [];
  [[true, pineShape()], [false, leafyShape()]].forEach(([pine, geo]) => {
    const list = TREES.filter(t => t.pine === pine); if (!list.length) return; const mesh = new InstancedMesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), list.length);
    list.forEach((t, i) => {
      o.position.set(t.x, t.base - 0.2, -t.y); o.rotation.set(0, t.turn, 0); const w = t.wide / (pine ? 0.2 : 0.3); o.scale.set(w, t.tall, w); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); stand.push({ t, i, mesh, matrix: o.matrix.clone() });
      mesh.setColorAt(i, pine ? c.setHSL(0.33, 0.1 * t.tint, 0.72 + t.tint * 0.28) : t.bush ? (THEME.links ? c.setHSL(0.15, 0.7, 0.6 + t.tint * 0.25) : c.setHSL(t.tint < 0.3 ? 0.93 : t.tint < 0.65 ? 0.9 : 0.97, 0.95, 0.72 + t.tint * 0.25).multiplyScalar(2.6)) : c.setHSL(0.13 + t.tint * 0.14, 0.45, 0.68 + t.tint * 0.2));
    });
    mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
    const ghost = new InstancedMesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, transparent: true, opacity: 0.2, depthWrite: false }), list.length);
    ghost.count = 0; ghost.frustumCulled = false; ghost.setColorAt(0, c.set("#fff")); mesh.ghost = ghost; ghosts.push(ghost); group.add(ghost);
  });
  // Any tree between the camera and the golfer turns see-through: the ball stays in view, and so does what it could hit.
  const none = new Matrix4().makeScale(0, 0, 0);
  const open = (from, aim) => {
    const sin = Math.sin(aim), cos = Math.cos(aim), next = stand.filter(({ t }) => { const dx = t.x - from.x, dy = t.y - from.y, along = clamp(dx * sin + dy * cos, -8, 3); return Math.hypot(dx - along * sin, dy - along * cos) < t.wide + 1.3; });
    if (next.length === hidden.length && next.every((s, i) => s === hidden[i])) return;
    hidden.forEach(s => s.mesh.setMatrixAt(s.i, s.matrix)); next.forEach(s => s.mesh.setMatrixAt(s.i, none)); [...hidden, ...next].forEach(s => { s.mesh.instanceMatrix.needsUpdate = true; }); hidden = next;
    ghosts.forEach(g => { g.count = 0; }); next.forEach(s => { const g = s.mesh.ghost; s.mesh.getColorAt(s.i, c); g.setMatrixAt(g.count, s.matrix); g.setColorAt(g.count++, c); }); ghosts.forEach(g => { g.instanceMatrix.needsUpdate = true; g.instanceColor.needsUpdate = true; });
  };
  return { group, open };
}

function skyAndHills() {
  const group = new Group();
  group.add(new Mesh(new SphereGeometry(1500, 24, 14), new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, uniforms: { sun: { value: new Vector3(-0.55, 0.62, -0.35).normalize() } },
    vertexShader: "varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec3 d;uniform vec3 sun;${NOISE}
      float cloud(vec2 p){float v=0.,a=.5;for(int i=0;i<4;i++){v+=a*noise(p);p=p*2.1+3.7;a*=.5;}return v;}
      void main(){vec3 n=normalize(d);float u=max(n.y,0.);
      vec3 c=mix(vec3(.72,.84,.92),vec3(.20,.46,.80),pow(u,.55));
      c+=vec3(1.,.85,.6)*(pow(max(dot(n,sun),0.),350.)*1.6+pow(max(dot(n,sun),0.),10.)*.16);
      float k=smoothstep(.52,.78,cloud(n.xz/(u+.16)*1.3+7.))*smoothstep(.03,.2,u);
      gl_FragColor=vec4(mix(c,vec3(.98),k*.8),1.);}`,
  })));
  if (THEME.sea) return group;
  // Ridges behind the green, hazier with distance: mountains or low hills.
  [[620, 95, "#5d8168", 3], [860, 175, "#7f9fae", 8], [1120, 255, "#a3bccb", 15]].forEach(([r, tall, color, seed]) => {
    const n = 180, p = []; const ridge = a => (THEME.ridges ? 1 : 0.3) * tall * (0.42 + 0.26 * Math.sin(a * 3 + seed) + 0.17 * Math.sin(a * 7 + seed * 2) + 0.07 * Math.sin(a * 17 + seed) + 0.03 * Math.sin(a * 41));
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2, q = (t, h) => [Math.sin(t) * r, h, -Math.cos(t) * r - 180]; p.push(...q(a, -30), ...q(b, -30), ...q(b, ridge(b)), ...q(a, -30), ...q(b, ridge(b)), ...q(a, ridge(a))); }
    const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(p), 3)); group.add(new Mesh(geo, new MeshBasicMaterial({ color, side: DoubleSide, fog: false })));
  });
  return group;
}

function ponds() {
  const mat = new ShaderMaterial({
    transparent: true, uniforms: { time: { value: 0 } },
    vertexShader: "varying vec3 w;varying vec3 v;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;v=cameraPosition-p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}",
    fragmentShader: `varying vec3 w;varying vec3 v;uniform float time;${NOISE}
      float wave(vec2 p){return noise(p*.55+time*.25)*.6+noise(p*1.7-time*.45)*.3+noise(p*4.3+time*.7)*.1;}
      void main(){vec2 p=w.xz;float e=.18,h=wave(p),s=1./(1.+length(v)*.02);
      vec3 n=normalize(vec3((h-wave(p+vec2(e,0.)))*1.1*s,1.,(h-wave(p+vec2(0.,e)))*1.1*s)*vec3(1.6,1.,1.6)),d=normalize(v),r=reflect(-d,n);
      float f=.08+.92*pow(1.-max(dot(d,n),0.),3.5);
      vec3 sky=mix(vec3(.10,.22,.17),vec3(.22,.45,.70),smoothstep(.05,.45,r.y));
      vec3 c=mix(vec3(.02,.10,.11),sky,f)+vec3(1.,.93,.75)*pow(max(dot(r,normalize(vec3(-.55,.62,-.35))),0.),220.)*1.3;
      gl_FragColor=vec4(c,.94);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
  });
  const extras = new Group(), o = new Object3D(), rnd = seeded(9), reeds = [], pads = [];
  const pos = [], cell = 3; for (let y = Y0 + 2; y < Y1 - cell; y += cell) for (let x = X0 + 2; x < X1 - cell; x += cell) {
    const cx = x + cell / 2, cy = y + cell / 2, o = pondOut(cx, cy); if (o > 6) continue; const h = levelAt(cx, cy), p = PONDS.find(q => q.level === h); if (p?.sea) continue; // the sea is drawn on its own
    pos.push(x, h, -y, x + cell, h, -y, x + cell, h, -y - cell, x, h, -y, x + cell, h, -y - cell, x, h, -y - cell);
    const a = noiseGap(x * 0.11 + y * 0.07); if (o > 0 && o < 3 && !a && reeds.length < 420 && Math.abs(cx - centerAt(cy)) > 13) for (let k = 0; k < 2; k++) { const rx = cx + (rnd() - 0.5) * 3, ry = cy + (rnd() - 0.5) * 3, up = height(rx, ry); if (up - h > -0.4 && up - h < 0.6 && fairwayIn(rx, ry) < -1 && greensIn(rx, ry) < -3) reeds.push([rx, ry, up, 0.7 + rnd() * 0.9, rnd() * 6]); }
    if (!THEME.links && o < -3 && o > -8 && p?.size < 9000 && rnd() < 0.12) pads.push([cx, cy, 0.25 + rnd() * 0.4, rnd() * 6, h]);
  }
  if (pos.length) { const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); extras.add(new Mesh(geo, mat)); }
  if (THEME.sea) { const sea = new Mesh(new CircleGeometry(1450, 48).rotateX(-Math.PI / 2), mat); sea.position.set((X0 + X1) / 2, 0, -(Y0 + Y1) / 2); extras.add(sea); }
  const reed = mergeGeometries([paint(plain(new ConeGeometry(0.025, 1, 4)).translate(0, 0.5, 0), "#6d7f35", 0.3), paint(plain(new ConeGeometry(0.02, 0.8, 4)).rotateZ(0.2).translate(-0.08, 0.4, 0.05), "#7f8a3c", 0.3), paint(plain(new CapsuleGeometry(0.035, 0.16, 2, 6)).translate(0, 0.98, 0), "#5a3a20")]);
  const many = (geo, material, list, set) => { if (!list.length) return; const mesh = new InstancedMesh(geo, material, list.length); list.forEach((d, i) => { set(d); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }); extras.add(mesh); };
  many(reed, new MeshStandardMaterial({ vertexColors: true, roughness: 1 }), reeds, ([x, y, h, s, turn]) => { o.position.set(x, h - 0.1, -y); o.rotation.set(0, turn, 0); o.scale.setScalar(s); });
  many(new CircleGeometry(1, 14, 0.3, 5.7).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: "#3f7a35", roughness: 0.6 }), pads, ([x, y, s, turn, h]) => { o.position.set(x, h + 0.03, -y); o.rotation.set(0, turn, 0); o.scale.setScalar(s); });
  return { group: extras, tick: t => { mat.uniforms.time.value = t; } };
}
// The rest of the course around this hole, kept light: no shadows, and trees made of one cone each.
function distance() {
  const group = new Group(), { spots, nx, ny, trees } = beyond(), pos = new Float32Array(spots.length * 3), col = new Float32Array(spots.length * 3), index = [], c = new Color(), o = new Object3D();
  const paints = { rough: THEME.links ? "#6f7a3c" : "#3f6b2c", wood: "#2c4f25", fairway: "#6a9a3f", green: "#86b552", water: "#3d6f8c" };
  spots.forEach(([x, y, h, kind], i) => { pos.set([x, h, -y], i * 3); c.set(paints[kind]); col.set([c.r, c.g, c.b], i * 3); });
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; index.push(a, a + 1, a + nx + 1, a, a + nx + 1, a + nx); }
  const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(pos, 3)); geo.setAttribute("color", new BufferAttribute(col, 3)); geo.setIndex(index); geo.computeVertexNormals(); group.add(new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
  if (trees.length) { const mesh = new InstancedMesh(new ConeGeometry(0.24, 1, 6).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 1, flatShading: true }), trees.length); trees.forEach((t, i) => { const w = t.tall * (THEME.links ? 3 : t.pine ? 1 : 1.7); o.position.set(t.x, t.h, -t.y); o.scale.set(w, t.tall, w); o.rotation.y = t.tint * 6; o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, c.setHSL(t.pine ? 0.34 : 0.25 + t.tint * 0.05, 0.32, 0.13 + t.tint * 0.07)); }); group.add(mesh); }
  return group;
}
// The cart path: a ribbon beside the hole from the tee to the green.
function cartPath() {
  const pos = [], end = GREEN.y - 4; let last = null;
  for (let y = -8; y <= end; y += 2) { const x = pathAt(y); if (pondOut(x, y) < 3) { last = null; continue; } const row = [-1.15, 1.15].map(s => [x + s, height(x + s, y) + 0.07, -y]); if (last) pos.push(...last[0], ...last[1], ...row[1], ...last[0], ...row[1], ...row[0]); last = row; }
  const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); geo.computeVertexNormals();
  const mesh = new Mesh(geo, new MeshStandardMaterial({ color: "#a9a498", roughness: 1, side: DoubleSide })); mesh.receiveShadow = true; return mesh;
}
const noiseGap = a => Math.sin(a * 5) < -0.2;

// The hole's namesake, on a rock by the tee side of the pond.
function bullfrog() {
  const g = new Group(), skin = new MeshStandardMaterial({ color: "#5c8f2f", roughness: 0.55 }), ball = (r, x, y, z, m = skin, s = [1, 1, 1]) => { const b = new Mesh(new SphereGeometry(r, 14, 10), m); b.position.set(x, y, z); b.scale.set(...s); b.castShadow = true; g.add(b); return b; };
  ball(0.55, 0, -0.1, 0, new MeshStandardMaterial({ color: "#7b7d78", roughness: 1 }), [1.7, 0.6, 1.3]);
  ball(0.34, 0, 0.46, 0, skin, [1.1, 0.8, 1.25]); ball(0.26, 0, 0.62, 0.26, skin, [1.15, 0.75, 0.9]);
  const throat = ball(0.18, 0, 0.5, 0.4, new MeshStandardMaterial({ color: "#d9d17a" }));
  [-1, 1].forEach(s => { ball(0.085, s * 0.16, 0.83, 0.3); ball(0.05, s * 0.18, 0.86, 0.37, new MeshStandardMaterial({ color: "#111" })); ball(0.17, s * 0.36, 0.34, -0.1, skin, [0.7, 0.8, 1.5]); });
  g.position.set(HOLE.frog.x, levelAt(HOLE.frog.x, HOLE.frog.y) + 0.12, -HOLE.frog.y); g.rotation.y = 0.25; g.scale.setScalar(1.15);
  return { group: g, tick: t => { throat.scale.setScalar(1 + 0.35 * Math.max(0, Math.sin(t * 2.2)) ** 3); } };
}

function flagstick(color) {
  const g = new Group(), pole = new Mesh(new CylinderGeometry(0.018, 0.018, 2.4, 8).translate(0, 1.2, 0), new MeshStandardMaterial({ color: "#fff8d8" })), geo = new PlaneGeometry(0.85, 0.52, 10, 4).translate(0.43, 2.12, 0);
  const flag = new Mesh(geo, new MeshStandardMaterial({ color, side: DoubleSide, roughness: 0.8 })), base = geo.attributes.position.array.slice();
  const cup = new Mesh(new CircleGeometry(0.075, 20).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: "#0b0f0a" })); cup.position.y = 0.035;
  const rim = new Mesh(new RingGeometry(0.075, 0.09, 24).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: "#ffffff" })); rim.position.y = 0.036;
  pole.castShadow = flag.castShadow = true; g.add(pole, flag, cup, rim); g.position.copy(at(HOLE.pin.x, HOLE.pin.y));
  return { group: g, pole, flag, tick: (t, wind) => { const p = geo.attributes.position, k = clamp(Math.hypot(wind.x, wind.y) / 8, 0.15, 1); for (let i = 0; i < p.count; i++) { const x = base[i * 3]; p.setZ(i, Math.sin(x * 7 - t * 8) * 0.09 * x * (0.4 + k)); p.setY(i, base[i * 3 + 1] - x * (1 - k) * 0.55); } p.needsUpdate = true; flag.rotation.y = Math.atan2(wind.y, wind.x); } };
}

// The putting grid, lined up with the putt. Green is flat, yellow tilts, red is steep.
// White dashes run along the lines downhill, in step with each other and quicker where it is steeper.
function puttGrid() {
  const group = new Group(), tint = new Color(), low = new Color("#19d65a"), mid = new Color("#ffd91f"), high = new Color("#ff2418"), WIDE = 0.02;
  const mat = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, uniforms: { t: { value: 0 } },
    vertexShader: "attribute vec3 tone; attribute vec2 flow; varying vec3 vTone; varying vec2 vFlow; void main(){ vTone = tone; vFlow = flow; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float t; varying vec3 vTone; varying vec2 vFlow; void main(){ float at = fract(vFlow.x - t * vFlow.y * 0.4), dash = vFlow.y < 0.5 ? 0.0 : smoothstep(0.0, 0.04, at) * (1.0 - smoothstep(0.34, 0.38, at)); gl_FragColor = vec4(mix(vTone, vec3(1.0), dash), mix(0.85, 1.0, dash)); }",
  });
  group.visible = false; let mesh = null;
  const colorAt = (x, y) => { const s = slope(x, y), k = Math.hypot(s.x, s.y); return k < 0.028 ? tint.lerpColors(low, mid, clamp((k - 0.012) / 0.016, 0, 1)) : tint.lerpColors(mid, high, clamp((k - 0.028) / 0.017, 0, 1)); };
  return {
    group,
    show(from) {
      const { pin } = HOLE, d = Math.hypot(pin.x - from.x, pin.y - from.y) || 1, ux = (pin.x - from.x) / d, uy = (pin.y - from.y) / d, step = clamp(d / 8, 0.5, 1), side = 5, PARTS = 4;
      const first = -2, last = Math.ceil(d / step) + 3, pos = [], tone = [], flow = [];
      // a counts steps toward the hole, b counts steps to the right.
      const spot = (a, b) => ({ x: from.x + (ux * a + uy * b) * step, y: from.y + (uy * a - ux * b) * step });
      const cell = (a, b, along) => {
        const p = spot(a, b), q = along ? spot(a + 1, b) : spot(a, b + 1); if (greenIn(p.x, p.y) < 0.1 || greenIn(q.x, q.y) < 0.1) return;
        const drop = (height(p.x, p.y) - height(q.x, q.y)) / step, tilt = Math.abs(drop), pace = tilt < 0.006 ? 0 : tilt < 0.02 ? 1 : tilt < 0.038 ? 2 : 3;
        const nx = (q.y - p.y) / step * WIDE, ny = -(q.x - p.x) / step * WIDE;
        const corner = (u, s) => { const x = p.x + (q.x - p.x) * u + nx * s, y = p.y + (q.y - p.y) * u + ny * s, c = colorAt(x, y); pos.push(x, height(x, y) + 0.02, -y); tone.push(c.r, c.g, c.b); flow.push(drop > 0 ? u : 1 - u, pace); };
        for (let i = 0; i < PARTS; i++) { const u = i / PARTS, w = (i + 1) / PARTS; corner(u, -1); corner(u, 1); corner(w, 1); corner(u, -1); corner(w, 1); corner(w, -1); }
      };
      for (let a = first; a <= last; a++) for (let b = -side; b <= side; b++) { if (a < last) cell(a, b, true); if (b < side) cell(a, b, false); }
      if (mesh) { group.remove(mesh); mesh.geometry.dispose(); }
      const geo = new BufferGeometry(), put = (name, list, n) => geo.setAttribute(name, new BufferAttribute(new Float32Array(list), n)); put("position", pos, 3); put("tone", tone, 3); put("flow", flow, 2);
      mesh = new Mesh(geo, mat); mesh.frustumCulled = false; group.add(mesh); group.visible = true;
    },
    hide() { group.visible = false; },
    tick(t) { mat.uniforms.t.value = t % 1000; },
  };
}

function label(text, color) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 128; const g = c.getContext("2d");
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle"; let size = 84; do { g.font = `900 ${size}px 'Barlow Condensed',Arial`; size -= 4; } while (g.measureText(text).width > 236 && size > 20);
  g.fillText(text, 128, 68); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}
// A golfer standing left of the ball. Arms and club hang from one hinge tilted toward the ball.
// Face, hair, beard and hat. The face looks along +x.
function modelHead({ add, head, m, skin, look, shirtColor }) {
  const { hair = "short", hat, beard } = look, R = 0.112, hairMat = m(look.hairColor || "#2a1e17", 0.95), hatMat = m(look.hatColor || shirtColor, 0.85), white = m("#ffffff", 0.4), black = m("#15161a", 0.4);
  // A piece of shell around the head: from the crown down (tall), or a band of it facing forward.
  const shell = (r, from, tall, half = Math.PI) => new SphereGeometry(r, 24, 14, Math.PI - half, half * 2, from, tall);
  // One smooth skull whose lower half runs forward and down into a chin.
  const skull = new SphereGeometry(R, 30, 24), at = skull.attributes.position;
  for (let i = 0; i < at.count; i++) { const down = Math.max(0, -at.getY(i) / R), front = Math.max(0, at.getX(i) / R); at.setX(i, at.getX(i) + 0.03 * down); at.setY(i, at.getY(i) - 0.012 * down * (1 + front)); }
  skull.computeVertexNormals();
  add(head, skull, skin, 0, 0.02, 0).scale.set(1, 1.18, 0.9);
  add(head, new SphereGeometry(0.019, 10, 8), skin, 0.113, 0.0, 0).scale.set(1, 1.3, 0.85);
  [-1, 1].forEach(s => {
    add(head, new SphereGeometry(0.024, 10, 8), skin, -0.004, 0.012, s * 0.101).scale.set(0.8, 1.3, 0.5);
    add(head, new SphereGeometry(0.0165, 12, 8), white, 0.094, 0.036, s * 0.037).scale.set(0.6, 0.8, 1); add(head, new SphereGeometry(0.0085, 10, 8), black, 0.103, 0.035, s * 0.036);
    add(head, new CapsuleGeometry(0.0055, 0.026, 3, 6).rotateX(Math.PI / 2), hairMat, 0.1, 0.062, s * 0.037);
  });
  add(head, new CapsuleGeometry(0.004, 0.034, 3, 6).rotateX(Math.PI / 2), m("#9c5a4c"), 0.101, -0.046, 0);

  if (hair === "long") { add(head, new SphereGeometry(0.1, 16, 12), hairMat, -0.055, -0.08, 0).scale.set(0.7, 1.7, 1.05); add(head, new CapsuleGeometry(0.035, 0.2, 4, 10), hairMat, -0.13, -0.06, 0).rotation.z = -0.25; }
  if (hair !== "bald" && hat !== "turban") { const top = add(head, shell(hair === "buzz" ? 0.1145 : 0.121, 0, hat ? 1.75 : 1.5), hairMat, -0.006, 0.022, 0); top.scale.set(1, 1.17, 0.92); top.rotation.z = 0.46;
    if (hair === "swept" && !["cap", "backwards", "bucket", "fedora"].includes(hat)) { const wave = add(head, new SphereGeometry(0.075, 16, 12), hairMat, 0.03, 0.125, 0); wave.scale.set(1.1, 0.5, 1.15); wave.rotation.z = 0.2; } }

  if (beard === "stubble") { const o = add(head, shell(0.1135, 1.85, 0.8, 1.35), new MeshStandardMaterial({ color: look.hairColor, transparent: true, opacity: 0.45, roughness: 1 }), 0.002, 0.012, 0); o.scale.set(1, 1.18, 0.92); o.castShadow = false; }
  if (beard === "short" || beard === "full") { const o = add(head, shell(0.119, 1.9, 0.95, 1.5), hairMat, 0.001, 0.01, 0); o.scale.set(1, 1.2, 0.95); add(head, new SphereGeometry(0.07, 16, 12), hairMat, 0.05, -0.095, 0).scale.set(0.9, beard === "full" ? 1.35 : 0.65, 1.1); if (beard === "full") add(head, new SphereGeometry(0.055, 14, 10), hairMat, 0.06, -0.165, 0).scale.set(0.8, 1.3, 1.05); }
  if (beard && beard !== "stubble") add(head, new CapsuleGeometry(0.0105, beard === "mustache" ? 0.06 : 0.05, 4, 8).rotateX(Math.PI / 2), hairMat, 0.108, -0.026, 0);

  if (hat === "cap" || hat === "backwards") { const h = new Group(), on = (...x) => add(h, ...x); on(shell(0.127, 0, 1.5), hatMat, 0, 0.045, 0); const brim = on(new CylinderGeometry(0.1, 0.1, 0.012, 20), hatMat, 0.1, 0.055, 0); brim.scale.set(1.05, 1, 0.85); on(new SphereGeometry(0.012, 8, 6), hatMat, 0, 0.172, 0); if (hat === "backwards") h.rotation.y = Math.PI; head.add(h); }
  if (hat === "bucket") { add(head, new CylinderGeometry(0.1, 0.128, 0.11, 22), hatMat, 0, 0.115, 0); add(head, new CylinderGeometry(0.128, 0.195, 0.05, 26, 1, true), Object.assign(hatMat.clone(), { side: DoubleSide }), 0, 0.045, 0); }
  if (hat === "fedora") { add(head, new CylinderGeometry(0.092, 0.122, 0.13, 22), hatMat, 0, 0.13, 0).scale.set(1.08, 1, 0.92); add(head, new CylinderGeometry(0.124, 0.126, 0.03, 22), black, 0, 0.082, 0).scale.set(1.07, 1, 0.92); add(head, new CylinderGeometry(0.2, 0.2, 0.01, 28), hatMat, 0, 0.068, 0).scale.set(1.08, 1, 0.95); }
  if (hat === "headband") add(head, new CylinderGeometry(0.119, 0.121, 0.035, 24, 1, true), Object.assign(hatMat.clone(), { side: DoubleSide }), 0, 0.075, 0).scale.set(1, 1, 0.93);
  if (hat === "turban") { add(head, new SphereGeometry(0.135, 22, 16), hatMat, -0.012, 0.115, 0).scale.set(1.05, 0.85, 1); [[0.07, 0.24, 0.128], [0.1, -0.2, 0.13], [0.135, 0.3, 0.118], [0.17, -0.22, 0.092]].forEach(([y, tilt, r]) => { const wrap = add(head, new TorusGeometry(r, 0.024, 8, 30).rotateX(Math.PI / 2), hatMat, -0.008, y, 0); wrap.rotation.x = tilt; wrap.rotation.z = 0.14; }); }
  if (look.glasses) { [-1, 1].forEach(s => add(head, new TorusGeometry(0.026, 0.0035, 6, 20).rotateY(Math.PI / 2), black, 0.11, 0.036, s * 0.038)); }
}

// A smooth limb or torso through a stack of rings: [y, x, z, front-to-back radius, side radius].
function loft(rings, around = 16) {
  const pos = [], idx = [], n = rings.length;
  rings.forEach(([y, x, z, rx, rz]) => { for (let i = 0; i < around; i++) { const a = i / around * Math.PI * 2; pos.push(x + Math.cos(a) * rx, y, z + Math.sin(a) * rz); } });
  for (let k = 0; k < n - 1; k++) for (let i = 0; i < around; i++) { const a = k * around + i, b = k * around + (i + 1) % around, c = a + around, d = b + around; idx.push(a, c, b, b, c, d); }
  [0, n - 1].forEach(k => { const [y, x, z] = rings[k], mid = pos.length / 3; pos.push(x, y, z); for (let i = 0; i < around; i++) { const a = k * around + i, b = k * around + (i + 1) % around; if (k) idx.push(a, mid, b); else idx.push(a, b, mid); } });
  const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); geo.setIndex(idx); geo.computeVertexNormals(); return geo;
}

function golfer({ color, name, look }) {
  const g = new Group(), body = new Group(), chest = new Group(), hinge = new Group(), arms = new Group(), wrist = new Group();
  const m = (c, r = 0.8) => new MeshStandardMaterial({ color: c, roughness: r, side: DoubleSide }), shirtColor = look.shirt || color, wide = look.build || 1, big = look.arms || 1, size = look.size || 1, belly = 1 + (wide - 1) * 1.7;
  const shirt = m(shirtColor, 0.85), trim = m(new Color(shirtColor).lerp(new Color("#ffffff"), 0.72), 0.85), skin = m(look.skin || "#d9a583", 0.62), pants = m(look.pants || "#dcd6c6", 0.9), dark = m("#1d2128", 0.6), white = m("#f6f6f2", 0.6), steel = new MeshStandardMaterial({ color: "#d5dade", metalness: 0.7, roughness: 0.3 });
  const add = (parent, geo, mat, x, y, z) => { const o = new Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };

  // Trousers taper from the seat to the cuff, over shoes with white soles. Each leg turns at the hip so they can walk.
  const legs = [-1, 1].map(s => {
    const leg = new Group(); leg.position.set(-0.1, 0.92, s * 0.095); body.add(leg);
    add(leg, loft([[0.07, 0, 0, 0.1 * wide, 0.085 * wide], [-0.06, 0.035, s * 0.012, 0.112 * wide, 0.098 * wide], [-0.2, 0.09, s * 0.04, 0.1, 0.09], [-0.4, 0.175, s * 0.082, 0.08, 0.074], [-0.47, 0.18, s * 0.09, 0.077, 0.072], [-0.58, 0.15, s * 0.097, 0.078, 0.071], [-0.72, 0.105, s * 0.108, 0.07, 0.064], [-0.835, 0.085, s * 0.115, 0.068, 0.062], [-0.85, 0.085, s * 0.115, 0.06, 0.055]]), pants, 0, 0, 0);
    const shoe = new Group(); shoe.position.set(0.12, -0.92, s * 0.118); leg.add(shoe);
    add(shoe, loft([[0.012, 0, 0, 0.142, 0.052], [0.028, 0, 0, 0.144, 0.053]], 20), white, 0.03, 0, 0); add(shoe, loft([[0.028, 0.005, 0, 0.14, 0.05], [0.055, 0, 0, 0.132, 0.048], [0.078, -0.035, 0, 0.09, 0.043], [0.1, -0.06, 0, 0.055, 0.038]], 20), dark, 0.03, 0, 0);
    return leg;
  });
  add(body, loft([[0.84, -0.1, 0, 0.11 * wide, 0.16 * wide], [0.9, -0.115, 0, 0.142 * wide, 0.183 * wide], [0.99, -0.1, 0, 0.138 * belly, 0.172 * wide], [1.03, -0.085, 0, 0.13 * belly, 0.166 * wide]], 22), pants, 0, 0, 0);

  // One continuous shirt from belt to collar.
  chest.position.set(-0.09, 1.0, 0); chest.rotation.z = -0.36; body.add(chest, hinge);
  add(chest, loft([[0.03, 0, 0, 0.138 * belly, 0.172 * wide], [0.062, 0, 0, 0.138 * belly, 0.172 * wide]], 22), dark, 0, 0, 0); add(chest, new CylinderGeometry(0.018, 0.018, 0.012, 4).rotateZ(Math.PI / 2), steel, 0.14 * belly, 0.047, 0);
  add(chest, loft([[0.05, 0, 0, 0.145 * belly, 0.178 * wide], [0.12, 0.008 * belly, 0, 0.146 * belly, 0.176 * wide], [0.24, 0.004, 0, 0.143 * (1 + (wide - 1)), 0.186 * wide], [0.35, 0, 0, 0.142, 0.203 * wide], [0.43, -0.004, 0, 0.128, 0.212 * wide], [0.49, -0.008, 0, 0.108, 0.2 * wide], [0.535, -0.006, 0, 0.082, 0.14], [0.565, 0.002, 0, 0.066, 0.085]], 24), shirt, 0, 0, 0);
  add(chest, loft([[0.548, 0.004, 0, 0.076, 0.092], [0.592, 0.008, 0, 0.066, 0.073]], 20), trim, 0, 0, 0); add(chest, new CylinderGeometry(0.052, 0.062, 0.14, 14), skin, 0.012, 0.6, 0);
  [0.5, 0.45, 0.4].forEach((y, i) => add(chest, new SphereGeometry(0.0075, 8, 6), trim, 0.1 + i * 0.02, y, 0));
  const back = new Mesh(new PlaneGeometry(0.3, 0.15), new MeshBasicMaterial({ map: label(name, look.shirt === "#ffffff" ? "#20242c" : "#ffffff"), transparent: true })); back.position.set(-0.152 * (1 + (wide - 1)), 0.33, 0); back.rotation.y = -Math.PI / 2; if (name) chest.add(back);
  const head = new Group(); head.position.set(0.03, 0.68, 0); chest.add(head);
  modelHead({ add, head, m, skin, look, shirtColor });

  // The hinge swings; its down direction points at the hands and ball. Sleeves end above the elbow.
  const limbs = [], spin = new Quaternion(), axis = new Vector3(1, 0, 0), spread = (a) => limbs.forEach(l => l.limb.quaternion.copy(l.rest).premultiply(spin.setFromAxisAngle(axis, -l.s * a))); // moves the hands apart
  hinge.position.set(0.14, 1.42, 0); hinge.rotation.z = 0.52; hinge.add(arms);
  [-1, 1].forEach(s => {
    const from = new Vector3(-0.075, 0.015, s * 0.185 * wide), to = new Vector3(0, -0.6, s * 0.022), len = from.distanceTo(to), limb = new Group(), b = big, f = 1 + (big - 1) * 0.6; limb.position.copy(from); limb.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), to.clone().sub(from).normalize()); arms.add(limb); limbs.push({ limb, s, rest: limb.quaternion.clone() });
    const upper = look.sleeveless ? skin : shirt;
    add(limb, loft([[0.05, -0.01, 0, 0.035 * b, 0.035 * b], [0.03, 0, 0, 0.065 * b, 0.06 * b], [-0.02, 0, 0, 0.076 * b, 0.07 * b], [-0.12 * len, 0, 0, 0.07 * b, 0.066 * b], [-0.36 * len, 0, 0, (look.sleeveless ? 0.054 : 0.064) * b, (look.sleeveless ? 0.052 : 0.062) * b]]), upper, 0, 0, 0);
    if (!look.sleeveless) add(limb, loft([[-0.345 * len, 0, 0, 0.066 * b, 0.064 * b], [-0.38 * len, 0, 0, 0.066 * b, 0.064 * b]]), trim, 0, 0, 0);
    add(limb, loft([[-0.3 * len, 0, 0, 0.05 * b, 0.048 * b], [-0.46 * len, 0, 0, 0.045 * f, 0.043 * f], [-0.52 * len, 0.004, 0, 0.044 * f, 0.041 * f], [-0.62 * len, 0.004, 0, 0.047 * f, 0.043 * f], [-0.78 * len, 0, 0, 0.037 * f, 0.034 * f], [-0.93 * len, 0, 0, 0.027, 0.03], [-0.97 * len, 0, 0, 0.026, 0.03]]), skin, 0, 0, 0);
    // Hands wrap the grip, one below the other. The lead hand wears the glove.
    const hand = add(limb, loft([[-0.95 * len, 0, 0, 0.027, 0.031], [-1.0 * len, 0.006, 0, 0.036, 0.042], [-1.06 * len, 0.008, 0, 0.035, 0.04], [-1.11 * len, 0.006, 0, 0.022, 0.028]], 12), s < 0 ? white : skin, 0, s < 0 ? 0.01 : -0.035, 0); hand.rotation.y = 0.2;
  });
  wrist.position.y = -0.62; arms.add(wrist);
  const shaft = add(wrist, new CylinderGeometry(0.009, 0.007, 1, 6).translate(0, -0.5, 0), steel, 0, 0, 0), grip = add(wrist, new CylinderGeometry(0.016, 0.013, 0.26, 8), dark, 0, -0.05, 0);
  const wood = add(wrist, new SphereGeometry(0.065, 14, 10), dark, 0.03, 0, 0), iron = add(wrist, new CylinderGeometry(0.045, 0.045, 0.018, 12).rotateX(Math.PI / 2), steel, 0.03, 0, 0);
  wood.scale.set(1.25, 0.65, 0.9); iron.scale.set(1.1, 0.8, 1); g.add(body);
  const reach = () => { // stretch the club to the ground, whatever the pose
    const y = 1.42 - 0.62 * Math.cos(0.52), len = (y - 0.05) / Math.cos(0.52); shaft.scale.y = len; wood.position.y = iron.position.y = -len; return 0.14 + Math.sin(0.52) * (0.62 + len);
  };
  const toBall = reach() * size + 0.03; g.scale.setScalar(size); let held = "DR";
  const man = {
    group: g, toBall, size,
    greet(on) { head.rotation.z = on ? 0.42 : 0; },
    club(id) { held = id; const isWood = id === "DR" || id === "3W"; wrist.visible = !!id; grip.visible = true; wood.visible = isWood; iron.visible = !isWood; },
    // turn: radians of the arms around the shoulders. Negative is the backswing, positive the follow-through.
    pose(turn, putt) {
      arms.rotation.x = turn; wrist.rotation.x = putt ? 0 : clamp(turn < 0 ? turn * 0.5 : turn * 0.36, -1.45, 0.95);
      chest.rotation.y = putt ? 0 : clamp(turn * -0.42, -0.95, 1.25) * -1; body.rotation.y = putt ? 0 : clamp(turn, -0.4, 2.2) * 0.22; head.rotation.y = -chest.rotation.y * (turn > 1.2 ? 0.2 : 0.95);
    },
    // Acting between shots. Call with no kind to stand ready again.
    act(kind, t = 0) {
      spread({ rage: 0.5, walk: 0.42, limp: 0.42, kick: 0.6, nap: 0.7, hug: 0.3, drive: 0.12 }[kind] || 0);
      if (!kind) { hinge.rotation.z = 0.52; chest.rotation.set(0, 0, -0.36); body.rotation.set(0, 0, 0); body.position.set(0, 0, 0); head.rotation.set(0, 0, 0); legs.forEach(l => l.rotation.set(0, 0, 0)); wrist.visible = !!held; return; }
      if (kind === "hug") { wrist.visible = false; hinge.rotation.z = 1.5; chest.rotation.z = -0.04 + Math.sin(t * 2.4) * 0.03; head.rotation.set(0.35, 0, -0.1); body.rotation.x = Math.sin(t * 2.4) * 0.05; }
      if (kind === "rage") { const beat = Math.abs(Math.sin(t * 7)); hinge.rotation.z = 0.5 + beat * 1.5; chest.rotation.z = -0.5 + beat * 0.4; head.rotation.set(Math.sin(t * 34) * 0.12, Math.sin(t * 27) * 0.25, 0.3); body.position.y = Math.max(0, Math.sin(t * 14)) * 0.06; }
      if (kind === "walk" || kind === "limp") { const k = t * (kind === "limp" ? 5 : 7), bad = kind === "limp" ? 1 : 0; wrist.visible = false; hinge.rotation.z = 0.15; chest.rotation.z = -0.1; legs[0].rotation.z = Math.sin(k) * 0.45; legs[1].rotation.z = -Math.sin(k) * (bad ? 0.12 : 0.45); body.position.y = -Math.abs(Math.sin(k)) * (bad ? 0.07 : 0.02); body.rotation.x = bad ? Math.max(0, Math.sin(k)) * 0.26 : 0; }
      if (kind === "bang") { wrist.visible = false; hinge.rotation.z = 2.35 + Math.exp(-((t * 9) % 6)) * 0.25; chest.rotation.z = 0.02; head.rotation.z = 0.35; }
      if (kind === "kick") { wrist.visible = false; hinge.rotation.z = 0.3; chest.rotation.z = -0.15; legs[1].rotation.z = Math.sin(clamp(t * 4, 0, 4.7)) * -0.7 * (t < 0.4 ? 1 : -1); }
      if (kind === "nap") { wrist.visible = false; hinge.rotation.z = 0.25; chest.rotation.z = Math.sin(t * 2) * 0.03; head.rotation.set(0.25, 0, 0); g.rotation.z = Math.PI / 2; }
      if (kind === "drive") { wrist.visible = false; hinge.rotation.z = 1.02; chest.rotation.z = -0.02; head.rotation.set(0, Math.sin(t * 1.3) * 0.5, 0.05); }
    },
  };
  return man;
}

// A golf cart with a driver. The cart faces +x like the golfers do.
function golfCart({ driver, paintColor, drinks }) {
  const g = new Group(), m = (c, r = 0.5) => new MeshStandardMaterial({ color: c, roughness: r }), body = m(paintColor, 0.35), black = m("#1b1e23", 0.8), cream = m("#f1ead8", 0.8), chrome = new MeshStandardMaterial({ color: "#cfd4d8", metalness: 0.7, roughness: 0.3 });
  const add = (geo, mat, x, y, z) => { const o = new Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; }, box = (w, h, d) => new BoxGeometry(w, h, d);
  add(box(2.1, 0.16, 1.12), black, 0, 0.36, 0); add(box(0.62, 0.42, 1.08), body, 0.82, 0.62, 0); add(new CylinderGeometry(0.21, 0.21, 1.08, 18, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(-Math.PI / 2), body, 1.02, 0.62, 0);
  add(box(0.6, 0.34, 1.1), body, -0.42, 0.58, 0); add(box(0.56, 0.12, 1.02), cream, -0.4, 0.8, 0); add(box(0.12, 0.5, 1.02), cream, -0.72, 1.08, 0); add(box(0.5, 0.36, 1.06), drinks ? chrome : body, -1.02, 0.66, 0);
  [[0.62, 0.5], [0.62, -0.5], [-0.76, 0.5], [-0.76, -0.5]].forEach(([x, z]) => add(new CylinderGeometry(0.02, 0.02, 1.36, 8), chrome, x, 1.35, z)); add(box(1.75, 0.07, 1.2), cream, -0.08, 2.05, 0);
  const wheels = [[0.78, 0.52], [0.78, -0.52], [-0.72, 0.52], [-0.72, -0.52]].map(([x, z]) => { const w = add(new CylinderGeometry(0.23, 0.23, 0.18, 18).rotateX(Math.PI / 2), black, x, 0.23, z); const hub = new Mesh(new CylinderGeometry(0.1, 0.1, 0.19, 6).rotateX(Math.PI / 2), chrome); w.add(hub); return w; });
  add(new TorusGeometry(0.16, 0.018, 8, 20).rotateY(Math.PI / 2), black, 0.4, 1.12, 0.24).rotation.z = 0.5; [-0.34, 0.34].forEach(z => add(new SphereGeometry(0.07, 12, 8), m("#fff7d0", 0.2), 1.2, 0.68, z));
  if (drinks) { [["#c22b3f", -0.3], ["#f0c34a", -0.1], ["#8a2f78", 0.1], ["#3fae6a", 0.3]].forEach(([c, z], i) => { add(new CylinderGeometry(0.045, 0.05, 0.2, 10), m(c, 0.2), -1.02 + (i % 2) * 0.14, 0.94, z); add(new CylinderGeometry(0.016, 0.02, 0.1, 8), m(c, 0.2), -1.02 + (i % 2) * 0.14, 1.08, z); }); }
  if (driver) { driver.group.position.set(-0.3, -0.12, 0.24); driver.act("drive"); g.add(driver.group); }
  g.visible = false; let lastX = 0, lastY = 0;
  return { group: g, driver, put(x, y, heading, t) { const go = Math.hypot(x - lastX, y - lastY); lastX = x; lastY = y; g.visible = true; g.position.copy(at(x, y, 0.02)); g.rotation.y = Math.PI / 2 - heading; wheels.forEach(w => { w.rotation.z -= go / 0.23; }); if (driver) driver.act("drive", t); }, hide() { g.visible = false; } };
}
function goose() {
  const g = new Group(), m = (c) => new MeshStandardMaterial({ color: c, roughness: 0.9 }), add = (geo, c, x, y, z) => { const o = new Mesh(geo, m(c)); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  add(new SphereGeometry(0.2, 14, 10), "#7a6a55", 0, 0.32, 0).scale.set(1.5, 0.85, 0.9); add(new CapsuleGeometry(0.04, 0.26, 4, 8), "#17181b", 0.27, 0.56, 0).rotation.z = -0.25; add(new SphereGeometry(0.062, 10, 8), "#17181b", 0.33, 0.74, 0); add(new SphereGeometry(0.045, 8, 6), "#f2f2ee", 0.33, 0.71, 0).scale.set(0.8, 0.7, 1.5); add(new ConeGeometry(0.025, 0.09, 6).rotateZ(-Math.PI / 2), "#2a2a2a", 0.42, 0.73, 0);
  const wings = [-1, 1].map(s => { const w = new Group(); w.position.set(0, 0.4, s * 0.12); const feather = new Mesh(new SphereGeometry(0.2, 10, 8), m("#64553f")); feather.scale.set(1.1, 0.16, 1.5); feather.position.z = s * 0.24; w.add(feather); g.add(w); return w; });
  g.visible = false; return { group: g, put(x, y, up, t) { g.visible = true; g.position.copy(at(x, y, up)); wings.forEach((w, i) => { w.rotation.x = (i ? 1 : -1) * (up > 0.05 ? Math.sin(t * 22) * 0.9 : -0.9); }); }, hide() { g.visible = false; } };
}

// Turns a golfer slowly on a stand, for the player builder in admin.
export function createStudio(canvas, { team, name, look }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true }), scene = new Scene(), camera = new PerspectiveCamera(30, 1, 0.1, 50), key = new DirectionalLight("#fff3df", 2.6), rim = new DirectionalLight("#bcd6ff", 1.1); let man = null, id = 0, turn = -0.5;
  renderer.toneMapping = ACESFilmicToneMapping; scene.add(new HemisphereLight("#dfeaff", "#6b6250", 1.7), key, rim); key.position.set(3, 4, 2); rim.position.set(-3, 3, -2);
  const clear = () => { if (!man) return; scene.remove(man.group); man.group.traverse(x => { x.geometry?.dispose(); if (x.material) { x.material.map?.dispose(); x.material.dispose(); } }); };
  const set = (next) => { clear(); man = golfer({ color: next.team, name: next.name, look: next.look }); man.club("DR"); man.greet(true); man.group.scale.setScalar(1); scene.add(man.group); };
  const frame = () => { id = requestAnimationFrame(frame); turn += 0.006; const w = canvas.clientWidth, h = canvas.clientHeight; if (canvas.width !== Math.round(w * 2) || canvas.height !== Math.round(h * 2)) { renderer.setPixelRatio(2); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); } const a = Math.sin(turn) * 1.1; camera.position.set(Math.cos(a) * 3.1 + 0.1, 1.62, Math.sin(a) * 3.1); camera.lookAt(0.08, 1.3, 0); renderer.render(scene, camera); };
  set({ team, name, look }); frame();
  return { set, dispose() { cancelAnimationFrame(id); clear(); renderer.dispose(); renderer.forceContextLoss(); } };
}

export function createScene(canvas, { team, name, look: style, wind }) {
  X0 = Math.round(BOX.x0 - 30); X1 = Math.round(BOX.x1 + 30); Y0 = Math.round(BOX.y0 - 30); Y1 = Math.round(BOX.y1 + 35);
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene(); scene.background = new Color(SKY); scene.fog = new Fog(HAZE, 170, 900);
  const camera = new PerspectiveCamera(52, 1, 0.1, 3000);
  scene.add(new HemisphereLight("#cfe4ff", "#5d6b3a", 1.35));
  const sun = new DirectionalLight("#fff0d2", 3.1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
  const fill = new DirectionalLight("#ffe9cf", 0); scene.add(fill, fill.target); // lights the golfer's face when they are introduced
  Object.assign(sun.shadow.camera, { near: 1, far: 260, left: -48, right: 48, top: 48, bottom: -48 }); scene.add(sun, sun.target);
  const woods = forest(), water = ponds(), frog = HOLE.frog ? bullfrog() : null, flag = flagstick(team), man = golfer({ color: team, name, look: style });
  scene.add(ground(), distance(), woods.group, skyAndHills(), cartPath(), water.group, flag.group, man.group); if (frog) scene.add(frog.group);
  // Made the first time they are needed: the drinks cart, the player's own cart, a goose and a surfboard.
  const props = {}, prop = (kind) => { if (!props[kind]) { props[kind] = kind === "girl" ? golfCart({ drinks: true, paintColor: "#f4a7c3", driver: golfer({ color: "#ff5c9e", name: "", look: { hair: "long", hairColor: "#e8c46a", skin: "#e8b797", shirt: "#ff5c9e", hat: "cap", hatColor: "#ffffff", build: 0.86, size: 0.94 } }) }) : kind === "cart" ? golfCart({ paintColor: "#f4f4ef" }) : kind === "goose" ? goose() : { group: new Mesh(new SphereGeometry(1, 20, 8).scale(1.15, 0.05, 0.3), new MeshStandardMaterial({ color: "#ffd23d", roughness: 0.3 })) }; scene.add(props[kind].group); } return props[kind]; };

  const ball = new Mesh(new SphereGeometry(0.03, 18, 14), new MeshStandardMaterial({ color: "#ffffff", roughness: 0.35, emissive: "#555555" })); ball.castShadow = true; scene.add(ball);
  const trail = new InstancedMesh(new SphereGeometry(1, 6, 5), new MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.75, depthWrite: false }), 110); trail.frustumCulled = false; trail.count = 0; scene.add(trail);
  const target = new Group(), ringMat = new MeshBasicMaterial({ color: "#ffd700", transparent: true, opacity: 0.9, depthTest: false }); target.add(new Mesh(new TorusGeometry(1, 0.09, 6, 36).rotateX(Math.PI / 2), ringMat), new Mesh(new CircleGeometry(0.22, 16).rotateX(-Math.PI / 2), ringMat)); target.renderOrder = 5; scene.add(target);
  // Points out the flag from far away, always the same size on screen.
  const arrow = document.createElement("canvas"); arrow.width = arrow.height = 64; const pen = arrow.getContext("2d"); pen.fillStyle = "#ffffff"; pen.strokeStyle = "#07090e"; pen.lineWidth = 5; pen.lineJoin = "round"; pen.beginPath(); pen.moveTo(10, 14); pen.lineTo(54, 14); pen.lineTo(32, 56); pen.closePath(); pen.stroke(); pen.fill();
  const pointer = new Sprite(new SpriteMaterial({ map: new CanvasTexture(arrow), sizeAttenuation: false, depthTest: false, fog: false, toneMapped: false })); pointer.center.set(0.5, 0); pointer.scale.setScalar(0.032); pointer.position.copy(at(HOLE.pin.x, HOLE.pin.y, 3.2)); scene.add(pointer);
  const line = new InstancedMesh(new CircleGeometry(0.035, 10).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: "#ffd700", toneMapped: false }), 40); line.frustumCulled = false; line.count = 0; scene.add(line);
  const read = puttGrid(); scene.add(read.group);
  const splash = new InstancedMesh(new SphereGeometry(0.07, 6, 5), new MeshBasicMaterial({ color: "#e8f6ff" }), 36); splash.visible = false; splash.frustumCulled = false; scene.add(splash);
  const blades = new BufferGeometry(); blades.setAttribute("position", new BufferAttribute(new Float32Array([-0.012, 0, 0, 0.012, 0, 0, 0.006, 0.13, 0.02, 0.014, 0, 0.02, 0.03, 0, 0.035, 0.045, 0.1, 0.01]), 3)); blades.setAttribute("normal", new BufferAttribute(new Float32Array(Array(6).fill([0, 1, 0]).flat()), 3));
  const grass = new InstancedMesh(blades, new MeshStandardMaterial({ side: DoubleSide, roughness: 1 }), 5200); grass.receiveShadow = true; grass.frustumCulled = false; scene.add(grass);

  const o = new Object3D(), tint = new Color(), look = new Vector3(), eye = new Vector3(), wantEye = new Vector3(), wantLook = new Vector3();
  let splashAt = null, frames = 0, since = 0, ratio = Math.min(window.devicePixelRatio || 1, 2);
  const light = (p) => { sun.target.position.copy(p); sun.position.copy(p).add(new Vector3(-0.55, 0.62, -0.35).normalize().multiplyScalar(120)); };

  return {
    camera, man,
    resize(w, h) { renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 0.8 ? 58 : 46; camera.updateProjectionMatrix(); },
    place(from, aim, clubId) {
      const putt = clubId === "PT"; ball.position.set(from.x, floatAt(from.x, from.y) + 0.03, -from.y); trail.count = 0; man.act(); man.group.rotation.set(0, 0, 0); man.club(clubId); man.pose(0, putt); this.putAway(); man.group.visible = true;
      this.turn(from, aim); light(ball.position); splash.visible = false;
      const r = seeded(Math.round(from.x * 31 + from.y * 7)); let n = 0;
      for (let i = 0; i < 9000 && n < 5200; i++) { const a = r() * 6.28, d = 0.35 + Math.sqrt(r()) * 13, x = from.x + Math.cos(a) * d, y = from.y + Math.sin(a) * d; const s = surfaceAt(x, y); if (s !== "rough") continue; o.position.copy(at(x, y, -0.015)); o.rotation.set((r() - 0.5) * 0.5, r() * 6.28, (r() - 0.5) * 0.5); o.scale.setScalar(0.7 + r() * 0.9); o.updateMatrix(); grass.setMatrixAt(n, o.matrix); grass.setColorAt(n, tint.setHSL(0.24 + r() * 0.05, 0.62, 0.2 + r() * 0.12)); n++; }
      grass.count = n; grass.instanceMatrix.needsUpdate = true; if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    },
    turn(from, aim) { woods.open(from, aim); const p = at(from.x, from.y), g = man.group; g.position.set(p.x - Math.cos(aim) * man.toBall, height(from.x - Math.cos(aim) * man.toBall, from.y + Math.sin(aim) * man.toBall), p.z - Math.sin(aim) * man.toBall); g.rotation.y = -aim; },
    // Stands the golfer on a bobbing surfboard beside a ball in the water.
    surf(from, aim, t) {
      const g = man.group, board = prop("board").group, bob = Math.sin(t * 2.1) * 0.035, x = from.x - Math.cos(aim) * man.toBall, y = from.y + Math.sin(aim) * man.toBall, up = Math.max(floatAt(from.x, from.y), height(x, y)) + 0.05 + bob;
      board.visible = g.visible; board.position.set(x, up, -y); board.rotation.set(Math.sin(t * 1.7) * 0.03, Math.PI / 2 - aim, 0); g.position.y = up + 0.05;
    },
    aimAt(spot, from, putting) {
      target.visible = !!spot && !putting; line.count = 0;
      if (!spot) return;
      target.position.copy(new Vector3(spot.x, topAt(spot.x, spot.y) + 0.12, -spot.y)); target.scale.setScalar(clamp(Math.hypot(spot.x - from.x, spot.y - from.y) * 0.016, 0.5, 4.2));
      if (putting) { const d = Math.hypot(spot.x - from.x, spot.y - from.y), n = Math.min(40, Math.floor(d / 0.22)); for (let i = 0; i < n; i++) { const u = (i + 1) / n; o.position.copy(at(from.x + (spot.x - from.x) * u, from.y + (spot.y - from.y) * u, 0.045)); o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrix(); line.setMatrixAt(i, o.matrix); } line.count = n; line.instanceMatrix.needsUpdate = true; }
    },
    // The ball grows a little with distance so it can still be seen.
    ballAt(p, upTo, path) {
      ball.position.set(p.x, p.z + 0.03, -p.y); if (path) light(ball.position);
      if (path) { const n = Math.min(110, Math.floor(upTo / 2)), step = upTo / Math.max(1, n); for (let i = 0; i < n; i++) { const q = path[Math.floor(i * step)]; o.position.set(q.x, q.z + 0.03, -q.y); o.scale.setScalar(clamp(camera.position.distanceTo(o.position) * 0.0028, 0.006, 0.5) * (0.35 + 0.65 * i / n)); o.updateMatrix(); trail.setMatrixAt(i, o.matrix); } trail.count = n; trail.instanceMatrix.needsUpdate = true; }
    },
    showRead(from) { if (from) read.show(from); else read.hide(); },
    hideMan() { man.group.visible = false; }, pullFlag(out) { flag.pole.visible = flag.flag.visible = !out; },
    prop, putAway() { Object.values(props).forEach(p => { p.group.visible = false; }); },
    // Puts the golfer behind the wheel of a cart.
    seat(cart) { const c = cart.group, a = c.rotation.y, g = man.group; g.visible = true; g.position.set(c.position.x - 0.3 * Math.cos(a) + 0.24 * Math.sin(a), c.position.y - 0.12, c.position.z + 0.3 * Math.sin(a) + 0.24 * Math.cos(a)); g.rotation.set(0, a, 0); },
    // Stands the golfer at a spot, facing a direction (radians clockwise from the green).
    stand(x, y, facing, up = 0) { const g = man.group; g.visible = true; g.position.set(x, (up ? topAt(x, y) : height(x, y)) + up, -y); g.rotation.set(0, Math.PI / 2 - facing, 0); light(g.position); },
    splashAt(p) { splashAt = { t: 0, x: p.x, y: p.y, h: topAt(p.x, p.y) }; splash.visible = true; },
    view(kind, d, snap) {
      const { from, aim, p, heading } = d;
      if (kind !== "hello" && kind !== "act") fill.intensity = 0;
      if (kind === "address") { const putt = d.putting, back = putt ? 3.9 : 6.2, side = putt ? -0.35 : -0.5, x = from.x - Math.sin(aim) * back + Math.cos(aim) * side, y = from.y - Math.cos(aim) * back - Math.sin(aim) * side, base = floatAt(from.x, from.y); wantEye.set(x, Math.max(topAt(x, y) + 0.8, base + (putt ? 1.75 : 2.35)), -y); wantLook.set(from.x + Math.sin(aim) * (putt ? 5 : 40), putt ? base - 0.75 : base - 2.4 + (d.spot ? (height(d.spot.x, d.spot.y) - base) * 0.16 : 0), -(from.y + Math.cos(aim) * (putt ? 5 : 40))); }
      else if (kind === "flight") { const back = d.back, x = p.x - Math.sin(heading) * back, y = p.y - Math.cos(heading) * back; wantEye.set(x, topAt(x, y) + clamp(back * 0.3, 1.4, 5) + Math.max(0, p.z - height(p.x, p.y)) * 0.75, -y); wantLook.set(p.x, p.z, -p.y); }
      else if (kind === "hello") { const m = man.group.position, up = man.size, c = Math.cos(aim), s = Math.sin(aim), ahead = 1.15 - d.u * 0.5; wantEye.set(m.x + (c * 1.75 + s * ahead) * up, m.y + 1.62 * up, m.z + (s * 1.75 - c * ahead) * up); wantLook.set(m.x + c * 0.25 * up, m.y + 1.34 * up, m.z + s * 0.25 * up); fill.intensity = 2.2; fill.target.position.copy(m); fill.position.copy(wantEye); }
      else if (kind === "tour") { const u = d.u, y = -20 + (GREEN.y - 15) * u, x = centerAt(y) + 26 * Math.sin(u * 3); const ahead = Math.min(y + 75, GREEN.y); wantEye.set(x, Math.max(topAt(x, y), topAt(x, y + 25)) + 31 - 14 * u, -y); wantLook.set(centerAt(ahead), topAt(centerAt(ahead), ahead), -(y + 75)); }
      // Watches something from the front quarter: d.x, d.y, facing d.dir, from d.far yards away.
      else if (kind === "act") { const a = d.dir + (d.off ?? 0.6), x = d.x + Math.sin(a) * d.far, y = d.y + Math.cos(a) * d.far; wantEye.set(x, topAt(x, y) + (d.up ?? 1.7), -y); wantLook.set(d.x, topAt(d.x, d.y) + (d.mid ?? 1.15), -d.y); fill.intensity = 1.4; fill.target.position.copy(man.group.position); fill.position.copy(wantEye); }
      const k = snap ? 1 : 1 - Math.exp(-d.dt * (kind === "flight" ? 3.2 : 4.5)); eye.lerp(wantEye, k); look.lerp(wantLook, snap ? 1 : 1 - Math.exp(-d.dt * 7)); camera.position.copy(eye); camera.lookAt(look);
    },
    draw(t, dt) {
      water.tick(t); frog?.tick(t); read.tick(t); flag.tick(t, wind);
      if (splashAt) { splashAt.t += dt; for (let i = 0; i < 36; i++) { const a = i * 2.4, v = 1 + (i % 5) * 0.55, s = splashAt.t; o.position.set(splashAt.x + Math.cos(a) * v * s, splashAt.h + Math.max(-1, (3 + i % 7) * s - 5.4 * s * s), -splashAt.y + Math.sin(a) * v * s); o.scale.setScalar(1.6); o.updateMatrix(); splash.setMatrixAt(i, o.matrix); } splash.instanceMatrix.needsUpdate = true; if (splashAt.t > 1.6) { splashAt = null; splash.visible = false; } }
      ball.scale.setScalar(clamp(camera.position.distanceTo(ball.position) * 0.12, 1, 30));
      pointer.visible = camera.position.distanceTo(pointer.position) > 45;
      renderer.render(scene, camera);
      // Slower phones get a slightly softer picture instead of a jerky one.
      frames++; since += dt; if (since > 2) { if (frames / since < 36 && ratio > 1) { ratio = Math.max(1, ratio - 0.35); renderer.setPixelRatio(ratio); } frames = 0; since = 0; }
    },
    dispose() { scene.traverse(x => { x.geometry?.dispose(); [].concat(x.material || []).forEach(m => { m.map?.dispose(); m.dispose(); }); }); renderer.dispose(); renderer.forceContextLoss(); },
  };
}

// src/golf3d/scene.js
// Draws the hole, golfer and ball with Three.js. Ground position (x, y, up) becomes (x, up, -y).
import {
  ACESFilmicToneMapping, BackSide, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry,
  DataTexture, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, LinearFilter, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, RGBAFormat, RingGeometry, Scene, ShaderMaterial, SphereGeometry,
  SRGBColorSpace, Sprite, SpriteMaterial, TorusGeometry, Vector3, WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GREEN, HOLE, POND, TREES, bunkerIn, clamp, fairwayIn, greenIn, height, pondReach, seeded, slope, surfaceAt, teeIn } from "./hole";

const X0 = -130, X1 = 135, Y0 = -75, Y1 = 440, SKY = "#8fc1ea", HAZE = "#c3d8e4";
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
    data[k] = pack(Math.max(fairwayIn(x, y), teeIn(x, y))); data[k + 1] = pack(greenIn(x, y)); data[k + 2] = pack(bunkerIn(x, y)); data[k + 3] = 255 - shade[j * w + i] * 130;
  }
  const map = new DataTexture(data, w, h, RGBAFormat);
  map.minFilter = map.magFilter = LinearFilter; map.needsUpdate = true;
  return map;
}

function ground() {
  const nx = 200, ny = 390, geo = new PlaneGeometry(1, 1, nx, ny), pos = geo.attributes.position;
  for (let j = 0, i = 0; j <= ny; j++) for (let k = 0; k <= nx; k++, i++) { const x = X0 + (X1 - X0) * k / nx, y = Y1 - (Y1 - Y0) * j / ny; pos.setXYZ(i, x, height(x, y), -y); }
  geo.computeVertexNormals();
  const mat = new MeshStandardMaterial({ roughness: 0.95 });
  mat.onBeforeCompile = (s) => {
    s.uniforms.edges = { value: edgeMap() };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt=position;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vAt;uniform sampler2D edges;${NOISE}`)
      .replace("#include <color_fragment>", `
        vec2 g=vec2(vAt.x,-vAt.z);
        vec4 e=texture2D(edges,(g-vec2(${X0}.,${Y0}.))/vec2(${X1 - X0}.,${Y1 - Y0}.));
        vec3 d=(e.rgb*255.-128.)/16.;
        float fade=1.-smoothstep(25.,140.,length(vViewPosition)),fine=noise(g*22.)*.6+noise(g*55.)*.4,broad=noise(g*.12)*.6+noise(g*.5)*.4;
        d+=(noise(g*3.)-.5)*.35;
        vec3 rough=mix(vec3(.035,.10,.02),vec3(.075,.165,.03),broad)*(1.+(fine-.5)*.9*fade);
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
        col=mix(col,vec3(.10,.085,.05),1.-smoothstep(.05,.7,vAt.y+(noise(g*1.5)-.5)*.4));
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
  const group = new Group(), o = new Object3D(), c = new Color();
  [[true, pineShape()], [false, leafyShape()]].forEach(([pine, geo]) => {
    const list = TREES.filter(t => t.pine === pine), mesh = new InstancedMesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), list.length);
    list.forEach((t, i) => {
      o.position.set(t.x, t.base - 0.2, -t.y); o.rotation.set(0, t.turn, 0); const w = t.wide / (pine ? 0.2 : 0.3); o.scale.set(w, t.tall, w); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, pine ? c.setHSL(0.33, 0.1 * t.tint, 0.72 + t.tint * 0.28) : c.setHSL(0.13 + t.tint * 0.14, 0.45, 0.68 + t.tint * 0.2));
    });
    mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
  });
  return group;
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
  // Franconia-style ridges behind the green, hazier with distance.
  [[620, 95, "#5d8168", 3], [860, 175, "#7f9fae", 8], [1120, 255, "#a3bccb", 15]].forEach(([r, tall, color, seed]) => {
    const n = 180, p = []; const ridge = a => tall * (0.42 + 0.26 * Math.sin(a * 3 + seed) + 0.17 * Math.sin(a * 7 + seed * 2) + 0.07 * Math.sin(a * 17 + seed) + 0.03 * Math.sin(a * 41));
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2, q = (t, h) => [Math.sin(t) * r, h, -Math.cos(t) * r - 180]; p.push(...q(a, -30), ...q(b, -30), ...q(b, ridge(b)), ...q(a, -30), ...q(b, ridge(b)), ...q(a, ridge(a))); }
    const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(p), 3)); group.add(new Mesh(geo, new MeshBasicMaterial({ color, side: DoubleSide, fog: false })));
  });
  return group;
}

function pond() {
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
  const mesh = new Mesh(new PlaneGeometry(POND.a * 2.7, POND.b * 2.8).rotateX(-Math.PI / 2), mat); mesh.position.set(POND.x, 0, -POND.y);
  const extras = new Group(), rnd = seeded(9), reeds = [], pads = [];
  for (let i = 0; i < 900 && reeds.length < 260; i++) { const a = rnd() * 6.28, k = 1.02 + rnd() * 0.12, x = POND.x + Math.cos(a) * POND.a * k, y = POND.y + Math.sin(a) * POND.b * k, h = height(x, y); if (h < -0.4 || h > 0.5 || pondReach(x, y) > 1.2 || Math.abs(x) < 12 || noiseGap(a)) continue; reeds.push([x, y, h, 0.7 + rnd() * 0.9, rnd() * 6]); }
  for (let i = 0; i < 60; i++) { const a = rnd() * 6.28, k = 0.68 + rnd() * 0.2; pads.push([POND.x + Math.cos(a) * POND.a * k, POND.y + Math.sin(a) * POND.b * k, 0.25 + rnd() * 0.4, rnd() * 6]); }
  const o = new Object3D(), reed = mergeGeometries([paint(plain(new ConeGeometry(0.025, 1, 4)).translate(0, 0.5, 0), "#6d7f35", 0.3), paint(plain(new ConeGeometry(0.02, 0.8, 4)).rotateZ(0.2).translate(-0.08, 0.4, 0.05), "#7f8a3c", 0.3), paint(plain(new CapsuleGeometry(0.035, 0.16, 2, 6)).translate(0, 0.98, 0), "#5a3a20")]);
  const a = new InstancedMesh(reed, new MeshStandardMaterial({ vertexColors: true, roughness: 1 }), reeds.length);
  reeds.forEach(([x, y, h, s, r], i) => { o.position.set(x, h - 0.1, -y); o.rotation.set(0, r, 0); o.scale.setScalar(s); o.updateMatrix(); a.setMatrixAt(i, o.matrix); });
  const b = new InstancedMesh(new CircleGeometry(1, 14, 0.3, 5.7).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: "#3f7a35", roughness: 0.6 }), pads.length);
  pads.forEach(([x, y, s, r], i) => { o.position.set(x, 0.03, -y); o.rotation.set(0, r, 0); o.scale.setScalar(s); o.updateMatrix(); b.setMatrixAt(i, o.matrix); });
  extras.add(mesh, a, b);
  return { group: extras, tick: t => { mat.uniforms.time.value = t; } };
}
const noiseGap = a => Math.sin(a * 5) < -0.2;

// The hole's namesake, on a rock by the tee side of the pond.
function bullfrog() {
  const g = new Group(), skin = new MeshStandardMaterial({ color: "#5c8f2f", roughness: 0.55 }), ball = (r, x, y, z, m = skin, s = [1, 1, 1]) => { const b = new Mesh(new SphereGeometry(r, 14, 10), m); b.position.set(x, y, z); b.scale.set(...s); b.castShadow = true; g.add(b); return b; };
  ball(0.55, 0, -0.1, 0, new MeshStandardMaterial({ color: "#7b7d78", roughness: 1 }), [1.7, 0.6, 1.3]);
  ball(0.34, 0, 0.46, 0, skin, [1.1, 0.8, 1.25]); ball(0.26, 0, 0.62, 0.26, skin, [1.15, 0.75, 0.9]);
  const throat = ball(0.18, 0, 0.5, 0.4, new MeshStandardMaterial({ color: "#d9d17a" }));
  [-1, 1].forEach(s => { ball(0.085, s * 0.16, 0.83, 0.3); ball(0.05, s * 0.18, 0.86, 0.37, new MeshStandardMaterial({ color: "#111" })); ball(0.17, s * 0.36, 0.34, -0.1, skin, [0.7, 0.8, 1.5]); });
  g.position.copy(at(-7, 33.5)); g.position.y = 0.12; g.rotation.y = 0.25; g.scale.setScalar(1.15);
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

// Slope lines on the green, a yard apart: green is flat, yellow is a gentle slope, red is steep.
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

function golfer({ color, name, look }) {
  const g = new Group(), body = new Group(), chest = new Group(), hinge = new Group(), arms = new Group(), wrist = new Group();
  const m = (c, r = 0.8) => new MeshStandardMaterial({ color: c, roughness: r }), shirtColor = look.shirt || color, wide = look.build || 1, big = look.arms || 1, size = look.size || 1, shirt = m(shirtColor), skin = m(look.skin || "#d9a583", 0.7), pants = m("#e9e4d6"), dark = m("#20242c"), steel = new MeshStandardMaterial({ color: "#d5dade", metalness: 0.7, roughness: 0.3 });
  const add = (parent, geo, mat, x, y, z) => { const o = new Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  [-1, 1].forEach(s => { const bone = (a, b, wide) => { const o = add(body, new CapsuleGeometry(wide, a.distanceTo(b), 4, 12), pants, 0, 0, 0); o.position.copy(a).add(b).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), a.clone().sub(b).normalize()); }; const knee = new Vector3(0.09, 0.51, s * 0.18); bone(new Vector3(-0.09, 0.9, s * 0.1), knee, 0.1); bone(knee, new Vector3(-0.01, 0.12, s * 0.21), 0.078); add(body, new CapsuleGeometry(0.065, 0.19, 4, 8).rotateZ(Math.PI / 2), dark, 0.08, 0.06, s * 0.21); });
  add(body, new SphereGeometry(0.19, 16, 12), pants, -0.1, 0.95, 0).scale.set(0.95 * wide, 0.85, 1.05 * wide);
  chest.position.set(-0.09, 1.0, 0); add(chest, new CylinderGeometry(0.158, 0.162, 0.045, 18), dark, 0, 0.055, 0).scale.set(wide, 1, 1.14 * wide); chest.rotation.z = -0.36;
  add(chest, new CapsuleGeometry(0.17, 0.27, 6, 16), shirt, 0, 0.29, 0).scale.set(0.88 * wide, 1, 1.18 * wide);
  [-1, 1].forEach(s => add(chest, new SphereGeometry(0.08, 14, 12), look.sleeveless ? skin : shirt, 0, 0.46, s * 0.2 * wide).scale.setScalar(big > 1 ? 1.12 : 1));
  const back = new Mesh(new PlaneGeometry(0.31, 0.155), new MeshBasicMaterial({ map: label(name, shirtColor === "#ffffff" ? "#20242c" : "#ffffff"), transparent: true })); back.position.set(-0.158 * wide, 0.38, 0); back.rotation.y = -Math.PI / 2; chest.add(back);
  const head = new Group(); head.position.set(0.03, 0.68, 0); chest.add(head); add(chest, new CylinderGeometry(0.052, 0.06, 0.12, 10), skin, 0.01, 0.56, 0);
  modelHead({ add, head, m, skin, look, shirtColor });
  // The hinge swings; its down direction points at the hands and ball.
  hinge.position.set(0.14, 1.42, 0); hinge.rotation.z = 0.52; hinge.add(arms);
  [-1, 1].forEach(s => { const from = new Vector3(-0.06, 0.02, s * 0.19), to = new Vector3(0, -0.6, s * 0.03), len = from.distanceTo(to), limb = new Group(); limb.position.copy(from); limb.lookAt(to); arms.add(limb);
    add(limb, new CapsuleGeometry(0.057 * big, len * 0.42, 4, 8).rotateX(Math.PI / 2), look.sleeveless ? skin : shirt, 0, 0, len * 0.24); add(limb, new CapsuleGeometry(0.036 * (1 + (big - 1) * 0.6), len * 0.5, 4, 8).rotateX(Math.PI / 2), skin, 0, 0, len * 0.7); });
  add(arms, new SphereGeometry(0.058, 10, 8), m("#ffffff"), 0, -0.62, 0); wrist.position.y = -0.62; arms.add(wrist);
  const shaft = add(wrist, new CylinderGeometry(0.009, 0.007, 1, 6).translate(0, -0.5, 0), steel, 0, 0, 0), grip = add(wrist, new CylinderGeometry(0.016, 0.013, 0.26, 8), dark, 0, -0.05, 0);
  const wood = add(wrist, new SphereGeometry(0.065, 14, 10), dark, 0.03, 0, 0), iron = add(wrist, new CylinderGeometry(0.045, 0.045, 0.018, 12).rotateX(Math.PI / 2), steel, 0.03, 0, 0);
  wood.scale.set(1.25, 0.65, 0.9); iron.scale.set(1.1, 0.8, 1); void grip;
  g.add(body); body.add(chest, hinge);
  const reach = () => { // stretch the club to the ground, whatever the pose
    const y = 1.42 - 0.62 * Math.cos(0.52), len = (y - 0.05) / Math.cos(0.52); shaft.scale.y = len; wood.position.y = iron.position.y = -len; return 0.14 + Math.sin(0.52) * (0.62 + len);
  };
  const toBall = reach() * size + 0.03; g.scale.setScalar(size);
  return {
    group: g, toBall, size,
    greet(on) { head.rotation.z = on ? 0.42 : 0; },
    club(id) { const isWood = id === "DR" || id === "3W"; wood.visible = isWood; iron.visible = !isWood; },
    // turn: radians of the arms around the shoulders. Negative is the backswing, positive the follow-through.
    pose(turn, putt) {
      arms.rotation.x = turn; wrist.rotation.x = putt ? 0 : clamp(turn < 0 ? turn * 0.5 : turn * 0.36, -1.45, 0.95);
      chest.rotation.y = putt ? 0 : clamp(turn * -0.42, -0.95, 1.25) * -1; body.rotation.y = putt ? 0 : clamp(turn, -0.4, 2.2) * 0.22; head.rotation.y = -chest.rotation.y * (turn > 1.2 ? 0.2 : 0.95);
    },
  };
}

export function createScene(canvas, { team, name, look: style, wind }) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene(); scene.background = new Color(SKY); scene.fog = new Fog(HAZE, 170, 900);
  const camera = new PerspectiveCamera(52, 1, 0.1, 3000);
  scene.add(new HemisphereLight("#cfe4ff", "#5d6b3a", 1.35));
  const sun = new DirectionalLight("#fff0d2", 3.1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
  const fill = new DirectionalLight("#ffe9cf", 0); scene.add(fill, fill.target); // lights the golfer's face when they are introduced
  Object.assign(sun.shadow.camera, { near: 1, far: 260, left: -48, right: 48, top: 48, bottom: -48 }); scene.add(sun, sun.target);
  const water = pond(), frog = bullfrog(), flag = flagstick(team), man = golfer({ color: team, name, look: style });
  scene.add(ground(), forest(), skyAndHills(), water.group, frog.group, flag.group, man.group);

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
      const putt = clubId === "PT"; ball.position.copy(at(from.x, from.y, 0.03)); trail.count = 0; man.club(clubId); man.pose(0, putt); man.group.visible = true;
      this.turn(from, aim); light(ball.position); splash.visible = false;
      const r = seeded(Math.round(from.x * 31 + from.y * 7)); let n = 0;
      for (let i = 0; i < 9000 && n < 5200; i++) { const a = r() * 6.28, d = 0.35 + Math.sqrt(r()) * 13, x = from.x + Math.cos(a) * d, y = from.y + Math.sin(a) * d; const s = surfaceAt(x, y); if (s !== "rough") continue; o.position.copy(at(x, y, -0.015)); o.rotation.set((r() - 0.5) * 0.5, r() * 6.28, (r() - 0.5) * 0.5); o.scale.setScalar(0.7 + r() * 0.9); o.updateMatrix(); grass.setMatrixAt(n, o.matrix); grass.setColorAt(n, tint.setHSL(0.24 + r() * 0.05, 0.62, 0.2 + r() * 0.12)); n++; }
      grass.count = n; grass.instanceMatrix.needsUpdate = true; if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    },
    turn(from, aim) { const p = at(from.x, from.y), g = man.group; g.position.set(p.x - Math.cos(aim) * man.toBall, height(from.x - Math.cos(aim) * man.toBall, from.y + Math.sin(aim) * man.toBall), p.z - Math.sin(aim) * man.toBall); g.rotation.y = -aim; },
    aimAt(spot, from, putting) {
      target.visible = !!spot && !putting; line.count = 0;
      if (!spot) return;
      target.position.copy(surfaceAt(spot.x, spot.y) === "water" ? new Vector3(spot.x, 0.1, -spot.y) : at(spot.x, spot.y, 0.12)); target.scale.setScalar(clamp(Math.hypot(spot.x - from.x, spot.y - from.y) * 0.016, 0.5, 4.2));
      if (putting) { const d = Math.hypot(spot.x - from.x, spot.y - from.y), n = Math.min(40, Math.floor(d / 0.22)); for (let i = 0; i < n; i++) { const u = (i + 1) / n; o.position.copy(at(from.x + (spot.x - from.x) * u, from.y + (spot.y - from.y) * u, 0.045)); o.rotation.set(0, 0, 0); o.scale.setScalar(1); o.updateMatrix(); line.setMatrixAt(i, o.matrix); } line.count = n; line.instanceMatrix.needsUpdate = true; }
    },
    // The ball grows a little with distance so it can still be seen.
    ballAt(p, upTo, path) {
      ball.position.set(p.x, p.z + 0.03, -p.y); if (path) light(ball.position);
      if (path) { const n = Math.min(110, Math.floor(upTo / 2)), step = upTo / Math.max(1, n); for (let i = 0; i < n; i++) { const q = path[Math.floor(i * step)]; o.position.set(q.x, q.z + 0.03, -q.y); o.scale.setScalar(clamp(camera.position.distanceTo(o.position) * 0.0028, 0.006, 0.5) * (0.35 + 0.65 * i / n)); o.updateMatrix(); trail.setMatrixAt(i, o.matrix); } trail.count = n; trail.instanceMatrix.needsUpdate = true; }
    },
    showRead(from) { if (from) read.show(from); else read.hide(); },
    hideMan() { man.group.visible = false; }, pullFlag(out) { flag.pole.visible = flag.flag.visible = !out; },
    splashAt(p) { splashAt = { t: 0, x: p.x, y: p.y }; splash.visible = true; },
    view(kind, d, snap) {
      const { from, aim, p, heading } = d;
      if (kind !== "hello") fill.intensity = 0;
      if (kind === "address") { const putt = d.putting, back = putt ? 3.9 : 6.2, side = putt ? -0.35 : -0.5, x = from.x - Math.sin(aim) * back + Math.cos(aim) * side, y = from.y - Math.cos(aim) * back - Math.sin(aim) * side, base = height(from.x, from.y); wantEye.set(x, Math.max(height(x, y) + 0.8, base + (putt ? 1.75 : 2.35)), -y); wantLook.set(from.x + Math.sin(aim) * (putt ? 5 : 40), putt ? base - 0.75 : base - 2.4 + (d.spot ? (height(d.spot.x, d.spot.y) - base) * 0.16 : 0), -(from.y + Math.cos(aim) * (putt ? 5 : 40))); }
      else if (kind === "flight") { const back = d.back, x = p.x - Math.sin(heading) * back, y = p.y - Math.cos(heading) * back; wantEye.set(x, Math.max(height(x, y), 0) + clamp(back * 0.3, 1.4, 5) + Math.max(0, p.z - height(p.x, p.y)) * 0.75, -y); wantLook.set(p.x, p.z, -p.y); }
      else if (kind === "hello") { const m = man.group.position, up = man.size, c = Math.cos(aim), s = Math.sin(aim), ahead = 1.15 - d.u * 0.5; wantEye.set(m.x + (c * 1.75 + s * ahead) * up, m.y + 1.62 * up, m.z + (s * 1.75 - c * ahead) * up); wantLook.set(m.x + c * 0.25 * up, m.y + 1.34 * up, m.z + s * 0.25 * up); fill.intensity = 2.2; fill.target.position.copy(m); fill.position.copy(wantEye); }
      else if (kind === "tour") { const u = d.u, x = 30 * Math.sin(u * 3), y = -20 + 285 * u; wantEye.set(x, height(x, y) * 0.4 + 34 - 16 * u, -y); wantLook.set(GREEN.x * u, 3, -(y + 75)); }
      const k = snap ? 1 : 1 - Math.exp(-d.dt * (kind === "flight" ? 3.2 : 4.5)); eye.lerp(wantEye, k); look.lerp(wantLook, snap ? 1 : 1 - Math.exp(-d.dt * 7)); camera.position.copy(eye); camera.lookAt(look);
    },
    draw(t, dt) {
      water.tick(t); frog.tick(t); read.tick(t); flag.tick(t, wind);
      if (splashAt) { splashAt.t += dt; for (let i = 0; i < 36; i++) { const a = i * 2.4, v = 1 + (i % 5) * 0.55, s = splashAt.t; o.position.set(splashAt.x + Math.cos(a) * v * s, Math.max(-1, (3 + i % 7) * s - 5.4 * s * s), -splashAt.y + Math.sin(a) * v * s); o.scale.setScalar(1.6); o.updateMatrix(); splash.setMatrixAt(i, o.matrix); } splash.instanceMatrix.needsUpdate = true; if (splashAt.t > 1.6) { splashAt = null; splash.visible = false; } }
      ball.scale.setScalar(clamp(camera.position.distanceTo(ball.position) * 0.12, 1, 30));
      pointer.visible = camera.position.distanceTo(pointer.position) > 45;
      renderer.render(scene, camera);
      // Slower phones get a slightly softer picture instead of a jerky one.
      frames++; since += dt; if (since > 2) { if (frames / since < 36 && ratio > 1) { ratio = Math.max(1, ratio - 0.35); renderer.setPixelRatio(ratio); } frames = 0; since = 0; }
    },
    dispose() { scene.traverse(x => { x.geometry?.dispose(); [].concat(x.material || []).forEach(m => { m.map?.dispose(); m.dispose(); }); }); renderer.dispose(); renderer.forceContextLoss(); },
  };
}

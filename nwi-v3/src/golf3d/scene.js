// src/golf3d/scene.js
// Draws the hole, golfer and ball with Three.js. Ground position (x, y, up) becomes (x, up, -y).
import {
  ACESFilmicToneMapping, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry,
  DataTexture, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight, InstancedMesh, LinearFilter, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry, RGBAFormat, RingGeometry, Scene, ShaderMaterial, SphereGeometry,
  Sprite, SpriteMaterial, TorusGeometry, Vector3, WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { golfer } from "./golfer";
import { bareTrunks, buildings, bushShape, farTrees, forgetLeaves, leafMat, leafyShape, lighter, pineShape, roads } from "./scenery";
import { BOX, GREEN, HOLE, PONDS, STAKES, THEME, TREES, beyond, bunkerIn, centerAt, clamp, fairwayIn, floatAt, greenIn, greensIn, height, levelAt, pathAt, roofAt, pondOut, seeded, slope, surfaceAt, teeIn, topAt } from "./hole";

let X0, X1, Y0, Y1; // the ground drawn: the hole and a margin around it
const SKY = "#8fb9dc", HAZE = "#c2d3dc";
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
        vec3 rough=mix(${THEME.links ? "vec3(.15,.155,.05),vec3(.27,.225,.095)" : "vec3(.045,.085,.02),vec3(.095,.145,.036)"},broad)*(1.+(fine-.5)*.95*fade);
        float clump=noise(g*1.3)*.55+noise(g*4.1)*.45;rough*=.74+.52*clump;rough=mix(rough,vec3(.20,.175,.075),smoothstep(.62,.95,noise(g*.31+9.)*.7+clump*.3)*${THEME.links ? ".6" : ".32"});
        rough=mix(rough,vec3(.115,.078,.043)*(.7+.6*fine),(1.-smoothstep(.45,.92,e.a))*${THEME.links ? "0." : ".72"});
        float stripe=smoothstep(-.3,.3,sin((g.x+g.y*.18)*.62))*.62+smoothstep(-.3,.3,sin((g.y-g.x*.18)*.42))*.38;
        vec3 fair=mix(${THEME.links ? "vec3(.125,.19,.055),vec3(.155,.22,.066)" : "vec3(.082,.172,.034),vec3(.125,.225,.048)"},stripe)*(1.+(fine-.5)*.5*fade)*(.84+broad*.32);
        vec3 green=mix(vec3(.128,.262,.066),vec3(.152,.295,.078),smoothstep(-.3,.3,sin(g.x*1.5)))*(1.+(fine-.5)*.2*fade)*(.93+broad*.14);
        float rake=sin((g.x*.8+g.y)*13.+noise(g*.7)*7.)*.5+.5;vec3 sand=${THEME.flowers ? "vec3(.88,.85,.78)" : THEME.links ? "vec3(.68,.59,.42)" : "vec3(.76,.68,.52)"}*(.86+.12*noise(g*2.))*(1.-.13*rake*fade)*(1.+(fine-.5)*.22*fade);
        vec3 col=mix(rough,rough*1.45,smoothstep(-2.4,-1.9,d.r));
        col=mix(col,fair,smoothstep(-.12,.12,d.r));
        col=mix(col,mix(vec3(.082,.185,.036),vec3(.11,.22,.046),fine),smoothstep(-2.5,-2.2,d.g));
        col=mix(col,green,smoothstep(-.08,.08,d.g));
        col=mix(col,rough*.62,smoothstep(-.75,-.25,d.b));
        col=mix(col,sand*mix(.52,1.,smoothstep(.05,.9,d.b)),smoothstep(-.05,.06,d.b));
        col=mix(col,vec3(.27,.21,.14)*(.6+.8*noise(vec2(g.x+g.y,vAt.y*2.5)*.7)),smoothstep(.84,.66,vUp+(noise(g*.6)-.5)*.12)*step(d.r,-.5)*step(d.g,-1.)*step(d.b,-1.)*${THEME.sea && !THEME.links ? "1." : "0."});
        col=mix(col,vec3(.10,.085,.05),1.-smoothstep(.05,.7,vBank+(noise(g*1.5)-.5)*.4));
        diffuseColor.rgb=col*(.42+.58*smoothstep(.45,1.,e.a));`)
      // Blades and grains catch the light a little differently up close.
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal=normalize(normal+(vec3(noise(g*31.),noise(g*37.+5.),noise(g*29.+9.))-.5)*.75*fade*(1.-.75*smoothstep(-.1,.1,d.g))*(1.-.45*smoothstep(-.1,.1,d.r)));`);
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

function forest() {
  const group = new Group(), o = new Object3D(), c = new Color(), stand = [], ghosts = [], kinds = []; let hidden = [], stale = true;
  ["pine", "leafy", "bush"].forEach(kind => {
    const pine = kind === "pine", list = TREES.filter(t => (t.bush ? "bush" : t.pine ? "pine" : "leafy") === kind); if (!list.length) return; const shape = pine ? pineShape : kind === "bush" ? bushShape : leafyShape, geo = shape(), mesh = new InstancedMesh(geo, leafMat(pine), list.length), away = new InstancedMesh(lighter(shape), mesh.material, list.length); mesh.pine = pine; kinds.push(mesh, away);
    list.forEach((t, i) => {
      o.position.set(t.x, t.base - 0.2, -t.y); o.rotation.set(0, t.turn, 0); const w = t.wide / (pine ? 0.2 : 0.3); o.scale.set(w, t.tall, w); o.updateMatrix(); const s = { t, mesh, away, matrix: o.matrix.clone(), color: null, off: false }; stand.push(s);
      s.color = (pine && bareTrunks() ? c.setHSL(0.225 + t.tint * 0.04, 0.5, 0.2 + t.tint * 0.08) : pine ? c.setHSL(0.235 + t.tint * 0.05, 0.4, 0.23 + t.tint * 0.09) : t.bush ? (THEME.links ? (t.tint < 0.45 ? c.setHSL(0.13, 0.85, 0.42 + t.tint * 0.2) : c.setHSL(0.2, 0.4, 0.26 + t.tint * 0.08)) : t.tint < 0.75 ? c.setHSL(t.tint < 0.3 ? 0.93 : t.tint < 0.55 ? 0.89 : 0.98, 0.75, 0.62 + t.tint * 0.2) : c.setHSL(0.28, 0.4, 0.3)) : c.setHSL(0.205 + t.tint * 0.06, 0.52, 0.27 + t.tint * 0.12)).clone();
    });
    [mesh, away].forEach(m => { m.setColorAt(0, c); m.count = 0; m.frustumCulled = false; m.receiveShadow = true; group.add(m); }); mesh.castShadow = true;
    const ghost = new InstancedMesh(geo, leafMat(pine, { transparent: true, opacity: 0.2, alphaTest: 0.08, depthWrite: false }), list.length);
    ghost.count = 0; ghost.frustumCulled = false; ghost.setColorAt(0, c.set("#fff")); mesh.ghost = ghost; ghosts.push(ghost); group.add(ghost);
  });
  // Any tree between the camera and the golfer turns see-through: the ball stays in view, and so does what it could hit.
  let bare = false; // bare: hidden completely, not see-through
  const swap = (next, gone) => {
    if (gone === bare && next.length === hidden.length && next.every((s, i) => s === hidden[i])) return;
    hidden.forEach(s => { s.off = false; }); next.forEach(s => { s.off = true; }); stale = true; hidden = next; bare = gone;
    ghosts.forEach(g => { g.count = 0; }); if (!gone) next.forEach(s => { const g = s.mesh.ghost; g.setMatrixAt(g.count, s.matrix); g.setColorAt(g.count++, s.color); }); ghosts.forEach(g => { g.instanceMatrix.needsUpdate = true; g.instanceColor.needsUpdate = true; });
  };
  const open = (from, aim) => {
    const sin = Math.sin(aim), cos = Math.cos(aim); swap(stand.filter(({ t }) => { const dx = t.x - from.x, dy = t.y - from.y, along = clamp(dx * sin + dy * cos, -8, 3); return Math.hypot(dx - along * sin, dy - along * cos) < t.wide + 1.3; }), false);
  };
  // For scenes between shots: takes away every tree whose branches reach the space from the camera to the golfer.
  const clear = (eye, spot, hugged) => { const dx = spot.x - eye.x, dy = spot.y - eye.y, l = dx * dx + dy * dy || 1; swap(stand.filter(({ t }) => { const u = clamp(((t.x - eye.x) * dx + (t.y - eye.y) * dy) / l, 0, 1); return t === hugged || Math.hypot(t.x - eye.x - dx * u, t.y - eye.y - dy * u) < t.wide * 1.15 + 0.5; }), true); };
  // The hugged tree: a trunk that fits a pair of arms, with only the branches well above head height. A bush becomes a slim shrub.
  const huggable = (t, size) => {
    const s = stand.find(s => s.t === t), g = new Group(), y0 = t.base + (t.bush ? t.tall * 0.35 : 0), mat = leafMat(s.mesh.pine); mat.color.copy(s.color);
    const top = new Mesh(s.mesh.geometry.clone(), mat); top.receiveShadow = true; g.add(top);
    if (t.bush) { top.position.set(t.x, y0 - 0.1, -t.y); top.scale.set(size, 2.1 * size, size); top.castShadow = true; return g; }
    top.matrixAutoUpdate = false; top.matrix.copy(s.matrix); mat.clippingPlanes = [new Plane(new Vector3(0, 1, 0), -(y0 + 3.3))];
    const bark = rag(new CylinderGeometry(0.17 * size, 0.2 * size, 4.6, 14, 10), 0.022, 5), foot = new CylinderGeometry(0.2 * size, 0.33 * size, 0.4, 14), trunk = new MeshStandardMaterial({ color: t.pine ? "#5b4330" : "#8d8474", roughness: 1, flatShading: true });
    [[bark, 2.2], [foot, 0.1]].forEach(([geo, up]) => { const o = new Mesh(geo, trunk); o.position.set(t.x, y0 + up, -t.y); o.castShadow = o.receiveShadow = true; g.add(o); }); return g;
  };
  // Picks which trees to draw: full detail near the ball or the camera, the light version further off, and none that are out of view.
  // Runs only once the camera has moved a little. Returns true when it changed something.
  const was = { x: 1e9, y: 0, z: 0, a: 0 }, ahead = new Vector3();
  const arrange = (camera, ball) => {
    const e = camera.position; camera.getWorldDirection(ahead); const flat = Math.hypot(ahead.x, ahead.z), a = Math.atan2(ahead.x, ahead.z), all = flat < 0.75, moved = Math.hypot(e.x - was.x, e.y - was.y, e.z - was.z) > 2.5 || Math.abs(Math.sin((a - was.a) / 2)) > 0.02; if (!moved && !stale) return false;
    Object.assign(was, { x: e.x, y: e.y, z: e.z, a }); stale = false; const ux = ahead.x / (flat || 1), uz = ahead.z / (flat || 1), wide = Math.tan(camera.fov * Math.PI / 360) * camera.aspect / Math.max(0.6, flat) * 1.08; kinds.forEach(m => { m.count = 0; });
    stand.forEach(s => {
      if (s.off) return; const dx = s.t.x - e.x, dz = -s.t.y - e.z, close = Math.min(Math.hypot(dx, dz, e.y - s.t.base), Math.hypot(s.t.x - ball.x, -s.t.y - ball.z)) < 75, on = dx * ux + dz * uz; if (!close && !all && (on < -8 || Math.abs(dx * uz - dz * ux) > Math.max(0, on) * wide + 14)) return;
      const m = close ? s.mesh : s.away; m.setMatrixAt(m.count, s.matrix); m.setColorAt(m.count++, s.color);
    });
    kinds.forEach(m => { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; }); return true;
  };
  return { group, open, clear, huggable, arrange };
}

function skyAndHills() {
  const group = new Group();
  group.add(new Mesh(new SphereGeometry(1500, 24, 14), new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, uniforms: { sun: { value: new Vector3(-0.55, 0.62, -0.35).normalize() } },
    vertexShader: "varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `varying vec3 d;uniform vec3 sun;${NOISE}
      float cloud(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*noise(p);p=p*2.1+3.7;a*=.5;}return v;}
      void main(){vec3 n=normalize(d);float u=max(n.y,0.);
      vec3 c=mix(vec3(.76,.84,.89),vec3(.17,.39,.70),pow(u,.5));
      c+=vec3(1.,.85,.6)*(pow(max(dot(n,sun),0.),350.)*1.6+pow(max(dot(n,sun),0.),10.)*.16);
      vec2 q=n.xz/(u+.16)*1.3+7.;float a=cloud(q),k=smoothstep(.47,.74,a)*smoothstep(.015,.16,u),lit=clamp((a-cloud(q+vec2(-.16,-.1)))*3.2+.55,0.,1.);
      gl_FragColor=vec4(mix(c,mix(vec3(.66,.71,.77),vec3(1.,.985,.96),lit),k*.92),1.);}`,
  })));
  if (THEME.sea) return group;
  // Ridges behind the green, hazier with distance: mountains or low hills.
  [[620, 95, "#4c6540", 3, 0.3], [860, 175, "#4a6458", 8, 0.56], [1120, 255, "#5d7787", 15, 0.76]].forEach(([r, tall, color, seed, haze]) => {
    const n = 900, p = [], ridge = a => (THEME.ridges ? 1 : 0.3) * tall * (0.42 + 0.26 * Math.sin(a * 3 + seed) + 0.17 * Math.sin(a * 7 + seed * 2) + 0.07 * Math.sin(a * 17 + seed) + 0.03 * Math.sin(a * 41)) + (seed === 3 ? 5 : 3) * Math.abs(Math.sin(a * 173 + seed) * Math.sin(a * 97));
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2, q = (t, h) => [Math.sin(t) * r, h, -Math.cos(t) * r - 180]; p.push(...q(a, -30), ...q(b, -30), ...q(b, ridge(b)), ...q(a, -30), ...q(b, ridge(b)), ...q(a, ridge(a))); }
    const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(p), 3));
    group.add(new Mesh(geo, new ShaderMaterial({ side: DoubleSide, uniforms: { tone: { value: new Color(color) }, air: { value: new Color(HAZE) }, haze: { value: haze } }, vertexShader: "varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: `varying vec3 w;uniform vec3 tone;uniform vec3 air;uniform float haze;${NOISE}
        void main(){vec2 p=vec2(atan(w.x,-w.z-180.)*${r}.,w.y);float a=noise(p*vec2(.02,.035))*.55+noise(p*vec2(.16,.24))*.45;vec3 c=tone*(.55+.85*a);
        gl_FragColor=vec4(mix(c,air,clamp(haze+.3*(1.-smoothstep(-10.,${(tall * 0.7).toFixed(0)}.,w.y)),0.,.93)),1.);
        #include <colorspace_fragment>
        }` })));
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
  const group = new Group(), { spots, nx, ny, trees } = beyond(), pos = new Float32Array(spots.length * 3), col = new Float32Array(spots.length * 3), index = [], c = new Color();
  const paints = { rough: THEME.links ? "#7f8048" : "#54692f", wood: "#34482a", fairway: "#6f8c3d", green: "#7fa24c", water: "#4a6f86" };
  spots.forEach(([x, y, h, kind], i) => { pos.set([x, h, -y], i * 3); c.set(paints[kind]); col.set([c.r, c.g, c.b], i * 3); });
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i; index.push(a, a + 1, a + nx + 1, a, a + nx + 1, a + nx); }
  const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(pos, 3)); geo.setAttribute("color", new BufferAttribute(col, 3)); geo.setIndex(index); geo.computeVertexNormals(); const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 1 }); group.add(new Mesh(geo, mat));
  mat.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vG;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvG=position.xz;"); s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vG;${NOISE}`).replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb*=.62+.5*noise(vG*.09)+.28*noise(vG*.7);"); };
  if (trees.length) group.add(farTrees(trees));
  return group;
}
// The cart path: a ribbon beside the hole from the tee to the green.
function cartPath() {
  const pos = [], end = GREEN.y - 4; let last = null;
  for (let y = -8; y <= end; y += 2) { const x = pathAt(y); if (pondOut(x, y) < 3) { last = null; continue; } const row = [-1.15, 1.15].map(s => [x + s, height(x + s, y) + 0.07, -y]); if (last) pos.push(...last[0], ...last[1], ...row[1], ...last[0], ...row[1], ...row[0]); last = row; }
  const geo = new BufferGeometry(); geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3)); geo.computeVertexNormals();
  const mesh = new Mesh(geo, new MeshStandardMaterial({ color: "#a9a498", roughness: 1, side: DoubleSide })); mesh.receiveShadow = true; return mesh;
}
// White stakes mark out of bounds.
function stakes() {
  const mesh = new InstancedMesh(new CylinderGeometry(0.05, 0.05, 1.3, 6).translate(0, 0.55, 0), new MeshStandardMaterial({ color: "#ffffff", roughness: 0.6, emissive: "#3a3a3a" }), Math.max(1, STAKES.length)), o = new Object3D();
  STAKES.forEach((s, i) => { o.position.copy(at(s.x, s.y)); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); }); mesh.count = STAKES.length; mesh.frustumCulled = false; return mesh;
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

// How sharp to draw, learned on this device and kept until the app is closed. DOTS is the most dots drawn at full sharpness.
const DOTS = 1200000, FINE = "nwi_golf_sharpness"; let sharp = 1, trial = null, settled = false; // trial: a softer picture being tried, to see if it helps
try { sharp = clamp(Number(sessionStorage.getItem(FINE)) || 1, 0.7, 1); } catch (e) { /* storage is blocked */ }

export function createScene(canvas, { team, badge, name, look: style, wind }) {
  X0 = Math.round(BOX.x0 - 30); X1 = Math.round(BOX.x1 + 30); Y0 = Math.round(BOX.y0 - 30); Y1 = Math.round(BOX.y1 + 35);
  const renderer = new WebGLRenderer({ canvas, antialias: sharp > 0.7, powerPreference: "high-performance" });
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12; renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; renderer.shadowMap.autoUpdate = false; // drawn again only when something moves
  const scene = new Scene(); scene.background = new Color(SKY); scene.fog = new Fog(HAZE, 170, 900);
  const camera = new PerspectiveCamera(52, 1, 0.1, 3000);
  scene.add(new HemisphereLight("#c4dcff", "#6b6a45", 1.25));
  const sun = new DirectionalLight("#ffedcb", 3.5); sun.castShadow = true; { const fine = sharp > 0.8 ? 2048 : 1024; sun.shadow.mapSize.set(fine, fine); } sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.05;
  const fill = new DirectionalLight("#ffe9cf", 0); scene.add(fill, fill.target); // lights the golfer's face when they are introduced
  Object.assign(sun.shadow.camera, { near: 1, far: 260, left: -48, right: 48, top: 48, bottom: -48 }); scene.add(sun, sun.target);
  const woods = forest(), water = ponds(), frog = HOLE.frog ? bullfrog() : null, flag = flagstick(team), man = golfer({ color: team, badge, name, look: style });
  scene.add(ground(), distance(), buildings(), roads(), stakes(), woods.group, skyAndHills(), cartPath(), water.group, flag.group, man.group); if (frog) scene.add(frog.group);
  // Made the first time they are needed: the drinks cart, the player's own cart, a goose and a surfboard.
  const props = {}, prop = (kind) => { if (!props[kind]) { props[kind] = kind === "girl" ? golfCart({ drinks: true, paintColor: "#f4a7c3", driver: golfer({ color: "#ff5c9e", name: "", look: { female: true, face: "heart", hair: "long", hairColor: "#c9a24e", skin: "#e8b797", shirt: "#ff5c9e", hat: "cap", hatColor: "#ffffff", build: 0.86, size: 0.94 } }) }) : kind === "cart" ? golfCart({ paintColor: "#f4f4ef" }) : kind === "goose" ? goose() : { group: new Mesh(new SphereGeometry(1, 20, 8).scale(1.15, 0.05, 0.3), new MeshStandardMaterial({ color: "#ffd23d", roughness: 0.3 })) }; scene.add(props[kind].group); } return props[kind]; };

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

  const o = new Object3D(), tint = new Color(), look = new Vector3(), eye = new Vector3(), wantEye = new Vector3(), wantLook = new Vector3(), spot2 = new Vector3();
  let splashAt = null, frames = 0, since = 0, wide = 1, high = 1, still = false, odd = false, shade = 3, early = 90; // early frames are slow on any device; shade counts frames that still need fresh shadows
  const size = () => { const most = Math.min(window.devicePixelRatio || 1, 2); renderer.setPixelRatio(Math.min(most, Math.sqrt(DOTS / (wide * high))) * sharp); renderer.setSize(wide, high, false); };
  const light = (p) => { shade = 2; sun.target.position.copy(p); sun.position.copy(p).add(new Vector3(-0.55, 0.62, -0.35).normalize().multiplyScalar(120)); };

  // How far back the camera can go from a spot before a building is in the way.
  const roomBehind = (p, dir, want) => { for (let r = 1; r <= want; r += 0.4) if (roofAt(p.x - Math.sin(dir) * r, p.y - Math.cos(dir) * r, 0.7) > -Infinity) return Math.max(1.9, r - 0.4); return want; };
  return {
    camera, man,
    resize(w, h) { wide = Math.max(1, w); high = Math.max(1, h); size(); shade = 3; camera.aspect = w / h; camera.fov = w / h < 0.8 ? 58 : 46; camera.updateProjectionMatrix(); },
    place(from, aim, clubId) {
      const putt = clubId === "PT"; ball.position.set(from.x, floatAt(from.x, from.y) + 0.03, -from.y); trail.count = 0; man.act(); man.group.rotation.set(0, 0, 0); man.club(clubId); man.pose(0, putt); this.putAway(); man.group.visible = true;
      this.turn(from, aim); light(ball.position); splash.visible = false;
      const r = seeded(Math.round(from.x * 31 + from.y * 7)); let n = 0;
      for (let i = 0; i < 9000 && n < 5200; i++) { const a = r() * 6.28, d = 0.35 + Math.sqrt(r()) * 13, x = from.x + Math.cos(a) * d, y = from.y + Math.sin(a) * d; const s = surfaceAt(x, y); if (s !== "rough") continue; o.position.copy(at(x, y, -0.015)); o.rotation.set((r() - 0.5) * 0.5, r() * 6.28, (r() - 0.5) * 0.5); o.scale.setScalar(0.7 + r() * 0.9); o.updateMatrix(); grass.setMatrixAt(n, o.matrix); grass.setColorAt(n, tint.setHSL(0.19 + r() * 0.07, 0.5, 0.17 + r() * 0.13)); n++; }
      grass.count = n; grass.instanceMatrix.needsUpdate = true; if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    },
    turn(from, aim) { shade = 2; woods.open(from, aim); const p = at(from.x, from.y), g = man.group, off = man.toBall * man.hand; g.position.set(p.x - Math.cos(aim) * off, height(from.x - Math.cos(aim) * off, from.y + Math.sin(aim) * off), p.z - Math.sin(aim) * off); g.rotation.y = -aim + (man.hand < 0 ? Math.PI : 0); },
    // Stands the golfer on a bobbing surfboard beside a ball in the water.
    surf(from, aim, t) {
      const g = man.group, board = prop("board").group, bob = Math.sin(t * 2.1) * 0.035, x = from.x - Math.cos(aim) * man.toBall * man.hand, y = from.y + Math.sin(aim) * man.toBall * man.hand, up = Math.max(floatAt(from.x, from.y), height(x, y)) + 0.05 + bob;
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
    // Swaps a tree for one the golfer can get their arms around.
    hug(tree) { renderer.localClippingEnabled = true; if (props.tree) scene.remove(props.tree.group); props.tree = { group: woods.huggable(tree, man.size), tree }; scene.add(props.tree.group); },
    // Puts the golfer behind the wheel of a cart.
    seat(cart) { const c = cart.group, a = c.rotation.y, g = man.group; g.visible = true; g.position.set(c.position.x - 0.3 * Math.cos(a) + 0.24 * Math.sin(a), c.position.y - 0.12, c.position.z + 0.3 * Math.sin(a) + 0.24 * Math.cos(a)); g.rotation.set(0, a, 0); },
    // Stands the golfer at a spot, facing a direction (radians clockwise from the green).
    stand(x, y, facing, up = 0) { const g = man.group; g.visible = true; g.position.set(x, (up ? topAt(x, y) : height(x, y)) + up, -y); g.rotation.set(0, Math.PI / 2 - facing, 0); light(g.position); },
    splashAt(p) { splashAt = { t: 0, x: p.x, y: p.y, h: topAt(p.x, p.y) }; splash.visible = true; },
    view(kind, d, snap) {
      const { from, aim, p, heading } = d, over = (x, y) => Math.max(topAt(x, y), kind === "act" ? -Infinity : roofAt(x, y));
      if (kind !== "hello" && kind !== "act") fill.intensity = 0;
      if (kind === "address") { const putt = d.putting, want = putt ? 3.9 : 6.2, side = (putt ? -0.35 : -0.5) * man.hand, back = roomBehind(from, aim, want), x = from.x - Math.sin(aim) * back + Math.cos(aim) * side, y = from.y - Math.cos(aim) * back - Math.sin(aim) * side, base = floatAt(from.x, from.y); wantEye.set(x, Math.max(topAt(x, y) + 0.8, base + (putt ? 1.75 : 2.35)), -y); wantLook.set(from.x + Math.sin(aim) * (putt ? 5 : 40), putt ? base - 0.75 : base - 2.4 + (d.spot ? (height(d.spot.x, d.spot.y) - base) * 0.16 : 0), -(from.y + Math.cos(aim) * (putt ? 5 : 40))); }
      else if (kind === "flight") { const back = d.back, x = p.x - Math.sin(heading) * back, y = p.y - Math.cos(heading) * back; wantEye.set(x, over(x, y) + clamp(back * 0.3, 1.4, 5) + Math.max(0, p.z - height(p.x, p.y)) * 0.75, -y); wantLook.set(p.x, p.z, -p.y); }
      else if (kind === "hello") { const m = man.group.position, up = man.size, c = Math.cos(aim), s = Math.sin(aim), h = man.hand, ahead = 1.15 - d.u * 0.5; wantEye.set(m.x + (c * 1.75 * h + s * ahead) * up, m.y + 1.62 * up, m.z + (s * 1.75 * h - c * ahead) * up); wantLook.set(m.x + c * 0.25 * h * up, m.y + 1.34 * up, m.z + s * 0.25 * h * up); fill.intensity = 2.2; fill.target.position.copy(m); fill.position.copy(wantEye); }
      else if (kind === "tour") { const u = d.u, y = -20 + (GREEN.y - 15) * u, x = centerAt(y) + 26 * Math.sin(u * 3); const ahead = Math.min(y + 75, GREEN.y); wantEye.set(x, Math.max(over(x, y), topAt(x, y + 25)) + 31 - 14 * u, -y); wantLook.set(centerAt(ahead), topAt(centerAt(ahead), ahead), -(y + 75)); }
      // Fly over: circles a spot on the ground (x, y) from d.far yards away, tilted d.tilt above the horizon.
      else if (kind === "fly") { const flat = Math.cos(d.tilt) * d.far, x = d.x - Math.sin(d.dir) * flat, y = d.y - Math.cos(d.dir) * flat, g = topAt(d.x, d.y); wantEye.set(x, Math.max(g + Math.sin(d.tilt) * d.far, over(x, y) + 3), -y); wantLook.set(d.x, g, -d.y); light(look); }
      // Watches something from the front quarter: d.x, d.y, facing d.dir, from d.far yards away.
      else if (kind === "act") { const a = d.dir + (d.off ?? 0.6), far = roomBehind(d, a + Math.PI, d.far), x = d.x + Math.sin(a) * far, y = d.y + Math.cos(a) * far; wantEye.set(x, topAt(x, y) + (d.up ?? 1.7), -y); wantLook.set(d.x, topAt(d.x, d.y) + (d.mid ?? 1.15), -d.y); fill.intensity = 1.4; fill.target.position.copy(man.group.position); fill.position.copy(wantEye); woods.clear({ x, y }, d, props.tree?.group.visible ? props.tree.tree : null); }
      const k = snap ? 1 : 1 - Math.exp(-d.dt * (kind === "flight" ? 3.2 : kind === "fly" ? 7 : 4.5)); eye.lerp(wantEye, k); look.lerp(wantLook, snap ? 1 : 1 - Math.exp(-d.dt * 7)); camera.position.copy(eye); camera.lookAt(look);
    },
    // Clears the haze for the fly over, and brings it back.
    fly(on) { scene.fog.near = on ? 500 : 170; scene.fog.far = on ? 1800 : 900; if (!on) light(ball.position); },
    // Where a spot on the ground lands on the screen, from 0 to 1 each way. null when it's behind the camera.
    spotOn(x, y, up) { spot2.copy(at(x, y, up)).project(camera); return spot2.z > 1 ? null : { x: (spot2.x + 1) / 2, y: (1 - spot2.y) / 2 }; },
    draw(t, dt) {
      water.tick(t); frog?.tick(t); read.tick(t); flag.tick(t, wind);
      if (splashAt) { splashAt.t += dt; for (let i = 0; i < 36; i++) { const a = i * 2.4, v = 1 + (i % 5) * 0.55, s = splashAt.t; o.position.set(splashAt.x + Math.cos(a) * v * s, splashAt.h + Math.max(-1, (3 + i % 7) * s - 5.4 * s * s), -splashAt.y + Math.sin(a) * v * s); o.scale.setScalar(1.6); o.updateMatrix(); splash.setMatrixAt(i, o.matrix); } splash.instanceMatrix.needsUpdate = true; if (splashAt.t > 1.6) { splashAt = null; splash.visible = false; } }
      ball.scale.setScalar(clamp(camera.position.distanceTo(ball.position) * 0.12, 1, 30));
      pointer.visible = camera.position.distanceTo(pointer.position) > 45;
      if (woods.arrange(camera, ball.position)) shade = Math.max(shade, 1);
      odd = !odd; renderer.shadowMap.needsUpdate = shade > 0 || (!still && odd); if (shade) shade--; // moving shadows are redrawn every other frame
      renderer.render(scene, camera);
    },
    // Told how long each frame took. A slower phone or laptop gets a slightly softer picture, but only if that makes it smoother.
    pace(ms, calm) {
      if (calm !== still) { still = calm; frames = since = 0; shade = 2; } if (early > 0) { early--; return; } if (calm || settled || ms > 400) return;
      frames++; since += ms; if (since < 1000) return; const each = since / frames; frames = since = 0;
      const set = (to) => { sharp = to; size(); shade = 2; try { sessionStorage.setItem(FINE, sharp.toFixed(2)); } catch (e) { /* storage is blocked */ } };
      if (trial && each > trial.each * 0.92) { set(trial.sharp); settled = true; return; }
      trial = null; if (each > 26 && sharp > 0.7) { trial = { each, sharp }; set(Math.max(0.7, sharp * 0.84)); }
    },
    dispose() { forgetLeaves(); scene.traverse(x => { x.geometry?.dispose(); [].concat(x.material || []).forEach(m => { m.map?.dispose(); m.dispose(); }); }); renderer.dispose(); renderer.forceContextLoss(); },
  };
}

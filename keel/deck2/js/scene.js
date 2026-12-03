/* keel deck2: the one continuous 3D scene. Globals: THREE (js/three.bundle.js), DECK (js/data.js). */
(function () {
'use strict';
const T = THREE, qs = new URLSearchParams(location.search), STILL = qs.has('still'), LITE = qs.has('lite');
const canvas = document.getElementById('gl');
const renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
let PR = STILL || LITE ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
renderer.setPixelRatio(PR);
renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
const BG = 0x070709, FOG = 0.032;
const scene = new T.Scene(); scene.background = new T.Color(BG); scene.fog = new T.FogExp2(BG, FOG);
const camera = new T.PerspectiveCamera(30, 16 / 9, 0.1, 400);

/* ---------- light: neutral softboxes, a copper side and a blue side ---------- */
const COPPER = 0xffa066, BLUE = 0x7fa6ff, GREEN = 0x4be39a;
(function env() {
  const es = new T.Scene(); es.background = new T.Color(0x000000);
  const panel = (c, k, w, h, p) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(p[0], p[1], p[2]); m.lookAt(0, 0, 0); es.add(m); };
  panel(0xffffff, 9, 16, 1.4, [0, 11, 1]); panel(0xffffff, 4, 1.2, 9, [-4, 7, -10]); panel(0xf3f5ff, 2.4, 6, 5, [3, 5, 12]);
  panel(COPPER, 5, 6, 2.2, [-11, 3.5, 3]); panel(BLUE, 3.2, 6, 2.0, [11, 3.2, -5]); panel(COPPER, 2, 3, 0.8, [7, 1, -11]);
  const pm = new T.PMREMGenerator(renderer); scene.environment = pm.fromScene(es, 0.03).texture; scene.environmentIntensity = 0.8; pm.dispose();
})();
T.RectAreaLightUniformsLib.init();
function point(c, k, p, d) { const l = new T.PointLight(c, k, d, 2); l.position.set(p[0], p[1], p[2]); scene.add(l); return l; }
/* area lights are the expensive ones: three in the full look, one with ?lite=1; the rest are point lights */
function area(c, k, w, h, p, at, keep) { if (LITE && !keep) return point(c, k * w * h * 0.55, p, 45); const l = new T.RectAreaLight(c, k, w, h); l.position.set(p[0], p[1], p[2]); l.lookAt(at[0], at[1], at[2]); scene.add(l); return l; }
area(0xffffff, 4.2, 14, 6, [1, 10, 5], [3, 0, -3], true); area(COPPER, 6, 9, 4, [-9, 5, 7], [1, 1, 0]); area(0xffffff, 3.2, 12, 6, [10, 9, 19], [11, 0, 12]);
point(0xffffff, 190, [-7, 8, -6], 40); point(BLUE, 150, [14, 6, -10], 40);
point(COPPER, 120, [0, 4.5, 19], 34); point(BLUE, 60, [26, 5, 7], 34);
point(COPPER, 70, [20, 3.2, 35.5], 30); point(BLUE, 45, [31, 3.5, 27], 30); point(0xffffff, 40, [25, 6, 33], 30);

/* ---------- materials ---------- */
const M = {
  rail: new T.MeshPhysicalMaterial({ color: 0x0b0b0e, metalness: 1, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.2, side: T.DoubleSide }),
  edge: new T.MeshStandardMaterial({ color: 0x8e9199, metalness: 1, roughness: 0.34, side: T.DoubleSide }),
  metal: new T.MeshStandardMaterial({ color: 0xc2c5cc, metalness: 0.8, roughness: 0.4 }),
  silver: new T.MeshStandardMaterial({ color: 0xd2d5dc, metalness: 0.72, roughness: 0.38, side: T.DoubleSide }),
  lit: new T.MeshStandardMaterial({ color: 0xc4d8ff, emissive: 0xaecbff, emissiveIntensity: 0.6, roughness: 0.3 }),
  slit: new T.MeshStandardMaterial({ color: 0xc4d8ff, emissive: 0xaecbff, emissiveIntensity: 1.5, roughness: 0.3 }),
  dark: new T.MeshStandardMaterial({ color: 0x0c0d10, metalness: 1, roughness: 0.45 }),
  glass: new T.MeshPhysicalMaterial({ color: 0x0e1014, metalness: 0.85, roughness: 0.06, transparent: true, opacity: 0.55, envMapIntensity: 1.6, clearcoat: 1, side: T.DoubleSide, depthWrite: false }),
  plate: new T.MeshPhysicalMaterial({ color: 0x12141a, metalness: 0.9, roughness: 0.1, envMapIntensity: 1.5, clearcoat: 1 }),
  copper: new T.MeshStandardMaterial({ color: 0xcf8a5a, metalness: 1, roughness: 0.3, emissive: 0x3a1708, emissiveIntensity: 0.7, side: T.DoubleSide }),
  hot: new T.MeshStandardMaterial({ color: 0xffb27a, emissive: 0xff9a5a, emissiveIntensity: 1.6, roughness: 0.4 }),
  cube: new T.MeshStandardMaterial({ color: 0xc4d8ff, emissive: 0xaecbff, emissiveIntensity: 2.1, roughness: 0.25, metalness: 0.1 }),
  cold: new T.MeshStandardMaterial({ color: 0x66728a, emissive: 0x5b6d92, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.4 }),
  mem: new T.MeshStandardMaterial({ color: 0x1b2233, emissive: 0x6f95e6, emissiveIntensity: 0.55, roughness: 0.4 }),
  memHot: new T.MeshStandardMaterial({ color: 0x3a2416, emissive: 0xff9a5a, emissiveIntensity: 1.3, roughness: 0.4 }),
  keel: new T.MeshStandardMaterial({ color: 0x0f2a1e, emissive: GREEN, emissiveIntensity: 0.85, roughness: 0.35, metalness: 0.2 }),
};
const V = (x, y, z) => new T.Vector3(x, y, z);
const add = (geo, mat, p, parent) => { const m = new T.Mesh(geo, mat); if (p) m.position.set(p[0], p[1], p[2]); (parent || scene).add(m); return m; };
class Sub extends T.Curve { constructor(c, a, b) { super(); this.c = c; this.a = a; this.b = b; } getPoint(t, o) { return this.c.getPointAt(this.a + (this.b - this.a) * t, o); } }

/* ---------- rails ---------- */
function ribbon(curve, w, h, segs, off, dy) {
  off = off || 0; dy = dy || 0;
  const pos = [], nor = [], idx = [], up = V(0, 1, 0), P = V(), Tn = V(), S = V(), U = V();
  const faces = [[[-1, 1], [1, 1], [0, 1]], [[1, -1], [-1, -1], [0, -1]], [[-1, -1], [-1, 1], [-1, 0]], [[1, 1], [1, -1], [1, 0]]];
  for (let f = 0; f < 4; f++) {
    const base = pos.length / 3;
    for (let i = 0; i <= segs; i++) {
      const u = i / segs; curve.getPointAt(u, P); curve.getTangentAt(u, Tn); S.crossVectors(Tn, up).normalize(); U.crossVectors(S, Tn).normalize();
      P.addScaledVector(S, off).addScaledVector(U, dy);
      for (const c of [faces[f][0], faces[f][1]]) {
        pos.push(P.x + S.x * c[0] * w / 2 + U.x * c[1] * h / 2, P.y + S.y * c[0] * w / 2 + U.y * c[1] * h / 2, P.z + S.z * c[0] * w / 2 + U.z * c[1] * h / 2);
        const n = faces[f][2]; nor.push(S.x * n[0] + U.x * n[1], S.y * n[0] + U.y * n[1], S.z * n[0] + U.z * n[1]);
      }
    }
    for (let i = 0; i < segs; i++) { const a = base + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
const RW = 0.62, RH = 0.1, H = 1.3;
function posts(curve, every, drop) { const L = curve.getLength(), n = Math.max(1, Math.round(L / every)), P = V(); for (let i = 0; i <= n; i++) { curve.getPointAt(Math.min(0.999, (i + 0.5) / (n + 1)), P); const hh = P.y - (drop || RH / 2); add(new T.BoxGeometry(0.1, hh, 0.1), M.dark, [P.x, hh / 2, P.z]); } }
function rail(curve, segs, every) {
  add(ribbon(curve, RW, RH, segs), M.rail);
  add(ribbon(curve, 0.045, 0.05, segs, RW / 2 - 0.03, RH / 2 + 0.02), M.edge); add(ribbon(curve, 0.045, 0.05, segs, -RW / 2 + 0.03, RH / 2 + 0.02), M.edge);
  posts(curve, every || 3.2); return curve;
}
function collar(curve, u, r) { const g = new T.Group(); g.position.copy(curve.getPointAt(u)); g.quaternion.setFromUnitVectors(V(0, 1, 0), curve.getTangentAt(u)); scene.add(g); add(new T.CylinderGeometry(r, r, 0.13, 48, 1, true), M.copper, null, g); return g; }
function sleeve(curve, u, len, r, mat) {
  const g = collar(curve, u, 0); add(new T.CylinderGeometry(r, r, len, 48, 1, true), mat || M.silver, null, g);
  for (const s of [-1, 1]) add(new T.CylinderGeometry(r + 0.03, r + 0.03, 0.1, 48, 1, true), M.copper, [0, s * len / 2, 0], g); return g;
}
/* the long rail (a cold run): a brushed tube with glass windows; the call disappears into it */
const TR = 0.36;
function pipe(curve, spans) { for (const s of spans) { add(new T.TubeGeometry(new Sub(curve, s[0], s[1]), Math.max(8, Math.round((s[1] - s[0]) * 260)), TR, 40, false), s[2] ? M.glass : M.silver); collar(curve, s[0], TR + 0.035); collar(curve, s[1], TR + 0.035); } posts(curve, 3.4, TR); return curve; }
const C = {};
C.inbound = rail(new T.LineCurve3(V(-40, H, 0), V(-1.0, H, 0)), 8, 3.4);
C.tests = rail(new T.CatmullRomCurve3([V(0.7, H, -0.55), V(2.6, H, -1.5), V(4.6, H, -3.3), V(6.3, H, -5.0)]), 60, 2.4);
C.types = rail(new T.LineCurve3(V(1.0, H, 0), V(7.0, H, 0)), 6, 2.4);
C.lint = rail(new T.CatmullRomCurve3([V(0.7, H, 0.55), V(2.6, H, 1.5), V(4.6, H, 3.3), V(6.3, H, 5.0)]), 60, 2.4);
C.cold = pipe(new T.CatmullRomCurve3([V(-0.6, H + 0.1, -1.1), V(-2.4, H + 0.3, -3.8), V(-3.4, H + 1.0, -8.5), V(0.5, H + 1.9, -13.5), V(8, H + 2.3, -16), V(15.5, H + 1.7, -13), V(17, H + 0.9, -7), V(13.5, H + 0.4, -3.0), V(10.4, H + 0.3, -1.9)]), [[0.03, 0.255], [0.255, 0.325, 1], [0.325, 0.64], [0.64, 0.7, 1], [0.7, 0.99]]);
sleeve(C.inbound, 0.8, 2.2, 0.5); sleeve(C.inbound, 0.5, 1.6, 0.5, M.glass);
add(new T.RoundedBoxGeometry(1.2, 0.5, 1.2, 4, 0.08), M.plate, [6.75, H + 0.1, 5.45]); add(new T.TorusGeometry(0.5, 0.03, 8, 64), M.copper, [6.75, H + 0.37, 5.45]).rotation.x = Math.PI / 2;

/* ---------- router: the junction ---------- */
const router = new T.Group(); router.position.set(0, H, 0); scene.add(router);
add(new T.CylinderGeometry(1.28, 1.36, 0.3, 96), M.metal, [0, -0.02, 0], router);
add(new T.CylinderGeometry(1.05, 1.05, 0.34, 96), M.dark, [0, 0.12, 0], router);
add(new T.TorusGeometry(1.3, 0.045, 16, 128), M.copper, [0, 0.14, 0], router).rotation.x = Math.PI / 2;
const dome = add(new T.SphereGeometry(0.98, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), M.glass, [0, 0.28, 0], router); dome.scale.y = 0.5;
const core = add(new T.OctahedronGeometry(0.24, 0), M.cube, [0, 0.46, 0], router);
const ringA = add(new T.TorusGeometry(0.62, 0.014, 8, 96), M.hot, [0, 0.4, 0], router); ringA.rotation.x = Math.PI / 2;
add(new T.CylinderGeometry(0.2, 0.2, H, 24), M.dark, [0, -H / 2, 0], router); add(new T.CylinderGeometry(0.7, 0.8, 0.08, 48), M.dark, [0, -H + 0.04, 0], router);

/* ---------- tests: every test file a glass plate in one long row; only the affected ones light up ---------- */
const tiles = (window.DECK && DECK.tiles) || { n: 160, lit: 3 };
C.plates = new T.CatmullRomCurve3([V(6.9, H, -5.6), V(10.2, H, -8.3), V(15, H, -9.6), V(20.5, H, -8.6), V(25, H, -5)]);
(function plates() {
  const n = tiles.n, geo = new T.RoundedBoxGeometry(1.15, 1.15, 0.035, 2, 0.015), im = new T.InstancedMesh(geo, M.plate, n), lit = new T.InstancedMesh(geo, M.lit, Math.max(1, tiles.lit));
  const litAt = new Set(); for (let k = 0; k < tiles.lit; k++) litAt.add(Math.min(n - 1, 5 + Math.round(k * 8.5)));
  const d = new T.Object3D(), P = V(), Tn = V(); let a = 0, b = 0;
  for (let i = 0; i < n; i++) { const u = (i + 0.5) / n; C.plates.getPointAt(u, P); C.plates.getTangentAt(u, Tn); d.position.set(P.x, H + 0.66, P.z); d.lookAt(P.x + Tn.x, H + 0.66, P.z + Tn.z); d.updateMatrix(); if (litAt.has(i)) lit.setMatrixAt(b++, d.matrix); else im.setMatrixAt(a++, d.matrix); }
  im.count = a; lit.count = b; scene.add(im); scene.add(lit);
  add(ribbon(C.plates, 1.3, 0.08, 120), M.rail); add(ribbon(C.plates, 0.03, 0.03, 120, 0.66, 0.05), M.copper); posts(C.plates, 2.6);
})();

/* ---------- types: the checker stays loaded (a ring that never goes dark) ---------- */
const checker = new T.Group(); checker.position.set(8.0, H + 0.42, 0); scene.add(checker);
const tor = add(new T.TorusGeometry(1.02, 0.17, 32, 128), M.silver, null, checker); tor.rotation.y = Math.PI / 2;
const warm = add(new T.TorusGeometry(0.8, 0.022, 12, 128), M.hot, null, checker); warm.rotation.y = Math.PI / 2;
const warm2 = add(new T.TorusGeometry(0.66, 0.01, 8, 96, Math.PI * 1.3), M.hot, null, checker); warm2.rotation.y = Math.PI / 2;
const prog = add(new T.IcosahedronGeometry(0.42, 0), new T.MeshPhysicalMaterial({ color: 0x14161c, metalness: 1, roughness: 0.16, flatShading: true, clearcoat: 1 }), null, checker);
for (const s of [0, 1]) add(new T.TorusGeometry(1.02, 0.2, 16, 96, Math.PI * 0.14), M.copper, null, checker).rotation.set(0, Math.PI / 2, s * Math.PI + 0.5);
add(new T.BoxGeometry(0.5, H - 0.6, 0.5), M.dark, [8.0, (H - 0.6) / 2, 0]); add(new T.BoxGeometry(1.4, 0.06, 1.4), M.dark, [8.0, 0.03, 0]);

/* ---------- machine: cloned with its memory; another host; resume ---------- */
const MX = 10, MZ = 12, HX = 1.4;
function machine(x, z, hot) {   // a sled: dark body, brushed lid, one line of light
  const g = new T.Group(); g.position.set(x, 0.2, z); scene.add(g);
  add(new T.RoundedBoxGeometry(2.9, 0.62, 1.9, 4, 0.1), M.plate, [0, 0.34, 0], g);
  add(new T.RoundedBoxGeometry(2.46, 0.05, 1.46, 2, 0.02), M.silver, [0, 0.66, 0], g);
  add(new T.BoxGeometry(2.2, 0.035, 0.02), hot ? M.hot : M.slit, [0, 0.38, 0.955], g); add(new T.BoxGeometry(0.02, 0.035, 1.3), hot ? M.hot : M.slit, [-1.455, 0.38, 0], g);
  add(new T.BoxGeometry(2.96, 0.05, 1.96), M.copper, [0, 0.05, 0], g); return g;
}
const NCL = 9; add(new T.RoundedBoxGeometry(NCL * 3.5 + 4, 0.2, 4.4, 2, 0.04), M.dark, [MX + (NCL - 1) * 3.5 / 2, 0.1, MZ]);
machine(MX, MZ, true); for (let i = 1; i < NCL; i++) machine(MX + i * 3.5, MZ);
add(new T.RoundedBoxGeometry(4.8, 0.2, 4.4, 2, 0.04), M.dark, [HX, 0.1, MZ]); machine(HX, MZ);
C.bridge = new T.QuadraticBezierCurve3(V(MX - 1.2, 0.95, MZ), V((MX + HX) / 2, 3.9, MZ), V(HX + 1.2, 0.95, MZ));
add(new T.TubeGeometry(C.bridge, 64, 0.012, 8), new T.MeshStandardMaterial({ color: 0x20304f, emissive: 0x8fb0f0, emissiveIntensity: 0.8 }));
const RZ = 31, RX = 24;
C.resume = rail(new T.LineCurve3(V(-30, H, RZ), V(34, H, RZ)), 8, 3.2);
const ck = new T.Group(); ck.position.set(RX, H + 0.25, RZ); scene.add(ck);
add(new T.TorusGeometry(0.78, 0.1, 24, 96), M.silver, null, ck).rotation.y = Math.PI / 2; const ckr = add(new T.TorusGeometry(0.6, 0.022, 12, 96), M.hot, null, ck); ckr.rotation.y = Math.PI / 2;
for (const s of [0, 1]) add(new T.TorusGeometry(0.78, 0.125, 16, 64, Math.PI * 0.12), M.copper, null, ck).rotation.set(0, Math.PI / 2, s * Math.PI + 1.2);
add(new T.BoxGeometry(0.3, H - 0.5, 0.3), M.dark, [RX, (H - 0.5) / 2, RZ]);
add(new T.RoundedBoxGeometry(1.3, 0.9, 1.3, 4, 0.08), M.plate, [34.4, H + 0.3, RZ]);
sleeve(C.resume, 0.3, 2.2, 0.5); sleeve(C.resume, 0.62, 2.6, 0.5, M.glass);

/* ---------- scale: the one chart, as columns standing in the scene ---------- */
const CX = -52, CZ = 24, anchors = {};
(function chart() {
  const s = ((window.DECK && DECK.steps) || []).find(x => x.kind === 'chart'); if (!s) return;
  const max = Math.max.apply(null, s.groups.flatMap(g => [g.base || 0, g.ours || 0]).concat([1])), HMAX = 3.8, W = 0.95;
  add(new T.RoundedBoxGeometry(8.8, 0.16, 3.0, 2, 0.04), M.dark, [CX + 0.3, 0.08, CZ]); add(new T.BoxGeometry(8.86, 0.03, 3.06), M.copper, [CX + 0.3, 0.02, CZ]);
  s.groups.forEach((g, gi) => {
    const gx = CX + (gi === 0 ? -2.3 : 2.3);
    [['base', -0.66, M.silver], ['ours', 0.66, M.keel]].forEach(([k, dx, mat]) => {
      if (g[k] == null) return; const h = Math.max(0.05, g[k] / max * HMAX);
      add(new T.RoundedBoxGeometry(W, h, W, 3, 0.05), mat, [gx + dx, 0.16 + h / 2, CZ]); anchors['c' + gi + k] = V(gx + dx, 0.16 + h + 0.16, CZ); if (k === 'ours') anchors['r' + gi] = V(gx + dx + W / 2 + 0.26, 0.16 + h * 0.5, CZ);
    });
    anchors['g' + gi] = V(gx, 0.0, CZ + 1.75);
  });
  point(0xffffff, 260, [CX - 3, 8, CZ + 8], 40); point(COPPER, 50, [CX - 6, 2.5, CZ + 4], 22); point(BLUE, 40, [CX + 7, 3, CZ - 3], 22);
})();

/* ---------- floor: black, soft reflections, fades into the fog ---------- */
const floor = new T.Reflector(new T.PlaneGeometry(600, 600), {
  clipBias: 0.003, textureWidth: LITE ? 512 : 1024, textureHeight: LITE ? 288 : 576, multisample: 0,
  shader: {
    name: 'KeelFloor',
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uBase: { value: new T.Color(0x030304) }, uFog: { value: new T.Color(BG) }, uK: { value: 0.4 }, uD: { value: FOG } },
    vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; void main(){ vUv = textureMatrix * vec4(position,1.0); vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform sampler2D tDiffuse; uniform vec3 uBase; uniform vec3 uFog; uniform float uK; uniform float uD; varying vec4 vUv; varying vec3 vW;\nvoid main(){ vec2 uv = vUv.xy / vUv.w; float d = distance(cameraPosition, vW); float r = 0.0035 + 0.0005 * d; vec3 c = vec3(0.0);\nfor (int i = 0; i < 14; i++) { float a = float(i) * 2.39996; float rr = r * sqrt((float(i) + 0.5) / 14.0); c += texture2D(tDiffuse, uv + vec2(cos(a), sin(a) * 1.78) * rr).rgb; }\nc = max(c / 14.0 - uFog * 0.9, vec3(0.0)); vec3 col = uBase + c * uK; float f = 1.0 - exp(-uD * uD * d * d); col = mix(col, uFog, f); gl_FragColor = vec4(col, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'
  }
});
floor.rotation.x = -Math.PI / 2; scene.add(floor);

/* ---------- tool calls: small glowing cubes on the rails ---------- */
const cubeGeo = new T.RoundedBoxGeometry(0.27, 0.27, 0.27, 3, 0.045), movers = [], tmp = V();
function mover(curve, o) { const m = add(cubeGeo, o.mat || M.cube); m.scale.setScalar((o.size || 0.27) / 0.27); movers.push(Object.assign({ m, curve, len: curve.getLength(), u0: 0, u1: 1, off: 0, lift: RH / 2 + 0.16 }, o)); }
const GAP = 1.3, COLDV = 0.75, COLDLEN = C.cold.getLength();
for (let k = 0; k < 6; k++) mover(C.inbound, { speed: 5, off: k * GAP });
['tests', 'types', 'lint'].forEach((n, j) => mover(C[n], { speed: 8, period: 3 * GAP, off: -j * GAP }));
for (let k = 0; k < 4; k++) mover(C.cold, { speed: COLDV, off: k * COLDLEN / COLDV / 4, mat: M.cube, lift: 0, size: 0.3 });
for (let k = 0; k < 7; k++) mover(C.bridge, { speed: 9, off: k * 0.12, period: 1.7, size: 0.08, lift: 0 });
mover(C.resume, { speed: 0.5, u1: (RX + 30) / 64, mat: M.cold, off: 60 }); mover(C.resume, { speed: 6, u0: (RX + 30) / 64, period: 3.2 });
function moveAll(t) {
  for (const o of movers) {
    const L = o.len * (o.u1 - o.u0), cyc = o.period || L / o.speed, tt = (((t + o.off) % cyc) + cyc) % cyc, d = tt * o.speed;
    if (d > L) { o.m.visible = false; continue; }
    o.m.visible = true; const u = o.u0 + d / o.len; o.curve.getPointAt(u, o.m.position); o.m.position.y += o.lift; o.curve.getTangentAt(u, tmp); o.m.rotation.y = Math.atan2(-tmp.z, tmp.x);
  }
  core.rotation.y = t * 0.9; ringA.rotation.z = t * 0.5; warm.rotation.x = t * 0.7; warm2.rotation.x = -t * 1.3; prog.rotation.set(t * 0.21, t * 0.33, 0); ckr.rotation.x = t;
}

/* ---------- camera: one pose per step, a real move between them ---------- */
const WU = 0.29, cp = C.cold.getPointAt(WU), ctan = C.cold.getTangentAt(WU), cside = V().crossVectors(ctan, V(0, 1, 0)).normalize(); if (cside.z < 0) cside.multiplyScalar(-1);
const POSE = {
  title:    { p: [-7.4, 4.5, 10.8], t: [2.6, 1.35, -1.8], s: 0.27 },
  problem:  { p: [cp.x + cside.x * 6.6 - ctan.x * 3.6, cp.y + 1.5, cp.z + cside.z * 6.6 - ctan.z * 3.6], t: [cp.x, cp.y - 0.2, cp.z], s: 0.27 },
  headline: { p: [-5.5, 3.0, 8.5], t: [2.8, 1.25, -0.8], s: 0.3 },
  tests:    { p: [-1.2, 3.5, -9.4], t: [9.6, 1.55, -7.6], s: 0.28 },
  types:    { p: [3.4, 2.4, 3.8], t: [7.8, 1.6, 0], s: 0.26 },
  machine:  { p: [5.4, 1.9, 16.4], t: [12.4, 0.7, 12.0], s: 0.27, then: 'host' },
  host:     { p: [-4.2, 2.4, 17.6], t: [6.2, 1.0, 12.0], s: 0.27 },
  resume:   { p: [18.8, 2.3, 36.6], t: [25.0, 1.4, 31], s: 0.27 },
  scale:    { p: [CX + 4.6, 3.6, CZ + 21], t: [CX + 0.3, 2.2, CZ], s: 0.23 },
  live:     { p: [-7.5, 2.3, 8.5], t: [2.4, 1.5, -0.6], s: 0.3 },
  end:      { p: [-11.5, 7.5, 16.5], t: [3.0, 1.0, -2.0], s: 0.27 },
};
const STILL_T = { tests: 3 * GAP * 4 + 0.55, types: 3 * GAP * 4 + GAP + 0.5, resume: 3.2 * 5 + 0.95, problem: WU * COLDLEN / COLDV, live: 3 * GAP * 4 + GAP + 0.45 };
const cur = { p: V(), t: V(), s: 0 }, from = { p: V(), t: V(), s: 0 }, to = { p: V(), t: V(), s: 0 };
let t0 = -1, dur = 0.8, stepId = 'title';
const ease = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
function applyCam() { camera.position.copy(cur.p); camera.lookAt(cur.t); camera.filmOffset = -cur.s * 1.02 * 35 * (camera.aspect / (16 / 9)); camera.updateProjectionMatrix(); }
/* a pose with `then` glides on to a second pose inside the same press (machine row -> the other host) */
let glideAt = -1;
function setStep(id, instant) {
  const q0 = POSE[id] || POSE.title, q = (instant || STILL) && q0.then ? POSE[q0.then] : q0; stepId = id; glideAt = -1;
  to.p.set(q.p[0], q.p[1], q.p[2]); to.t.set(q.t[0], q.t[1], q.t[2]); to.s = q.s;
  if (instant || STILL) { cur.p.copy(to.p); cur.t.copy(to.t); cur.s = to.s; t0 = -1; applyCam(); return; }
  from.p.copy(cur.p); from.t.copy(cur.t); from.s = cur.s; dur = from.p.distanceTo(to.p) > 26 ? 1.1 : 0.8; t0 = performance.now() / 1000; if (q0.then) glideAt = t0 + dur + 1.5;
}
const pv = V();
function project(name) { const a = anchors[name]; if (!a) return null; pv.copy(a).project(camera); return { x: (pv.x * 0.5 + 0.5) * innerWidth, y: (-pv.y * 0.5 + 0.5) * innerHeight }; }

/* ---------- render ---------- */
const rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: LITE ? 0 : 4 });
const composer = new T.EffectComposer(renderer, rt); composer.addPass(new T.RenderPass(scene, camera));
const bloom = new T.UnrealBloomPass(new T.Vector2(960, 540), 0.38, 0.6, 1.0); if (!LITE) composer.addPass(bloom); composer.addPass(new T.OutputPass());
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(PR); renderer.setSize(w, h, false); composer.setPixelRatio(PR); composer.setSize(w, h); camera.aspect = w / h; applyCam(); }
addEventListener('resize', resize);
let frames = 0, acc = 0, last = performance.now(), slow = 0, onFrame = null;
const cost = { calls: 0, tris: 0 }; renderer.info.autoReset = false;
function frame(now) {
  const t = STILL ? (STILL_T[stepId] || 14.2) : now / 1000;
  if (glideAt > 0 && now / 1000 >= glideAt) { const q2 = POSE[POSE[stepId].then]; glideAt = -1; from.p.copy(cur.p); from.t.copy(cur.t); from.s = cur.s; to.p.set(q2.p[0], q2.p[1], q2.p[2]); to.t.set(q2.t[0], q2.t[1], q2.t[2]); to.s = q2.s; dur = 2.2; t0 = now / 1000; }
  if (t0 >= 0) { const x = Math.min(1, (now / 1000 - t0) / dur), e = ease(x); cur.p.lerpVectors(from.p, to.p, e); cur.t.lerpVectors(from.t, to.t, e); cur.s = from.s + (to.s - from.s) * e; if (x >= 1) t0 = -1; applyCam(); }
  moveAll(t); renderer.info.reset(); composer.render(); cost.calls = renderer.info.render.calls; cost.tris = renderer.info.render.triangles; if (onFrame) onFrame();
  frames++;
  if (STILL) { if (frames === 3) window.__sceneReady = true; if (frames < 4) requestAnimationFrame(frame); return; }
  acc += now - last; last = now;
  if (frames % 90 === 0) { const ms = acc / 90; acc = 0; window.__fps = Math.round(1000 / ms); if (ms > 19.5 && ++slow >= 2) { slow = 0; if (PR > 0.75) { PR = Math.max(0.75, PR - 0.25); resize(); } else if (bloom.enabled) bloom.enabled = false; } else if (ms <= 19.5) slow = 0; }
  requestAnimationFrame(frame);
}
window.KEELSCENE = { setStep, project, moving: () => t0 >= 0, onFrame(f) { onFrame = f; }, start() { resize(); try { renderer.compile(scene, camera); } catch (e) {} requestAnimationFrame(frame); }, info: () => ({ lite: LITE, pr: PR, fps: window.__fps, calls: cost.calls, tris: cost.tris, lights: (() => { let a = 0, p = 0; scene.traverse(o => { if (o.isRectAreaLight) a++; else if (o.isPointLight) p++; }); return a + ' area + ' + p + ' point'; })() }) };
})();

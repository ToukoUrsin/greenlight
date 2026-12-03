/* keel deck: the one 3D scene. Rails on a black floor, tool calls travel along them, each press flies the camera one stop down the stack.
   No number is typed here: counts come from js/data.js (K3.init opts). */
(function () {
'use strict';
var T = window.THREE, K3 = window.K3 = { ok: false, hidden: false, init: function () { return false; }, go: function () {}, dim: function () {} };
if (!T) return;
K3.init = function (canvas, still, res, opt) {
  var R, i, m;
  try { R = new T.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!still }); } catch (e) { return false; }
  R.setPixelRatio(1); R.setSize(Math.round(1920 * res), Math.round(1080 * res), false); R.setClearColor(0x070709, 1);
  R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.12; R.outputColorSpace = T.SRGBColorSpace;
  var scene = new T.Scene(); scene.fog = new T.FogExp2(0x070709, 0.026);
  var cam = new T.PerspectiveCamera(42, 16 / 9, 0.1, 400);
  /* environment: soft boxes (copper, blue, white) so metal and glass have light to reflect */
  var es = new T.Scene();
  function soft(r, g, b, w, h, x, y, z) { var p = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(r, g, b), side: T.DoubleSide, toneMapped: false })); p.position.set(x, y, z); p.lookAt(0, 0, 0); es.add(p); }
  soft(7, 3.2, 1.3, 14, 5, -16, 8, 7); soft(2.4, 2.9, 4.2, 12, 5, 16, 6, -9); soft(3.4, 3.4, 3.6, 24, 3, 0, 16, 0); soft(.6, .62, .7, 40, 5, 0, 3, 22); soft(2.2, 1.2, .6, 8, 3, 10, 2, 14);
  var pm = new T.PMREMGenerator(R); scene.environment = pm.fromScene(es, 0.035).texture;
  function std(o) { return new T.MeshStandardMaterial(o); }
  var mRail = std({ color: 0x1c1f25, metalness: 1, roughness: .27 }), mRing = std({ color: 0x70747d, metalness: 1, roughness: .34 }), mBlue = std({ color: 0x16223c, emissive: 0x2f6fff, emissiveIntensity: .85, roughness: .4 }), mAmber = std({ color: 0x1a1410, emissive: 0xffb070, emissiveIntensity: .9, roughness: .4 }), mLight = std({ color: 0xb4b8c0, metalness: 1, roughness: .36 }), mCu = std({ color: 0xd28548, metalness: 1, roughness: .25 }),
      mGlass = std({ color: 0x59606e, metalness: .95, roughness: .06, transparent: true, opacity: .3 }), mBody = std({ color: 0x30333a, metalness: 1, roughness: .34 }), mStrip = std({ color: 0x1a1410, emissive: 0xffb46a, emissiveIntensity: 2.3 }), mTile = std({ color: 0x24272e, metalness: .9, roughness: .42, envMapIntensity: .8 }),
      mWarm = std({ color: 0x1a1a1a, emissive: 0xffc591, emissiveIntensity: 1.7 }), mCube = std({ color: 0x3b6fd6, emissive: 0x2f6fff, emissiveIntensity: 1.5, roughness: .25, metalness: .2 }),
      mDim = std({ color: 0x2b3442, emissive: 0x1d2c44, emissiveIntensity: 1.2, roughness: .4 }), mFloor = std({ color: 0x050506, metalness: .2, roughness: .7, envMapIntensity: .15 });
  function add(o, x, y, z) { o.position.set(x, y, z); scene.add(o); return o; }
  function curve(pts) { return new T.CatmullRomCurve3(pts.map(function (p) { return new T.Vector3(p[0], p[1], p[2]); }), false, 'centripetal'); }
  function tube(c, r, mat, seg) { scene.add(new T.Mesh(new T.TubeGeometry(c, seg, r, 18, false), mat)); return c; }
  function ring(x, y, z, r, t, mat) { var o = new T.Mesh(new T.TorusGeometry(r, t, 14, 56), mat); o.rotation.y = Math.PI / 2; return add(o, x, y, z); }
  function cylX(x, y, z, r, len, mat) { var o = new T.Mesh(new T.CylinderGeometry(r, r, len, 44, 1), mat); o.rotation.z = Math.PI / 2; return add(o, x, y, z); }
  var gt = (function () { var c = document.createElement('canvas'); c.width = c.height = 128; var g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.22, 'rgba(255,255,255,.32)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })();
  function glow(col, s, op) { var sp = new T.Sprite(new T.SpriteMaterial({ map: gt, color: col, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false })); sp.scale.set(s, s, 1); return sp; }
  function pool(x, y, z, col, s, op) { var p = new T.Mesh(new T.PlaneGeometry(s, s), new T.MeshBasicMaterial({ map: gt, color: col, transparent: true, opacity: op, blending: T.AdditiveBlending, depthWrite: false })); p.rotation.x = -Math.PI / 2; return add(p, x, y + .03, z); }
  /* two floors: the process level, and the level below the process */
  add(new T.Mesh(new T.BoxGeometry(180, .6, 160), mFloor), -32, -.3, 0);
  var f2 = new T.Mesh(new T.PlaneGeometry(800, 800), mFloor); f2.rotation.x = -Math.PI / 2; add(f2, 60, -12, 0);
  /* the rails: the short one is the fast answer, the long loop is the cold run */
  var main = tube(curve([[-80, 1, 0], [-30, 1, 0], [0, 1, 0], [16, 1, 0], [32, 1, 0], [48, 1, 0], [57, 1, 0], [62, -.6, 0], [66, -7, 0], [71, -10.6, 0], [80, -11, 0], [96, -11, 0], [112, -11, 0], [170, -11, 0]]), .42, mRail, 800);
  var cold = tube(curve([[0, 1, 0], [5, 1.3, -2.6], [11, 2.5, -8], [9, 3.3, -16], [0, 2.9, -21], [-10, 1.9, -16], [-9, 1.1, -8], [-18, 1, -4.5], [-40, 1, -9], [-90, 1, -26]]), .42, mLight, 500);
  var cross = tube(curve([[-46, .35, 17], [-24, .35, 7], [-10, .35, 0], [1, .35, -6.5], [10, .35, -15], [28, .45, -40]]), .3, mRail, 300);
  var pg = new T.CylinderGeometry(.09, .09, 1, 12), posts = [], o3 = new T.Object3D(), p3;
  for (i = -44; i <= 56; i += 4) posts.push([i, 0, 0, 1]);
  for (i = 1; i < 26; i++) { p3 = cold.getPointAt(i / 40); posts.push([p3.x, 0, p3.z, p3.y]); }
  var pim = new T.InstancedMesh(pg, mRail, posts.length);
  posts.forEach(function (p, j) { o3.position.set(p[0], p[3] / 2, p[2]); o3.scale.set(1, p[3], 1); o3.updateMatrix(); pim.setMatrixAt(j, o3.matrix); }); scene.add(pim);
  /* the router: the junction where the loop leaves the rail */
  function col(x, y, r) { return cylX(x, y, 0, r, .2, mCu); }
  function sleeve(x, y, len) { cylX(x, y, 0, .52, len, mLight); col(x - len / 2, y, .57); col(x + len / 2, y, .57); }
  cylX(0, 1, 0, .8, 3.6, mGlass); col(-1.8, 1, .86); col(1.8, 1, .86); [-13, -5.2, 8.5, 24.5, 40, 54].forEach(function (x) { sleeve(x, 1, 2.6); }); [90.4, 102.5, 124].forEach(function (x) { sleeve(x, -11, 2.6); });
  pool(0, 0, 0, 0xff9a55, 11, .2);
  /* tests: one block per test file, the lit ones run */
  var nT = (opt.tests && opt.tests.n) || 0, nH = (opt.tests && opt.tests.hit) || 0, cols = 14, rows = Math.ceil(nT / cols), wall = new T.Group(); wall.position.set(18.8, 0, -3.5); scene.add(wall);
  var slab = new T.Mesh(new T.BoxGeometry(cols * .37 + .4, .12, rows * .37 + .4), mRail); slab.position.y = .06; wall.add(slab);
  var tg = new T.BoxGeometry(.3, .1, .3), tim = new T.InstancedMesh(tg, mTile, Math.max(1, nT)), hits = [];
  for (i = 0; i < nH; i++) hits.push(Math.floor((i + .37) * nT / nH));
  for (i = 0; i < nT; i++) { o3.scale.set(1, 1, 1); o3.position.set((i % cols - (cols - 1) / 2) * .37, .17, (Math.floor(i / cols) - (rows - 1) / 2) * .37); o3.updateMatrix();
    if (hits.indexOf(i) >= 0) { m = new T.Mesh(new T.BoxGeometry(.3, .5, .3), mWarm); m.position.copy(o3.position); m.position.y = .37; m.add(glow(0xffc890, 2.4, .5)); wall.add(m); o3.scale.set(0, 0, 0); o3.updateMatrix(); }
    tim.setMatrixAt(i, o3.matrix); }
  wall.add(tim); 
  /* types: the checker stays loaded (lit) inside the glass */
  cylX(32, 1, 0, 1.1, 4.6, mGlass); cylX(32, 1, 0, .56, 4.0, mWarm); ring(29.7, 1, 0, 1.14, .11, mCu); ring(34.3, 1, 0, 1.14, .11, mCu); add(glow(0xffc890, 8, .4), 32, 1, 0); pool(32, 0, 0, 0xffb070, 11, .22);
  /* lint: certificates around the rail, one is checked again */
  for (i = 0; i < 9; i++) ring(45.2 + i * .7, 1, 0, .8, .05, i === 5 ? mWarm : mCu);
  /* a machine on the rail (lit = running) and its copies */
  var sg = new T.BoxGeometry(3.4, 1.5, 2.6), bd = new T.BoxGeometry(3.47, .09, 2.67), tp = new T.BoxGeometry(2.5, .05, .44);
  function machine(x, y, z, body, band, top, gl) { add(new T.Mesh(sg, body), x, y - 11.25, z); add(new T.Mesh(bd, band), x, y - 10.82, z); add(new T.Mesh(tp, top), x, y - 10.49, z + .7).add(glow(gl || 0xffb070, 3.2, .3)); }
  machine(80, 0, 0, mBody, mCu, mStrip); pool(80, -12, 1.6, 0xff9a55, 12, .22);
  for (i = 0; i < 4; i++) machine(80 + i * 4.3, 0, -3.2, mBody, mRing, mStrip);
  /* another machine: memory pages cross on demand */
  machine(96, 0, 0, mBody, mCu, mStrip); machine(98.1, 0, -5.9, mBody, mRing, mCube, 0x4f8dff);
  var arc = new T.QuadraticBezierCurve3(new T.Vector3(96, -10.47, -.9), new T.Vector3(97.1, -6.6, -3.2), new T.Vector3(98.1, -10.47, -5.0)); scene.add(new T.Mesh(new T.TubeGeometry(arc, 60, .07, 10, false), mCube));
  pool(98.1, -12, -5.4, 0x4f8dff, 11, .3); pool(96, -12, 1.6, 0xff9a55, 9, .16);
  /* resume: checkpoints along a run, only the end runs again */
  for (i = 0; i < 48; i++) ring(106 + i * .25, -11, 0, .68, .04, i >= 41 ? mWarm : mRing);
  add(glow(0xffc890, 4.2, .5), 117, -10.8, 0); pool(116.6, -12, .6, 0xffb070, 9, .22);
  /* tool calls */
  var cubes = [], cg = new T.BoxGeometry(.46, .46, .46);
  for (i = 0; i < 13; i++) { m = new T.Mesh(cg, mCube); m.add(glow(0x4f8dff, 1.8, .5)); scene.add(m); cubes.push({ m: m, c: main, o: i / 13 + .013, v: .011, h: .68 }); }
  for (i = 0; i < 5; i++) { m = new T.Mesh(cg, mDim); scene.add(m); cubes.push({ m: m, c: cold, o: i / 5 + .05, v: .005, h: .68 }); }
  for (i = 0; i < 2; i++) { m = new T.Mesh(cg, mDim); scene.add(m); cubes.push({ m: m, c: cross, o: i / 2 + .2, v: .008, h: .66 }); }
  function tick(t) { cubes.forEach(function (q) { var u = (q.o + t * q.v) % 1, p = q.c.getPointAt(u), tg2 = q.c.getTangentAt(u); q.m.position.set(p.x, p.y + q.h, p.z); q.m.rotation.y = Math.atan2(-tg2.z, tg2.x); }); }
  var Lc = new T.PointLight(0xff9a55, 60, 40, 2), Lb = new T.PointLight(0xb4c6ff, 30, 44, 2); scene.add(Lc); scene.add(Lb); scene.add(new T.HemisphereLight(0x9aa7c7, 0x000000, .3));
  /* camera stops; x shifts the picture to the right half, the words own the left */
  var O = [-9.6, 3.7, 4.7];
  function st(F, k) { k = k || 1; return { p: [F[0] + O[0] * k, F[1] + O[1] * k, F[2] + O[2] * k], t: F, x: 440 }; }
  var STOPS = { title: { p: [-13, 6, 10], t: [0, 1, -6], x: 420 }, problem: { p: [-22, 15, 17], t: [0, 1, -6], x: 420 }, head: { p: [-14, 4.6, 7], t: [-1, .9, -4], x: 420 },
    l2: st([18.6, .5, -3.5], 1.12), l3: st([32, 1, 0]), l6: st([84.5, -11, -3.4], 1.3), l7: st([97.1, -10.4, -3.3], 1.38), l8: st([114.6, -11, 0]), out: { p: [-30, 34, 30], t: [0, 1, -6] } };
  var cp = new T.Vector3(), ct = new T.Vector3(), fp = new T.Vector3(), ft = new T.Vector3(), tp2 = new T.Vector3(), tt = new T.Vector3(), a0 = 0, dur = 1, moving = false, sx = 0, fx = 0, tx = 0;
  function apply() { cam.position.copy(cp); cam.lookAt(ct); cam.setViewOffset(1920, 1080, -sx, 0, 1920, 1080); Lc.position.set(ct.x - 3, ct.y + 5.5, ct.z + 5); Lb.position.set(ct.x + 7, ct.y + 5.5, ct.z - 5); }
  function ease(x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  function draw(t) { tick(t); R.render(scene, cam); }
  K3.go = function (name, instant) { var s = STOPS[name] || STOPS.out; tp2.fromArray(s.p); tt.fromArray(s.t); tx = s.x || 0;
    if (instant) { cp.copy(tp2); ct.copy(tt); sx = tx; moving = false; apply(); draw(7); return; }
    fp.copy(cp); ft.copy(ct); fx = sx; dur = Math.min(1300, 640 + fp.distanceTo(tp2) * 13); a0 = performance.now(); moving = true; };
  K3.dim = function (v) { canvas.style.opacity = v; K3.hidden = v === 0; };
  K3.frame = function () { draw(7); };
  function loop(now) { requestAnimationFrame(loop);
    if (moving) { var k = Math.min(1, (now - a0) / dur), e = ease(k); cp.lerpVectors(fp, tp2, e); ct.lerpVectors(ft, tt, e); sx = fx + (tx - fx) * e; apply(); if (k >= 1) moving = false; }
    if (K3.hidden && !moving) return; draw(now / 1000); }
  cp.fromArray(STOPS.title.p); ct.fromArray(STOPS.title.t); sx = STOPS.title.x; apply();
  if (!still) requestAnimationFrame(loop);
  K3.ok = true; return true; };
})();

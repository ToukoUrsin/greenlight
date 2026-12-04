// gl-host.js: OUR side of the gl:* postMessage protocol for Veikka's Times Square build (world/src/scenes/finale/world/PROTOCOL.md).
// Lives only in our copy (world/public/ts/, added by world/tools/finale/ts-sync.sh); his bundle is unchanged. It reaches his world
// through the hooks his build already exposes: window.__game (GameCtx), window.__adsInternals (video feature).
// Play mode:    gl:playmode {on} (his player gets camera and keys; out: gl:station on Enter or his space:enter, gl:key {key} for PageDown/PageUp) · gl:release
// Messages in:  gl:billboard {src, t, slug, play?} · gl:play · gl:pause · gl:fly {at?, stationAt?} · gl:park {at?} · gl:mute {muted?}
//               gl:warm-ride · gl:ride (only a build with window.__subway: its own subway -> ISS ride; answers {ok})
// Messages out: gl:ready {native, hero:{id,w,h}} · gl:station (only from a build that flies to the station itself: window.__glNative)
(function () {
  'use strict'
  var W = window
  // --- his clock: his loop takes its dt from THREE.Clock, which reads performance.now(). rate > 1 runs his simulation that much
  // faster; only his own ride uses it (gl:ride {rate}), everything else runs at 1. Time never jumps: the rate changes from now on.
  var perf = W.performance, realNow = perf.now.bind(perf), rate = 1, vBase = realNow(), rBase = vBase
  var setRate = function (k) { var r = realNow(); vBase += (r - rBase) * rate; rBase = r; rate = k > 0 && k < 8 ? k : 1 }
  try { perf.now = function () { return vBase + (realNow() - rBase) * rate } } catch (e) { /* stays at 1 */ }
  // --- frame gate: while paused, his render loop's requestAnimationFrame callbacks wait here (no GPU work, no video decode).
  // The page starts PAUSED-FREE (it has to build and warm); the parent pauses it as soon as it is warm.
  var raf = W.requestAnimationFrame.bind(W)
  var paused = false, held = []
  var host
  var run = function (cb) {
    return raf(function (ts) {
      cb(ts)
      var gc = W.__game
      if (gc && gc.camera && !gc.possessed) {
        // his own camera (his player at rest or walking): the parent's opening ends exactly on it, then hands over
        var hc = host.cam || (host.cam = { p: [0, 0, 0], q: [0, 0, 0, 1], fov: 45 }), cp = gc.camera.position, cq = gc.camera.quaternion
        hc.p[0] = cp.x; hc.p[1] = cp.y; hc.p[2] = cp.z; hc.q[0] = cq.x; hc.q[1] = cq.y; hc.q[2] = cq.z; hc.q[3] = cq.w; hc.fov = host.fov0 || gc.camera.fov
      }
      if (host.riding || host.playing) {
        // his own ride has the camera: mirror each frame he really rendered, once (his page runs more than one rAF callback a frame)
        var gr = W.__game && W.__game.renderer, fr = gr && gr.info && gr.info.render ? gr.info.render.frame : -1
        if (host.playing) { if (ts !== host.rts) { host.rts = ts; host.frames++ } }   // the parent shows this page itself: count, no copy
        else if (typeof fr !== 'number' || fr < 0 || fr !== host.rframe) { host.rframe = fr; host.dirty = true }
      }
      // his frame is drawn: let the parent copy the canvas in the same task (the drawing buffer is still valid)
      if (host.dirty) { host.dirty = false; host.frames++; if (host.afterFrame) { try { host.afterFrame() } catch (e) { /* parent gone */ } } }
    })
  }
  W.requestAnimationFrame = function (cb) { if (!paused) return run(cb); held.push(cb); return 0 }
  try { localStorage.setItem('timesquare-muted', '1') } catch (e) { /* storage blocked */ }

  host = W.__glHost = {
    ready: false, paused: false, hero: null, film: null, plane: null,
    /** frames his loop rendered while our camera had it (counted after the render) */
    frames: 0, dirty: false,
    /** set by the parent: called inside his frame, after the camera is placed and before he renders */
    onFrame: null,
    /** set by the parent: called right after his frame is rendered (the parent mirrors the canvas here) */
    afterFrame: null,
    /** set by the parent: (t, aspect, hero, plane) -> {pos:[x,y,z], look:[x,y,z], fov, roll?} camera path in world metres */
    path: null,
    /** set by the parent: seconds on the parent's beat clock (else gl:fly's own clock) */
    clock: null,
    t0: 0, flying: false, canvas: null,
    /** true while the build's own subway -> ISS ride runs (gl:ride) */
    riding: false,
  }
  var post = function (m) { try { W.parent.postMessage(m, '*') } catch (e) { /* no parent */ } }
  var g = function () { return W.__game }
  var native = function () { return W.__glNative || null }
  var videos = function () {
    var a = W.__adsInternals, out = []
    if (a) { (a.atlases || []).forEach(function (x) { x.video && out.push(x.video) }); (a.dedicated || []).forEach(function (x) { x.video && out.push(x.video) }) }
    return out
  }

  // --- the hero screen: One Times Square's north face (the stack every photo of the square shows), the cell above the street.
  // Falls back to the biggest screen inside the square that faces its middle.
  var HERO_IDS = ['ots-n-2', 'ots-n-1', 'ots-n-3']
  function pickHero() {
    var ctx = g(); if (!ctx || !ctx.screens.length) return null
    for (var i = 0; i < HERO_IDS.length; i++) for (var j = 0; j < ctx.screens.length; j++) if (ctx.screens[j].id === HERO_IDS[i]) return ctx.screens[j]
    var best = null, ba = 0, b = ctx.bounds
    ctx.screens.forEach(function (s) {
      var c = s.center, n = s.normal, len = Math.hypot(c.x, c.z) || 1
      if (b && (c.x < b.minX || c.x > b.maxX || c.z < b.minZ || c.z > b.maxZ)) return
      if (Math.abs(n.y) > 0.3 || (n.x * -c.x + n.z * -c.z) / len < 0.5) return
      var a = Math.min(s.width, s.height * 16 / 9); if (a > ba) { ba = a; best = s }
    })
    return best || ctx.screens[0]
  }

  // his bundle is minified (class names mangled): walk up to the class whose instances say type 'BufferGeometry'
  function baseGeo(geo) {
    var P = geo.constructor
    while (P && P !== Function.prototype) { try { if (new P().type === 'BufferGeometry') return P } catch (e) { /* needs args */ } P = Object.getPrototypeOf(P) }
    return geo.constructor
  }
  function quad(s, ww, hh, mat, off, name) {
    var ctx = g()
    var geo = new (baseGeo(s.mesh.geometry))()
    var PA = s.mesh.geometry.attributes.position.constructor
    geo.setAttribute('position', new PA(new Float32Array([-ww / 2, -hh / 2, 0, ww / 2, -hh / 2, 0, -ww / 2, hh / 2, 0, ww / 2, hh / 2, 0]), 3))
    geo.setAttribute('uv', new PA(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2))
    geo.setIndex([0, 1, 2, 2, 1, 3])
    var mesh = new (s.mesh.constructor)(geo, mat)
    mesh.name = name
    mesh.position.copy(s.center).addScaledVector(s.normal, off)
    mesh.lookAt(mesh.position.clone().add(s.normal))
    mesh.frustumCulled = false
    ctx.scene.add(mesh)
    mesh.updateMatrixWorld(true)
    return mesh
  }

  // --- the billboard: the hero screen goes dark and a 16:9 quad with our film sits on it (his own screen material stays untouched)
  function billboard(m) {
    var ctx = g(), s = host.hero; if (!ctx || !s) return
    var f = host.film
    if (!m.src && !f) return
    if (m.src && (!f || f.src !== m.src)) {
      var atl = (W.__adsInternals.atlases || [])[0]
      if (!atl || !atl.videoTex) return
      if (host.plane) { ctx.scene.remove(host.plane.mesh); host.plane.tex.dispose && host.plane.tex.dispose(); try { f.video.pause(); f.video.removeAttribute('src'); f.video.load() } catch (e) { /* gone */ } }
      var v = document.createElement('video')
      v.crossOrigin = 'anonymous'; v.muted = true; v.defaultMuted = true; v.playsInline = true; v.loop = true; v.preload = 'auto'
      v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.src = m.src
      var tex = new (atl.videoTex.constructor)(v); tex.colorSpace = atl.videoTex.colorSpace; tex.generateMipmaps = false
      tex.minFilter = atl.videoTex.minFilter; tex.magFilter = atl.videoTex.magFilter
      var Mat = s.mesh.material.constructor
      var mat = new Mat(); mat.map = tex; mat.toneMapped = false; mat.fog = false; mat.name = 'gl-billboard'
      var ww = Math.min(s.width, s.height * 16 / 9), hh = ww * 9 / 16
      if (!host.backing && (s.height - hh > 0.2 || s.width - ww > 0.2)) {
        var dark = new Mat(); dark.color.setRGB(0.004, 0.005, 0.0045); dark.toneMapped = false; dark.fog = false; dark.name = 'gl-backing'
        host.backing = quad(s, s.width, s.height, dark, 0.03, 'gl-backing')
      }
      var mesh = quad(s, ww, hh, mat, 0.06, 'gl-billboard')
      host.plane = { mesh: mesh, tex: tex, w: ww, h: hh }
      host.film = f = { src: m.src, slug: m.slug, video: v }
    }
    if (typeof m.t === 'number') { try { f.video.currentTime = m.t } catch (e) { /* not loaded yet */ } }
    if (m.play && !paused) f.video.play().catch(function () {})
    else if (m.play === false) f.video.pause()
    f.want = !!m.play
  }

  // --- the camera: possess his camera with the parent's path; report the billboard's screen corners each frame
  var corners = null
  function place() {
    var ctx = g(), cam = ctx.camera, p = host.path
    if (!p || !host.hero) return
    var t = host.clock ? host.clock() : host.flying ? (performance.now() - host.t0) / 1000 : 0
    var r = p(t, cam.aspect, host.hero, host.plane)
    if (!r) return
    cam.position.set(r.pos[0], r.pos[1], r.pos[2])
    if (r.fov && cam.fov !== r.fov) { cam.fov = r.fov; cam.updateProjectionMatrix() }
    if (r.quat) cam.quaternion.set(r.quat[0], r.quat[1], r.quat[2], r.quat[3])
    else {
      cam.up.set(0, 1, 0)
      cam.lookAt(r.look[0], r.look[1], r.look[2])
      if (r.roll) cam.rotateZ(r.roll)
    }
    cam.updateMatrixWorld(true)
    host.dirty = true
    if (host.plane && host.onFrame) {
      var V = cam.position.constructor, pl = host.plane
      if (!corners) corners = [new V(), new V(), new V(), new V(), new V()]
      var xs = [-pl.w / 2, pl.w / 2, pl.w / 2, -pl.w / 2], ys = [pl.h / 2, pl.h / 2, -pl.h / 2, -pl.h / 2], out = [], behind = false
      for (var i = 0; i < 4; i++) {
        corners[i].set(xs[i], ys[i], 0).applyMatrix4(pl.mesh.matrixWorld)
        corners[4].copy(corners[i]).applyMatrix4(cam.matrixWorldInverse); if (corners[4].z > -0.01) behind = true
        corners[i].project(cam); out.push(corners[i].x, corners[i].y)
      }
      host.onFrame({ t: t, ndc: out, behind: behind })
    }
  }
  function fly(m, run) {
    var ctx = g(); if (!ctx) return
    var n = native()
    if (n && typeof n.fly === 'function') { if (run) n.fly(m); return }
    host.t0 = performance.now() - (m.at || 0) * 1000; host.flying = !!run
    if (!ctx.possessed || ctx.possessed.id !== 'gl-finale') {
      ctx.possess({ id: 'gl-finale', hidePlayer: !m.player, update: function () {}, camera: place, exit: function () { host.flying = false } })
    }
    place()
  }

  // --- a build with its own subway -> ISS sequence (origin/timesquare 9ea609c: window.__subway.sit(), ctx.events 'space:enter',
  // window.__space.exit()). gl:ride hands the camera to it; when its white flash peaks and the ISS takes over we post gl:station.
  function rideWarm() {
    // first sight of the station compiles its shaders and uploads its textures (5 s stall on WebGL2): do it hidden, ahead of time
    var ctx = g(), n = 0, tries = 0
    var go = function () {
      if (host.flying || host.playing) { post({ type: 'gl:warm-ride', ok: false, stopped: true, ms: 0 }); return }
      var st = ctx && ctx.scene.getObjectByName('subway-station')
      if (!st) { if (++tries < 50 && W.__subway) setTimeout(go, 100); else post({ type: 'gl:warm-ride', ok: false }); return }
      var was = paused
      st.visible = true
      setPaused(false)
      ctx.possess({ id: 'gl-warm', hidePlayer: true, update: function () {}, exit: function () {}, camera: function () {
        var c = ctx.camera, o = st.position
        c.position.set(o.x - 15, o.y + 60, o.z + 120); c.fov = 60; c.updateProjectionMatrix(); c.lookAt(o.x - 15, o.y, o.z)
        if (++n === 5) setTimeout(function () {
          if (ctx.possessed && ctx.possessed.id === 'gl-warm') ctx.release()
          st.visible = false
          if (host.flying || host.playing) { post({ type: 'gl:warm-ride', ok: false, stopped: true, ms: 0 }); return }
          warmThrough(was)
        }, 0)
      } })
    }
    go()
  }
  // the rest of his way out, hidden and ahead of time: his real ride (tunnel, train, white) on a fast clock, a second of his space
  // scene, then back to the street and the spawn. After this nothing on that way is new to the GPU.
  function warmThrough(was) {
    var ctx = g(), sub = W.__subway, t0 = realNow(), done = false, tries = 0
    // a beat that opens while this hidden ride still runs (a slow laptop, a gate that gave up) must find the player on the square:
    // stop the ride, take his own way out, put him back at the spawn (again after his 600 ms fade, which ends at the entrance)
    host.warmStop = function () {
      if (done) return
      done = true; host.warming = false
      setRate(1)
      var away = false
      try { var w = sub.state().where; if (w === 'space') { W.__space.exit(); away = true } else if (w !== 'street') { sub.exit(); away = true } } catch (e) { /* his hooks changed */ }
      home()
      if (away) setTimeout(home, 1100)
      post({ type: 'gl:warm-ride', ok: false, stopped: true, ms: Math.round(realNow() - t0) })
    }
    var fin = function (ok) {
      if (done) return
      done = true; host.warming = false
      setRate(1); home()
      if (was && !host.flying && !host.playing) setPaused(true)   // never close the gate on a beat that started meanwhile
      post({ type: 'gl:warm-ride', ok: ok, ms: Math.round(realNow() - t0) })
    }
    var start = function () {
      var st = sub && sub.state()
      if (done) return
      if (host.flying || host.playing) { done = true; post({ type: 'gl:warm-ride', ok: false, stopped: true, ms: 0 }); return }   // the beat is on: no ride now
      if (!sub || !W.__space || !st || st.where !== 'street') { fin(false); return }
      if (!st.train || !W.__space.ready()) { if (++tries < 80) setTimeout(start, 100); else fin(false); return }
      host.warming = true
      if (!host.warmHooked) {
        host.warmHooked = true
        ctx.events.on('space:enter', function () {
          if (!host.warming) return
          setRate(1)
          var n = 0
          var tick = function () {
            if (!host.warming) return
            if (++n < 45) { raf(tick); return }
            try { W.__space.exit() } catch (e) { /* his hook changed */ }
            setTimeout(function () { fin(true) }, 1100)   // his way back is a 600 ms fade on timers that ends by placing the player at the entrance
          }
          raf(tick)
        })
      }
      setRate(4)
      try { sub.sit() } catch (e) { fin(false); return }
      setTimeout(function () { if (!done) { try { var w = sub.state().where; if (w === 'space') W.__space.exit(); else if (w !== 'street') sub.exit() } catch (e) { /* his hooks changed */ } setTimeout(function () { fin(false) }, 900) } }, 16000)
    }
    start()
  }
  /** his player back at his spawn, facing as at the start, and the camera record back to the one taken there */
  function home() {
    // his station model can stay hidden after a trip to space although his own flag says it is shown (seen on 02024ae:
    // root.visible false, state().shown true): the stair then leads into a void. Back home, make the two agree.
    try { var sr = W.__subway && W.__subway.root && W.__subway.root(); if (sr && W.__subway.state().shown && !sr.visible) sr.visible = true } catch (e) {}
    var ctx = g()
    try {
      var sp = host.spawn
      if (sp && ctx.player && ctx.player.place) { ctx.player.place(sp.x, sp.z, sp.heading); ctx.events.emit('face', sp.heading - Math.PI) }
      if (host.cam0) host.cam = { p: host.cam0.p.slice(), q: host.cam0.q.slice(), fov: host.cam0.fov }
    } catch (e) { /* his player changed */ }
  }
  function ride(hold, k) {
    var ctx = g(), sub = W.__subway, st = sub && sub.state()
    if (!ctx || !st || !st.train || st.where !== 'street') { post({ type: 'gl:ride', ok: false }); return }
    setPaused(false)
    if (ctx.possessed) ctx.release()
    host.flying = false; host.riding = true
    // the station is reached at his white peak (space:enter); hold > 0 keeps his ISS window on screen that many seconds first
    host.rideHold = typeof hold === 'number' ? hold : 0
    if (!host.rideHooked) {
      host.rideHooked = true
      ctx.events.on('space:enter', function () {
        if (!host.riding) return
        setRate(1)
        post({ type: 'gl:space' })
        if (!host.rideHold) post({ type: 'gl:station', native: true })   // the screen is white right now
        else setTimeout(function () { if (host.riding) post({ type: 'gl:station', native: true }) }, host.rideHold * 1000)
      })
    }
    setRate(k || 1)
    sub.sit()
    post({ type: 'gl:ride', ok: true })
  }
  function rideReset() {
    // back to the street, so the next gl:fly starts from the square again
    host.riding = false
    setRate(1)
    try {
      var w = W.__subway && W.__subway.state().where
      if (w === 'space' && W.__space) W.__space.exit()
      else if (w && w !== 'street') W.__subway.exit()
    } catch (e) { /* his hooks changed */ }
  }

  // --- play mode: his player gets the camera and the keys (the parent shows this iframe itself and focuses it)
  function release() {
    var ctx = g(); if (!ctx) return
    if (ctx.possessed && (ctx.possessed.id === 'gl-finale' || ctx.possessed.id === 'gl-warm')) ctx.release()
    host.flying = false
    if (host.fov0 && ctx.camera.fov !== host.fov0) { ctx.camera.fov = host.fov0; ctx.camera.updateProjectionMatrix() }
  }
  host.playNow = function (on) { play(on) }   // same call as gl:playmode, without the message hop (the parent hands over on an exact frame)
  function play(on) {
    var ctx = g(); if (!ctx) return
    if (on) {
      if (host.warmStop) host.warmStop()
      setPaused(false)
      release()
      host.playing = true
      // his ride ends in his space station and he stays there: only Enter or PageDown (the clicker) go on to our orbit
    } else if (host.playing) {
      host.playing = false
      try { document.exitPointerLock() } catch (e) { /* none */ }
      try { ctx.input && ctx.input.down && ctx.input.down.clear() } catch (e) { /* his input changed */ }
      // back to the street and to his spawn, so the next time starts where the opening ends
      var away = false
      try {
        var w = W.__subway && W.__subway.state().where
        if (w === 'space' && W.__space) { W.__space.exit(); away = true }
        else if (w && w !== 'street') { W.__subway.exit(); away = true }
      } catch (e) { /* his hooks changed */ }
      // his own way back to the street takes a moment (a fade on timers) and puts the player at the entrance: the spawn comes after it
      if (away) setTimeout(function () { if (!host.playing) home() }, 1100)
      else home()
    }
  }

  function setPaused(p) {
    if (paused === p) return
    paused = host.paused = p
    if (p) {
      videos().forEach(function (v) {
        // his page restarts its ad videos on its own; while we are paused nothing may decode
        if (!v.__glGuard) { v.__glGuard = true; v.addEventListener('play', function () { if (paused) v.pause() }) }
        v.pause()
      })
      host.film && host.film.video.pause()
    }
    else {
      var q = held; held = []; q.forEach(function (cb) { run(cb) })
      videos().forEach(function (v) { if (v.autoplay !== false) v.play().catch(function () {}) })
      if (host.film && host.film.want) host.film.video.play().catch(function () {})
    }
  }

  W.addEventListener('message', function (e) {
    var m = e.data; if (!m || typeof m.type !== 'string' || m.type.indexOf('gl:') !== 0 || e.source !== W.parent) return
    var ctx = g()
    if (m.type === 'gl:pause') { if (host.riding) rideReset(); if (host.playing) play(false); setPaused(true) }
    else if (m.type === 'gl:playmode') play(m.on !== false)
    else if (m.type === 'gl:release') release()
    else if (m.type === 'gl:ride') ride(m.hold, m.rate)
    else if (m.type === 'gl:warm-ride') rideWarm()
    else if (m.type === 'gl:play') setPaused(false)
    else if (m.type === 'gl:mute') { if (ctx && ctx.sfx) ctx.sfx.setMuted(m.muted !== false) }
    else if (m.type === 'gl:billboard') billboard(m)
    else if (m.type === 'gl:fly') { if (host.warmStop) host.warmStop(); setPaused(false); fly(m, true) }
    else if (m.type === 'gl:park') fly(m, false)
  })
  // keys never reach his game from our shell (the iframe is inert); belt and braces for a focused frame
  // In play mode his game gets every key except: Enter (leave to the station at once), PageDown / PageUp (the presenter's clicker,
  // forwarded to the parent) and M (his mute toggle: the one music owns the sound).
  // only his 3D picture is shown: none of his interface (labels, key bar, minimap, marks, hints, help, loader). His fade and his
  // white flash are part of the picture and stay.
  if (W.parent !== W) {
    var hide = function () {
      if (!document.head || document.getElementById('gl-nohud')) return
      var s = document.createElement('style')
      s.id = 'gl-nohud'
      s.textContent = 'body > *:not(canvas):not(#fade):not(#subway-flash):not(#ride-tint):not(script):not(style):not(link) { display: none !important; visibility: hidden !important }' +
        ' #hud, #panel, #help, #status, #space-hint, #cine-title, #objective-box, #objective, #view-mode, #mapbox, #minimap, #area, #ads, #brand, #hint, #toast, #prompt, #crosshair, #loader, #boot, .panel { display: none !important; visibility: hidden !important }'
      document.head.appendChild(s)
    }
    hide()
    document.addEventListener('DOMContentLoaded', hide)
  }
  var keyGate = function (e) {
    if (W.parent === W) return
    if (!host.playing) { e.stopImmediatePropagation(); return }
    var k = e.key, down = e.type === 'keydown' && !e.repeat
    if (k === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); if (down) post({ type: 'gl:station', from: 'Enter' }) }
    else if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); e.stopImmediatePropagation(); if (down) post({ type: 'gl:key', key: k }) }
    else if (e.code === 'KeyM') e.stopImmediatePropagation()
  }
  W.addEventListener('keydown', keyGate, true)
  W.addEventListener('keyup', keyGate, true)

  // --- ready: the world is built, the hero screen exists and the ad atlases decode
  var tries = 0
  var iv = setInterval(function () {
    var ctx = g(), ads = W.__ads
    tries++
    if (!ctx || !ctx.screens || !ctx.screens.length || !W.__adsInternals) return
    var atlasOk = ads && ads.ready && ads.ready.length && ads.ready.every(Boolean)
    if (!atlasOk && tries < 300) return
    host.hero = pickHero()
    if (!host.hero) return
    clearInterval(iv)
    if (ctx.sfx) ctx.sfx.setMuted(true)
    host.fov0 = ctx.camera.fov
    try { host.spawn = { x: ctx.player.position.x, z: ctx.player.position.z, heading: ctx.player.heading } } catch (e) { /* no player */ }
    host.canvas = ctx.renderer.domElement || document.getElementById('game')
    host.ready = true
    post({ type: 'gl:ready', native: !!native(), hero: { id: host.hero.id, w: host.hero.width, h: host.hero.height } })
  }, 100)
})()

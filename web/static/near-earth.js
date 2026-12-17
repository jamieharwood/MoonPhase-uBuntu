/* Draggable Earth and the Near Earth orbits on the Near Earth card.
 *
 * ISS, Tiangong and Hubble follow the orbital elements already fetched for
 * the overhead card when those elements are here. Until then, and for the
 * Starlink and Kuiper shells, the picture uses a typical altitude and
 * inclination. The drawn radii are exaggerated; the readout keeps kilometres.
 */
(function (root) {
  'use strict';

  var M = root.OrbitlyNearEarthMath;
  if (!M) return;

  var STAR_COUNT = 64;
  var TRACK_N = 96;

  /* Coarse land outlines, geographic lat/lon. Enough to read as continents
     on a small globe, not a map. */
  var LAND = [
    [[72, -78], [70, -92], [68, -118], [66, -168], [58, -164], [54, -132], [48, -125], [40, -124],
      [32, -117], [23, -110], [16, -92], [21, -87], [26, -80], [30, -81], [25, -81], [31, -81],
      [36, -76], [41, -70], [45, -67], [47, -56], [53, -56], [58, -64], [64, -78], [68, -70], [72, -78]],
    [[12, -73], [8, -77], [0, -80], [-5, -81], [-15, -76], [-22, -70], [-40, -73], [-52, -68],
      [-55, -68], [-52, -70], [-41, -65], [-23, -43], [-8, -35], [2, -50], [8, -60], [11, -74], [12, -73]],
    [[71, 28], [70, 42], [66, 44], [60, 30], [55, 8], [48, -4], [43, -8], [38, -9], [36, -6],
      [43, 3], [44, 8], [41, 12], [45, 14], [48, 18], [54, 20], [58, 24], [60, 28], [65, 25], [71, 28]],
    [[36, -6], [32, -8], [28, -13], [22, -17], [15, -17], [8, -13], [5, -8], [5, 2], [4, 9],
      [6, 12], [12, 16], [10, 20], [4, 26], [-2, 30], [-10, 34], [-15, 40], [-26, 33], [-34, 20],
      [-34, 18], [-22, 14], [-12, 14], [-5, 12], [5, 10], [10, 15], [15, 16], [20, 16], [24, 16],
      [30, 20], [32, 25], [31, 32], [28, 34], [31, 32], [33, 22], [32, 16], [36, 10], [37, 10],
      [36, 0], [36, -6]],
    [[72, 60], [70, 80], [66, 90], [60, 140], [54, 142], [50, 140], [42, 132], [35, 128], [30, 122],
      [22, 114], [18, 108], [10, 106], [8, 98], [14, 98], [20, 92], [22, 88], [16, 82], [8, 78],
      [12, 72], [20, 72], [24, 68], [22, 60], [25, 56], [28, 48], [30, 48], [32, 36], [36, 36],
      [40, 44], [44, 40], [46, 48], [50, 40], [54, 30], [60, 28], [66, 40], [70, 60], [72, 60]],
    [[-12, 130], [-14, 126], [-22, 114], [-32, 116], [-35, 118], [-38, 140], [-37, 150], [-28, 154],
      [-16, 146], [-12, 136], [-12, 130]]
  ];

  var stars = buildStars(STAR_COUNT);
  var home = M.resetView();
  var azimuth = home.azimuth;
  var tilt = home.tilt;
  var zoom = home.zoom;
  var selected = null;
  var shellsOn = true;
  var paused = false;
  var simMs = Date.now();
  var drag = null;
  var pinch = null;
  var pointers = new Map();
  var lastTap = 0;
  var markers = [];
  var rafId = 0;
  var loopOn = false;
  var lastNow = null;
  var lastReadout = 0;
  var offscreenFlag = true;
  var observerReady = false;
  var intersecting = false;
  var altitudes = {};
  var counts = {};
  var satrecs = {};
  var tracks = {};
  var shellCache = {};

  function tr(key) {
    if (root.I18n && typeof root.I18n.t === 'function') return root.I18n.t.apply(root.I18n, arguments);
    return key;
  }

  function lang() {
    return root.I18n && root.I18n.lang ? root.I18n.lang : undefined;
  }

  function nightOn() {
    return !!(root.document && root.document.documentElement &&
      root.document.documentElement.getAttribute('data-night') === 'on');
  }

  function reducedMotion() {
    return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function buildStars(count) {
    var rand = mulberry32(202612);
    var list = [];
    var i;
    for (i = 0; i < count; i++) {
      list.push({
        x: rand(),
        y: rand(),
        r: rand() < 0.86 ? 0.55 : 1.05,
        a: 0.22 + rand() * 0.5
      });
    }
    return list;
  }

  function options() {
    return { altitudes: altitudes, counts: counts, satrecs: satrecs, satellite: root.satellite };
  }

  function stateAt(id) {
    return M.craftState(id, simMs, options());
  }

  function trackFor(state) {
    if (!state || state.kind !== 'station') return [];
    var rec = satrecs[state.id];
    var epoch = rec && (rec.jdsatepoch || rec.epochyr || 'set');
    var key = state.id + '|' + state.source + '|' + Math.round(state.altKm) + '|' + epoch;
    var slot = tracks[state.id];
    if (slot && slot.key === key) return slot.samples;
    var samples = state.source === 'elements' && rec
      ? M.orbitTrack(rec, simMs, root.satellite, TRACK_N)
      : M.fallbackTrack(state.id, state.altKm, TRACK_N);
    if (!samples.length) samples = M.fallbackTrack(state.id, state.altKm, TRACK_N);
    tracks[state.id] = { key: key, samples: samples };
    return samples;
  }

  function ringsFor(id) {
    if (!shellCache[id]) {
      shellCache[id] = M.shellRings(id).map(function (ring) {
        return M.ringSamples(ring.altKm, ring.incDeg, ring.raanDeg, 84);
      });
    }
    return shellCache[id];
  }

  function toScreen(x, y, z, frame) {
    var p = M.project(x, y, z, azimuth, tilt);
    return { x: frame.cx + p.x * frame.px, y: frame.cy + p.y * frame.px, depth: p.depth };
  }

  function litAmount(point, sun) {
    return point.x * sun.x + point.y * sun.y + point.z * sun.z;
  }

  function drawStars(ctx, w, h, ink) {
    var i;
    ctx.fillStyle = ink;
    for (i = 0; i < stars.length; i++) {
      var star = stars[i];
      ctx.globalAlpha = star.a;
      ctx.beginPath();
      ctx.arc(star.x * w, star.y * h, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function strokeRuns(ctx, pts, frame, wantBack) {
    ctx.beginPath();
    var drawing = false;
    var i;
    for (i = 0; i <= pts.length; i++) {
      var point = pts[i % pts.length];
      var s = toScreen(point.x, point.y, point.z, frame);
      var hidden = M.occluded(s.depth, s.x, s.y, frame.cx, frame.cy, frame.earthR);
      var on = (s.depth > 0) === wantBack && !hidden;
      if (!on) {
        drawing = false;
        continue;
      }
      if (!drawing) {
        ctx.moveTo(s.x, s.y);
        drawing = true;
      } else ctx.lineTo(s.x, s.y);
    }
    ctx.stroke();
  }

  function orbitStyle(id, kind, active, dim) {
    var night = nightOn();
    var color = M.trackColor(id, night);
    var front = kind === 'shell' ? 0.28 : 0.9;
    var back = kind === 'shell' ? 0.12 : 0.34;
    var width = kind === 'shell' ? 1 : 1.35;
    if (active) {
      front = 0.98;
      back = 0.5;
      width = kind === 'shell' ? 1.7 : 2.25;
    } else if (dim) {
      front *= 0.28;
      back *= 0.28;
    }
    return { color: color, front: front, back: back, width: width };
  }

  function drawOrbit(ctx, pts, frame, style) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width;
    ctx.globalAlpha = style.back;
    strokeRuns(ctx, pts, frame, true);
    ctx.restore();
  }

  function drawOrbitFront(ctx, pts, frame, style) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width;
    ctx.globalAlpha = style.front;
    strokeRuns(ctx, pts, frame, false);
    ctx.restore();
  }

  function drawEarth(ctx, frame, palette, sun) {
    var air = ctx.createRadialGradient(frame.cx, frame.cy, frame.earthR * 0.86, frame.cx, frame.cy, frame.earthR * 1.55);
    air.addColorStop(0, palette.air);
    air.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = air;
    ctx.beginPath();
    ctx.arc(frame.cx, frame.cy, frame.earthR * 1.55, 0, Math.PI * 2);
    ctx.fill();

    var light = toScreen(sun.x, sun.y, sun.z, frame);
    var lx = light.x - frame.cx;
    var ly = light.y - frame.cy;
    var llen = Math.hypot(lx, ly) || 1;
    lx /= llen;
    ly /= llen;
    var r = frame.earthR;
    ctx.save();
    ctx.beginPath();
    ctx.arc(frame.cx, frame.cy, r, 0, Math.PI * 2);
    ctx.clip();
    var g = ctx.createLinearGradient(frame.cx - lx * r, frame.cy - ly * r, frame.cx + lx * r, frame.cy + ly * r);
    g.addColorStop(0, palette.earthShadow);
    g.addColorStop(0.42, palette.earthMid);
    g.addColorStop(1, palette.earthLit);
    ctx.fillStyle = g;
    ctx.fillRect(frame.cx - r - 2, frame.cy - r - 2, r * 2 + 4, r * 2 + 4);
    drawLand(ctx, frame, palette, sun);
    drawGraticule(ctx, frame, palette, sun);
    var shade = ctx.createRadialGradient(frame.cx, frame.cy, r * 0.55, frame.cx, frame.cy, r);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = shade;
    ctx.fillRect(frame.cx - r - 2, frame.cy - r - 2, r * 2 + 4, r * 2 + 4);
    var spec = ctx.createRadialGradient(
      frame.cx + lx * r * 0.42, frame.cy + ly * r * 0.42, r * 0.02,
      frame.cx + lx * r * 0.42, frame.cy + ly * r * 0.42, r * 0.55
    );
    spec.addColorStop(0, palette.specular);
    spec.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = spec;
    ctx.beginPath();
    ctx.arc(frame.cx, frame.cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(frame.cx, frame.cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = palette.limb;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.globalAlpha = 1;
    drawPole(ctx, frame, palette, 1);
  }

  function drawPole(ctx, frame, palette, z) {
    var p = toScreen(0, 0, z, frame);
    if (p.depth > 0) return;
    ctx.fillStyle = palette.limb;
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.4, frame.earthR * 0.035), 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawGraticule(ctx, frame, palette, sun) {
    var gmst = M.gmstRad(simMs);
    ctx.lineWidth = nightOn() ? 1.05 : 0.7;
    ctx.lineJoin = 'round';
    var lon;
    for (lon = -180; lon < 180; lon += 30) strokeSurface(ctx, frame, palette, sun, meridian(lon, gmst));
    var lat;
    for (lat = -60; lat <= 60; lat += 30) strokeSurface(ctx, frame, palette, sun, parallel(lat, gmst));
  }

  function meridian(lon, gmst) {
    var pts = [];
    var lat;
    for (lat = -80; lat <= 80; lat += 8) pts.push(M.surfacePoint(lat, lon, gmst));
    return pts;
  }

  function parallel(lat, gmst) {
    var pts = [];
    var lon;
    for (lon = -180; lon < 180; lon += 12) pts.push(M.surfacePoint(lat, lon, gmst));
    return pts;
  }

  function strokeSurface(ctx, frame, palette, sun, pts) {
    var drawing = false;
    var lit = true;
    var i;
    for (i = 0; i < pts.length; i++) {
      var point = pts[i];
      var s = toScreen(point.x, point.y, point.z, frame);
      if (s.depth > 0) {
        drawing = false;
        continue;
      }
      var day = litAmount(point, sun) >= -0.05;
      if (!drawing || day !== lit) {
        if (drawing) ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.strokeStyle = day ? palette.graticule : palette.graticuleNight;
        drawing = true;
        lit = day;
      } else ctx.lineTo(s.x, s.y);
    }
    if (drawing) ctx.stroke();
  }

  function drawLand(ctx, frame, palette, sun) {
    var gmst = M.gmstRad(simMs);
    var i;
    for (i = 0; i < LAND.length; i++) fillLand(ctx, frame, palette, sun, LAND[i], gmst);
  }

  function fillLand(ctx, frame, palette, sun, ring, gmst) {
    var front = [];
    var light = 0;
    var j;
    for (j = 0; j < ring.length; j++) {
      var point = M.surfacePoint(ring[j][0], ring[j][1], gmst);
      var s = toScreen(point.x, point.y, point.z, frame);
      if (s.depth > 0) continue;
      front.push(s);
      light += litAmount(point, sun);
    }
    if (front.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(front[0].x, front[0].y);
    for (j = 1; j < front.length; j++) ctx.lineTo(front[j].x, front[j].y);
    ctx.closePath();
    ctx.fillStyle = light / front.length >= -0.02 ? palette.land : palette.landNight;
    ctx.fill();
  }

  function pushMarker(frame, id, scene, radius, color) {
    var s = toScreen(scene.x, scene.y, scene.z, frame);
    if (M.occluded(s.depth, s.x, s.y, frame.cx, frame.cy, frame.earthR)) return null;
    markers.push({
      id: id,
      x: s.x,
      y: s.y,
      r: radius,
      depth: s.depth,
      color: color,
      back: s.depth > 0
    });
    return s;
  }

  function drawMarkers(ctx, frame, palette) {
    var i;
    for (i = 0; i < markers.length; i++) {
      var marker = markers[i];
      ctx.save();
      ctx.globalAlpha = marker.back ? 0.55 : 1;
      var glow = ctx.createRadialGradient(marker.x, marker.y, 0, marker.x, marker.y, marker.r * 4.2);
      glow.addColorStop(0, marker.color);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha *= marker.id === selected ? 0.55 : 0.28;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, marker.r * 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = marker.back ? 0.7 : 1;
      ctx.fillStyle = marker.color;
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, marker.r, 0, Math.PI * 2);
      ctx.fill();
      if (marker.id === selected) {
        ctx.strokeStyle = palette.limb;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(marker.x, marker.y, marker.r + 4.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawLabel(ctx, frame, palette, state) {
    if (!state) return;
    var spot = null;
    var i;
    for (i = markers.length - 1; i >= 0; i--) {
      if (markers[i].id === state.id) {
        spot = markers[i];
        break;
      }
    }
    if (!spot) return;
    var text = tr(state.nameKey);
    ctx.font = '12px "Helvetica Neue", Helvetica, Arial, sans-serif';
    var width = ctx.measureText(text).width;
    var x = spot.x + 10;
    var y = spot.y - 10;
    if (x + width > frame.w - 8) x = spot.x - width - 10;
    if (y < 14) y = spot.y + 16;
    ctx.fillStyle = palette.label;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  function shellMarker(id) {
    var rings = ringsFor(id);
    if (!rings.length || !rings[0].length) return null;
    var spec = M.CATALOG[id];
    var alt = spec.altKm;
    var angle = (simMs / 1000) / M.periodSeconds(alt) * Math.PI * 2 + spec.phase;
    var index = Math.round(((angle % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * rings[0].length);
    return rings[0][index % rings[0].length];
  }

  function visibleShell(id) {
    return shellsOn || selected === id;
  }

  function draw() {
    var canvas = document.getElementById('neo-canvas');
    var stage = canvas && canvas.parentNode;
    if (!canvas || !stage || !M) return;
    var w = stage.clientWidth;
    var h = stage.clientHeight;
    if (w < 2 || h < 2) return;
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    var bw = Math.round(w * dpr);
    var bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var palette = M.palette(nightOn());
    ctx.fillStyle = palette.sky;
    ctx.fillRect(0, 0, w, h);
    drawStars(ctx, w, h, palette.star);

    var sun = M.sunVector(simMs);
    var outer = 2.55;
    var px = (Math.min(w, h) * 0.46 * zoom) / outer;
    var frame = {
      w: w,
      h: h,
      cx: w / 2,
      cy: h / 2 + 2,
      px: px,
      earthR: px
    };
    markers = [];
    var dim = !!selected;
    var stations = ['tiangong', 'iss', 'hubble'];
    var shells = ['starlink', 'kuiper'];
    var prepared = [];
    var i;
    for (i = 0; i < stations.length; i++) {
      var state = stateAt(stations[i]);
      prepared.push({
        state: state,
        pts: trackFor(state),
        style: orbitStyle(state.id, 'station', selected === state.id, dim && selected !== state.id)
      });
    }
    var shellDraw = [];
    for (i = 0; i < shells.length; i++) {
      if (!visibleShell(shells[i])) continue;
      var shellState = stateAt(shells[i]);
      shellDraw.push({
        state: shellState,
        rings: ringsFor(shells[i]),
        style: orbitStyle(shells[i], 'shell', selected === shells[i], dim && selected !== shells[i])
      });
    }

    for (i = 0; i < shellDraw.length; i++) {
      var ring;
      for (ring = 0; ring < shellDraw[i].rings.length; ring++) {
        drawOrbit(ctx, shellDraw[i].rings[ring], frame, shellDraw[i].style);
      }
    }
    for (i = 0; i < prepared.length; i++) drawOrbit(ctx, prepared[i].pts, frame, prepared[i].style);
    drawEarth(ctx, frame, palette, sun);
    for (i = 0; i < shellDraw.length; i++) {
      for (ring = 0; ring < shellDraw[i].rings.length; ring++) {
        drawOrbitFront(ctx, shellDraw[i].rings[ring], frame, shellDraw[i].style);
      }
    }
    for (i = 0; i < prepared.length; i++) drawOrbitFront(ctx, prepared[i].pts, frame, prepared[i].style);

    for (i = 0; i < shellDraw.length; i++) {
      var at = shellMarker(shellDraw[i].state.id);
      if (at) pushMarker(frame, shellDraw[i].state.id, at, selected === shellDraw[i].state.id ? 3.4 : 2.2, shellDraw[i].style.color);
    }
    for (i = 0; i < prepared.length; i++) {
      pushMarker(frame, prepared[i].state.id, prepared[i].state.scene, selected === prepared[i].state.id ? 3.8 : 3.1, prepared[i].style.color);
    }
    drawMarkers(ctx, frame, palette);
    if (selected) {
      var chosen = null;
      for (i = 0; i < prepared.length; i++) if (prepared[i].state.id === selected) chosen = prepared[i].state;
      for (i = 0; i < shellDraw.length; i++) if (shellDraw[i].state.id === selected) chosen = shellDraw[i].state;
      drawLabel(ctx, frame, palette, chosen);
    }
  }

  function text(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function formatAlt(state) {
    if (!state) return '—';
    if (state.kind === 'shell' && state.id === 'kuiper') return tr('neo_alt_range', state.altLo, state.altHi);
    return tr('neo_alt', state.altKm);
  }

  function noteKey(state) {
    if (!state) return 'neo_overview';
    if (state.kind === 'shell') return 'neo_shell';
    return state.source === 'elements' ? 'neo_elements' : 'neo_fallback';
  }

  function sync() {
    var state = selected ? stateAt(selected) : null;
    var name = document.getElementById('neo-name');
    if (name) {
      name.textContent = state ? tr(state.nameKey) : '';
      name.hidden = !state;
    }
    var note = document.getElementById('neo-note');
    if (note) {
      var key = noteKey(state);
      note.setAttribute('data-i18n', key);
      note.textContent = tr(key);
    }
    var facts = document.getElementById('neo-facts');
    if (facts) facts.hidden = !state;
    text('neo-alt', state ? formatAlt(state) : '—');
    text('neo-inc', state ? tr('neo_inc', state.incDeg) : '—');
    var speedWrap = document.getElementById('neo-speed-wrap');
    var countWrap = document.getElementById('neo-count-wrap');
    var shell = state && state.kind === 'shell';
    if (speedWrap) speedWrap.hidden = !state || shell;
    if (countWrap) countWrap.hidden = !shell;
    text('neo-speed', state && !shell ? tr('neo_kms', state.speedKmS) : '—');
    var countText = '—';
    if (shell) countText = state.count == null ? '—' : Math.round(state.count).toLocaleString(lang());
    text('neo-count', countText);

    var play = document.getElementById('neo-play');
    if (play) {
      var locked = reducedMotion();
      if (locked) paused = true;
      play.disabled = locked;
      play.setAttribute('data-i18n', paused ? 'neo_play' : 'neo_pause');
      play.textContent = tr(paused ? 'neo_play' : 'neo_pause');
      play.setAttribute('aria-pressed', paused ? 'false' : 'true');
    }
    var shells = document.getElementById('neo-shells');
    if (shells) {
      shells.setAttribute('aria-pressed', shellsOn ? 'true' : 'false');
      shells.classList.toggle('is-on', shellsOn);
    }
    var rows = document.querySelectorAll('#card-near tr[data-neo]');
    rows.forEach(function (row) {
      var on = row.getAttribute('data-neo') === selected;
      row.classList.toggle('is-selected', on);
      var btn = row.querySelector('.neo-name-btn');
      if (!btn) return;
      if (on) btn.setAttribute('aria-pressed', 'true');
      else btn.setAttribute('aria-pressed', 'false');
    });
  }

  function select(id) {
    selected = M.toggleSelection(selected, id);
    if (selected && M.CATALOG[selected] && M.CATALOG[selected].kind === 'shell') shellsOn = true;
    sync();
    if (offscreenFlag) draw();
    else ensureLoop();
    draw();
  }

  function setPaused(next) {
    if (reducedMotion()) next = true;
    paused = !!next;
    sync();
    if (paused && !drag && !pinch) {
      draw();
      stopLoop();
    } else ensureLoop();
  }

  function setShells(on) {
    shellsOn = !!on;
    if (!shellsOn && selected && M.CATALOG[selected] && M.CATALOG[selected].kind === 'shell') selected = null;
    sync();
    draw();
  }

  function resetAll() {
    var view = M.resetView();
    azimuth = view.azimuth;
    tilt = view.tilt;
    zoom = view.zoom;
    selected = null;
    simMs = Date.now();
    sync();
    draw();
  }

  function computeOffscreen() {
    if (document.hidden) return true;
    var card = document.getElementById('card-near');
    if (!card || card.hidden || card.classList.contains('is-layout-hidden')) return true;
    if (observerReady) return !intersecting;
    var rect = card.getBoundingClientRect();
    var vh = root.innerHeight || 0;
    var vw = root.innerWidth || 0;
    if (rect.width < 2 || rect.height < 2) return true;
    return rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw;
  }

  function wantsFrame() {
    if (offscreenFlag) return false;
    if (drag || pinch) return true;
    if (reducedMotion() || paused) return false;
    return true;
  }

  function stopLoop() {
    loopOn = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    lastNow = null;
  }

  function ensureLoop() {
    if (loopOn || !wantsFrame()) return;
    loopOn = true;
    lastNow = null;
    rafId = requestAnimationFrame(frame);
  }

  function frame(now) {
    rafId = 0;
    if (!loopOn) return;
    if (lastNow == null) lastNow = now;
    var dt = Math.min(48, Math.max(0, now - lastNow));
    lastNow = now;
    simMs = M.stepTime(simMs, dt, !paused, reducedMotion());
    draw();
    if (selected && now - lastReadout > 240) {
      lastReadout = now;
      sync();
    }
    if (wantsFrame()) rafId = requestAnimationFrame(frame);
    else loopOn = false;
  }

  function refreshVisibility() {
    var was = offscreenFlag;
    offscreenFlag = computeOffscreen();
    if (offscreenFlag) {
      draw();
      stopLoop();
      return;
    }
    if (was || wantsFrame()) ensureLoop();
    else draw();
  }

  function canvasPoint(event) {
    var canvas = document.getElementById('neo-canvas');
    var rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (event.currentTarget.setPointerCapture) {
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch (e) { /* already gone */ }
    }
    if (pointers.size >= 2) {
      var pts = Array.from(pointers.values());
      pinch = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1, zoom: zoom };
      drag = null;
      ensureLoop();
      return;
    }
    drag = {
      x: event.clientX,
      y: event.clientY,
      moved: false,
      az: azimuth,
      tilt: tilt,
      pointerId: event.pointerId
    };
    ensureLoop();
  }

  function onPointerMove(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size >= 2 && pinch) {
      var pts = Array.from(pointers.values());
      var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      zoom = M.applyPinchZoom(pinch.zoom, dist / pinch.dist);
      draw();
      return;
    }
    if (!drag || event.pointerId !== drag.pointerId) return;
    var dx = event.clientX - drag.x;
    var dy = event.clientY - drag.y;
    if (dx * dx + dy * dy > 16) drag.moved = true;
    if (!drag.moved) return;
    var view = M.applyPointerDrag(drag.az, drag.tilt, dx, dy);
    azimuth = view.azimuth;
    tilt = view.tilt;
    draw();
  }

  function onPointerUp(event) {
    var moved = !!(drag && drag.pointerId === event.pointerId && drag.moved);
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1) {
      var rest = null;
      pointers.forEach(function (point, id) { rest = { id: id, x: point.x, y: point.y }; });
      drag = rest ? { x: rest.x, y: rest.y, moved: true, az: azimuth, tilt: tilt, pointerId: rest.id } : null;
    } else {
      drag = null;
      if (!moved) {
        var at = canvasPoint(event);
        var hit = M.hitMarker(markers, at.x, at.y);
        if (hit) select(hit);
        else if (event.pointerType !== 'mouse') {
          var now = Date.now();
          if (now - lastTap < 320) {
            resetAll();
            lastTap = 0;
          } else lastTap = now;
        }
      }
    }
    if (!wantsFrame()) stopLoop();
  }

  function onWheel(event) {
    event.preventDefault();
    var dy = event.deltaY;
    if (event.deltaMode === 1) dy *= 16;
    else if (event.deltaMode === 2) dy *= 80;
    zoom = M.applyWheelZoom(zoom, dy);
    draw();
  }

  function onKey(event) {
    var stepSize = event.shiftKey ? 0.06 : 0.16;
    if (event.key === 'ArrowLeft') azimuth -= stepSize;
    else if (event.key === 'ArrowRight') azimuth += stepSize;
    else if (event.key === 'ArrowUp') tilt = Math.max(0, Math.min(1.2, tilt - stepSize));
    else if (event.key === 'ArrowDown') tilt = Math.max(0, Math.min(1.2, tilt + stepSize));
    else if (event.key === '+' || event.key === '=') zoom = M.applyWheelZoom(zoom, -80);
    else if (event.key === '-' || event.key === '_') zoom = M.applyWheelZoom(zoom, 80);
    else if (event.key === 'Escape' && selected) {
      event.preventDefault();
      select(selected);
      return;
    } else return;
    event.preventDefault();
    draw();
  }

  function onFeed(event) {
    var detail = event && event.detail;
    var url = detail && detail.url ? String(detail.url) : '';
    if (url.indexOf('/api/satellites/elements') === -1) return;
    var next = M.parseElements(detail.body, root.satellite);
    var changed = false;
    M.IDS.forEach(function (id) {
      if (!next[id] && !satrecs[id]) return;
      if (next[id] !== satrecs[id]) changed = true;
    });
    if (!changed && !Object.keys(next).length) return;
    satrecs = next;
    tracks = {};
    sync();
    draw();
  }

  function onSnapshot(event) {
    var data = event && event.detail ? event.detail : {};
    altitudes = {
      iss: data.issAltitudeKm,
      tiangong: data.tiangongAltitudeKm,
      hubble: data.hubbleAltitudeKm
    };
    counts = {
      starlink: data.starlinkSatelliteCount,
      kuiper: data.kuiperSatelliteCount
    };
    tracks = {};
    sync();
    draw();
  }

  function bind(canvas) {
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', function (event) {
      event.preventDefault();
      resetAll();
    });
    canvas.addEventListener('keydown', onKey);
    var play = document.getElementById('neo-play');
    var shells = document.getElementById('neo-shells');
    var reset = document.getElementById('neo-reset');
    if (play) play.addEventListener('click', function () { setPaused(!paused); });
    if (shells) shells.addEventListener('click', function () { setShells(!shellsOn); });
    if (reset) reset.addEventListener('click', resetAll);
    var card = document.getElementById('card-near');
    if (card) {
      card.addEventListener('click', function (event) {
        var row = event.target.closest ? event.target.closest('#card-near tr[data-neo]') : null;
        if (!row) return;
        select(row.getAttribute('data-neo'));
      });
      card.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        var btn = event.target.closest ? event.target.closest('.neo-name-btn') : null;
        if (!btn) return;
        event.preventDefault();
        select(btn.getAttribute('data-neo'));
      });
    }
  }

  function init() {
    var canvas = document.getElementById('neo-canvas');
    var card = document.getElementById('card-near');
    if (!canvas || !card) return;
    if (reducedMotion()) paused = true;
    bind(canvas);
    if (root.ResizeObserver) {
      var observer = new root.ResizeObserver(function () { draw(); });
      observer.observe(canvas.parentNode);
    }
    if (root.IntersectionObserver) {
      var io = new root.IntersectionObserver(function (entries) {
        observerReady = true;
        intersecting = false;
        entries.forEach(function (entry) {
          if (entry.isIntersecting && entry.intersectionRatio > 0) intersecting = true;
        });
        refreshVisibility();
      }, { threshold: [0, 0.02] });
      io.observe(card);
    }
    document.addEventListener('visibilitychange', refreshVisibility);
    document.addEventListener('orbitly:night', function () { draw(); });
    document.addEventListener('orbitly:translated', function () { sync(); draw(); });
    document.addEventListener('orbitly:snapshot', onSnapshot);
    document.addEventListener('orbitly:feed', onFeed);
    document.addEventListener('orbitly:card-layout', function () {
      requestAnimationFrame(function () {
        refreshVisibility();
        draw();
      });
    });
    root.addEventListener('resize', draw);
    if (root.matchMedia) {
      var motion = root.matchMedia('(prefers-reduced-motion: reduce)');
      if (motion.addEventListener) {
        motion.addEventListener('change', function () {
          if (reducedMotion()) paused = true;
          sync();
          refreshVisibility();
        });
      }
    }
    sync();
    refreshVisibility();
  }

  var api = {
    redraw: function () { if (typeof document !== 'undefined') draw(); },
    select: function (id) { if (typeof document !== 'undefined') select(id); },
    resetView: function () { if (typeof document !== 'undefined') resetAll(); },
    setPaused: function (next) { if (typeof document !== 'undefined') setPaused(next); },
    setShells: function (on) { if (typeof document !== 'undefined') setShells(on); },
    getState: function () {
      return {
        selected: selected,
        paused: paused,
        shells: shellsOn,
        azimuth: azimuth,
        tilt: tilt,
        zoom: zoom,
        simMs: simMs,
        offscreen: offscreenFlag
      };
    }
  };

  root.OrbitlyNearEarth = api;

  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

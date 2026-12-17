/* Solar System in Motion: an angled orrery on the Solar System card.
 *
 * Positions are the JPL Keplerian elements in orrery-math.js. Constellation
 * boundaries, and altitude when a location is saved, come from astronomy-engine.
 * Nothing here refreshes the dashboard, writes history, or calls the network.
 */
(function () {
  'use strict';

  var M = window.OrbitlyOrreryMath;
  if (!M) return;

  var LOOK = {
    mercury: { rgb: [214, 196, 176], limb: [255, 248, 236], r: 0.72 },
    venus: { rgb: [232, 198, 140], limb: [255, 236, 204], r: 0.98, air: [255, 220, 160] },
    earth: { rgb: [58, 124, 198], limb: [196, 226, 255], r: 1.02, air: [120, 190, 255] },
    mars: { rgb: [198, 96, 62], limb: [255, 190, 156], r: 0.8 },
    jupiter: { rgb: [216, 178, 132], limb: [255, 230, 196], r: 1.85, bands: true },
    saturn: { rgb: [226, 198, 146], limb: [255, 236, 204], r: 1.58, ring: true },
    uranus: { rgb: [142, 214, 210], limb: [226, 255, 252], r: 1.16 },
    neptune: { rgb: [64, 104, 220], limb: [176, 200, 255], r: 1.12 },
    pluto: { rgb: [196, 176, 154], limb: [232, 220, 204], r: 0.68 }
  };

  var TRACK = {
    mercury: [255, 196, 130],
    venus: [255, 176, 120],
    earth: [176, 206, 255],
    mars: [255, 150, 110],
    jupiter: [232, 196, 140],
    saturn: [220, 204, 164],
    uranus: [150, 220, 226],
    neptune: [130, 168, 255],
    pluto: [206, 184, 154]
  };

  /* Same shapes as LOOK/TRACK, in greys. Night mode's red filter keeps the luminance. */
  var NIGHT_LOOK = {
    mercury: { rgb: [176, 176, 176], limb: [208, 208, 208], r: 0.72 },
    venus: { rgb: [198, 198, 198], limb: [220, 220, 220], r: 0.98, air: [176, 176, 176] },
    earth: { rgb: [142, 142, 142], limb: [188, 188, 188], r: 1.02, air: [160, 160, 160] },
    mars: { rgb: [118, 118, 118], limb: [168, 168, 168], r: 0.8 },
    jupiter: { rgb: [170, 170, 170], limb: [206, 206, 206], r: 1.85, bands: true },
    saturn: { rgb: [156, 156, 156], limb: [196, 196, 196], r: 1.58, ring: true },
    uranus: { rgb: [148, 148, 148], limb: [190, 190, 190], r: 1.16 },
    neptune: { rgb: [112, 112, 112], limb: [168, 168, 168], r: 1.12 },
    pluto: { rgb: [164, 164, 164], limb: [204, 204, 204], r: 0.68 }
  };

  var NIGHT_TRACK = {
    mercury: [150, 150, 150],
    venus: [168, 168, 168],
    earth: [184, 184, 184],
    mars: [132, 132, 132],
    jupiter: [172, 172, 172],
    saturn: [158, 158, 158],
    uranus: [140, 140, 140],
    neptune: [122, 122, 122],
    pluto: [136, 136, 136]
  };

  var ANGLED = 0.96;
  var stars = buildStars(200);
  var azimuth = -0.62;
  var tilt = ANGLED;
  var zoom = M.ZOOM_DEFAULT;
  var scale = 'full';
  var speedId = 'week';
  var playing = false;
  var simMs = Date.now();
  var selected = null;
  var hoverId = null;
  var drag = null;
  var pointers = {};
  var pointerCount = 0;
  var pinch = null;
  var lastTap = null;
  var raf = 0;
  var lastTick = 0;
  var fps = 0;
  var markers = [];
  var orbitYear = null;
  var orbitAu = null;
  var bgCanvas = null;
  var bgKey = '';

  function tr(key) {
    if (window.I18n && typeof I18n.t === 'function') return I18n.t.apply(I18n, arguments);
    return key;
  }

  function lang() {
    return window.I18n && I18n.lang ? I18n.lang : 'en';
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function rgba(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + a + ')';
  }

  function mix(rgb, toward, t) {
    return [
      Math.round(rgb[0] + (toward - rgb[0]) * t),
      Math.round(rgb[1] + (toward - rgb[1]) * t),
      Math.round(rgb[2] + (toward - rgb[2]) * t)
    ];
  }

  function nightOn() {
    return typeof document !== 'undefined' && document.documentElement &&
      document.documentElement.getAttribute('data-night') === 'on';
  }

  function bodyLook(id, night) {
    return (night ? NIGHT_LOOK : LOOK)[id];
  }

  function trackColor(id, night) {
    return (night ? NIGHT_TRACK : TRACK)[id];
  }

  function starInk(tone, night) {
    if (night) {
      if (tone === 'warm') return '#9a9a9a';
      if (tone === 'cool') return '#7d7d7d';
      return '#8c8c8c';
    }
    if (tone === 'warm') return '#ffe6c2';
    if (tone === 'cool') return '#c9dcff';
    return '#ffffff';
  }

  function sunPalette(night) {
    if (night) {
      return {
        reach: 3.2,
        glow: [
          [0, 'rgba(200,200,200,0.42)'],
          [0.1, 'rgba(140,140,140,0.16)'],
          [0.28, 'rgba(90,90,90,0.05)'],
          [1, 'rgba(40,40,40,0)']
        ],
        disk: ['#d2d2d2', '#a3a3a3', '#6e6e6e']
      };
    }
    return {
      reach: 7.2,
      glow: [
        [0, 'rgba(255, 252, 240, 0.95)'],
        [0.07, 'rgba(255, 228, 160, 0.55)'],
        [0.18, 'rgba(255, 176, 70, 0.2)'],
        [0.42, 'rgba(255, 120, 40, 0.06)'],
        [1, 'rgba(255, 80, 20, 0)']
      ],
      disk: ['#fffdf6', '#ffe7a3', '#ffb03a']
    };
  }

  function labelInk(night) {
    if (night) {
      return {
        line: 'rgba(184,184,184,0.7)',
        dot: '#d0d0d0',
        name: '#d8d8d8',
        sub: 'rgba(176,176,176,0.78)',
        ring: 'rgba(208,208,208,0.72)',
        hover: 'rgba(154,154,154,0.5)'
      };
    }
    return {
      line: 'rgba(255,255,255,0.82)',
      dot: '#fff',
      name: '#fff',
      sub: 'rgba(255,255,255,0.8)',
      ring: 'rgba(255,255,255,0.9)',
      hover: 'rgba(255,255,255,0.45)'
    };
  }

  function ringFill(which, night) {
    if (night) return which === 'back' ? 'rgba(120,120,120,0.4)' : 'rgba(170,170,170,0.62)';
    return which === 'back' ? 'rgba(214, 190, 148, 0.38)' : 'rgba(242, 224, 186, 0.78)';
  }

  function ringEdge(night) {
    return night ? 'rgba(190,190,190,0.45)' : 'rgba(255, 244, 220, 0.8)';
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
    var rnd = mulberry32(0x0bb7);
    var out = [];
    for (var i = 0; i < count; i++) {
      var warm = rnd();
      out.push({
        nx: rnd(),
        ny: rnd(),
        size: rnd() < 0.08 ? 1.7 : (rnd() < 0.25 ? 1.25 : 0.9),
        a: 0.25 + rnd() * 0.7,
        phase: rnd() * Math.PI * 2,
        speed: 0.4 + rnd() * 1.4,
        tone: warm > 0.82 ? 'warm' : (warm < 0.12 ? 'cool' : 'white')
      });
    }
    return out;
  }

  function bodyName(id) {
    return id.charAt(0).toUpperCase() + id.slice(1);
  }

  function formatDate(ms) {
    try {
      return new Date(ms).toLocaleDateString(lang(), {
        year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC'
      });
    } catch (e) {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }

  function formatPeriod(days) {
    if (days >= 500) return tr('orrery_period_years', days / 365.256363);
    return tr('orrery_period_days', days);
  }

  function constellationOf(body) {
    var symbol = '';
    if (window.Astronomy && Number.isFinite(body.raHours) && Number.isFinite(body.decDeg)) {
      try {
        symbol = Astronomy.Constellation(body.raHours, body.decDeg).symbol;
      } catch (e) {
        symbol = '';
      }
    }
    if (!symbol) return '—';
    return M.constellationName(symbol, lang()) || symbol;
  }

  function skyAltitudes(id) {
    if (id === 'earth' || !window.Astronomy || !window.OrbitlyLocation) return null;
    var loc = OrbitlyLocation.get();
    if (!loc) return null;
    try {
      var when = new Date(simMs);
      var observer = new Astronomy.Observer(loc.lat, loc.lon, 0);
      var equ = Astronomy.Equator(bodyName(id), when, observer, true, true);
      var hor = Astronomy.Horizon(when, observer, equ.ra, equ.dec, 'normal');
      var sun = Astronomy.Equator('Sun', when, observer, true, true);
      var sunHor = Astronomy.Horizon(when, observer, sun.ra, sun.dec, 'normal');
      return { altitude: hor.altitude, sunAltitude: sunHor.altitude };
    } catch (e) {
      return null;
    }
  }

  function visibilityText(body) {
    var sky = skyAltitudes(body.id);
    var kind = M.visibilityKind({
      body: body.id,
      elongationDeg: body.elongation ? body.elongation.degrees : null,
      limb: body.elongation ? body.elongation.limb : null,
      altitude: sky ? sky.altitude : null,
      sunAltitude: sky ? sky.sunAltitude : null
    });
    return tr('orrery_vis_' + kind);
  }

  function orbitsFor(ms) {
    var year = new Date(ms).getUTCFullYear();
    if (orbitAu && orbitYear === year) return orbitAu;
    orbitAu = {};
    M.ORDER.forEach(function (id) {
      orbitAu[id] = M.orbitSamples(id, ms, 192);
    });
    orbitYear = year;
    return orbitAu;
  }

  function projectVec(x, y, z) {
    return M.project(x, y, z, azimuth, tilt);
  }

  function screenDelta(vec) {
    var o = projectVec(0, 0, 0);
    var p = projectVec(vec.x, vec.y, vec.z);
    return { x: p.x - o.x, y: p.y - o.y, depth: p.depth - o.depth };
  }

  function drawBackground(ctx, w, h, dpr) {
    var night = nightOn();
    var key = w + 'x' + h + '@' + dpr + (night ? ':night' : '');
    if (!bgCanvas || bgKey !== key) {
      bgCanvas = document.createElement('canvas');
      bgCanvas.width = Math.max(1, Math.round(w * dpr));
      bgCanvas.height = Math.max(1, Math.round(h * dpr));
      var bctx = bgCanvas.getContext('2d');
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.fillStyle = '#000';
      bctx.fillRect(0, 0, w, h);
      var reach = Math.max(w, h);
      if (night) {
        paintBlob(bctx, w * 0.62, h * 0.62, reach * 0.22, 'rgba(42,42,42,0.16)');
      } else {
        paintBlob(bctx, w * 0.18, h * 0.78, reach * 0.5, 'rgba(46, 28, 92, 0.22)');
        paintBlob(bctx, w * 0.86, h * 0.18, reach * 0.42, 'rgba(16, 36, 84, 0.2)');
        paintBlob(bctx, w * 0.62, h * 0.62, reach * 0.28, 'rgba(92, 48, 18, 0.06)');
      }
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        bctx.globalAlpha = night ? Math.min(0.55, s.a * 0.6) : s.a;
        bctx.fillStyle = starInk(s.tone, night);
        var px = s.nx * w;
        var py = s.ny * h;
        if (s.size > 1.4) {
          bctx.beginPath();
          bctx.arc(px, py, s.size * 0.55, 0, Math.PI * 2);
          bctx.fill();
        } else {
          bctx.fillRect(px, py, s.size, s.size);
        }
      }
      bctx.globalAlpha = 1;
      bgKey = key;
    }
    ctx.drawImage(bgCanvas, 0, 0, w, h);
  }

  function paintBlob(ctx, x, y, r, color) {
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawSun(ctx, cx, cy, unit) {
    var ink = sunPalette(nightOn());
    var core = M.sunCoreRadius(unit, zoom);
    var glow = core * ink.reach;
    var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, glow);
    for (var i = 0; i < ink.glow.length; i++) g.addColorStop(ink.glow[i][0], ink.glow[i][1]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, glow, 0, Math.PI * 2);
    ctx.fill();
    var disk = ctx.createRadialGradient(cx - core * 0.18, cy - core * 0.22, core * 0.1, cx, cy, core);
    disk.addColorStop(0, ink.disk[0]);
    disk.addColorStop(0.55, ink.disk[1]);
    disk.addColorStop(1, ink.disk[2]);
    ctx.fillStyle = disk;
    ctx.beginPath();
    ctx.arc(cx, cy, core, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawTrack(ctx, pts, rgb, mode) {
    if (pts.length < 2) return;
    var gain = mode.dim ? 0.36 : 1;
    var hair = mix(rgb, 255, 0.62);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.strokeStyle = rgba(rgb, (mode.emphasize ? 0.3 : 0.16) * gain);
    ctx.lineWidth = mode.emphasize ? 5.5 : 3.4;
    ctx.stroke();
    ctx.strokeStyle = rgba(hair, (mode.emphasize ? 0.95 : 0.72) * gain);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawRings(ctx, sx, sy, pr, which) {
    var basis = M.ringBasis(M.SATURN_POLE);
    var su = screenDelta(basis.u);
    var sv = screenDelta(basis.v);
    var major = Math.max(Math.hypot(su.x, su.y), Math.hypot(sv.x, sv.y)) || 1;
    var px = (pr * 2.35) / major;
    var samples = [];
    var n = 72;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2;
      var c = Math.cos(a), s = Math.sin(a);
      var depth = c * su.depth + s * sv.depth;
      function at(frac) {
        return {
          x: sx + (c * su.x + s * sv.x) * px * frac,
          y: sy + (c * su.y + s * sv.y) * px * frac
        };
      }
      samples.push({ depth: depth, inner: at(0.58), gap: at(0.74), outerIn: at(0.8), outer: at(1) });
    }
    ctx.fillStyle = ringFill(which, nightOn());
    band(ctx, samples, 'inner', 'gap', which);
    band(ctx, samples, 'outerIn', 'outer', which);
    if (which === 'front') {
      ctx.beginPath();
      var started = false;
      for (var i = 0; i < samples.length; i++) {
        if (samples[i].depth >= 0) { started = false; continue; }
        var p = samples[i].outer;
        if (!started) { ctx.moveTo(p.x, p.y); started = true; }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = ringEdge(nightOn());
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function band(ctx, samples, innerKey, outerKey, which) {
    var run = [];
    function flush() {
      if (run.length < 2) { run = []; return; }
      ctx.beginPath();
      ctx.moveTo(run[0][outerKey].x, run[0][outerKey].y);
      for (var i = 1; i < run.length; i++) ctx.lineTo(run[i][outerKey].x, run[i][outerKey].y);
      for (var j = run.length - 1; j >= 0; j--) ctx.lineTo(run[j][innerKey].x, run[j][innerKey].y);
      ctx.closePath();
      ctx.fill();
      run = [];
    }
    for (var i = 0; i < samples.length; i++) {
      var back = samples[i].depth >= 0;
      var want = which === 'back' ? back : !back;
      if (want) run.push(samples[i]);
      else flush();
    }
    flush();
  }

  function drawPlanet(ctx, marker, light) {
    var look = bodyLook(marker.id, nightOn());
    var sx = marker.x, sy = marker.y, pr = marker.r;
    if (look.air) {
      var air = ctx.createRadialGradient(sx, sy, pr * 0.8, sx, sy, pr * 1.55);
      air.addColorStop(0, rgba(look.air, 0));
      air.addColorStop(0.55, rgba(look.air, 0.18));
      air.addColorStop(1, rgba(look.air, 0));
      ctx.fillStyle = air;
      ctx.beginPath();
      ctx.arc(sx, sy, pr * 1.55, 0, Math.PI * 2);
      ctx.fill();
    }
    if (look.ring) drawRings(ctx, sx, sy, pr, 'back');
    var gx = sx + light.x * pr * 0.46;
    var gy = sy + light.y * pr * 0.46;
    var g = ctx.createRadialGradient(gx, gy, pr * 0.05, sx - light.x * pr * 0.2, sy - light.y * pr * 0.2, pr * 1.08);
    g.addColorStop(0, rgba(look.limb, 1));
    g.addColorStop(0.22, rgba(look.rgb, 1));
    g.addColorStop(0.58, rgba(mix(look.rgb, 0, 0.55), 1));
    g.addColorStop(1, '#020208');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, pr, 0, Math.PI * 2);
    ctx.fill();
    if (look.bands && pr >= 8) {
      var pole = screenDelta({ x: 0, y: 0, z: 1 });
      var plen = Math.hypot(pole.x, pole.y) || 1;
      var px = pole.x / plen, py = pole.y / plen;
      var ex = -py, ey = px;
      ctx.save();
      ctx.beginPath();
      ctx.arc(sx, sy, pr, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = nightOn() ? 'rgba(72,72,72,0.55)' : 'rgba(120, 74, 42, 0.42)';
      ctx.lineWidth = Math.max(1, pr * 0.14);
      for (var s = -0.42; s <= 0.42; s += 0.28) {
        ctx.beginPath();
        var ox = px * pr * s, oy = py * pr * s;
        ctx.moveTo(sx + ox - ex * pr, sy + oy - ey * pr);
        ctx.lineTo(sx + ox + ex * pr, sy + oy + ey * pr);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (look.ring) drawRings(ctx, sx, sy, pr, 'front');
    if (marker.id === selected || marker.id === hoverId) {
      ctx.beginPath();
      ctx.arc(sx, sy, pr + 3.5, 0, Math.PI * 2);
      var ring = labelInk(nightOn());
      ctx.strokeStyle = marker.id === selected ? ring.ring : ring.hover;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function labelLines(body) {
    var name = tr('planet_' + body.id);
    var sun = tr('orrery_au', body.sunAu);
    var earth = body.id === 'earth' ? '—' : tr('orrery_au', body.earthAu);
    var speed = tr('orrery_kms', body.speed);
    var third = speed;
    if (body.elongation) third += '  ·  ' + tr('orrery_deg', body.elongation.degrees);
    return [name, sun + '  ·  ' + earth, third];
  }

  function drawCallouts(ctx, w, h, shown) {
    if (!shown.length) return;
    var font = '"Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.font = '600 11px ' + font;
    var sizes = {};
    shown.forEach(function (body) {
      var lines = labelLines(body);
      var width = 0;
      ctx.font = '600 11px ' + font;
      width = Math.max(width, ctx.measureText(lines[0]).width);
      ctx.font = '11px ' + font;
      width = Math.max(width, ctx.measureText(lines[1]).width, ctx.measureText(lines[2]).width);
      sizes[body.id] = { w: width + 4, h: 40 };
    });
    var anchors = shown.map(function (body) {
      var marker = markerById(body.id);
      return { id: body.id, x: marker.x, y: marker.y };
    });
    var placed = M.placeLabels(anchors, { x: 8, y: 8, w: w - 16, h: h - 16 }, function (id) {
      return sizes[id];
    });
    var kept = [];
    placed.forEach(function (box) {
      var blocked = false;
      for (var i = 0; i < kept.length; i++) {
        var other = kept[i];
        var apart = box.x + box.w + 4 <= other.x || other.x + other.w + 4 <= box.x ||
          box.y + box.h + 4 <= other.y || other.y + other.h + 4 <= box.y;
        if (!apart) blocked = true;
      }
      if (!blocked || box.id === selected) {
        var marker = markerById(box.id);
        if (marker) nudgeLabel(box, marker, w, h);
        kept.push(box);
      }
    });
    kept.forEach(function (box) {
      var body = null;
      for (var i = 0; i < shown.length; i++) if (shown[i].id === box.id) body = shown[i];
      if (!body) return;
      var marker = markerById(body.id);
      var lines = labelLines(body);
      var left = (box.x + box.w / 2) < marker.x;
      var tipX = left ? box.x + box.w : box.x;
      var tipY = box.y + 7;
      var dx = tipX - marker.x;
      var dy = tipY - marker.y;
      var dist = Math.hypot(dx, dy) || 1;
      var startX = marker.x + (dx / dist) * (marker.r + 3);
      var startY = marker.y + (dy / dist) * (marker.r + 3);
      var ink = labelInk(nightOn());
      ctx.strokeStyle = ink.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(tipX, tipY);
      ctx.lineTo(left ? tipX - 7 : tipX + 7, tipY);
      ctx.stroke();
      ctx.fillStyle = ink.dot;
      ctx.fillRect(startX - 1.15, startY - 1.15, 2.3, 2.3);
      var tx = left ? tipX - 10 : tipX + 10;
      ctx.textAlign = left ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.font = '600 11px ' + font;
      paintLine(ctx, lines[0], tx, box.y, ink.name);
      ctx.font = '11px ' + font;
      paintLine(ctx, lines[1], tx, box.y + 13, ink.sub);
      paintLine(ctx, lines[2], tx, box.y + 26, ink.sub);
    });
  }

  function paintLine(ctx, text, x, y, color) {
    ctx.fillStyle = 'rgba(0,0,0,0.9)';
    ctx.fillText(text, x + 1, y + 1);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function nudgeLabel(box, marker, w, h) {
    var cx = box.x + box.w / 2;
    var cy = box.y + box.h / 2;
    var dx = cx - marker.x;
    var dy = cy - marker.y;
    var dist = Math.hypot(dx, dy) || 1;
    var need = marker.r + 28;
    if (dist >= need) return;
    var push = need - dist;
    box.x = clamp(box.x + (dx / dist) * push, 8, w - box.w - 8);
    box.y = clamp(box.y + (dy / dist) * push, 8, h - box.h - 8);
  }

  function markerById(id) {
    for (var i = 0; i < markers.length; i++) if (markers[i].id === id) return markers[i];
    return null;
  }

  function hitTest(x, y) {
    var best = null;
    var bestD = 1e9;
    for (var i = 0; i < markers.length; i++) {
      var m = markers[i];
      var d = Math.hypot(x - m.x, y - m.y);
      if (d <= m.r + 8 && d < bestD) {
        best = m.id;
        bestD = d;
      }
    }
    return best;
  }

  function draw() {
    var canvas = document.getElementById('orrery-canvas');
    var stage = canvas && canvas.parentNode;
    if (!canvas || !stage) return;
    var w = stage.clientWidth;
    var h = stage.clientHeight;
    if (w < 2 || h < 2) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var bw = Math.round(w * dpr);
    var bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackground(ctx, w, h, dpr);

    var card = document.getElementById('card-solar');
    var maximized = card && card.classList.contains('is-maximized');
    var showAll = maximized && w >= 520 && h >= 280 && zoom >= 0.8;
    var unit = M.viewUnit(Math.min(w, h), scale, zoom, showAll);
    var disc = M.markerZoomScale(zoom);
    var cx = w / 2;
    var cy = h / 2 + (showAll ? 4 : 0);
    var bodies = M.systemAt(simMs);
    var samples = orbitsFor(simMs);
    var visibleIds = scale === 'inner' ? M.INNER : M.ORDER;

    visibleIds.forEach(function (id) {
      var raw = samples[id];
      if (!raw) return;
      var pts = [];
      for (var i = 0; i < raw.length; i++) {
        var s = M.scalePoint(raw[i].x, raw[i].y, raw[i].z, scale);
        var q = projectVec(s.x, s.y, s.z);
        pts.push({ x: cx + q.x * unit, y: cy + q.y * unit, depth: q.depth });
      }
      var mode = {
        emphasize: selected === id,
        dim: selected && selected !== id
      };
      drawTrack(ctx, pts, trackColor(id, nightOn()), mode);
    });

    drawSun(ctx, cx, cy, unit);

    var nextMarkers = [];
    var base = Math.max(6.5, Math.min(w, h) * 0.017);
    visibleIds.forEach(function (id) {
      var body = null;
      for (var i = 0; i < bodies.length; i++) if (bodies[i].id === id) body = bodies[i];
      var s = M.scalePoint(body.x, body.y, body.z, scale);
      var q = projectVec(s.x, s.y, s.z);
      nextMarkers.push({
        id: id,
        x: cx + q.x * unit,
        y: cy + q.y * unit,
        r: base * bodyLook(id, nightOn()).r * disc,
        depth: q.depth,
        body: body
      });
    });
    nextMarkers.sort(function (a, b) { return b.depth - a.depth; });
    markers = nextMarkers;
    nextMarkers.forEach(function (marker) {
      var toward = M.sunward(marker.body.x, marker.body.y, marker.body.z);
      var lit = screenDelta(toward);
      var llen = Math.hypot(lit.x, lit.y) || 1;
      drawPlanet(ctx, marker, { x: lit.x / llen, y: lit.y / llen });
    });

    var labeled = [];
    nextMarkers.forEach(function (marker) {
      var framed = marker.x >= -36 && marker.y >= -36 && marker.x <= w + 36 && marker.y <= h + 36;
      if ((showAll && framed) || marker.id === selected || marker.id === hoverId) labeled.push(marker.body);
    });
    drawCallouts(ctx, w, h, labeled);

    canvas.setAttribute('data-drawn', '1');
    updateReadout(bodies);
  }

  function updateReadout(bodies) {
    var dateEl = document.getElementById('orrery-date');
    var range = document.getElementById('orrery-range');
    var label = formatDate(simMs);
    if (dateEl && dateEl.textContent !== label) dateEl.textContent = label;
    if (range) {
      var index = String(M.dayIndex(simMs));
      if (range.value !== index && document.activeElement !== range) range.value = index;
      if (range.getAttribute('aria-valuetext') !== label) range.setAttribute('aria-valuetext', label);
    }
    if (!selected) return;
    var body = null;
    for (var i = 0; i < bodies.length; i++) if (bodies[i].id === selected) body = bodies[i];
    if (!body) return;
    var name = document.getElementById('orrery-hud-name');
    if (name) name.textContent = tr('planet_' + body.id);
    var note = document.getElementById('orrery-hud-note');
    if (note) {
      if (body.dwarf) {
        note.hidden = false;
        note.textContent = tr('orrery_dwarf') + '  ·  ' + tr('orrery_inclination') + ' ' + tr('orrery_deg', body.inc);
      } else {
        note.hidden = true;
        note.textContent = '';
      }
    }
    setFact('orrery-hud-sun', tr('orrery_au', body.sunAu));
    setFact('orrery-hud-earth', body.id === 'earth' ? '—' : tr('orrery_au', body.earthAu));
    setFact('orrery-hud-period', formatPeriod(body.periodDays));
    setFact('orrery-hud-speed', tr('orrery_kms', body.speed));
    setFact('orrery-hud-const', constellationOf(body));
    setFact('orrery-hud-elong', body.elongation ? tr('orrery_deg', body.elongation.degrees) : '—');
    setFact('orrery-hud-vis', visibilityText(body));
  }

  function setFact(id, text) {
    var el = document.getElementById(id);
    if (el && el.textContent !== text) el.textContent = text;
  }

  function syncTransport() {
    var play = document.getElementById('orrery-play');
    if (play) {
      play.setAttribute('aria-pressed', playing ? 'true' : 'false');
      var label = tr(playing ? 'orrery_pause' : 'orrery_play');
      play.textContent = label;
      play.setAttribute('aria-label', label);
    }
    document.querySelectorAll('[data-speed]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-speed') === speedId ? 'true' : 'false');
    });
    document.querySelectorAll('[data-scale]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-scale') === scale ? 'true' : 'false');
    });
    var angled = tilt >= 0.2;
    document.querySelectorAll('[data-view]').forEach(function (btn) {
      var on = btn.getAttribute('data-view') === 'angled' ? angled : !angled;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    document.querySelectorAll('.orrery-planet').forEach(function (btn) {
      var on = btn.getAttribute('data-planet') === selected;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.classList.toggle('is-selected', on);
    });
    var hud = document.getElementById('orrery-hud');
    if (hud) hud.hidden = !selected;
  }

  function setPlaying(on) {
    playing = !!on;
    syncTransport();
    if (playing) ensureLoop();
    else if (!drag && !pinch) stopLoop();
    draw();
  }

  function select(id) {
    selected = id || null;
    hoverId = null;
    if (selected && scale === 'inner' && M.INNER.indexOf(selected) === -1) scale = 'full';
    syncTransport();
    draw();
  }

  function ensureLoop() {
    if (raf) return;
    lastTick = 0;
    raf = requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (!raf) return;
    cancelAnimationFrame(raf);
    raf = 0;
  }

  function loop(now) {
    raf = requestAnimationFrame(loop);
    var raw = lastTick ? (now - lastTick) / 1000 : 0;
    var dt = Math.min(0.05, raw);
    lastTick = now;
    if (raw > 0) fps = fps * 0.85 + (1 / raw) * 0.15;
    if (playing) {
      var stepped = M.stepTime(simMs, M.speedById(speedId).daysPerSecond, dt);
      simMs = stepped.ms;
      if (stepped.clamped) {
        playing = false;
        syncTransport();
      }
    }
    draw();
    if (!playing && !drag && !pinch) stopLoop();
  }

  function rememberPointer(event) {
    var id = event.pointerId;
    var fresh = !pointers[id];
    if (fresh) pointerCount++;
    pointers[id] = { x: event.clientX, y: event.clientY };
    return fresh;
  }

  function forgetPointer(id) {
    if (!pointers[id]) return;
    delete pointers[id];
    pointerCount--;
  }

  function pointerEntries() {
    var list = [];
    for (var id in pointers) {
      if (!Object.prototype.hasOwnProperty.call(pointers, id)) continue;
      list.push({ id: id, x: pointers[id].x, y: pointers[id].y });
    }
    return list;
  }

  function beginPinch() {
    var list = pointerEntries();
    if (list.length < 2) return;
    pinch = {
      a: list[0].id,
      b: list[1].id,
      dist: M.pointerSpan(list[0], list[1]),
      zoom: zoom
    };
    drag = null;
  }

  function anchorRemainingPointer() {
    var list = pointerEntries();
    if (list.length !== 1) {
      drag = null;
      return;
    }
    drag = M.handoffDrag(list[0], azimuth, tilt);
  }

  function onPointerDown(event) {
    var canvas = event.currentTarget;
    try { canvas.setPointerCapture(event.pointerId); } catch (err) { /* pointer already ended */ }
    var fresh = rememberPointer(event);
    if (pointerCount >= 2) beginPinch();
    else if (fresh) {
      pinch = null;
      drag = { x: event.clientX, y: event.clientY, moved: false, az: azimuth, tilt: tilt };
    }
    ensureLoop();
  }

  function onPointerMove(event) {
    var canvas = event.currentTarget;
    if (pointers[event.pointerId]) {
      pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
    }
    if (pinch && pointerCount >= 2) {
      var a = pointers[pinch.a];
      var b = pointers[pinch.b];
      if (!a || !b) return;
      var dist = M.pointerSpan(a, b);
      if (!(pinch.dist > 0)) {
        if (dist > 0) pinch.dist = dist;
        return;
      }
      zoom = M.pinchZoom(pinch.zoom, pinch.dist, dist);
      return;
    }
    if (drag) {
      var dx = event.clientX - drag.x;
      var dy = event.clientY - drag.y;
      if (dx * dx + dy * dy > 16) drag.moved = true;
      if (drag.moved) {
        var view = M.applyPointerDrag(drag.az, drag.tilt, dx, dy);
        azimuth = view.azimuth;
        tilt = view.tilt;
        syncTransport();
      }
      return;
    }
    var rect = canvas.getBoundingClientRect();
    var hit = hitTest(event.clientX - rect.left, event.clientY - rect.top);
    if (hit !== hoverId) {
      hoverId = hit;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      draw();
    }
  }

  function finishGesture(event, cancelled) {
    var canvas = event.currentTarget;
    var wasPinch = !!pinch;
    forgetPointer(event.pointerId);
    if (pointerCount >= 2) {
      beginPinch();
      return;
    }
    if (wasPinch) {
      pinch = null;
      anchorRemainingPointer();
      if (!drag && !playing) {
        draw();
        stopLoop();
      }
      return;
    }
    if (!drag) {
      if (!playing) stopLoop();
      return;
    }
    var moved = drag.moved;
    drag = null;
    if (!cancelled && !moved) {
      var rect = canvas.getBoundingClientRect();
      select(hitTest(event.clientX - rect.left, event.clientY - rect.top));
      noteTap(event);
    } else if (!playing) {
      draw();
      stopLoop();
    }
    canvas.style.cursor = hoverId ? 'pointer' : 'grab';
  }

  function onPointerUp(event) {
    finishGesture(event, false);
  }

  function onPointerCancel(event) {
    finishGesture(event, true);
  }

  function noteTap(event) {
    if (event.pointerType === 'mouse') return;
    var now = Date.now();
    if (lastTap && now - lastTap.t < 350 &&
        Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 28) {
      lastTap = null;
      resetZoomView();
      return;
    }
    lastTap = { t: now, x: event.clientX, y: event.clientY };
  }

  function onDoubleClick(event) {
    event.preventDefault();
    resetZoomView();
  }

  function resetZoomView() {
    var next = M.resetZoom();
    if (next === zoom) return;
    zoom = next;
    draw();
  }

  function onWheel(event) {
    event.preventDefault();
    var next = M.wheelZoom(zoom, event.deltaY, event.deltaMode);
    if (next === zoom) return;
    zoom = next;
    draw();
  }

  function onKey(event) {
    var step = event.shiftKey ? 0.06 : 0.16;
    if (event.key === 'ArrowLeft') azimuth -= step;
    else if (event.key === 'ArrowRight') azimuth += step;
    else if (event.key === 'ArrowUp') tilt = clamp(tilt - step, 0, 1.2);
    else if (event.key === 'ArrowDown') tilt = clamp(tilt + step, 0, 1.2);
    else return;
    event.preventDefault();
    syncTransport();
    draw();
  }

  function buildPlanets() {
    var box = document.getElementById('orrery-planets');
    if (!box || box.childElementCount) return;
    M.ORDER.forEach(function (id) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'orrery-planet';
      btn.setAttribute('data-planet', id);
      btn.setAttribute('role', 'option');
      btn.setAttribute('data-i18n', 'planet_' + id);
      btn.textContent = tr('planet_' + id);
      btn.addEventListener('click', function () {
        select(selected === id ? null : id);
      });
      box.appendChild(btn);
    });
  }

  function init() {
    var canvas = document.getElementById('orrery-canvas');
    var root = document.getElementById('orrery');
    if (!canvas || !root) return;
    var range = document.getElementById('orrery-range');
    if (range) {
      range.min = '0';
      range.max = String(M.spanDays());
      range.value = String(M.dayIndex(simMs));
      range.addEventListener('input', function () {
        simMs = M.fromDayIndex(Number(range.value));
        draw();
      });
    }
    var play = document.getElementById('orrery-play');
    if (play) play.addEventListener('click', function () { setPlaying(!playing); });
    var today = document.getElementById('orrery-today');
    if (today) today.addEventListener('click', function () {
      simMs = M.clampTime(Date.now());
      draw();
    });
    root.addEventListener('click', function (event) {
      var speed = event.target.closest('[data-speed]');
      if (speed) {
        speedId = speed.getAttribute('data-speed');
        syncTransport();
        return;
      }
      var nextScale = event.target.closest('[data-scale]');
      if (nextScale) {
        scale = nextScale.getAttribute('data-scale');
        syncTransport();
        draw();
        return;
      }
      var view = event.target.closest('[data-view]');
      if (view) {
        tilt = view.getAttribute('data-view') === 'top' ? 0 : ANGLED;
        syncTransport();
        draw();
      }
    });
    // Pointer events cover mouse, pen, and touch, so one drag mapping serves all of them.
    // A second pointer pinches; lifting back to one finger re-anchors the drag.
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('dblclick', onDoubleClick);
    // Wheel and trackpad pinch (ctrlKey) zoom the orrery. Non-passive so the page stays put.
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('keydown', onKey);
    canvas.addEventListener('pointerleave', function () {
      if (drag || pinch) return;
      if (hoverId) {
        hoverId = null;
        canvas.style.cursor = 'grab';
        draw();
      }
    });
    buildPlanets();
    syncTransport();
    if (window.ResizeObserver) {
      var observer = new ResizeObserver(function () { draw(); });
      observer.observe(canvas.parentNode);
    }
    window.addEventListener('resize', draw);
    document.addEventListener('orbitly:card-layout', function () {
      requestAnimationFrame(draw);
    });
    document.addEventListener('orbitly:translated', function () {
      syncTransport();
      draw();
    });
    document.addEventListener('orbitly:location-changed', function () { if (selected) draw(); });
    document.addEventListener('orbitly:night', function () {
      bgKey = '';
      draw();
    });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) stopLoop();
      else if (playing) ensureLoop();
      else draw();
    });
    draw();
  }

  window.orbitlyOrrery = {
    getState: function () {
      return {
        playing: playing,
        speedId: speedId,
        scale: scale,
        tilt: tilt,
        azimuth: azimuth,
        zoom: zoom,
        simMs: simMs,
        selected: selected,
        fps: fps,
        markers: markers.map(function (m) { return { id: m.id, x: m.x, y: m.y, r: m.r }; })
      };
    },
    setPlaying: setPlaying,
    setSpeed: function (id) { speedId = id; syncTransport(); },
    setScale: function (next) { scale = next === 'inner' ? 'inner' : 'full'; syncTransport(); draw(); },
    setView: function (view) { tilt = view === 'top' ? 0 : ANGLED; syncTransport(); draw(); },
    setZoom: function (next) { zoom = M.clampZoom(next); draw(); },
    resetZoom: function () { zoom = M.resetZoom(); draw(); },
    setTime: function (ms) { simMs = M.clampTime(ms); draw(); },
    select: select,
    today: function () { simMs = M.clampTime(Date.now()); draw(); },
    redraw: draw,
    bodyLook: bodyLook,
    trackColor: trackColor,
    starInk: starInk,
    sunPalette: sunPalette,
    labelInk: labelInk
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

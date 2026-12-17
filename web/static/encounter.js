/* Draggable Earth–Moon view of the close approaches on the card.
 * The path is a schematic flyby at the published miss distance.
 */
(function () {
  'use strict';

  var E = window.OrbitlyEncounterMath;
  var LIGHT = normalize(0.45, -0.72, 0.53);
  var STAR_COUNT = 42;

  var items = [];
  var signature = '';
  var index = 0;
  var paused = false;
  var cycleElapsed = 0;
  var flybyElapsed = 0;
  var fadeElapsed = E ? E.FADE_MS : 420;
  var home = E ? E.resetView() : { azimuth: -0.62, tilt: 0.96, zoom: 1 };
  var azimuth = home.azimuth;
  var tilt = home.tilt;
  var zoom = home.zoom;
  var drag = null;
  var pinch = null;
  var pointers = new Map();
  var lastTap = 0;
  var rafId = 0;
  var loopOn = false;
  var lastNow = null;
  var offscreenFlag = true;
  var observerReady = false;
  var intersecting = false;
  var stars = buildStars(STAR_COUNT);
  var pathCache = { key: '', samples: [] };

  function tr(key) {
    if (!window.I18n) return key;
    return I18n.t.apply(I18n, arguments);
  }

  function lang() {
    return window.I18n ? I18n.lang : undefined;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function normalize(x, y, z) {
    var len = Math.hypot(x, y, z) || 1;
    return { x: x / len, y: y / len, z: z / len };
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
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
        r: rand() < 0.85 ? 0.6 : 1.15,
        a: 0.25 + rand() * 0.55
      });
    }
    return list;
  }

  function nightOn() {
    return !!(document.documentElement &&
      document.documentElement.getAttribute('data-night') === 'on');
  }

  function reducedMotion() {
    return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function finite(value) {
    if (value == null || value === '') return null;
    var n = Number(value);
    return isFinite(n) ? n : null;
  }

  function fmt(n, digits) {
    return n.toLocaleString(lang(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function formatSize(minKm, maxKm) {
    var lo = finite(minKm);
    var hi = finite(maxKm);
    if (lo == null || hi == null) return '';
    if (hi < lo) {
      var swap = lo;
      lo = hi;
      hi = swap;
    }
    var metres = hi < 1;
    var scale = metres ? 1000 : 1;
    var a = lo * scale;
    var b = hi * scale;
    var digits = metres ? (b >= 10 ? 0 : 1) : (b >= 100 ? 0 : (b >= 10 ? 1 : 2));
    var left = fmt(a, digits);
    var right = fmt(b, digits);
    if (left === right) return tr(metres ? 'ast_size_m' : 'ast_size_km', left);
    return tr(metres ? 'ast_size_m_range' : 'ast_size_km_range', left, right);
  }

  function localWhen(iso) {
    var time = Date.parse(iso);
    if (!isFinite(time)) return '';
    return new Intl.DateTimeFormat(lang(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(time));
  }

  function ldText(ld) {
    if (ld < 1) {
      var digits = ld < 0.3 ? 2 : 1;
      return ld.toFixed(digits).replace(/0+$/, '').replace(/\.$/, '') + ' LD';
    }
    return String(Math.round(ld)) + ' LD';
  }

  function dragMath() {
    if (window.OrbitlyOrreryMath && window.OrbitlyOrreryMath.applyPointerDrag) return window.OrbitlyOrreryMath;
    return E;
  }

  function activeItem() {
    return items.length ? items[index] || null : null;
  }

  function missOf(item) {
    var miss = item ? finite(item.distanceLd) : null;
    return miss == null ? 1 : Math.max(miss, 0.02);
  }

  function samplesFor(miss) {
    var key = String(miss);
    if (pathCache.key !== key) {
      pathCache = { key: key, samples: E.flybySamples(miss, 96) };
    }
    return pathCache.samples;
  }

  function toScreen(x, y, z, frame) {
    var p = E.project(x, y, z, azimuth, tilt);
    return {
      x: frame.cx + p.x * frame.px,
      y: frame.cy + p.y * frame.px,
      depth: p.depth
    };
  }

  function ringPoints(radius, frame) {
    var pts = [];
    var n = 90;
    var i;
    for (i = 0; i < n; i++) {
      var angle = (i / n) * Math.PI * 2;
      pts.push(toScreen(Math.cos(angle) * radius, Math.sin(angle) * radius, 0, frame));
    }
    return pts;
  }

  function strokeGroups(ctx, pts, predicate, closed) {
    ctx.beginPath();
    var drawing = false;
    var limit = closed ? pts.length + 1 : pts.length;
    var i;
    for (i = 0; i < limit; i++) {
      var p = pts[i % pts.length];
      var on = i < pts.length && predicate(p);
      if (!on) {
        drawing = false;
        continue;
      }
      if (!drawing) {
        ctx.moveTo(p.x, p.y);
        drawing = true;
      } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  }

  function drawStars(ctx, w, h, ink) {
    var i;
    for (i = 0; i < stars.length; i++) {
      var star = stars[i];
      ctx.globalAlpha = star.a;
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(star.x * w, star.y * h, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawRings(ctx, frame, palette, far) {
    var rings = frame.rings;
    var i;
    for (i = 0; i < rings.length; i++) {
      var radius = rings[i];
      var pts = ringPoints(radius, frame);
      var moon = Math.abs(radius - 1) < 1e-9;
      ctx.strokeStyle = moon ? palette.ringMoon : palette.ring;
      ctx.lineWidth = moon ? 1.4 : 1;
      strokeGroups(ctx, pts, function (p) { return far ? p.depth >= 0 : p.depth < 0; }, true);
    }
  }

  function labelFits(boxes, x, y, w, h) {
    var box = { x: x - 2, y: y - h * 0.7, w: w + 4, h: h };
    var i;
    for (i = 0; i < boxes.length; i++) {
      var other = boxes[i];
      if (!(box.x + box.w < other.x || other.x + other.w < box.x ||
        box.y + box.h < other.y || other.y + other.h < box.y)) return false;
    }
    boxes.push(box);
    return true;
  }

  function drawRingLabels(ctx, frame, palette, boxes) {
    var rings = frame.rings;
    ctx.font = '11px "Helvetica Neue", Helvetica, Arial, sans-serif';
    ctx.fillStyle = palette.label;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var i;
    for (i = 0; i < rings.length; i++) {
      var radius = rings[i];
      var text = ldText(radius);
      var width = ctx.measureText(text).width;
      var best = null;
      var bestScore = -1;
      var step;
      for (step = 0; step < 16; step++) {
        var angle = (step / 16) * Math.PI * 2 + i * 0.2;
        var p = toScreen(Math.cos(angle) * radius, Math.sin(angle) * radius, 0, frame);
        var dx = p.x - frame.origin.x;
        var dy = p.y - frame.origin.y;
        var len = Math.hypot(dx, dy) || 1;
        var x = clamp(p.x + (dx / len) * 12, 18, frame.w - 18);
        var y = clamp(p.y + (dy / len) * 12, 14, frame.h - 18);
        if (Math.hypot(x - frame.origin.x, y - frame.origin.y) < frame.earthR + 16) continue;
        var clear = 80;
        var b;
        for (b = 0; b < boxes.length; b++) {
          var other = boxes[b];
          clear = Math.min(clear, Math.hypot(x - (other.x + other.w / 2), y - (other.y + other.h / 2)));
        }
        if (clear > bestScore) {
          bestScore = clear;
          best = { x: x, y: y };
        }
      }
      if (!best || bestScore < 16) continue;
      if (!labelFits(boxes, best.x - width / 2, best.y, width, 14)) continue;
      ctx.fillText(text, best.x, best.y);
    }
  }

  function drawBody(ctx, sx, sy, r, lit, shadow, mid, limb) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.clip();
    var g = ctx.createLinearGradient(sx - lit.x * r, sy - lit.y * r, sx + lit.x * r, sy + lit.y * r);
    g.addColorStop(0, shadow);
    g.addColorStop(0.46, mid);
    g.addColorStop(1, limb);
    ctx.fillStyle = g;
    ctx.fillRect(sx - r - 1, sy - r - 1, r * 2 + 2, r * 2 + 2);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.strokeStyle = limb;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawEarth(ctx, frame, palette) {
    var origin = frame.origin;
    var r = frame.earthR;
    var air = ctx.createRadialGradient(origin.x, origin.y, r * 0.72, origin.x, origin.y, r * 2.05);
    air.addColorStop(0, palette.air);
    air.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = air;
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, r * 2.05, 0, Math.PI * 2);
    ctx.fill();
    drawBody(ctx, origin.x, origin.y, r, frame.light, palette.earthShadow, palette.earthMid, palette.earthLit);
  }

  function drawEarthLabel(ctx, frame, palette, boxes) {
    var text = tr('enc_earth');
    ctx.font = '12px "Helvetica Neue", Helvetica, Arial, sans-serif';
    var width = ctx.measureText(text).width;
    var x = frame.origin.x - width / 2;
    var y = frame.origin.y - frame.earthR - 6;
    ctx.fillStyle = palette.label;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(text, x, y);
    labelFits(boxes, x, y, width, 14);
  }

  function drawMoon(ctx, frame, palette) {
    var angle = frame.moonAngle;
    var p = toScreen(Math.cos(angle), Math.sin(angle), 0, frame);
    var r = Math.max(1.7, Math.min(frame.earthR * 0.32, frame.px * 0.2));
    drawBody(ctx, p.x, p.y, r, frame.light, palette.moonShadow, palette.moon, palette.moon);
    return { x: p.x, y: p.y, r: r };
  }

  function drawMoonLabel(ctx, frame, palette, moon, boxes) {
    var text = tr('enc_moon');
    ctx.font = '11px "Helvetica Neue", Helvetica, Arial, sans-serif';
    var width = ctx.measureText(text).width;
    var dx = moon.x - frame.origin.x;
    var dy = moon.y - frame.origin.y;
    var len = Math.hypot(dx, dy) || 1;
    var x = clamp(moon.x + (dx / len) * (moon.r + 8), 8, frame.w - width - 8);
    var y = clamp(moon.y + (dy / len) * (moon.r + 8), 16, frame.h - 8);
    if (!labelFits(boxes, x, y - 12, width, 14)) {
      x = clamp(moon.x - width - moon.r - 4, 8, frame.w - width - 8);
      y = clamp(moon.y, 16, frame.h - 8);
      if (!labelFits(boxes, x, y - 12, width, 14)) return;
    }
    ctx.fillStyle = palette.label;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  function drawPath(ctx, samples, frame, palette, far, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = palette.path;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    var drawing = false;
    var i;
    for (i = 0; i < samples.length; i++) {
      var s = samples[i];
      var p = toScreen(s.x, s.y, s.z, frame);
      var on = far ? p.depth >= 0 : p.depth < 0;
      if (!on) {
        drawing = false;
        continue;
      }
      if (!drawing) {
        ctx.moveTo(p.x, p.y);
        drawing = true;
      } else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawConnector(ctx, frame, palette, miss) {
    var origin = frame.origin;
    var closest = toScreen(miss, 0, 0, frame);
    var dx = closest.x - origin.x;
    var dy = closest.y - origin.y;
    var len = Math.hypot(dx, dy) || 1;
    var sx = origin.x + (dx / len) * (frame.earthR + 2);
    var sy = origin.y + (dy / len) * (frame.earthR + 2);
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = palette.connector;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(closest.x, closest.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = palette.closest;
    ctx.beginPath();
    ctx.arc(closest.x, closest.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.connector;
    ctx.stroke();
    var text = tr('ast_distance', miss);
    ctx.font = '12px "Helvetica Neue", Helvetica, Arial, sans-serif';
    var width = ctx.measureText(text).width;
    var along = len < frame.earthR + 48 ? len + 16 : len * 0.62;
    var ox = -dy / len * 14;
    var oy = dx / len * 14;
    var x = clamp(origin.x + (dx / len) * along + ox, 8, frame.w - width - 8);
    var y = clamp(origin.y + (dy / len) * along + oy, 14, frame.h - 10);
    if (frame.labels && !labelFits(frame.labels, x, y, width, 14)) {
      x = clamp(origin.x + (dx / len) * along - ox, 8, frame.w - width - 8);
      y = clamp(origin.y + (dy / len) * along - oy, 14, frame.h - 10);
      if (!labelFits(frame.labels, x, y, width, 14)) {
        ctx.restore();
        return;
      }
    }
    ctx.fillStyle = palette.label;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function drawArrow(ctx, x, y, tx, ty, palette) {
    var len = Math.hypot(tx, ty) || 1;
    var ux = tx / len;
    var uy = ty / len;
    var px = -uy;
    var py = ux;
    var tipX = x + ux * 16;
    var tipY = y + uy * 16;
    var baseX = x + ux * 6;
    var baseY = y + uy * 6;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX + px * 4.5, baseY + py * 4.5);
    ctx.lineTo(baseX - px * 4.5, baseY - py * 4.5);
    ctx.closePath();
    ctx.fillStyle = palette.arrow;
    ctx.fill();
  }

  function drawObject(ctx, samples, frame, palette, phase, alpha) {
    var here = E.sampleAt(samples, phase);
    var back = E.sampleAt(samples, Math.max(0, phase - 0.02));
    var aheadPhase = Math.min(1, phase + 0.02);
    var ahead = E.sampleAt(samples, aheadPhase);
    var p = toScreen(here.x, here.y, here.z, frame);
    var prev = toScreen(back.x, back.y, back.z, frame);
    var next = toScreen(ahead.x, ahead.y, ahead.z, frame);
    var travelX = aheadPhase <= phase ? p.x - prev.x : next.x - p.x;
    var travelY = aheadPhase <= phase ? p.y - prev.y : next.y - p.y;
    ctx.save();
    ctx.globalAlpha = alpha;
    var glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 16);
    glow.addColorStop(0, palette.objectGlow);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = palette.trail;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = palette.object;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2);
    ctx.fill();
    drawArrow(ctx, p.x, p.y, travelX, travelY, palette);
    ctx.restore();
  }

  function draw() {
    var canvas = document.getElementById('encounter-canvas');
    var stage = canvas && canvas.parentNode;
    if (!canvas || !stage || !E) return;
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
    var palette = E.scenePalette(nightOn());
    ctx.fillStyle = palette.sky;
    ctx.fillRect(0, 0, w, h);
    drawStars(ctx, w, h, palette.star);

    var item = activeItem();
    var miss = missOf(item);
    var room = E.sceneRadius(miss);
    var px = (Math.min(w, h) * (w > h * 1.35 ? 0.5 : 0.44) * zoom) / room;
    var origin = { x: w / 2, y: h / 2 + 4 };
    var lightScreen = toScreen(LIGHT.x, LIGHT.y, LIGHT.z, { cx: origin.x, cy: origin.y, px: px });
    var lx = lightScreen.x - origin.x;
    var ly = lightScreen.y - origin.y;
    if (Math.hypot(lx, ly) < 4) {
      lx = 0.6;
      ly = -0.8;
    }
    var frame = {
      w: w,
      h: h,
      cx: origin.x,
      cy: origin.y,
      px: px,
      origin: origin,
      rings: E.referenceRings(miss),
      earthR: (function () {
        var sized = Math.min(16, Math.max(3.2, px * 0.09));
        var cap = Math.max(2.6, px * 0.62);
        return sized > cap ? cap : sized;
      })(),
      light: normalize(lx, ly, 0)
    };
    var samples = samplesFor(miss);
    var phase = reducedMotion() ? 0.5 : E.flybyPhase(flybyElapsed, E.CYCLE_MS);
    var alpha = E.fadeIn(fadeElapsed, E.FADE_MS);
    frame.moonAngle = reducedMotion() ? 0.9 : E.moonAngle(performance.now());
    frame.labels = [];
    var moonAt = toScreen(Math.cos(frame.moonAngle), Math.sin(frame.moonAngle), 0, frame);
    var moon = null;

    drawRings(ctx, frame, palette, true);
    drawPath(ctx, samples, frame, palette, true, alpha);
    if (moonAt.depth > 0) moon = drawMoon(ctx, frame, palette);
    drawEarth(ctx, frame, palette);
    drawRings(ctx, frame, palette, false);
    drawPath(ctx, samples, frame, palette, false, alpha);
    if (moonAt.depth <= 0) moon = drawMoon(ctx, frame, palette);
    drawEarthLabel(ctx, frame, palette, frame.labels);
    if (moon) drawMoonLabel(ctx, frame, palette, moon, frame.labels);
    drawConnector(ctx, frame, palette, miss);
    drawObject(ctx, samples, frame, palette, phase, Math.max(alpha, 0.15));
    drawRingLabels(ctx, frame, palette, frame.labels);
  }

  function textOrDash(el, text) {
    if (el) el.textContent = text || '—';
  }

  function sync() {
    var item = activeItem();
    var count = items.length;
    var name = document.getElementById('encounter-name');
    if (name) name.textContent = item && item.name ? item.name : '';
    var when = document.getElementById('encounter-when');
    if (when) {
      when.textContent = '';
      if (item) {
        when.appendChild(document.createTextNode(localWhen(item.time) || '—'));
        if (item.timeUncertain) {
          var note = document.createElement('span');
          note.className = 'encounter-uncertain';
          note.textContent = tr('ast_uncertain');
          when.appendChild(note);
        }
      } else when.textContent = '—';
    }
    var distance = item ? finite(item.distanceLd) : null;
    var miss = document.getElementById('encounter-miss');
    if (miss) {
      if (distance == null) miss.textContent = '—';
      else {
        var km = E.lunarKm(distance);
        var kmText = km == null ? '' : tr('ast_size_km', Math.round(km).toLocaleString(lang()));
        miss.textContent = tr('ast_distance', distance) + (kmText ? ' · ' + kmText : '');
      }
    }
    var speed = document.getElementById('encounter-speed');
    var speedValue = item ? finite(item.speedKmS) : null;
    textOrDash(speed, speedValue == null ? '' : tr('ast_speed', speedValue));
    var size = document.getElementById('encounter-size');
    textOrDash(size, item ? formatSize(item.sizeMinKm, item.sizeMaxKm) : '');
    var passage = document.getElementById('encounter-passage');
    if (passage) {
      var kind = E.passage(distance);
      var key = kind === 'inside' ? 'enc_inside' : kind === 'outside' ? 'enc_outside' : kind === 'at' ? 'enc_at' : '';
      passage.textContent = key ? tr(key) : '—';
    }
    var counter = document.getElementById('encounter-index');
    if (counter) {
      counter.textContent = count ? tr('enc_index', index + 1, count) : '';
      counter.setAttribute('aria-label', count ? tr('enc_progress', index + 1, count) : '');
    }
    var play = document.getElementById('encounter-play');
    if (play) {
      play.textContent = tr(paused ? 'enc_play' : 'enc_pause');
      play.setAttribute('aria-pressed', paused ? 'false' : 'true');
    }
    var prev = document.getElementById('encounter-prev');
    var next = document.getElementById('encounter-next');
    if (prev) prev.disabled = count < 2;
    if (next) next.disabled = count < 2;
    paintProgress();
    markRows();
  }

  function paintProgress() {
    var fill = document.getElementById('encounter-progress-fill');
    if (!fill || !E) return;
    var p = items.length > 1 ? E.cycleProgress(cycleElapsed, E.CYCLE_MS) : 0;
    fill.style.width = (p * 100).toFixed(2) + '%';
  }

  function markRows() {
    var rows = document.querySelectorAll('#asteroid-list .small-body-row');
    rows.forEach(function (row, i) {
      var on = i === index && items.length > 0;
      row.classList.toggle('is-active', on);
      var btn = row.querySelector('.small-body-select');
      if (!btn) return;
      if (on) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });
  }

  function computeOffscreen() {
    if (document.hidden) return true;
    var card = document.getElementById('card-asteroids');
    if (!card || card.hidden || card.classList.contains('is-layout-hidden')) return true;
    if (observerReady) return !intersecting;
    var rect = card.getBoundingClientRect();
    var vh = window.innerHeight || 0;
    var vw = window.innerWidth || 0;
    if (rect.width < 2 || rect.height < 2) return true;
    return rect.bottom <= 0 || rect.top >= vh || rect.right <= 0 || rect.left >= vw;
  }

  function wantsFrame() {
    if (!items.length || offscreenFlag) return false;
    if (drag || pinch) return true;
    if (paused && fadeElapsed >= E.FADE_MS) return false;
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
    var before = index;
    var stepped = E.tickCycle({
      index: index,
      count: items.length,
      cycleElapsed: cycleElapsed,
      paused: paused,
      hidden: offscreenFlag
    }, dt);
    index = stepped.index;
    cycleElapsed = stepped.cycleElapsed;
    if (stepped.index !== before) {
      flybyElapsed = 0;
      fadeElapsed = 0;
      sync();
    } else paintProgress();
    if (!paused && !offscreenFlag && !reducedMotion()) flybyElapsed += dt;
    if (!offscreenFlag) fadeElapsed += dt;
    draw();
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

  function focus(i, options) {
    var pauseNow = !!(options && options.pause);
    var next = E.selectItem({ paused: pauseNow || paused }, i, items.length);
    index = next.index;
    paused = next.paused;
    cycleElapsed = next.cycleElapsed;
    // A list click holds the object at its published miss distance.
    flybyElapsed = pauseNow ? E.CYCLE_MS / 2 : 0;
    fadeElapsed = pauseNow ? E.FADE_MS : 0;
    sync();
    if (pauseNow && !drag && !pinch) {
      draw();
      stopLoop();
      return;
    }
    if (offscreenFlag) draw();
    else ensureLoop();
    draw();
  }

  function setPaused(next) {
    paused = !!next;
    sync();
    if (paused && !drag && !pinch) {
      draw();
      stopLoop();
    } else ensureLoop();
  }

  function step(direction) {
    if (items.length < 2) return;
    focus(E.cycleIndex(index, items.length, direction));
  }

  function resetCamera() {
    var view = E.resetView();
    azimuth = view.azimuth;
    tilt = view.tilt;
    zoom = view.zoom;
    draw();
  }

  function setApproaches(list) {
    var next = [];
    (list || []).forEach(function (item) {
      if (item) next.push(item);
    });
    var sig = next.map(function (item) {
      return [item.name, item.time, item.distanceLd, item.speedKmS].join('|');
    }).join('\n');
    var same = sig === signature;
    items = next;
    signature = sig;
    if (!same) {
      if (index >= items.length) index = 0;
      var selected = E.selectItem({ paused: paused }, index, items.length);
      index = selected.index;
      cycleElapsed = 0;
      flybyElapsed = 0;
      fadeElapsed = E.FADE_MS;
      pathCache.key = '';
    }
    var root = document.getElementById('encounter');
    if (root) root.hidden = items.length === 0;
    sync();
    refreshVisibility();
  }

  function onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (pointers.size >= 2) {
      var pts = Array.from(pointers.values());
      pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        zoom: zoom
      };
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
      zoom = E.applyPinchZoom(pinch.zoom, dist / pinch.dist);
      draw();
      return;
    }
    if (!drag || event.pointerId !== drag.pointerId) return;
    var dx = event.clientX - drag.x;
    var dy = event.clientY - drag.y;
    if (dx * dx + dy * dy > 16) drag.moved = true;
    if (!drag.moved) return;
    var view = dragMath().applyPointerDrag(drag.az, drag.tilt, dx, dy);
    azimuth = view.azimuth;
    tilt = view.tilt;
    draw();
  }

  function onPointerUp(event) {
    var canvas = event.currentTarget;
    var moved = !!(drag && drag.pointerId === event.pointerId && drag.moved);
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1) {
      var rest = null;
      pointers.forEach(function (point, id) { rest = { id: id, x: point.x, y: point.y }; });
      drag = rest ? {
        x: rest.x,
        y: rest.y,
        moved: true,
        az: azimuth,
        tilt: tilt,
        pointerId: rest.id
      } : null;
    } else {
      drag = null;
      if (!moved && event.pointerType !== 'mouse') {
        var now = Date.now();
        if (now - lastTap < 320) {
          resetCamera();
          lastTap = 0;
        } else lastTap = now;
      }
    }
    if (!wantsFrame()) stopLoop();
    if (canvas && canvas.style) canvas.style.cursor = 'grab';
  }

  function onWheel(event) {
    event.preventDefault();
    var dy = event.deltaY;
    if (event.deltaMode === 1) dy *= 16;
    else if (event.deltaMode === 2) dy *= 80;
    zoom = E.applyWheelZoom(zoom, dy);
    draw();
  }

  function onKey(event) {
    var stepSize = event.shiftKey ? 0.06 : 0.16;
    if (event.key === 'ArrowLeft') azimuth -= stepSize;
    else if (event.key === 'ArrowRight') azimuth += stepSize;
    else if (event.key === 'ArrowUp') tilt = clamp(tilt - stepSize, 0, 1.2);
    else if (event.key === 'ArrowDown') tilt = clamp(tilt + stepSize, 0, 1.2);
    else return;
    event.preventDefault();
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
      resetCamera();
    });
    canvas.addEventListener('keydown', onKey);
    var prev = document.getElementById('encounter-prev');
    var next = document.getElementById('encounter-next');
    var play = document.getElementById('encounter-play');
    if (prev) prev.addEventListener('click', function () { step(-1); });
    if (next) next.addEventListener('click', function () { step(1); });
    if (play) play.addEventListener('click', function () { setPaused(!paused); });
  }

  function init() {
    if (!E) return;
    var canvas = document.getElementById('encounter-canvas');
    var card = document.getElementById('card-asteroids');
    if (!canvas || !card) return;
    bind(canvas);
    if (window.ResizeObserver) {
      var observer = new ResizeObserver(function () { draw(); });
      observer.observe(canvas.parentNode);
    }
    if (window.IntersectionObserver) {
      var io = new IntersectionObserver(function (entries) {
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
    document.addEventListener('orbitly:card-layout', function () {
      requestAnimationFrame(function () {
        refreshVisibility();
        draw();
      });
    });
    window.addEventListener('resize', draw);
    sync();
    refreshVisibility();
  }

  window.OrbitlyEncounter = {
    setApproaches: setApproaches,
    focus: focus,
    setPaused: setPaused,
    step: step,
    redraw: draw,
    resetView: resetCamera,
    getState: function () {
      return {
        index: index,
        count: items.length,
        paused: paused,
        azimuth: azimuth,
        tilt: tilt,
        zoom: zoom,
        offscreen: offscreenFlag,
        cycleElapsed: cycleElapsed
      };
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

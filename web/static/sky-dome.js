/* Zenith compass for the overhead card.
 *
 * North is up and east is right. The outer ring is a bearing bezel; altitude
 * rings sit at 30° and 60°, and the horizon is the inner circle. A selected
 * or hovered target gets a bearing needle out to that horizon.
 *
 * Satellites come from the pass calculation (azimuth, elevation, range).
 * Planets and the Moon are astronomy-engine horizons for the saved place.
 * Radiants are shower positions from /api/sky-events, and only while that
 * shower is within two days of its peak. Nothing is drawn without those inputs.
 */
(function (root) {
  'use strict';

  var HIT_PX = 14;
  var PLANET_MS = 60 * 1000;

  var CRAFT_KEY = { iss: 'sat_iss', tiangong: 'sat_tiangong', hubble: 'sat_hubble' };
  var BODY_KEY = {
    moon: 'tonight_moon',
    mercury: 'planet_mercury',
    venus: 'planet_venus',
    mars: 'planet_mars',
    jupiter: 'planet_jupiter',
    saturn: 'planet_saturn'
  };

  var model = null;
  var events = [];
  var bodies = [];
  var bodyStamp = 0;
  var hits = [];
  var userPick = null;
  var hoverId = null;
  var canvas = null;
  var ctx = null;
  var viewW = 0;
  var viewH = 0;
  var raf = 0;
  var clock = 0;
  var reduced = false;
  var offscreen = false;

  function tr(key) {
    var i18n = root.I18n;
    if (i18n && typeof i18n.t === 'function') return i18n.t.apply(null, arguments);
    return key;
  }

  function nightOn() {
    return typeof document !== 'undefined' && document.documentElement &&
      document.documentElement.getAttribute('data-night') === 'on';
  }

  /**
   * Day keeps distinct sky colours. Night is grey only, separated by luminance,
   * so the red night filter does not leave a coloured glare.
   */
  function palette(night) {
    if (night) {
      return {
        sky0: '#050505',
        sky1: '#141414',
        card: '#161616',
        ring: 'rgba(168,168,168,0.45)',
        ringSoft: 'rgba(140,140,140,0.28)',
        cross: 'rgba(150,150,150,0.22)',
        bezel: 'rgba(188,188,188,0.82)',
        bezelInner: 'rgba(140,140,140,0.4)',
        tick: 'rgba(168,168,168,0.72)',
        tickStrong: '#d2d2d2',
        rose: 'rgba(150,150,150,0.16)',
        roseStrong: 'rgba(176,176,176,0.32)',
        label: '#c8c8c8',
        muted: 'rgba(154,154,154,0.8)',
        degree: 'rgba(176,176,176,0.92)',
        zenith: '#d8d8d8',
        north: '#dcdcdc',
        iss: '#d4d4d4',
        tiangong: '#b0b0b0',
        hubble: '#909090',
        moon: '#e0e0e0',
        planet: '#bcbcbc',
        radiant: '#9c9c9c',
        arc: 'rgba(200,200,200,0.45)',
        focus: '#e8e8e8'
      };
    }
    return {
      sky0: '#071018',
      sky1: '#123048',
      card: '#10202e',
      ring: 'rgba(186,214,232,0.55)',
      ringSoft: 'rgba(150,184,208,0.28)',
      cross: 'rgba(186,214,232,0.28)',
      bezel: 'rgba(214,230,242,0.9)',
      bezelInner: 'rgba(186,214,232,0.38)',
      tick: 'rgba(198,220,234,0.75)',
      tickStrong: '#e7f2f8',
      rose: 'rgba(160,196,216,0.16)',
      roseStrong: 'rgba(186,214,232,0.32)',
      label: '#d5e6f2',
      muted: 'rgba(176,204,220,0.78)',
      degree: 'rgba(186,210,224,0.9)',
      zenith: '#f4f8fb',
      north: '#f4f8fb',
      iss: '#7fd0ff',
      tiangong: '#ffc14d',
      hubble: '#e7eef5',
      moon: '#f3e7b0',
      planet: '#9ecbff',
      radiant: '#d5deea',
      arc: 'rgba(190,220,236,0.55)',
      focus: '#ffffff'
    };
  }

  function inkFor(kind, ink) {
    if (kind === 'iss' || kind === 'tiangong' || kind === 'hubble') return ink[kind];
    if (kind === 'moon') return ink.moon;
    if (kind === 'radiant') return ink.radiant;
    return ink.planet;
  }

  /** North is up, east is right. Elevation 90 sits on the zenith; 0 is the rim. */
  function project(az, el, cx, cy, radius) {
    if (!isFinite(az) || !isFinite(el) || !(radius > 0)) return null;
    if (el < 0 || el > 90) return null;
    var rho = radius * (90 - el) / 90;
    var rad = ((az % 360) + 360) % 360 * Math.PI / 180;
    return {
      x: cx + rho * Math.sin(rad),
      y: cy - rho * Math.cos(rad)
    };
  }

  function hitTest(dots, x, y, slop) {
    var best = null;
    var bestD = slop;
    for (var i = 0; i < (dots ? dots.length : 0); i++) {
      var d = Math.hypot(dots[i].x - x, dots[i].y - y);
      if (d <= bestD) {
        best = dots[i];
        bestD = d;
      }
    }
    return best;
  }

  function passProgress(start, end, now) {
    if (!isFinite(start) || !isFinite(end) || !(end > start) || !isFinite(now)) return null;
    if (now < start || now > end) return null;
    return (now - start) / (end - start);
  }

  var COMPASS_KEYS = [
    'passes_compass_n', 'passes_compass_nne', 'passes_compass_ne', 'passes_compass_ene',
    'passes_compass_e', 'passes_compass_ese', 'passes_compass_se', 'passes_compass_sse',
    'passes_compass_s', 'passes_compass_ssw', 'passes_compass_sw', 'passes_compass_wsw',
    'passes_compass_w', 'passes_compass_wnw', 'passes_compass_nw', 'passes_compass_nnw'
  ];

  var COMPASS_POINTS = [
    { deg: 0, key: 'passes_compass_n', cardinal: true, north: true },
    { deg: 45, key: 'passes_compass_ne', cardinal: false, north: false },
    { deg: 90, key: 'passes_compass_e', cardinal: true, north: false },
    { deg: 135, key: 'passes_compass_se', cardinal: false, north: false },
    { deg: 180, key: 'passes_compass_s', cardinal: true, north: false },
    { deg: 225, key: 'passes_compass_sw', cardinal: false, north: false },
    { deg: 270, key: 'passes_compass_w', cardinal: true, north: false },
    { deg: 315, key: 'passes_compass_nw', cardinal: false, north: false }
  ];

  function wrap360(az) {
    return ((az % 360) + 360) % 360;
  }

  /** 16-point bearing. Degrees are rounded, with 360 reported as 0. */
  function bearingOf(az) {
    if (!isFinite(az)) return null;
    var wrapped = wrap360(az);
    var degrees = Math.round(wrapped);
    if (degrees === 360) degrees = 0;
    return { degrees: degrees, key: COMPASS_KEYS[Math.round(wrapped / 22.5) % 16] };
  }

  /** Minor ticks every 5°, medium every 15°, major at 45°, cardinals at 90°. */
  function compassMarks() {
    var marks = [];
    for (var deg = 0; deg < 360; deg += 5) {
      var rank = 'minor';
      if (deg % 90 === 0) rank = 'cardinal';
      else if (deg % 45 === 0) rank = 'major';
      else if (deg % 15 === 0) rank = 'medium';
      marks.push({ deg: deg, rank: rank });
    }
    return marks;
  }

  function compassPoints() {
    return COMPASS_POINTS.map(function (point) {
      return { deg: point.deg, key: point.key, cardinal: point.cardinal, north: point.north };
    });
  }

  function polar(az, rho, cx, cy) {
    var rad = wrap360(az) * Math.PI / 180;
    return {
      x: cx + rho * Math.sin(rad),
      y: cy - rho * Math.cos(rad)
    };
  }

  /** Horizon point of the bearing needle. North is up, east is right. */
  function needleTip(az, cx, cy, radius) {
    return project(az, 0, cx, cy, radius);
  }

  function tickSpan(rank, size) {
    var u = size / 220;
    if (rank === 'cardinal') return 11 * u;
    if (rank === 'major') return 8 * u;
    if (rank === 'medium') return 5.5 * u;
    return 3.2 * u;
  }

  /**
   * Bezel outside the horizon, with room for the north pointer inside the
   * square canvas (the element is clipped to a circle).
   */
  var MIN_DIAL_PX = 40;

  function frameFor(viewW, viewH) {
    var size = Math.min(viewW, viewH);
    if (!(size > 0)) size = 0;
    var pad = Math.max(10, size * 0.055);
    var bezel = Math.max(0, size / 2 - pad);
    var horizon = bezel * 0.58;
    var northTip = bezel + pad * 0.78;
    return {
      // Too small to draw (a hidden card measures 0x0 and fit() floors it to 2px).
      drawable: size >= MIN_DIAL_PX,
      cx: viewW / 2,
      cy: viewH / 2,
      radius: horizon,
      bezel: bezel,
      horizon: horizon,
      size: size,
      northTip: northTip
    };
  }

  function clockSpan(ms) {
    var s = Math.round(Number(ms) / 1000);
    if (!isFinite(s) || s < 0) s = 0;
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    var sec = s % 60;
    function pad(n) { return (n < 10 ? '0' : '') + n; }
    if (h > 0) return h + 'h ' + pad(m) + 'm';
    if (m > 0) return m + 'm ' + pad(sec) + 's';
    return sec + 's';
  }

  function skyBodies(astronomy, observer, when) {
    var names = ['Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'];
    var out = [];
    if (!astronomy || !observer || !when) return out;
    names.forEach(function (name) {
      try {
        var equ = astronomy.Equator(name, when, observer, true, true);
        var hor = astronomy.Horizon(when, observer, equ.ra, equ.dec, 'normal');
        var illum = astronomy.Illumination(name, when);
        out.push({
          id: name.toLowerCase(),
          kind: name === 'Moon' ? 'moon' : 'planet',
          az: hor.azimuth,
          el: hor.altitude,
          mag: illum.mag
        });
      } catch (e) {}
    });
    return out;
  }

  function radiantLook(astronomy, observer, when, raHours, decDeg) {
    if (!astronomy || !observer || !isFinite(raHours) || !isFinite(decDeg)) return null;
    try {
      var hor = astronomy.Horizon(when, observer, raHours, decDeg, 'normal');
      return { az: hor.azimuth, el: hor.altitude };
    } catch (e) {
      return null;
    }
  }

  function activeShowers(list) {
    return (list || []).filter(function (event) {
      if (!event || event.kind !== 'meteor_shower') return false;
      var days = Number(event.daysFromToday);
      return isFinite(days) && days >= -2 && days <= 2 && isFinite(event.radiantRaHours) && isFinite(event.radiantDecDeg);
    });
  }

  function eventName(event) {
    var key = 'shower_' + event.key;
    var value = tr(key);
    return value === key ? (event.name || '') : value;
  }

  function compassText(az) {
    var bearing = bearingOf(az);
    if (!bearing) return '';
    if (root.OrbitlyPasses && typeof root.OrbitlyPasses.compassKey === 'function') {
      return tr(root.OrbitlyPasses.compassKey(az));
    }
    return tr(bearing.key);
  }

  function shown() {
    if (typeof document === 'undefined') return false;
    if (document.visibilityState === 'hidden') return false;
    var card = document.getElementById('card-passes');
    if (!card || card.hidden || card.classList.contains('is-layout-hidden')) return false;
    if (offscreen) return false;
    return true;
  }

  function passEnd(pass) {
    if (!pass || pass.end == null) return NaN;
    return pass.end.getTime ? pass.end.getTime() : Number(pass.end);
  }

  function passStart(pass) {
    if (!pass || pass.start == null) return NaN;
    return pass.start.getTime ? pass.start.getTime() : Number(pass.start);
  }

  function craftPasses(key) {
    return ((model && model.passes) || []).filter(function (pass) { return pass && pass.key === key; })
      .slice().sort(function (a, b) { return passStart(a) - passStart(b); });
  }

  function relevantPass(key, now) {
    var rows = craftPasses(key);
    var i;
    for (i = 0; i < rows.length; i++) {
      var start = passStart(rows[i]);
      var end = passEnd(rows[i]);
      if (isFinite(end) && now >= start && now <= end) return rows[i];
    }
    for (i = 0; i < rows.length; i++) {
      if (passStart(rows[i]) >= now - 60 * 1000) return rows[i];
    }
    return rows.length ? rows[rows.length - 1] : null;
  }

  function refreshBodies(force) {
    var now = Date.now();
    if (!force && bodies.length && now - bodyStamp < PLANET_MS) return;
    bodyStamp = now;
    bodies = [];
    if (!model || !model.observer || !root.Astronomy) return;
    var when = new Date();
    var observer = new root.Astronomy.Observer(model.observer.lat, model.observer.lon, 0);
    skyBodies(root.Astronomy, observer, when).forEach(function (body) {
      bodies.push(body);
    });
    activeShowers(events).forEach(function (shower) {
      var look = radiantLook(root.Astronomy, observer, when, shower.radiantRaHours, shower.radiantDecDeg);
      if (!look) return;
      bodies.push({
        id: 'radiant:' + shower.key,
        kind: 'radiant',
        label: eventName(shower),
        az: look.az,
        el: look.el
      });
    });
  }

  function targets() {
    refreshBodies(false);
    var rows = [];
    ((model && model.crafts) || []).forEach(function (craft) {
      if (!craft || !isFinite(craft.az) || !isFinite(craft.el)) return;
      rows.push({
        id: 'sat:' + craft.key,
        craft: craft.key,
        kind: craft.key,
        label: tr(CRAFT_KEY[craft.key] || craft.key),
        az: craft.az,
        el: craft.el,
        rangeKm: craft.rangeKm,
        sunlit: craft.sunlit
      });
    });
    bodies.forEach(function (body) {
      rows.push({
        id: body.kind === 'radiant' ? body.id : (body.kind === 'moon' ? 'moon' : 'planet:' + body.id),
        kind: body.kind,
        label: body.label || tr(BODY_KEY[body.id] || body.id),
        az: body.az,
        el: body.el,
        mag: body.mag
      });
    });
    return rows;
  }

  function autoChoice(rows, now) {
    var up = rows.filter(function (row) { return row.el >= 0; });
    up.sort(function (a, b) { return b.el - a.el; });
    if (up.length) {
      var best = up[0];
      var pass = best.craft ? relevantPass(best.craft, now) : null;
      return { id: best.id, craft: best.craft || '', start: pass ? passStart(pass) : NaN, row: best, pass: pass };
    }
    var passes = (model && model.passes) || [];
    var soon = null;
    passes.forEach(function (pass) {
      var start = passStart(pass);
      if (!isFinite(start) || start < now - 60 * 1000) return;
      if (!soon || start < passStart(soon)) soon = pass;
    });
    if (!soon) return null;
    var craftRow = null;
    rows.forEach(function (row) { if (row.craft === soon.key) craftRow = row; });
    return {
      id: 'sat:' + soon.key,
      craft: soon.key,
      start: passStart(soon),
      row: craftRow,
      pass: soon
    };
  }

  function selection() {
    var now = Date.now();
    var rows = targets();
    if (userPick) {
      var found = null;
      rows.forEach(function (row) { if (row.id === userPick.id) found = row; });
      var pass = null;
      if (userPick.craft) {
        craftPasses(userPick.craft).forEach(function (row) {
          if (passStart(row) === userPick.start) pass = row;
        });
        if (!pass) pass = relevantPass(userPick.craft, now);
      }
      if (found || pass) {
        return {
          id: userPick.id,
          craft: userPick.craft || '',
          start: pass ? passStart(pass) : userPick.start,
          row: found,
          pass: pass
        };
      }
    }
    return autoChoice(rows, now);
  }

  function hoveredRow() {
    if (!hoverId) return null;
    var found = null;
    targets().forEach(function (row) { if (row.id === hoverId) found = row; });
    return found;
  }

  /** Hover wins, then the selected (or automatic) target. */
  function aimRow(chosen) {
    return hoveredRow() || (chosen && chosen.row) || null;
  }

  function drawNorth(frame, ink) {
    var tip = polar(0, frame.northTip, frame.cx, frame.cy);
    var base = polar(0, frame.bezel - 0.5, frame.cx, frame.cy);
    var half = Math.max(5.5, frame.size * 0.028);
    ctx.fillStyle = ink.north;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(base.x - half, base.y);
    ctx.lineTo(base.x + half, base.y);
    ctx.closePath();
    ctx.fill();
  }

  function drawDial(frame, ink) {
    var cx = frame.cx;
    var cy = frame.cy;
    ctx.fillStyle = ink.card;
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.beginPath();
    ctx.arc(cx, cy, frame.bezel, 0, Math.PI * 2);
    ctx.fill();

    var sky = ctx.createRadialGradient(cx, cy, frame.horizon * 0.12, cx, cy, frame.horizon);
    sky.addColorStop(0, ink.sky1);
    sky.addColorStop(1, ink.sky0);
    ctx.beginPath();
    ctx.arc(cx, cy, frame.horizon, 0, Math.PI * 2);
    ctx.fillStyle = sky;
    ctx.fill();

    var arm = Math.max(4.5, frame.size * 0.02);
    COMPASS_POINTS.forEach(function (point) {
      var inner = polar(point.deg, arm * 2.6, cx, cy);
      var outer = polar(point.deg, frame.horizon - 1, cx, cy);
      ctx.strokeStyle = point.cardinal ? ink.roseStrong : ink.rose;
      ctx.lineWidth = point.cardinal ? 1 : 0.75;
      ctx.beginPath();
      ctx.moveTo(inner.x, inner.y);
      ctx.lineTo(outer.x, outer.y);
      ctx.stroke();
    });

    ctx.lineWidth = 1;
    [60, 30].forEach(function (el) {
      ctx.strokeStyle = ink.ringSoft;
      ctx.beginPath();
      ctx.arc(cx, cy, frame.horizon * (90 - el) / 90, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.strokeStyle = ink.ring;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(cx, cy, frame.horizon, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = ink.cross;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - arm, cy);
    ctx.lineTo(cx + arm, cy);
    ctx.moveTo(cx, cy - arm);
    ctx.lineTo(cx, cy + arm);
    ctx.stroke();
    ctx.fillStyle = ink.zenith;
    ctx.beginPath();
    ctx.arc(cx, cy, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = ink.bezel;
    ctx.lineWidth = Math.max(1.25, frame.size * 0.006);
    ctx.beginPath();
    ctx.arc(cx, cy, frame.bezel, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = ink.bezelInner;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0, frame.bezel - Math.max(2.5, frame.size * 0.012)), 0, Math.PI * 2);
    ctx.stroke();

    compassMarks().forEach(function (mark) {
      var len = tickSpan(mark.rank, frame.size);
      var outer = polar(mark.deg, frame.bezel, cx, cy);
      var inner = polar(mark.deg, Math.max(0, frame.bezel - len), cx, cy);
      ctx.strokeStyle = mark.rank === 'minor' ? ink.tick : ink.tickStrong;
      ctx.lineWidth = mark.rank === 'cardinal' || mark.rank === 'major' ? 1.35 : 1;
      ctx.beginPath();
      ctx.moveTo(outer.x, outer.y);
      ctx.lineTo(inner.x, inner.y);
      ctx.stroke();
    });

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var degreePx = Math.max(8, Math.min(11, frame.size * 0.032));
    var degreeRho = frame.bezel - tickSpan('cardinal', frame.size) - frame.size * 0.02;
    ctx.fillStyle = ink.degree;
    ctx.font = degreePx + 'px system-ui, sans-serif';
    [0, 90, 180, 270].forEach(function (deg) {
      var at = polar(deg, degreeRho, cx, cy);
      ctx.save();
      ctx.translate(at.x, at.y);
      // Along the bezel, so a wide label such as 270° does not run into E or W.
      var turn = deg * Math.PI / 180;
      if (deg > 90 && deg < 270) turn += Math.PI;
      ctx.rotate(turn);
      ctx.fillText(deg + '°', 0, 0);
      ctx.restore();
    });

    var letterRho = frame.horizon + frame.size * 0.042;
    COMPASS_POINTS.forEach(function (point) {
      var at = polar(point.deg, letterRho, cx, cy);
      var px = point.cardinal
        ? Math.max(11, Math.min(16, frame.size * 0.052))
        : Math.max(8, Math.min(12, frame.size * 0.038));
      ctx.font = (point.cardinal ? '600 ' : '500 ') + px + 'px system-ui, sans-serif';
      ctx.fillStyle = point.north ? ink.north : (point.cardinal ? ink.label : ink.muted);
      ctx.fillText(tr(point.key), at.x, at.y);
    });

    drawNorth(frame, ink);
  }

  function drawNeedle(row, frame, ink) {
    if (!row || !isFinite(row.az)) return;
    var color = inkFor(row.kind, ink);
    var az = row.az;
    var inner = Math.max(7, frame.horizon * 0.08);
    var outer = Math.max(inner + 4, frame.horizon - 0.5);
    var from = polar(az, inner, frame.cx, frame.cy);
    var tip = polar(az, outer, frame.cx, frame.cy);
    var below = !(row.el >= 0);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.setLineDash(below ? [2, 3] : []);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(tip.x, tip.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';

    var rad = wrap360(az) * Math.PI / 180;
    var dx = Math.sin(rad);
    var dy = -Math.cos(rad);
    var px = Math.cos(rad);
    var py = Math.sin(rad);
    var size = Math.max(6, frame.size * 0.028);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x - dx * size + px * size * 0.42, tip.y - dy * size + py * size * 0.42);
    ctx.lineTo(tip.x - dx * size - px * size * 0.42, tip.y - dy * size - py * size * 0.42);
    ctx.closePath();
    ctx.fill();

    var len = tickSpan('cardinal', frame.size) + frame.size * 0.01;
    var tickOuter = polar(az, frame.bezel + frame.size * 0.006, frame.cx, frame.cy);
    var tickInner = polar(az, Math.max(0, frame.bezel - len), frame.cx, frame.cy);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(tickOuter.x, tickOuter.y);
    ctx.lineTo(tickInner.x, tickInner.y);
    ctx.stroke();
  }

  function drawFrame(nowMs) {
    if (!ctx || viewW < 2 || viewH < 2) return;
    var ink = palette(nightOn());
    var frame = frameFor(viewW, viewH);
    // The ResizeObserver redraws once the card is shown and has a size.
    if (!frame.drawable) return;
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'miter';
    drawDial(frame, ink);

    var chosen = selection();
    var aim = aimRow(chosen);
    var arcKey = chosen && chosen.craft;
    var arc = arcKey && model && model.arcs ? model.arcs[arcKey] : null;
    if (arc && arc.points && arc.points.length > 1) {
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = ink.arc;
      ctx.setLineDash([3, 3]);
      strokeArc(arc.points, frame, false, nowMs);
      ctx.setLineDash([]);
      ctx.strokeStyle = inkFor(arcKey, ink);
      ctx.lineWidth = 1.8;
      strokeArc(arc.points, frame, true, nowMs);
    }

    drawNeedle(aim, frame, ink);
    // The bearing tick can cross north. Paint the pointer again so it stays the landmark.
    drawNorth(frame, ink);

    hits = [];
    var placed = [];
    var rows = targets().filter(function (row) { return row.el >= 0; });
    rows.sort(function (a, b) { return a.el - b.el; });
    rows.forEach(function (row) {
      var at = project(row.az, row.el, frame.cx, frame.cy, frame.radius);
      if (!at) return;
      var on = aim && aim.id === row.id;
      hits.push({ id: row.id, craft: row.craft || '', x: at.x, y: at.y, row: row });
      ctx.fillStyle = inkFor(row.kind, ink);
      ctx.globalAlpha = row.sunlit === false ? 0.45 : 1;
      ctx.beginPath();
      ctx.arc(at.x, at.y, on ? 5 : (row.kind === 'moon' ? 4.2 : 3.3), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (on) {
        ctx.strokeStyle = ink.focus;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(at.x, at.y, 8, 0, Math.PI * 2);
        ctx.stroke();
      }
      var label = row.label;
      var wanted = on || row.el >= 35 || row.kind === 'moon';
      if (!wanted || !label) return;
      ctx.font = '11px system-ui, sans-serif';
      var width = ctx.measureText(label).width;
      var lx = at.x + 8;
      var ly = at.y - 8;
      if (lx + width > viewW - 4) lx = at.x - width - 8;
      var blocked = placed.some(function (spot) {
        return Math.abs(spot.y - ly) < 12 && lx < spot.right && lx + width > spot.left;
      });
      if (blocked && !on) return;
      placed.push({ left: lx, right: lx + width, y: ly });
      ctx.fillStyle = ink.label;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(label, lx, ly);
    });
  }

  function strokeArc(points, box, untilNow, nowMs) {
    var pen = false;
    ctx.beginPath();
    for (var i = 0; i < points.length; i++) {
      var point = points[i];
      if (untilNow && point.t > nowMs) break;
      if (!(point.el >= 0)) {
        pen = false;
        continue;
      }
      var at = project(point.az, point.el, box.cx, box.cy, box.radius);
      if (!at) continue;
      if (!pen) ctx.moveTo(at.x, at.y);
      else ctx.lineTo(at.x, at.y);
      pen = true;
    }
    ctx.stroke();
  }

  function paintReadout() {
    var nameEl = document.getElementById('dome-name');
    var metaEl = document.getElementById('dome-meta');
    var countEl = document.getElementById('dome-count');
    var fill = document.getElementById('dome-progress-fill');
    var bar = document.getElementById('dome-progress');
    if (!nameEl) return;
    var chosen = selection();
    var hover = hoveredRow();
    var now = Date.now();
    if (!chosen && !hover) {
      nameEl.textContent = tr('dome_empty');
      if (metaEl) metaEl.textContent = '';
      if (countEl) countEl.textContent = '';
      if (fill) fill.style.width = '0%';
      if (bar) bar.setAttribute('aria-valuenow', '0');
      if (canvas) canvas.setAttribute('aria-label', tr('dome_canvas'));
      return;
    }
    var row = hover || (chosen && chosen.row);
    var pass = hover && (!chosen || hover.id !== chosen.id) ? null : (chosen && chosen.pass);
    var fallback = chosen ? tr(CRAFT_KEY[chosen.craft] || chosen.craft || 'dome_empty') : tr('dome_empty');
    nameEl.textContent = (row && row.label) || fallback;
    var parts = [];
    if (row && isFinite(row.az)) {
      var bearing = bearingOf(row.az);
      parts.push(tr('dome_az', bearing.degrees, compassText(row.az)));
    }
    if (row && isFinite(row.el)) {
      parts.push(row.el >= 0 ? tr('dome_alt', row.el) : tr('dome_down'));
    }
    if (row && isFinite(row.rangeKm)) parts.push(tr('dome_range', row.rangeKm));
    else if (row && isFinite(row.mag)) parts.push(tr('tonight_mag', row.mag));
    if (pass && isFinite(pass.maxEl)) parts.push(tr('passes_max', pass.maxEl));
    if (metaEl) metaEl.textContent = parts.join(' · ');
    var start = pass ? passStart(pass) : NaN;
    var end = pass ? passEnd(pass) : NaN;
    var progress = passProgress(start, end, now);
    var count = '';
    if (progress != null) count = tr('dome_in_pass');
    else if (isFinite(start) && start > now) count = tr('dome_countdown', clockSpan(start - now));
    if (countEl) countEl.textContent = count;
    var pct = progress == null ? 0 : Math.round(progress * 100);
    if (fill) fill.style.width = pct + '%';
    if (bar) {
      bar.setAttribute('aria-valuenow', String(pct));
      bar.setAttribute('aria-label', tr('dome_progress', pct));
    }
    if (canvas) {
      var detail = metaEl && metaEl.textContent ? ' ' + metaEl.textContent : '';
      canvas.setAttribute('aria-label', tr('dome_canvas') + ' ' + nameEl.textContent + detail);
    }
  }

  function markRows() {
    if (typeof document === 'undefined') return;
    var chosen = selection();
    document.querySelectorAll('#passes-list .passes-row').forEach(function (row) {
      var on = !!(chosen && chosen.pass && row.getAttribute('data-craft') === chosen.craft
        && Number(row.getAttribute('data-start')) === chosen.start);
      row.classList.toggle('is-selected', on);
      row.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function select(pick) {
    if (!pick) {
      userPick = null;
    } else {
      userPick = { id: pick.id || '', craft: pick.craft || '', start: Number(pick.start) };
    }
    markRows();
    paintReadout();
    drawFrame(root.performance ? performance.now() : 0);
    try {
      document.dispatchEvent(new CustomEvent('orbitly:dome-select', { detail: selection() }));
    } catch (e) {}
  }

  function sync(next) {
    model = next || { crafts: [], passes: [], arcs: {}, observer: null };
    if (userPick && userPick.craft) {
      var still = craftPasses(userPick.craft).some(function (pass) {
        return passStart(pass) === userPick.start;
      });
      var stillUp = (model.crafts || []).some(function (craft) { return craft.key === userPick.craft; });
      if (!still && !stillUp && userPick.id.indexOf('sat:') === 0) userPick = null;
    }
    refreshBodies(true);
    fit();
    paintReadout();
    markRows();
    drawFrame(root.performance ? performance.now() : 0);
    pump();
    scheduleFit();
  }

  function fit() {
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    viewW = Math.max(2, Math.round(rect.width));
    viewH = Math.max(2, Math.round(rect.height));
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    var bw = Math.round(viewW * dpr);
    var bh = Math.round(viewH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx = canvas.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function stop() {
    if (raf && root.cancelAnimationFrame) root.cancelAnimationFrame(raf);
    raf = 0;
  }

  /**
   * The compass does not rotate. A hidden tab or an offscreen card cancels any
   * pending fit frame so nothing keeps painting while the dial is not visible.
   * Satellite motion arrives from sync(); the countdown ticks in onSecond.
   */
  function pump() {
    stop();
  }

  function scheduleFit() {
    if (!root.requestAnimationFrame || !shown()) return;
    stop();
    raf = root.requestAnimationFrame(function () {
      raf = 0;
      if (!shown()) return;
      fit();
      drawFrame(root.performance ? performance.now() : 0);
    });
  }

  function onSecond() {
    if (!shown()) return;
    paintReadout();
    markRows();
    if (!reduced) drawFrame(root.performance ? performance.now() : 0);
  }

  function bind() {
    canvas = document.getElementById('dome-canvas');
    if (!canvas || !canvas.getContext) return;
    reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    canvas.addEventListener('pointermove', function (event) {
      var rect = canvas.getBoundingClientRect();
      var hit = hitTest(hits, event.clientX - rect.left, event.clientY - rect.top, HIT_PX);
      var next = hit ? hit.id : null;
      canvas.style.cursor = hit ? 'pointer' : 'default';
      if (next === hoverId) return;
      hoverId = next;
      paintReadout();
      drawFrame(root.performance ? performance.now() : 0);
    });
    canvas.addEventListener('pointerleave', function () {
      canvas.style.cursor = 'default';
      if (!hoverId) return;
      hoverId = null;
      paintReadout();
      drawFrame(root.performance ? performance.now() : 0);
    });
    canvas.addEventListener('click', function (event) {
      var rect = canvas.getBoundingClientRect();
      var hit = hitTest(hits, event.clientX - rect.left, event.clientY - rect.top, HIT_PX);
      if (!hit) return;
      var now = Date.now();
      var pass = hit.craft ? relevantPass(hit.craft, now) : null;
      select({ id: hit.id, craft: hit.craft || '', start: pass ? passStart(pass) : NaN });
    });
    canvas.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      select(null);
    });
    if (root.ResizeObserver && canvas.parentNode) {
      new root.ResizeObserver(function () { fit(); drawFrame(performance.now()); }).observe(canvas.parentNode);
    }
    document.addEventListener('orbitly:night', function () { drawFrame(performance.now()); });
    document.addEventListener('orbitly:card-layout', function () {
      fit();
      drawFrame(performance.now());
      pump();
    });
    document.addEventListener('orbitly:translated', function () {
      paintReadout();
      drawFrame(performance.now());
    });
    document.addEventListener('visibilitychange', function () {
      if (shown()) {
        onSecond();
        pump();
      } else stop();
    });
    var card = document.getElementById('card-passes');
    if (card && root.IntersectionObserver) {
      new root.IntersectionObserver(function (entries) {
        var entry = entries && entries[0];
        offscreen = !(entry && entry.isIntersecting);
        if (shown()) {
          fit();
          onSecond();
          pump();
        } else stop();
      }, { threshold: 0.05 }).observe(card);
    }
    if (root.matchMedia) {
      var query = root.matchMedia('(prefers-reduced-motion: reduce)');
      var onMotion = function () {
        reduced = !!query.matches;
        stop();
        drawFrame(performance.now());
      };
      if (query.addEventListener) query.addEventListener('change', onMotion);
    }
    fit();
    drawFrame(0);
    paintReadout();
    if (!clock) clock = root.setInterval(onSecond, 1000);
    pump();
    if (typeof fetch === 'function') {
      fetch('/api/sky-events?count=16', { headers: { 'Accept': 'application/json' } })
        .then(function (res) { return res && res.ok ? res.json() : null; })
        .then(function (data) {
          events = Array.isArray(data) ? data : [];
          refreshBodies(true);
          paintReadout();
          drawFrame(performance.now());
        })
        .catch(function () {});
    }
  }

  var api = {
    palette: palette,
    project: project,
    hitTest: hitTest,
    passProgress: passProgress,
    clockSpan: clockSpan,
    skyBodies: skyBodies,
    radiantLook: radiantLook,
    activeShowers: activeShowers,
    compassMarks: compassMarks,
    compassPoints: compassPoints,
    bearingOf: bearingOf,
    needleTip: needleTip,
    frameFor: frameFor,
    sync: sync,
    select: select,
    selection: selection
  };

  root.OrbitlySkyDome = api;
  if (typeof module === 'object' && module.exports && typeof document === 'undefined') module.exports = api;

  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

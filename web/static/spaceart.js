/*
 * Orbitly: drawings for the animated moon's outings and sky shows (see flight.js), on a
 * canvas 2D context. A port of the Orbitly desktop app's spaceart.py and moonart.py.
 *
 *   rocket       the rocket, with its plume
 *   tower        the catch tower for tower trips, in two parts: "back" (behind the rocket)
 *                and "front" (the arms that close in front of it)
 *   planet       Mercury to Pluto as lit, turning globes (Jupiter's Great Red Spot, Saturn's
 *                rings, Uranus's rings on end, Neptune's Great Dark Spot, Pluto's heart), and
 *                the deep-space probes James Webb, Voyager 1 and 2 and New Horizons
 *   craft        the ISS, Tiangong, Hubble, and Starlink and Kuiper satellites, from above,
 *                direction of travel up
 *   meteor, sun, earthShadow    the Sky Calendar's events
 */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;
  var F = root.OrbitlyFlight;
  var T = F.TOWER;

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rgba(r, g, b, a) { return 'rgba(' + r + ',' + g + ',' + b + ',' + (a == null ? 1 : a) + ')'; }
  function hex(h, a) {
    if (a == null || a >= 1) return h;
    return rgba(parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16), a);
  }
  function circle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(r, 0), 0, TAU);
  }
  /** Adds an ellipse to the current path. */
  function ellipse(ctx, x, y, rx, ry, rot) {
    ctx.ellipse(x, y, Math.max(rx, 1e-6), Math.max(ry, 1e-6), rot || 0, 0, TAU);
  }
  function fillCircle(ctx, x, y, r, style) {
    circle(ctx, x, y, r);
    ctx.fillStyle = style;
    ctx.fill();
  }
  function fillEllipse(ctx, x, y, rx, ry, rot, style) {
    ctx.beginPath();
    ellipse(ctx, x, y, rx, ry, rot);
    ctx.fillStyle = style;
    ctx.fill();
  }
  function fillRect(ctx, x, y, w, h, style) {
    ctx.fillStyle = style;
    ctx.fillRect(x, y, w, h);
  }
  function radial(ctx, x0, y0, r0, x1, y1, r1, stops) {
    var g = ctx.createRadialGradient(x0, y0, Math.max(0, r0), x1, y1, Math.max(0, r1));
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    return g;
  }
  function linear(ctx, x0, y0, x1, y1, stops) {
    var g = ctx.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    return g;
  }
  function poly(ctx, points) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (var i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
    ctx.closePath();
  }

  // ── Rocket ─────────────────────────────────────────────────────────────────

  function rocket(ctx, x, y, height, angle, thrust, now) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    var w = height * 0.28;
    if (thrust > 0.04) {
      var flicker = 0.72 + 0.28 * Math.sin(now / 37);
      var plumeH = height * (0.28 + 0.9 * thrust) * flicker;
      poly(ctx, [[-w * 0.22, height * 0.44], [w * 0.22, height * 0.44],
        [w * 0.72, height * 0.44 + plumeH], [-w * 0.72, height * 0.44 + plumeH]]);
      ctx.fillStyle = linear(ctx, 0, height * 0.46, 0, height * 0.46 + plumeH,
        [[0, 'rgba(255, 248, 230, 0.95)'], [0.22, 'rgba(255, 168, 48, 0.85)'], [1, 'rgba(255, 70, 16, 0)']]);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, height * 0.42);
    ctx.lineTo(-w * 0.4, -height * 0.2);
    ctx.quadraticCurveTo(0, -height * 0.58, w * 0.4, -height * 0.2);
    ctx.lineTo(w * 0.5, height * 0.42);
    ctx.closePath();
    ctx.fillStyle = linear(ctx, -w, 0, w, 0, [[0, '#8b929b'], [0.32, '#f7f9fc'], [0.68, '#c4cbd3'], [1, '#767e88']]);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.fillStyle = '#4e565f';
    [-1, 1].forEach(function (sx) {
      poly(ctx, [[sx * w * 0.4, -height * 0.05], [sx * w * 1.05, height * 0.05], [sx * w * 0.46, height * 0.14]]);
      ctx.fill();
      poly(ctx, [[sx * w * 0.5, height * 0.2], [sx * w * 0.92, height * 0.42], [sx * w * 0.48, height * 0.4]]);
      ctx.fill();
    });
    fillRect(ctx, -w * 0.16, -height * 0.01, w * 0.32, height * 0.03, '#1c2633');
    ctx.restore();
  }

  // ── Catch tower ────────────────────────────────────────────────────────────

  function towerBack(ctx, mx, baseY, h, now, armY) {
    var mw = T.MAST_W * h, mh = T.MAST_H * h, top = baseY - mh;
    fillRect(ctx, mx - 1.4 * h, baseY - 0.18 * h, 2.4 * h, 0.26 * h, '#5d636c');
    var mountX = mx - T.CATCH_DX * h;
    fillRect(ctx, mountX - 0.36 * h, baseY - T.TABLE * h, 0.72 * h, 0.12 * h, '#4a5059');
    fillRect(ctx, mountX - 0.3 * h, baseY - 0.4 * h, 0.08 * h, 0.24 * h, '#4a5059');
    fillRect(ctx, mountX + 0.22 * h, baseY - 0.4 * h, 0.08 * h, 0.24 * h, '#4a5059');
    fillRect(ctx, mx, top, mw, mh, '#39414d');
    ctx.beginPath();
    var bay = 0.47 * h;
    for (var y = baseY; y - bay > top - 1; y -= bay) {
      ctx.moveTo(mx, y); ctx.lineTo(mx + mw, y - bay);
      ctx.moveTo(mx + mw, y); ctx.lineTo(mx, y - bay);
      ctx.moveTo(mx, y - bay); ctx.lineTo(mx + mw, y - bay);
    }
    ctx.lineWidth = Math.max(1, 0.035 * h);
    ctx.strokeStyle = hex('#8a96a6', 0.9);
    ctx.stroke();
    ctx.beginPath();
    [mx + 0.03 * h, mx + mw - 0.03 * h].forEach(function (x) { ctx.moveTo(x, top); ctx.lineTo(x, baseY); });
    ctx.lineWidth = Math.max(1, 0.06 * h);
    ctx.strokeStyle = '#a7b2c0';
    ctx.stroke();
    fillRect(ctx, mx - 0.08 * h, top - 0.12 * h, mw + 0.16 * h, 0.14 * h, '#2b313b');
    ctx.beginPath();
    ctx.moveTo(mx + mw * 0.7, top - 0.12 * h);
    ctx.lineTo(mx + mw * 0.7, top - 0.75 * h);
    ctx.lineWidth = Math.max(1, 0.03 * h);
    ctx.strokeStyle = '#d5dbe3';
    ctx.stroke();
    var on = Math.sin(now / 420) > 0.2;
    fillCircle(ctx, mx + mw * 0.7, top - 0.75 * h, 0.06 * h, on ? '#ff3b3b' : '#6e2424');
    if (on) fillCircle(ctx, mx + mw * 0.7, top - 0.75 * h, 0.15 * h, 'rgba(255, 60, 60, 0.25)');
    ctx.beginPath();
    ctx.rect(mx - 0.1 * h, armY - 0.28 * h, mw + 0.2 * h, 0.56 * h);
    ctx.fillStyle = '#232a33';
    ctx.fill();
    ctx.lineWidth = Math.max(1, 0.03 * h);
    ctx.strokeStyle = '#8a96a6';
    ctx.stroke();
  }

  function towerArms(ctx, mx, h, arms, armY) {
    var length = T.ARM_LEN * h, thick = 0.08 * h;
    var spread = (30 * Math.PI / 180) * (1 - arms);
    [[-1, -0.06 * h], [1, 0.06 * h]].forEach(function (s) {
      ctx.save();
      ctx.translate(mx - 0.06 * h, armY + s[1]);
      ctx.rotate(s[0] * -spread);
      ctx.beginPath();
      ctx.rect(-length, -thick / 2, length, thick);
      ctx.fillStyle = '#b8c2ce';
      ctx.fill();
      ctx.lineWidth = Math.max(1, 0.025 * h);
      ctx.strokeStyle = '#5c6775';
      ctx.stroke();
      ctx.beginPath();
      for (var x = -length + 0.18 * h; x < -0.05 * h; x += 0.18 * h) {
        ctx.moveTo(x, -thick / 2);
        ctx.lineTo(x + 0.1 * h, thick / 2);
      }
      ctx.lineWidth = Math.max(1, 0.02 * h);
      ctx.strokeStyle = '#7d8896';
      ctx.stroke();
      fillRect(ctx, -length - 0.03 * h, -thick * 0.8, 0.08 * h, thick * 1.6, '#2b313b');
      ctx.restore();
    });
  }

  /** The tower's part "back" (base, mast, carriage, light) or "front" (the arms). */
  function tower(ctx, spot, state, now, part) {
    if (part === 'back') towerBack(ctx, spot.mastX, spot.baseY, spot.shipH, now, state.armY);
    else towerArms(ctx, spot.mastX, spot.shipH, state.arms, state.armY);
  }

  // ── Planets ────────────────────────────────────────────────────────────────

  function projector(x, y, r, spin) {
    return function (lon, lat) {
      return [x + Math.cos(lat) * Math.sin(lon + spin) * r, y - Math.sin(lat) * r, Math.cos(lat) * Math.cos(lon + spin)];
    };
  }
  function body(ctx, x, y, r, stops) {
    fillRect(ctx, x - r, y - r, 2 * r, 2 * r, radial(ctx, x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r, stops));
  }
  function glow(ctx, x, y, r, rgb, a) {
    fillCircle(ctx, x, y, r * 1.2, radial(ctx, x, y, r * 0.95, x, y, r * 1.2,
      [[0, rgba(rgb[0], rgb[1], rgb[2], a)], [1, rgba(rgb[0], rgb[1], rgb[2], 0)]]));
  }
  function shade(ctx, x, y, r, limb) {
    limb = limb || [0, 0, 0];
    fillRect(ctx, x - r, y - r, 2 * r, 2 * r, linear(ctx, x - r * 0.3, y - r * 0.3, x + r, y + r,
      [[0, 'rgba(6,6,10,0)'], [0.55, 'rgba(6,6,10,0.15)'], [1, 'rgba(6,6,10,0.72)']]));
    fillRect(ctx, x - r, y - r, 2 * r, 2 * r, radial(ctx, x, y, r * 0.75, x, y, r,
      [[0, rgba(limb[0], limb[1], limb[2], 0)], [1, rgba(limb[0], limb[1], limb[2], 0.35)]]));
  }
  /** Horizontal cloud bands: [top lat, bottom lat, colour, alpha], degrees. */
  function bands(ctx, x, y, r, list) {
    list.forEach(function (b) {
      var y0 = y - Math.sin(b[0] * Math.PI / 180) * r, y1 = y - Math.sin(b[1] * Math.PI / 180) * r;
      fillRect(ctx, x - r, y0, 2 * r, y1 - y0, hex(b[2], b[3]));
    });
  }
  /** Ovals fixed to the surface: [lon, lat, rx, ry, colour, alpha], degrees and planet radii. */
  function spots(ctx, at, r, list) {
    list.forEach(function (s) {
      var p = at(s[0] * Math.PI / 180, s[1] * Math.PI / 180);
      if (p[2] <= 0.05) return;
      fillEllipse(ctx, p[0], p[1], s[2] * r * p[2], s[3] * r, 0, hex(s[4], s[5] * Math.min(1, p[2] * 2.5)));
    });
  }

  var MERCURY_CRATERS = (function () {
    var rand = mulberry32(0x4D455243), out = [];
    for (var i = 0; i < 26; i++) out.push([rand() * TAU, (rand() - 0.5) * Math.PI * 0.8, 0.03 + rand() * 0.09]);
    return out;
  })();
  var MARS_FEATURES = (function () {
    var rand = mulberry32(0x4D415253), dark = [], craters = [], i;
    for (i = 0; i < 7; i++) dark.push([rand() * TAU, (rand() - 0.5) * Math.PI * 0.6, 0.16 + rand() * 0.18]);
    for (i = 0; i < 14; i++) craters.push([rand() * TAU, (rand() - 0.5) * Math.PI * 0.8, 0.03 + rand() * 0.05]);
    return { dark: dark, craters: craters };
  })();

  function mars(ctx, x, y, r, spin) {
    fillCircle(ctx, x, y, r * 1.18, radial(ctx, x, y, r * 0.95, x, y, r * 1.18,
      [[0, 'rgba(255,150,100,0.35)'], [1, 'rgba(255,150,100,0)']]));
    ctx.save();
    circle(ctx, x, y, r);
    ctx.clip();
    body(ctx, x, y, r, [[0, '#f0a878'], [0.55, '#c8653a'], [1, '#7d3419']]);
    var at = projector(x, y, r, spin);
    MARS_FEATURES.dark.forEach(function (d) {
      var p = at(d[0], d[1]);
      if (p[2] > 0.05) fillEllipse(ctx, p[0], p[1], d[2] * r * p[2], d[2] * r * 0.6, 0.3, 'rgba(95,38,18,0.33)');
    });
    MARS_FEATURES.craters.forEach(function (c) {
      var p = at(c[0], c[1]);
      if (p[2] <= 0.1) return;
      fillCircle(ctx, p[0], p[1], c[2] * r * p[2], 'rgba(110,48,24,0.35)');
      fillCircle(ctx, p[0] - c[2] * r * 0.25, p[1] - c[2] * r * 0.25, c[2] * r * 0.5 * p[2], 'rgba(255,205,170,0.18)');
    });
    fillEllipse(ctx, x + r * 0.05, y - r * 0.9, r * 0.42, r * 0.17, 0, 'rgba(250,244,236,0.88)');
    fillEllipse(ctx, x - r * 0.05, y + r * 0.94, r * 0.25, r * 0.08, 0, 'rgba(250,244,236,0.6)');
    fillRect(ctx, x - r, y - r, 2 * r, 2 * r, linear(ctx, x - r * 0.3, y - r * 0.3, x + r, y + r,
      [[0, 'rgba(20,8,4,0)'], [0.55, 'rgba(20,8,4,0.15)'], [1, 'rgba(20,8,4,0.7)']]));
    fillRect(ctx, x - r, y - r, 2 * r, 2 * r, radial(ctx, x, y, r * 0.75, x, y, r,
      [[0, 'rgba(0,0,0,0)'], [1, 'rgba(40,12,4,0.35)']]));
    ctx.restore();
    circle(ctx, x, y, r);
    ctx.strokeStyle = 'rgba(255,190,150,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function mercury(ctx, x, y, r, spin) {
    body(ctx, x, y, r, [[0, '#c9c3bb'], [0.55, '#958f88'], [1, '#56514c']]);
    var at = projector(x, y, r, spin);
    MERCURY_CRATERS.forEach(function (c) {
      var p = at(c[0], c[1]);
      if (p[2] <= 0.1) return;
      fillEllipse(ctx, p[0], p[1], c[2] * r * p[2], c[2] * r, 0, 'rgba(70,66,62,0.35)');
      fillEllipse(ctx, p[0] - c[2] * r * 0.2, p[1] - c[2] * r * 0.2, c[2] * r * 0.6 * p[2], c[2] * r * 0.6, 0,
        'rgba(235,230,222,0.22)');
    });
    var p = at(1.1, 0.5);
    if (p[2] > 0.1) {     // a bright young rayed crater
      ctx.beginPath();
      for (var k = 0; k < 9; k++) {
        var a = k * TAU / 9 + 0.3;
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(p[0] + Math.cos(a) * r * 0.32 * p[2], p[1] + Math.sin(a) * r * 0.32);
      }
      ctx.lineWidth = Math.max(0.6, r * 0.012);
      ctx.strokeStyle = rgba(245, 242, 235, 0.25 * p[2]);
      ctx.stroke();
      fillCircle(ctx, p[0], p[1], r * 0.04 * Math.max(p[2], 0.3), 'rgba(250,248,242,0.7)');
    }
    shade(ctx, x, y, r);
  }

  function venus(ctx, x, y, r, spin) {
    body(ctx, x, y, r, [[0, '#fbf0d2'], [0.55, '#e6cc94'], [1, '#a9864f']]);
    // The sideways "Y" of the upper clouds, drifting with the spin
    var m = (spin * 0.35) % 2;
    if (m < 0) m += 2;
    var shift = (m - 1) * r;
    ctx.lineCap = 'round';
    [[-0.55, 0.16, '#fff8e2'], [-0.25, 0.2, '#c8a468'], [0.05, 0.18, '#fff6dc'], [0.32, 0.2, '#c39d5f'],
      [0.6, 0.14, '#fff8e2']].forEach(function (b, k) {
      ctx.beginPath();
      [-2 * r, 0, 2 * r].forEach(function (off) {
        var x0 = x - r + shift + off, yy = y + b[0] * r;
        ctx.moveTo(x0 - 0.2 * r, yy - 0.25 * r);
        ctx.bezierCurveTo(x0 + 0.6 * r, yy + 0.1 * r, x0 + 1.2 * r, yy + 0.1 * r, x0 + 2.2 * r, yy - 0.1 * r);
      });
      ctx.lineWidth = r * (k % 2 ? 0.16 : 0.2);
      ctx.strokeStyle = hex(b[2], b[1]);
      ctx.stroke();
    });
    ctx.lineCap = 'butt';
    shade(ctx, x, y, r);
  }

  var JUPITER_BANDS = [
    [90, 62, '#9c8a78', 0.55], [62, 40, '#d9c6ab', 0.5], [40, 30, '#a8774f', 0.7],
    [30, 20, '#efe2cb', 0.6], [20, 7, '#b5784a', 0.8], [7, -7, '#f3e7d2', 0.55],
    [-7, -20, '#a96c43', 0.85], [-20, -30, '#efe2cb', 0.6], [-30, -38, '#b48461', 0.6],
    [-38, -62, '#d7c3a6', 0.5], [-62, -90, '#998675', 0.55]];

  function jupiter(ctx, x, y, r, spin) {
    body(ctx, x, y, r, [[0, '#f4e6cf'], [0.55, '#d6b38c'], [1, '#8a6748']]);
    bands(ctx, x, y, r, JUPITER_BANDS);
    var at = projector(x, y, r, spin * 2.4), lon, list = [];
    for (lon = 0; lon < 360; lon += 45) list.push([lon, 4, 0.1, 0.035, '#7d4a2c', 0.45]);
    spots(ctx, at, r, list);
    spots(ctx, at, r, [40, 75, 110, 200, 300].map(function (l) { return [l, -33, 0.05, 0.025, '#fbf5ea', 0.8]; }));
    spots(ctx, at, r, [[160, -22, 0.24, 0.12, '#f1e2c9', 0.7], [160, -22, 0.19, 0.09, '#c35a3a', 0.95],
      [160, -22, 0.1, 0.045, '#d97b55', 0.8]]);
    shade(ctx, x, y, r, [40, 25, 10]);
  }

  var SATURN_BANDS = [
    [90, 70, '#a9a07a', 0.45], [70, 45, '#d8c38f', 0.45], [45, 28, '#c7a566', 0.55],
    [28, 12, '#ecdcaf', 0.5], [12, -12, '#f2e4bd', 0.45], [-12, -28, '#c9a86b', 0.5],
    [-28, -50, '#dcc796', 0.45], [-50, -90, '#b7a47c', 0.45]];
  // Saturn's C, B and A rings, with the Cassini Division: [inner, outer, rgb, alpha] in planet radii
  var SATURN_RINGS = [[1.24, 1.53, [150, 135, 110], 0.35], [1.53, 1.95, [226, 208, 168], 0.85],
    [2.03, 2.27, [200, 182, 145], 0.7]];
  var URANUS_RINGS = [1.55, 1.62, 1.7].map(function (a) { return [a, a + 0.02, [200, 230, 235], 0.4]; });
  var RING_SQUASH = 0.3;
  var RING_TILT = F.MARS_TILT;

  /** The far (half -1) or near (+1) half of a ring system, seen from a little above. */
  function rings(ctx, x, y, r, list, tilt, half, squash, vertical) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    var reach = 3 * r;
    ctx.beginPath();
    if (vertical) ctx.rect(half > 0 ? -reach : 0, -reach, reach, 2 * reach);
    else ctx.rect(-reach, half < 0 ? -reach : 0, 2 * reach, reach);
    ctx.clip();
    var sx = vertical ? squash : 1, sy = vertical ? 1 : squash;
    list.forEach(function (ring) {
      ctx.beginPath();
      ellipse(ctx, 0, 0, ring[1] * r * sx, ring[1] * r * sy);
      ctx.moveTo(ring[0] * r * sx, 0);
      ellipse(ctx, 0, 0, ring[0] * r * sx, ring[0] * r * sy);
      ctx.fillStyle = rgba(ring[2][0], ring[2][1], ring[2][2], ring[3]);
      ctx.fill('evenodd');
    });
    ctx.restore();
  }

  function saturn(ctx, x, y, r, spin) {
    body(ctx, x, y, r, [[0, '#f6e8c3'], [0.55, '#d9bd84'], [1, '#8c7448']]);
    bands(ctx, x, y, r, SATURN_BANDS);
    ctx.beginPath();          // the hexagon round the north pole
    for (var k = 0; k < 6; k++) {
      var a = k * TAU / 6 + spin;
      var px = x + Math.cos(a) * r * 0.22, py = y - r * 0.93 + Math.sin(a) * r * 0.05;
      if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = hex('#8f8a68', 0.5);
    ctx.fill();
    shade(ctx, x, y, r, [40, 30, 10]);
    // The rings' shadow on the globe, just below their near edge
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(RING_TILT);
    ctx.beginPath();
    ctx.ellipse(0, r * 0.06, 1.75 * r, 1.75 * r * RING_SQUASH, 0, 0, Math.PI);
    ctx.lineWidth = r * 0.07;
    ctx.strokeStyle = 'rgba(40,30,15,0.35)';
    ctx.stroke();
    ctx.restore();
  }

  function uranus(ctx, x, y, r) {
    body(ctx, x, y, r, [[0, '#d8f6f6'], [0.55, '#97d8df'], [1, '#4c94a2']]);
    fillEllipse(ctx, x - r * 0.25, y - r * 0.1, r * 0.35, r * 0.4, 0, hex('#e9fbfa', 0.3));
    fillRect(ctx, x + 0.35 * r, y - r, r * 0.12, 2 * r, hex('#6fb7c3', 0.12));
    fillRect(ctx, x + 0.6 * r, y - r, r * 0.12, 2 * r, hex('#6fb7c3', 0.1));
    shade(ctx, x, y, r, [10, 40, 50]);
  }

  function neptune(ctx, x, y, r, spin) {
    body(ctx, x, y, r, [[0, '#86b4ff'], [0.55, '#3f6ae0'], [1, '#1b2a80']]);
    bands(ctx, x, y, r, [[60, 45, '#2c4bb5', 0.35], [-35, -50, '#5c86ee', 0.35], [-55, -70, '#28409e', 0.35]]);
    spots(ctx, projector(x, y, r, spin * 1.6), r, [
      [90, -20, 0.2, 0.1, '#10195a', 0.85],        // the Great Dark Spot
      [90, -13, 0.14, 0.03, '#eef3ff', 0.7],       // its bright companion cloud
      [150, -42, 0.08, 0.03, '#f4f7ff', 0.85],     // "Scooter"
      [240, 25, 0.22, 0.025, '#e6eeff', 0.55],
      [300, 32, 0.15, 0.02, '#e6eeff', 0.45]]);
    shade(ctx, x, y, r, [5, 10, 40]);
  }

  function pluto(ctx, x, y, r, spin) {
    body(ctx, x, y, r, [[0, '#ead6bd'], [0.55, '#c19a76'], [1, '#6a4732']]);
    var at = projector(x, y, r, spin), lon, dark = [], faint = [];
    for (lon = -150; lon < -20; lon += 8) dark.push([lon, -10 + 5 * Math.sin(lon * 3 * Math.PI / 180), 0.3, 0.2, '#4a2a1c', 0.4]);
    for (lon = 60; lon < 150; lon += 10) faint.push([lon, -8, 0.22, 0.14, '#6b3d28', 0.3]);
    spots(ctx, at, r, dark);            // Cthulhu Macula
    spots(ctx, at, r, faint);
    spots(ctx, at, r, [[-10, 22, 0.38, 0.42, '#f6eee2', 0.9],   // the heart: Sputnik Planitia…
      [30, 14, 0.4, 0.38, '#f1e5d4', 0.7],                      // …its eastern lobe…
      [12, -2, 0.24, 0.24, '#f3e9dc', 0.75],                    // …and its point
      [0, 78, 0.7, 0.2, '#d9c3a8', 0.4]]);
    shade(ctx, x, y, r, [30, 15, 5]);
  }

  // ── Deep-space probes ──────────────────────────────────────────────────────

  /** A module seen side on, from (x0, y0) to (x1, y1), shaded across its width. */
  function cylinder(ctx, x0, y0, x1, y1, width, colour, dark, shine) {
    var length = Math.hypot(x1 - x0, y1 - y0);
    if (length <= 0) return;
    dark = dark || '#6f737a';
    ctx.save();
    ctx.translate(x0, y0);
    ctx.rotate(Math.atan2(y1 - y0, x1 - x0));
    fillRect(ctx, 0, -width / 2, length, width, linear(ctx, 0, -width / 2, 0, width / 2,
      [[0, dark], [0.3, colour], [0.45, colour], [1, dark]]));
    fillRect(ctx, 0, -width * 0.32, length, width * 0.1, rgba(255, 255, 255, shine == null ? 0.45 : shine));
    ctx.restore();
  }

  function jwst(ctx, r) {
    var k;
    for (k = 0; k < 5; k++) {          // the sunshield's five layers, the top one last
      var d = (4 - k) * 0.035 * r;
      poly(ctx, [[-1.0 * r, 0.15 * r + d], [-0.55 * r, -0.18 * r + d], [0.55 * r, -0.18 * r + d],
        [1.0 * r, 0.15 * r + d], [0.55 * r, 0.5 * r + d], [-0.55 * r, 0.5 * r + d]]);
      ctx.fillStyle = linear(ctx, 0, -0.2 * r, 0, 0.6 * r,
        [[0, k === 4 ? '#e4d6ee' : '#b7a4c9'], [1, k === 4 ? '#8c78a6' : '#6f5e88']]);
      ctx.fill();
      ctx.lineWidth = Math.max(0.4, 0.012 * r);
      ctx.strokeStyle = '#5b4c70';
      ctx.stroke();
    }
    fillRect(ctx, -0.12 * r, 0.62 * r, 0.24 * r, 0.16 * r, '#3a3d44');      // the bus
    fillRect(ctx, 0.12 * r, 0.66 * r, 0.32 * r, 0.08 * r, '#24305a');       // its solar array
    ctx.beginPath();
    ctx.moveTo(0, 0.1 * r);
    ctx.lineTo(0, -0.35 * r);
    ctx.lineWidth = Math.max(0.6, 0.03 * r);
    ctx.strokeStyle = '#2c2f36';
    ctx.stroke();
    var s = 0.1 * r, cy = -0.5 * r;     // 18 gold hexagons round an empty centre
    for (var q = -2; q <= 2; q++) {
      for (var w = -2; w <= 2; w++) {
        var ring = Math.max(Math.abs(q), Math.abs(w), Math.abs(q + w));
        if (ring !== 1 && ring !== 2) continue;
        var hx = s * Math.sqrt(3) * (q + w / 2), hy = cy + s * 1.5 * w * 0.82;
        ctx.beginPath();
        for (k = 0; k < 6; k++) {
          var ang = Math.PI / 6 + k * Math.PI / 3;
          var px = hx + 0.95 * s * Math.cos(ang), py = hy + 0.95 * s * 0.82 * Math.sin(ang);
          if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = linear(ctx, hx - s, hy - s, hx + s, hy + s, [[0, '#fbe58c'], [1, '#b8862a']]);
        ctx.fill();
      }
    }
    var tip = [0, -0.98 * r];           // the secondary mirror on its three struts
    ctx.beginPath();
    [[-0.36 * r, cy + 0.1 * r], [0.36 * r, cy + 0.1 * r], [0, cy + 0.33 * r]].forEach(function (b) {
      ctx.moveTo(b[0], b[1]);
      ctx.lineTo(tip[0], tip[1]);
    });
    ctx.lineWidth = Math.max(0.4, 0.012 * r);
    ctx.strokeStyle = '#3b3e45';
    ctx.stroke();
    fillCircle(ctx, tip[0], tip[1], 0.04 * r, '#d9b04a');
  }

  function voyager(ctx, r) {
    ctx.lineCap = 'round';
    var bus = [0, 0.28 * r];
    ctx.beginPath();                     // plasma-wave antennas
    [-0.32, 0.36].forEach(function (ex) { ctx.moveTo(bus[0], bus[1]); ctx.lineTo(ex * r, 0.98 * r); });
    ctx.lineWidth = Math.max(0.3, 0.008 * r);
    ctx.strokeStyle = '#c9ccd2';
    ctx.stroke();
    ctx.beginPath();                     // magnetometer boom and its sensors
    ctx.moveTo(-0.15 * r, 0.2 * r);
    ctx.lineTo(-0.98 * r, -0.72 * r);
    ctx.lineWidth = Math.max(0.4, 0.012 * r);
    ctx.strokeStyle = '#d6d9de';
    ctx.stroke();
    [0.55, 1.0].forEach(function (f) {
      fillCircle(ctx, -0.15 * r - 0.83 * r * f, 0.2 * r - 0.92 * r * f, 0.025 * r, '#9aa1ab');
    });
    ctx.beginPath();                     // RTG boom with its three generators
    ctx.moveTo(bus[0], bus[1]);
    ctx.lineTo(-0.78 * r, 0.62 * r);
    ctx.lineWidth = Math.max(0.5, 0.025 * r);
    ctx.strokeStyle = '#8a9099';
    ctx.stroke();
    [0.55, 0.75, 0.95].forEach(function (f) {
      ctx.save();
      ctx.translate(-0.78 * r * f, 0.28 * r + 0.34 * r * f);
      ctx.rotate(Math.atan2(0.34, -0.78));
      fillRect(ctx, -0.07 * r, -0.055 * r, 0.14 * r, 0.11 * r, '#3a3c42');
      ctx.beginPath();
      [-0.04, 0, 0.04].forEach(function (fx) { ctx.moveTo(fx * r, -0.075 * r); ctx.lineTo(fx * r, 0.075 * r); });
      ctx.lineWidth = Math.max(0.3, 0.01 * r);
      ctx.strokeStyle = '#8a8f98';
      ctx.stroke();
      ctx.restore();
    });
    ctx.beginPath();                     // science boom and scan platform
    ctx.moveTo(bus[0], bus[1]);
    ctx.lineTo(0.66 * r, 0.56 * r);
    ctx.lineWidth = Math.max(0.5, 0.025 * r);
    ctx.strokeStyle = '#8a9099';
    ctx.stroke();
    fillRect(ctx, 0.58 * r, 0.47 * r, 0.2 * r, 0.14 * r, '#4a4d55');
    cylinder(ctx, 0.66 * r, 0.47 * r, 0.66 * r, 0.34 * r, 0.07 * r, '#d6d9de');
    cylinder(ctx, 0.74 * r, 0.47 * r, 0.74 * r, 0.38 * r, 0.05 * r, '#d6d9de');
    ctx.beginPath();                     // the ten-sided bus, with the Golden Record
    for (var k = 0; k < 10; k++) {
      var ang = k * TAU / 10;
      var px = bus[0] + 0.24 * r * Math.cos(ang), py = bus[1] + 0.16 * r * Math.sin(ang);
      if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#2f3238';
    ctx.fill();
    fillCircle(ctx, 0.1 * r, 0.31 * r, 0.065 * r, '#e2b84a');
    var cx = 0, cy = -0.2 * r;          // the 3.7 m dish
    ctx.beginPath();
    ellipse(ctx, cx, cy, 0.55 * r, 0.42 * r);
    ctx.fillStyle = radial(ctx, cx - 0.15 * r, cy - 0.1 * r, 0.05 * r, cx, cy, 0.55 * r, [[0, '#ffffff'], [1, '#b9bdc5']]);
    ctx.fill();
    ctx.lineWidth = Math.max(0.5, 0.02 * r);
    ctx.strokeStyle = '#8d929b';
    ctx.stroke();
    ctx.beginPath();
    [-2.4, -0.7, 1.57].forEach(function (a) {
      ctx.moveTo(cx + 0.5 * r * Math.cos(a), cy + 0.38 * r * Math.sin(a));
      ctx.lineTo(cx, cy - 0.05 * r);
    });
    ctx.lineWidth = Math.max(0.3, 0.01 * r);
    ctx.stroke();
    fillCircle(ctx, cx, cy - 0.05 * r, 0.05 * r, '#d6d9de');
    ctx.lineCap = 'butt';
  }

  function newHorizons(ctx, r) {
    cylinder(ctx, 0.3 * r, 0.25 * r, 0.95 * r, 0.55 * r, 0.16 * r, '#3a3b40', '#141518', 0.2);   // the RTG
    ctx.save();
    ctx.translate(0.3 * r, 0.25 * r);
    ctx.rotate(Math.atan2(0.3, 0.65));
    ctx.beginPath();
    for (var k = 1; k < 7; k++) { ctx.moveTo(k * 0.1 * r, -0.12 * r); ctx.lineTo(k * 0.1 * r, 0.12 * r); }
    ctx.lineWidth = Math.max(0.4, 0.012 * r);
    ctx.strokeStyle = '#5a5c63';
    ctx.stroke();
    ctx.restore();
    poly(ctx, [[-0.5 * r, -0.05 * r], [0.5 * r, -0.05 * r], [0.12 * r, 0.62 * r], [-0.12 * r, 0.62 * r]]);
    ctx.fillStyle = linear(ctx, -0.5 * r, -0.05 * r, 0.3 * r, 0.6 * r, [[0, '#f6d77a'], [0.5, '#c99a35'], [1, '#8a6420']]);
    ctx.fill();
    ctx.beginPath();                     // crinkles in the gold foil
    for (k = 0; k < 5; k++) { ctx.moveTo((-0.4 + 0.17 * k) * r, 0); ctx.lineTo((-0.3 + 0.12 * k) * r, 0.3 * r); }
    ctx.lineWidth = Math.max(0.3, 0.008 * r);
    ctx.strokeStyle = hex('#fff1b8', 0.5);
    ctx.stroke();
    cylinder(ctx, -0.42 * r, 0.12 * r, -0.62 * r, 0.12 * r, 0.1 * r, '#d6d9de');       // LORRI
    ctx.beginPath();                     // the dish, almost edge on
    ellipse(ctx, 0, -0.22 * r, 0.52 * r, 0.2 * r);
    ctx.fillStyle = linear(ctx, 0, -0.5 * r, 0, -0.05 * r, [[0, '#ffffff'], [1, '#b9bdc5']]);
    ctx.fill();
    ctx.lineWidth = Math.max(0.5, 0.02 * r);
    ctx.strokeStyle = '#8d929b';
    ctx.stroke();
    fillCircle(ctx, 0, -0.38 * r, 0.04 * r, '#d6d9de');
  }

  var PROBES = { jwst: jwst, voyager1: voyager, voyager2: voyager, new_horizons: newHorizons };
  var GLOBES = { mercury: mercury, venus: venus, jupiter: jupiter, saturn: saturn, uranus: uranus,
    neptune: neptune, pluto: pluto };
  var GLOWS = { venus: [[255, 235, 180], 0.35], jupiter: [[240, 215, 180], 0.18], saturn: [[245, 225, 170], 0.15],
    uranus: [[170, 235, 240], 0.3], neptune: [[110, 150, 255], 0.35] };

  /** How far, in planet radii, a planet's drawing reaches from its centre. */
  function planetReach(name) {
    return { saturn: 2.32, uranus: 1.75, jwst: 1.15, voyager1: 1.15, voyager2: 1.15, new_horizons: 1.15 }[name] || 1.22;
  }

  /** Planet or probe `name` at (x, y), growing in with appear (0–1) and turned by spin.
   *  Drawn opaque: fade it by drawing it through an offscreen canvas (see app.js). */
  function planet(ctx, name, x, y, radius, appear, spin) {
    if (appear <= 0) return;
    var r = radius * (0.7 + 0.3 * appear);
    if (PROBES[name]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(0.25 * Math.sin(spin));
      PROBES[name](ctx, r);
      ctx.restore();
      return;
    }
    if (name === 'mars') { mars(ctx, x, y, r, spin); return; }
    if (GLOWS[name]) glow(ctx, x, y, r, GLOWS[name][0], GLOWS[name][1]);
    if (name === 'saturn') rings(ctx, x, y, r, SATURN_RINGS, RING_TILT, -1, RING_SQUASH, false);
    else if (name === 'uranus') rings(ctx, x, y, r, URANUS_RINGS, 0.2, -1, 0.32, true);
    ctx.save();
    circle(ctx, x, y, r);
    ctx.clip();
    GLOBES[name](ctx, x, y, r, spin);
    ctx.restore();
    if (name === 'saturn') rings(ctx, x, y, r, SATURN_RINGS, RING_TILT, 1, RING_SQUASH, false);
    else if (name === 'uranus') rings(ctx, x, y, r, URANUS_RINGS, 0.2, 1, 0.32, true);
  }

  // ── Near-Earth spacecraft ──────────────────────────────────────────────────
  // Drawn round (0, 0) in units of u (the rocket's height), from above, travelling up.

  /** Each craft's extent around its origin: [left, top, width, height] in u. */
  var CRAFT_EXTENT = {
    iss: [-1.35, -0.95, 2.7, 1.9], tiangong: [-1.0, -1.05, 2.0, 2.1], hubble: [-1.0, -1.0, 2.0, 2.0],
    starlink: [-0.25, -0.25, 0.5, 0.5], kuiper: [-0.3, -0.2, 0.6, 0.4]
  };

  /** A solar array blanket with its cell grid and a central mast. */
  function panel(ctx, x, y, w, h, cells, frame, rows, cols, mast) {
    rows = rows || 8;
    cols = cols || 2;
    var vertical = h >= w, k;
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.fillStyle = cells;
    ctx.fill();
    ctx.lineWidth = Math.max(0.4, Math.min(w, h) * 0.06);
    ctx.strokeStyle = frame;
    ctx.stroke();
    ctx.beginPath();
    for (k = 1; k < rows; k++) {
      if (vertical) { ctx.moveTo(x, y + h * k / rows); ctx.lineTo(x + w, y + h * k / rows); }
      else { ctx.moveTo(x + w * k / rows, y); ctx.lineTo(x + w * k / rows, y + h); }
    }
    for (k = 1; k < cols; k++) {
      if (vertical) { ctx.moveTo(x + w * k / cols, y); ctx.lineTo(x + w * k / cols, y + h); }
      else { ctx.moveTo(x, y + h * k / cols); ctx.lineTo(x + w, y + h * k / cols); }
    }
    ctx.lineWidth = Math.max(0.3, Math.min(w, h) * 0.025);
    ctx.strokeStyle = hex(frame, 0.55);
    ctx.stroke();
    if (mast !== false) {
      ctx.beginPath();
      if (vertical) { ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); }
      else { ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); }
      ctx.lineWidth = Math.max(0.5, Math.min(w, h) * 0.09);
      ctx.strokeStyle = '#d8d2c4';
      ctx.stroke();
    }
  }

  function iss(ctx, u) {
    // Solar wings at the truss's ends, a blanket either side of each mast; six carry iROSA arrays
    var irosa = { '-1.1,-1': 1, '-1.1,1': 1, '-0.78,-1': 1, '0.78,1': 1, '1.1,-1': 1, '1.1,1': 1 };
    [-1.1, -0.78, 0.78, 1.1].forEach(function (wx) {
      [-1, 1].forEach(function (side) {
        panel(ctx, wx * u - 0.12 * u, side > 0 ? 0.07 * u : -0.85 * u, 0.24 * u, 0.78 * u, '#b5823f', '#6b4a20', 14);
        if (irosa[wx + ',' + side]) {
          panel(ctx, wx * u - 0.055 * u, side > 0 ? 0.13 * u : -0.6 * u, 0.11 * u, 0.47 * u, '#27324a', '#9aa3b0', 9, 2, false);
        }
      });
    });
    [-0.94, 0.94].forEach(function (wx) { fillRect(ctx, wx * u - 0.03 * u, 0.06 * u, 0.06 * u, 0.24 * u, '#eef0f2'); });
    [-0.42, -0.34, 0.34, 0.42].forEach(function (rx) {     // the main radiators
      ctx.beginPath();
      ctx.rect(rx * u - 0.035 * u, 0.06 * u, 0.07 * u, 0.5 * u);
      ctx.fillStyle = '#f2f3f5';
      ctx.fill();
      ctx.lineWidth = Math.max(0.3, 0.006 * u);
      ctx.strokeStyle = '#9aa1ab';
      ctx.stroke();
    });
    fillRect(ctx, -1.0 * u, -0.035 * u, 2.0 * u, 0.07 * u, '#b7bcc4');     // the truss and its lattice
    ctx.beginPath();
    for (var x = -1.0 * u; x < 1.0 * u; x += 0.07 * u) {
      ctx.moveTo(x, -0.035 * u);
      ctx.lineTo(x + 0.035 * u, 0.035 * u);
      ctx.lineTo(x + 0.07 * u, -0.035 * u);
    }
    ctx.lineWidth = Math.max(0.3, 0.008 * u);
    ctx.strokeStyle = '#6c727c';
    ctx.stroke();
    [-0.62, 0.62].forEach(function (jx) { fillRect(ctx, jx * u - 0.03 * u, -0.05 * u, 0.06 * u, 0.1 * u, '#8b9099'); });
    var white = '#ece9e1', beige = '#dcd4c2', w = 0.1 * u;
    cylinder(ctx, -0.05 * u, -0.36 * u, -0.3 * u, -0.36 * u, w, white);          // Kibo
    fillRect(ctx, -0.42 * u, -0.4 * u, 0.12 * u, 0.08 * u, '#c9c2b0');
    cylinder(ctx, 0.05 * u, -0.36 * u, 0.2 * u, -0.36 * u, w * 0.95, white);      // Columbus
    cylinder(ctx, 0, -0.52 * u, 0, -0.27 * u, w, white);                         // Harmony
    cylinder(ctx, 0, -0.27 * u, 0, 0.06 * u, w, white);                          // Destiny
    cylinder(ctx, 0, 0.06 * u, 0, 0.2 * u, w * 1.05, beige);                     // Unity
    cylinder(ctx, 0, 0.2 * u, 0, 0.5 * u, w * 0.95, beige);                      // Zarya
    cylinder(ctx, 0.04 * u, 0.42 * u, 0.24 * u, 0.42 * u, w * 0.9, beige);       // Nauka
    cylinder(ctx, 0, 0.5 * u, 0, 0.8 * u, w * 1.05, '#d7d3c3');                  // Zvezda
    [-1, 1].forEach(function (side) {
      panel(ctx, side > 0 ? 0.07 * u : -0.42 * u, 0.66 * u, 0.35 * u, 0.07 * u, '#2f3d63', '#8f99aa', 6, 2, false);
    });
    cylinder(ctx, 0, 0.8 * u, 0, 0.92 * u, w * 0.8, '#9aa07e', '#4c5040');      // Progress
    [-1, 1].forEach(function (side) {
      panel(ctx, side > 0 ? 0.04 * u : -0.2 * u, 0.86 * u, 0.16 * u, 0.04 * u, '#2f3d63', '#8f99aa', 3, 2, false);
    });
    cylinder(ctx, 0, -0.52 * u, 0, -0.6 * u, w * 0.9, '#f7f7f5');               // Crew Dragon
    poly(ctx, [[-0.045 * u, -0.6 * u], [0.045 * u, -0.6 * u], [0.025 * u, -0.66 * u], [-0.025 * u, -0.66 * u]]);
    ctx.fillStyle = '#f7f7f5';
    ctx.fill();
  }

  function tiangong(ctx, u) {
    var cells = '#2a3a6e', frame = '#c9a35a';
    [-0.72, 0.72].forEach(function (lx) {          // the labs' long wings
      [-1, 1].forEach(function (side) {
        panel(ctx, lx * u - 0.09 * u, side < 0 ? -0.98 * u : -0.12 * u, 0.18 * u, 0.7 * u, cells, frame, 14);
      });
    });
    [-1, 1].forEach(function (side) {              // Tianhe's wings
      panel(ctx, side > 0 ? 0.1 * u : -0.5 * u, 0.42 * u, 0.4 * u, 0.1 * u, cells, frame, 8);
    });
    var white = '#e4e6e9';
    cylinder(ctx, -0.07 * u, -0.2 * u, -0.74 * u, -0.2 * u, 0.14 * u, white);    // Wentian
    cylinder(ctx, 0.07 * u, -0.2 * u, 0.74 * u, -0.2 * u, 0.14 * u, white);      // Mengtian
    fillCircle(ctx, 0, -0.2 * u, 0.09 * u, '#d2d5da');
    cylinder(ctx, 0, -0.12 * u, 0, 0.2 * u, 0.12 * u, white);                    // Tianhe
    cylinder(ctx, 0, 0.2 * u, 0, 0.62 * u, 0.16 * u, white);
    cylinder(ctx, 0, -0.29 * u, 0, -0.5 * u, 0.09 * u, '#cfcabb', '#66625a');    // Shenzhou
    [-1, 1].forEach(function (side) {
      panel(ctx, side > 0 ? 0.05 * u : -0.25 * u, -0.44 * u, 0.2 * u, 0.05 * u, cells, frame, 4, 2, false);
    });
    cylinder(ctx, 0, 0.62 * u, 0, 0.86 * u, 0.14 * u, '#e7e4dc');               // Tianzhou
    [-1, 1].forEach(function (side) {
      panel(ctx, side > 0 ? 0.08 * u : -0.36 * u, 0.76 * u, 0.28 * u, 0.06 * u, cells, frame, 5, 2, false);
    });
  }

  function hubble(ctx, u) {
    var L = 0.66 * u, R = 0.2 * u;
    [-1, 1].forEach(function (side) {              // solar arrays on their masts
      ctx.beginPath();
      ctx.moveTo(0.05 * u, side * R);
      ctx.lineTo(0.05 * u, side * 0.3 * u);
      ctx.lineWidth = Math.max(0.5, 0.02 * u);
      ctx.strokeStyle = '#9ba1aa';
      ctx.stroke();
      panel(ctx, -0.08 * u, side > 0 ? 0.3 * u : -0.95 * u, 0.26 * u, 0.65 * u, '#2d2f66', '#b28c4a', 10, 2, false);
    });
    [-1, 1].forEach(function (side) {              // high-gain antennas
      ctx.beginPath();
      ctx.moveTo(-0.2 * u, side * R);
      ctx.lineTo(-0.2 * u, side * 0.36 * u);
      ctx.lineWidth = Math.max(0.5, 0.015 * u);
      ctx.strokeStyle = '#9ba1aa';
      ctx.stroke();
      fillEllipse(ctx, -0.2 * u, side * 0.38 * u, 0.07 * u, 0.035 * u, 0, '#e3e5e8');
    });
    cylinder(ctx, -L, 0, 0.25 * u, 0, 2 * R, '#d9dce1', '#7b8089', 0.5);
    cylinder(ctx, 0.25 * u, 0, L, 0, 2.3 * R, '#c4c8ce', '#6d727b', 0.4);
    ctx.beginPath();
    [-0.4, -0.15, 0.25, 0.45].forEach(function (bx) { ctx.moveTo(bx * u, -R); ctx.lineTo(bx * u, R); });
    ctx.lineWidth = Math.max(0.3, 0.008 * u);
    ctx.strokeStyle = '#8c9199';
    ctx.stroke();
    [[-0.3, -0.08], [0.35, 0.1], [0.52, -0.06]].forEach(function (p) {
      fillRect(ctx, p[0] * u, p[1] * u, 0.07 * u, 0.06 * u, hex('#a7abb2', 0.8));
    });
    ctx.save();                                    // the aperture door, open
    ctx.translate(-L, -R);
    ctx.rotate(-0.5);
    ctx.beginPath();
    ctx.rect(-0.05 * u, -0.4 * u, 0.05 * u, 0.4 * u);
    ctx.fillStyle = '#c9ccd2';
    ctx.fill();
    ctx.lineWidth = Math.max(0.3, 0.01 * u);
    ctx.strokeStyle = '#7b8089';
    ctx.stroke();
    ctx.restore();
    fillEllipse(ctx, -L, 0, 0.03 * u, R * 0.95, 0, '#15171c');
  }

  function starlink(ctx, u) {
    ctx.beginPath();
    ctx.moveTo(0, 0.08 * u);
    ctx.lineTo(0, -0.02 * u);
    ctx.lineWidth = Math.max(0.4, 0.01 * u);
    ctx.strokeStyle = '#9aa1ab';
    ctx.stroke();
    panel(ctx, -0.055 * u, -0.24 * u, 0.11 * u, 0.22 * u, '#1f2a4a', '#7c8697', 9, 3, false);
    ctx.beginPath();
    ctx.rect(-0.075 * u, 0.08 * u, 0.15 * u, 0.15 * u);
    ctx.fillStyle = '#c9ccd1';
    ctx.fill();
    ctx.lineWidth = Math.max(0.3, 0.008 * u);
    ctx.strokeStyle = '#6d737c';
    ctx.stroke();
    for (var k = 0; k < 4; k++) {                 // the phased-array antennas
      fillRect(ctx, (-0.062 + (k % 2) * 0.064) * u, (0.093 + Math.floor(k / 2) * 0.064) * u, 0.06 * u, 0.06 * u, '#2f333b');
    }
  }

  function kuiper(ctx, u) {
    [-1, 1].forEach(function (side) {
      ctx.beginPath();
      ctx.moveTo(side * 0.06 * u, 0);
      ctx.lineTo(side * 0.09 * u, 0);
      ctx.lineWidth = Math.max(0.4, 0.012 * u);
      ctx.strokeStyle = '#9aa1ab';
      ctx.stroke();
      panel(ctx, side > 0 ? 0.09 * u : -0.28 * u, -0.06 * u, 0.19 * u, 0.12 * u, '#1c2540', '#8d96a6', 6, 3, false);
    });
    ctx.beginPath();
    ctx.rect(-0.07 * u, -0.13 * u, 0.14 * u, 0.26 * u);
    ctx.fillStyle = '#d9dbdf';
    ctx.fill();
    ctx.lineWidth = Math.max(0.3, 0.008 * u);
    ctx.strokeStyle = '#7d838c';
    ctx.stroke();
    [-0.1, 0.01].forEach(function (ay) { fillRect(ctx, -0.05 * u, ay * u, 0.1 * u, 0.08 * u, '#3b3f47'); });
  }

  var CRAFT = { iss: iss, tiangong: tiangong, hubble: hubble, starlink: starlink, kuiper: kuiper };

  /** Spacecraft `name` centred at (x, y); size is the rocket's height, glint (0–1) a flash of sunlight. */
  function craft(ctx, name, x, y, size, glint) {
    ctx.save();
    ctx.translate(x, y);
    CRAFT[name](ctx, size);
    if (glint > 0) {
      fillCircle(ctx, 0, 0, 0.5 * size, radial(ctx, 0, 0, 0, 0, 0, 0.5 * size,
        [[0, rgba(255, 255, 250, 0.8 * glint)], [1, 'rgba(255,255,250,0)']]));
    }
    ctx.restore();
  }

  // ── Sky Calendar events ────────────────────────────────────────────────────

  /** A meteor: a bright head and a tapering trail; `light` draws it dark, for light themes. */
  function meteor(ctx, m, light) {
    var b = m.brightness;
    if (b <= 0) return;
    var head = light ? [40, 60, 110] : [255, 252, 240];
    var mid = light ? [60, 80, 140] : [210, 225, 255];
    var tail = light ? [90, 110, 170] : [160, 190, 255];
    var ux = Math.cos(m.angle), uy = Math.sin(m.angle);
    var tx = m.x - ux * m.length, ty = m.y - uy * m.length;
    var nx = -uy, ny = ux, width = 1.6 + 1.4 * b;
    poly(ctx, [[m.x + nx * width / 2, m.y + ny * width / 2], [tx, ty], [m.x - nx * width / 2, m.y - ny * width / 2]]);
    ctx.fillStyle = linear(ctx, m.x, m.y, tx, ty, [[0, rgba(head[0], head[1], head[2], 0.95 * b)],
      [0.25, rgba(mid[0], mid[1], mid[2], 0.55 * b)], [1, rgba(tail[0], tail[1], tail[2], 0)]]);
    ctx.fill();
    fillCircle(ctx, m.x, m.y, 5 * b + 2, radial(ctx, m.x, m.y, 0, m.x, m.y, 5 * b + 2,
      [[0, rgba(head[0], head[1], head[2], b)], [1, rgba(head[0], head[1], head[2], 0)]]));
  }

  /** The Sun at (x, y) during a solar eclipse, drawn behind the Moon: its glare dims as it is
   *  covered and near totality the corona shows. Nothing is drawn beyond reach Sun radii. */
  function sun(ctx, x, y, r, eclipse, reach) {
    if (eclipse.appear <= 0) return;
    reach = reach == null ? 2.4 : reach;
    ctx.save();
    ctx.globalAlpha = eclipse.appear;
    var covered = eclipse.covered;
    var glareR = Math.max(1.1, Math.min(2.4, reach));
    fillCircle(ctx, x, y, r * glareR, radial(ctx, x, y, r * 0.9, x, y, r * glareR,
      [[0, rgba(255, 226, 150, 0.6 * Math.pow(1 - covered, 1.5))], [1, 'rgba(255,226,150,0)']]));
    var corona = eclipse.moon >= 1 ? Math.max(0, (covered - 0.96) / 0.04) : 0;
    if (corona > 0) {
      var coronaR = Math.max(1.1, Math.min(2.0, reach));
      fillCircle(ctx, x, y, r * coronaR, radial(ctx, x, y, r * 0.95, x, y, r * coronaR,
        [[0, rgba(245, 248, 255, 0.9 * corona)], [0.35, rgba(215, 228, 255, 0.4 * corona)], [1, 'rgba(200,215,255,0)']]));
      var fit = coronaR - 1;           // streamers shrink to stay inside the reach
      [[1.0, 0.16], [0.6, 0.1], [0.85, 0.14], [0.5, 0.09], [0.95, 0.15], [0.55, 0.1], [0.75, 0.12]].forEach(function (s, k) {
        var a = k * TAU / 7 + 0.4 + 0.25 * Math.sin(k * 2.3);
        var tip = 1 + s[0] * fit * 0.95, ca = Math.cos(a), sa = Math.sin(a), half = s[1] * 0.55;
        poly(ctx, [[x + Math.cos(a - half) * r * 0.98, y + Math.sin(a - half) * r * 0.98],
          [x + ca * r * tip, y + sa * r * tip],
          [x + Math.cos(a + half) * r * 0.98, y + Math.sin(a + half) * r * 0.98]]);
        ctx.fillStyle = linear(ctx, x + ca * r * 0.98, y + sa * r * 0.98, x + ca * r * tip, y + sa * r * tip,
          [[0, rgba(240, 244, 255, 0.5 * corona)], [1, 'rgba(240,244,255,0)']]);
        ctx.fill();
      });
    }
    fillCircle(ctx, x, y, r, radial(ctx, x, y, 0, x, y, r, [[0, '#fffdf0'], [0.7, '#ffe58a'], [1, '#f6a93b']]));
    ctx.restore();
  }

  /** The Earth's shadow on the Moon (clip to its disc first): the soft penumbra, then the
   *  umbra, which tints the Moon a dim coppery red rather than blacking it out. */
  function earthShadow(ctx, cx, cy, radius, shadow) {
    var sx = cx + shadow.dx * radius, sy = cy + shadow.dy * radius;
    fillRect(ctx, cx - radius, cy - radius, 2 * radius, 2 * radius,
      radial(ctx, sx, sy, F.UMBRA * radius * 0.85, sx, sy, F.PENUMBRA * radius,
        [[0, 'rgba(12,8,10,0.6)'], [0.55, 'rgba(12,8,10,0.35)'], [1, 'rgba(12,8,10,0)']]));
    if (shadow.umbra <= 0) return;
    var r = F.UMBRA * radius;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    fillCircle(ctx, sx, sy, r, radial(ctx, sx, sy, r * 0.2, sx, sy, r,
      [[0, rgba(120, 38, 18, shadow.umbra)], [0.9, rgba(165, 62, 30, shadow.umbra)], [1, 'rgba(200,110,70,0)']]));
    ctx.restore();
  }

  root.OrbitlySpaceArt = {
    rocket: rocket, tower: tower, planet: planet, planetReach: planetReach,
    craft: craft, CRAFT_EXTENT: CRAFT_EXTENT, meteor: meteor, sun: sun, earthShadow: earthShadow
  };
})(window);

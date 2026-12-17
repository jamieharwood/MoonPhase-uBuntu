/*
 * Orbitly: flight paths and sky shows for the animated moon's outings over the page.
 * A port of the Orbitly desktop app's flight.py and skyshow.py, so the two animate alike.
 *
 * Now and then the rocket in the animated moon keeps going when its landing loop takes it up
 * and away from the moon, and comes back to the same point later, where the loop carries on
 * with its descent to the pad:
 *
 *   Tour        a random loop around the whole page
 *   TowerTrip   a catch tower rises in the bottom-right corner; the rocket is caught by its
 *               arms, lowered onto the launch table, and launches from it to fly home
 *   PlanetTrip  a planet (or deep-space probe) appears; the rocket flies out, orbits it,
 *               passing behind it on the far side, and flies home as it fades
 *   MarsTrip    the same for Mars, with a landing and a take-off
 *
 * Spacecraft from low Earth orbit (CraftPass) drift across the page on their own schedule.
 * On Sky Calendar days, meteors streak across the page (MeteorStream) and the Earth's shadow
 * (lunarShadow) or the Sun behind the Moon (solarEclipse) shows in the animated moon.
 *
 * Coordinates are CSS pixels, y down; angles are radians, 0 = nose up, clockwise positive.
 * No drawing here: see spaceart.js.
 */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;

  // The landing loop (app.js drawAnimatedMoon): its length and the rocket's tilt and plume at
  // its start and end, so an outing leaves and rejoins the loop without a jump.
  var LANDING_LOOP_MS = 14000;
  var LOOP_ANGLE = 0.62;
  var LOOP_THRUST = 0.65;

  var SPEED = 260;               // px/s along a flight leg
  var MIN_MS = 9000, MAX_MS = 20000;   // a tour's length
  var BLEND_MS = 700;            // tilt/plume blend where a leg meets the loop or a hover
  var SAMPLES = 480;             // arc-length table resolution
  var ANGLE_STEP_MS = 10;        // tilt track resolution
  var MAX_TURN_RATE = 5;         // rad/s the nose may turn

  var OUTING_SHARES = [['tour', 0.14], ['tower', 0.2], ['mars', 0.12],
    ['mercury', 0.06], ['venus', 0.06], ['jupiter', 0.06], ['saturn', 0.06],
    ['uranus', 0.06], ['neptune', 0.06], ['pluto', 0.06],
    ['jwst', 0.03], ['voyager1', 0.03], ['voyager2', 0.03], ['new_horizons', 0.03]];

  // Planet trips
  var MARS_ORBITS = [1.0, 1.5];  // laps round the planet: the orbit ends out at a side
  var MARS_ORBIT_POINTS = 12;    // spline points per lap
  var MARS_RX = 1.75, MARS_RY = 0.62;   // the orbit's half-axes, in planet radii
  var MARS_TILT = -0.26;         // the orbit's tilt
  var MARS_FADE_MS = 1400;
  var ORBIT_SPEED = 130;         // px/s round the planet
  var MARS_SITE = 25 * Math.PI / 180;   // the landing site, this far round from the top
  var MARS_HOVER_SHIPS = 2.6;
  var MARS_DESCENT_MS = 2000;
  var MARS_STAY_MS = 2600;
  var MARS_LAUNCH_MS = 2200;

  // Tower trips
  var HOVER_SHIPS = 3.2;
  var DESCENT_MS = 2200;
  var CAUGHT_MS = 700;
  var LOWER_MS = 2400;
  var ARMS_MS = 500;
  var RAISE_MS = 1900;
  var IGNITION_MS = 700;
  var LAUNCH_MS = 2300;
  var RISE_MS = 1600;
  // The tower's size in ship heights (spaceart.js draws it to these)
  var TOWER = {
    MAST_W: 0.6, MAST_H: 3.4, ARM_AT: 0.78, ARM_TOP: 0.4, CATCH_DX: 0.55,
    ARM_LEN: 0.72, GRIP: 0.15, TABLE: 0.5
  };
  var ROCKET_BASE = 0.42;        // from the rocket's origin down to the bottom of its body

  // Planet flybys: size relative to Mars, and the orbit's long half-axis in planet radii.
  var PLANETS = {
    mercury: [0.6, 1.75], venus: [0.85, 1.75], mars: [1.0, MARS_RX], jupiter: [1.35, 1.6],
    saturn: [0.95, 2.6], uranus: [0.9, 2.0], neptune: [0.9, 1.75], pluto: [0.5, 1.75],
    jwst: [0.85, 1.75], voyager1: [0.8, 1.75], voyager2: [0.8, 1.75], new_horizons: [0.7, 1.75]
  };

  // Near-Earth passes
  var PASS_SHARES = [['iss', 0.3], ['tiangong', 0.2], ['hubble', 0.2], ['starlink', 0.15], ['kuiper', 0.15]];
  var CRAFT_SIZE = { iss: 1.15, tiangong: 1.0, hubble: 0.75, starlink: 3.1, kuiper: 2.5 };
  var CRAFT_SPEED = { iss: 70, tiangong: 75, hubble: 80, starlink: 90, kuiper: 85 };
  var TRAINS = { starlink: [8, 14], kuiper: [6, 10] };
  var TRAIN_GAP = { starlink: 1.9, kuiper: 1.5 };

  // ── Helpers ────────────────────────────────────────────────────────────────

  function Rng(rand) {
    rand = rand || Math.random;
    return {
      random: rand,
      uniform: function (a, b) { return a + (b - a) * rand(); },
      randint: function (a, b) { return a + Math.floor(rand() * (b - a + 1)); },
      choice: function (list) { return list[Math.floor(rand() * list.length)]; },
      expovariate: function (rate) { return -Math.log(1 - rand()) / rate; }
    };
  }

  function smoothstep(u) {
    u = Math.max(0, Math.min(1, u));
    return u * u * (3 - 2 * u);
  }
  function wrap(a) {
    a = (a + Math.PI) % TAU;
    if (a < 0) a += TAU;
    return a - Math.PI;
  }
  function lerpAngle(a, b, u) { return a + wrap(b - a) * u; }
  function dist(p, q) { return Math.hypot(p[0] - q[0], p[1] - q[1]); }

  function catmullRom(p0, p1, p2, p3, u) {
    var u2 = u * u, u3 = u2 * u;
    function c(a, b, cc, d) {
      return 0.5 * (2 * b + (-a + cc) * u + (2 * a - 5 * b + 4 * cc - d) * u2 + (-a + 3 * b - 3 * cc + d) * u3);
    }
    return [c(p0[0], p1[0], p2[0], p3[0]), c(p0[1], p1[1], p2[1], p3[1])];
  }

  /** Where the landing loop starts and ends, in the moon canvas: up and away towards the top right. */
  function launchPoint(w, h, now) {
    var cx = w / 2;
    var cy = h / 2 + Math.sin(now / 2400) * 2;
    var radius = Math.min(w, h) * 0.36;
    return [Math.min(w - 18, cx + radius * 0.95), Math.max(14, cy - radius * 0.95)];
  }
  function shipHeight(w, h) { return Math.max(26, Math.min(w, h) * 0.36 * 0.46); }

  /** Random points for a loop around the page, going round its centre in order. */
  function waypoints(start, width, height, margin, rng, count) {
    count = count || rng.randint(4, 6);
    var cx = width / 2, cy = height / 2;
    var rx = Math.max(1, width / 2 - margin), ry = Math.max(1, height / 2 - margin);
    var direction = rng.choice([-1, 1]);
    var theta0 = Math.atan2((start[1] - cy) / ry, (start[0] - cx) / rx);
    var step = TAU / (count + 1);
    var points = [];
    for (var k = 1; k <= count; k++) {
      var theta = theta0 + direction * (k + rng.uniform(-0.25, 0.25)) * step;
      var reach = rng.uniform(0.45, 1.0);
      points.push([cx + rx * reach * Math.cos(theta), cy + ry * reach * Math.sin(theta)]);
    }
    return points;
  }

  /** A path through points, starting and ending at rest, measured by arc length. */
  function Spline(points) {
    this.ctrl = [points[0]].concat(points, [points[points.length - 1]]);
    this.segments = points.length - 1;
    this.table = [[0, points[0]]];
    var total = 0, last = points[0];
    for (var i = 1; i <= SAMPLES; i++) {
      var p = this.atU(i / SAMPLES);
      total += dist(p, last);
      this.table.push([total, p]);
      last = p;
    }
    this.length = total;
  }
  Spline.prototype.atU = function (u) {
    u = Math.max(0, Math.min(1, u)) * this.segments;
    var i = Math.min(Math.floor(u), this.segments - 1);
    var c = this.ctrl;
    return catmullRom(c[i], c[i + 1], c[i + 2], c[i + 3], u - i);
  };
  Spline.prototype.at = function (s) {
    var t = this.table, lo = 0, hi = t.length - 1;
    while (lo < hi - 1) {
      var mid = (lo + hi) >> 1;
      if (t[mid][0] < s) lo = mid; else hi = mid;
    }
    var s0 = t[lo][0], p0 = t[lo][1], s1 = t[hi][0], p1 = t[hi][1];
    var f = s1 <= s0 ? 0 : (s - s0) / (s1 - s0);
    return [p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f];
  };
  Spline.prototype.arcAt = function (index) {
    return this.table[Math.round(index / this.segments * SAMPLES)][0];
  };
  Spline.prototype.heading = function (s, fallback) {
    var ahead = this.at(Math.min(this.length, s + 30));
    var behind = this.at(Math.max(0, s - 30));
    var dx = ahead[0] - behind[0], dy = ahead[1] - behind[1];
    return (dx || dy) ? Math.atan2(dx, -dy) : fallback;
  };

  function segment(duration, pos, angle, thrust) {
    return { duration: duration, pos: pos, angle: angle, thrust: thrust };
  }

  /** A segment along a spline, easing in and out, the nose blending from fromAngle to the
   *  direction of travel and at the end to toAngle. sAt maps time to distance along it. */
  function leg(spline, duration, fromAngle, toAngle, sAt) {
    sAt = sAt || function (e) { return smoothstep(e / duration) * spline.length; };
    return segment(duration,
      function (e) { return spline.at(sAt(e)); },
      function (e) {
        var a = lerpAngle(fromAngle, spline.heading(sAt(e), fromAngle), smoothstep(e / BLEND_MS));
        return lerpAngle(a, toAngle, 1 - smoothstep((duration - e) / BLEND_MS));
      },
      function (e, turn) {
        var blend = Math.min(smoothstep(e / BLEND_MS), smoothstep((duration - e) / BLEND_MS));
        return LOOP_THRUST + (Math.min(1, 0.55 + 1.5 * turn) - LOOP_THRUST) * blend;
      });
  }

  // ── Trips ──────────────────────────────────────────────────────────────────

  /** An outing of segments back to back, from start back to start, with one tilt track
   *  for the whole trip limited to MAX_TURN_RATE. */
  function Trip() {}
  Trip.prototype.bendFrom = 0.7;
  Trip.prototype.init = function (start, segments) {
    this.start = start;
    this.segments = segments;
    this.starts = [];
    var t = 0;
    for (var i = 0; i < segments.length; i++) {
      this.starts.push(t);
      t += segments[i].duration;
    }
    this.duration = t;
    this.angles = this.angleTrack();
  };
  Trip.prototype.locate = function (e) {
    e = Math.max(0, Math.min(this.duration, e));
    for (var i = this.segments.length - 1; i >= 0; i--) {
      if (e >= this.starts[i]) return [this.segments[i], e - this.starts[i]];
    }
    return [this.segments[0], e];
  };
  Trip.prototype.angleTrack = function () {
    var d = this.duration;
    var n = Math.max(1, Math.ceil(d / ANGLE_STEP_MS));
    this.step = d / n;
    var raw = [], i;
    for (i = 0; i <= n; i++) {
      var loc = this.locate(i * this.step);
      raw.push(loc[0].angle(loc[1]));
    }
    var limit = MAX_TURN_RATE * this.step / 1000;
    function stepTo(from, to) { return from + Math.max(-limit, Math.min(limit, wrap(to - from))); }
    var fwd = [LOOP_ANGLE];
    for (i = 1; i <= n; i++) fwd.push(stepTo(fwd[i - 1], raw[i]));
    var out = new Array(n + 1);
    out[n] = LOOP_ANGLE;
    for (i = n - 1; i >= 0; i--) out[i] = stepTo(out[i + 1], fwd[i]);
    return out;
  };
  Trip.prototype.done = function (e) { return e >= this.duration; };
  Trip.prototype.tower = function () { return null; };
  Trip.prototype.planet = function () { return null; };
  Trip.prototype.behind = function () { return false; };
  /** The rocket's pose e ms into the trip. liveEnd is where the loop now expects it back
   *  (the page may have scrolled since the trip began); the flight home bends towards it. */
  Trip.prototype.pose = function (elapsed, liveEnd) {
    var d = this.duration;
    var e = Math.max(0, Math.min(d, elapsed));
    var loc = this.locate(e), seg = loc[0], local = loc[1];
    var p = seg.pos(local), x = p[0], y = p[1];
    var f = e / this.step;
    var i = Math.min(Math.floor(f), this.angles.length - 2);
    var angle = wrap(lerpAngle(this.angles[i], this.angles[i + 1], f - i));
    var j = Math.min(this.angles.length - 1, i + Math.max(1, Math.round(100 / this.step)));
    var turn = Math.abs(wrap(this.angles[j] - this.angles[i]));
    var thrust = seg.thrust(local, turn);
    var bendFrom = Math.max(this.bendFrom * d, this.starts[this.starts.length - 1]);
    if (liveEnd && e > bendFrom) {
      var k = smoothstep((e - bendFrom) / (d - bendFrom));
      x += (liveEnd[0] - this.start[0]) * k;
      y += (liveEnd[1] - this.start[1]) * k;
    }
    return { x: x, y: y, angle: angle, thrust: thrust };
  };

  function Tour(start, width, height, margin, rng) {
    rng = rng || Rng();
    var spline = new Spline([start].concat(waypoints(start, width, height, margin, rng), [start]));
    var duration = Math.max(MIN_MS, Math.min(MAX_MS, spline.length / SPEED * 1000));
    this.kind = 'tour';
    this.init(start, [leg(spline, duration, LOOP_ANGLE, LOOP_ANGLE)]);
  }
  Tour.prototype = Object.create(Trip.prototype);

  /** The catch tower's place in the bottom-right corner of the page. */
  function towerFor(width, height, shipH) {
    var mastX = width - 28 - TOWER.MAST_W * shipH;
    var baseY = height - 8;
    var armY = baseY - TOWER.MAST_H * shipH * TOWER.ARM_AT;
    return {
      catchPoint: [mastX - TOWER.CATCH_DX * shipH, armY + TOWER.GRIP * shipH],
      mastX: mastX, baseY: baseY, shipH: shipH,
      catchArmY: armY,
      topArmY: baseY - (TOWER.MAST_H - TOWER.ARM_TOP) * shipH,
      onTable: [mastX - TOWER.CATCH_DX * shipH, baseY - (TOWER.TABLE + ROCKET_BASE) * shipH]
    };
  }

  function TowerTrip(start, width, height, tower, rng) {
    rng = rng || Rng();
    this.kind = 'tower';
    this.spot = tower;
    var h = tower.shipH;
    var cx = tower.catchPoint[0], cy = tower.catchPoint[1];
    var tableY = tower.onTable[1];
    var hover = [cx, cy - HOVER_SHIPS * h];
    var clear = [cx, tower.baseY - (TOWER.MAST_H + 1.9) * h];
    function via() { return [rng.uniform(0.3, 0.7) * width, rng.uniform(0.2, 0.6) * height]; }
    var out = new Spline([start, via(), hover]);
    var back = new Spline([clear, via(), start]);
    var outMs = Math.max(3500, Math.min(9000, out.length / SPEED * 1000));
    var backMs = Math.max(3500, Math.min(9000, back.length / SPEED * 1000));
    function upright() { return 0; }
    function off() { return 0; }
    this.init(start, [
      leg(out, outMs, LOOP_ANGLE, 0),
      segment(DESCENT_MS, function (e) { return [cx, hover[1] + (cy - hover[1]) * smoothstep(e / DESCENT_MS)]; },
        upright, function (e) { return 1 - 0.25 * smoothstep(e / DESCENT_MS); }),
      segment(CAUGHT_MS, function () { return [cx, cy]; }, upright, off),
      segment(LOWER_MS, function (e) { return [cx, cy + (tableY - cy) * smoothstep(e / LOWER_MS)]; }, upright, off),
      segment(ARMS_MS + RAISE_MS, function () { return [cx, tableY]; }, upright, off),
      segment(LAUNCH_MS, function (e) {
        var k = smoothstep((e - IGNITION_MS) / (LAUNCH_MS - IGNITION_MS));
        return [cx, tableY + (clear[1] - tableY) * k];
      }, upright, function (e) { return smoothstep(e / IGNITION_MS); }),
      leg(back, backMs, 0, LOOP_ANGLE)
    ]);
    var s = this.starts;
    this.catchAt = s[2];
    this.lowerAt = s[3];
    this.setDownAt = s[4];
    this.raiseAt = s[4] + ARMS_MS;
    this.sinkAt = s[6] + 1200;
  }
  TowerTrip.prototype = Object.create(Trip.prototype);
  TowerTrip.prototype.bendFrom = 0.85;
  /** rise 0 (below the page) to 1 (standing), arms 0 open to 1 closed, armY the carriage's height. */
  TowerTrip.prototype.tower = function (e) {
    var t = this.spot;
    var rise = Math.min(smoothstep(e / RISE_MS), 1 - smoothstep((e - this.sinkAt) / RISE_MS));
    var closing = smoothstep((e - (this.catchAt - 0.6 * ARMS_MS)) / ARMS_MS);
    var opening = smoothstep((e - this.setDownAt) / ARMS_MS);
    var lowered = t.catchArmY + (t.onTable[1] - t.catchPoint[1]) * smoothstep((e - this.lowerAt) / LOWER_MS);
    var armY = e < this.raiseAt ? lowered
      : lowered + (t.topArmY - lowered) * smoothstep((e - this.raiseAt) / RAISE_MS);
    return { rise: rise, arms: Math.max(0, closing - opening), armY: armY };
  };

  function planetRadius(name, width, height, shipH) {
    var base = Math.max(1.6 * shipH, Math.min(2.4 * shipH, 0.09 * Math.min(width, height)));
    return base * PLANETS[name][0];
  }
  function orbitAxes(name, radius, shipH) {
    var rx = Math.max(PLANETS[name][1] * radius, radius + 1.3 * shipH);
    return [rx, rx * MARS_RY / MARS_RX];
  }

  /** A centre and radius for a planet whose whole orbit fits on the page, far from start. */
  function planetSpot(start, width, height, shipH, rng, name) {
    var radius = planetRadius(name, width, height, shipH);
    var axes = orbitAxes(name, radius, shipH);
    var reachX = axes[0] + 1.2 * shipH;
    var reachY = Math.abs(Math.sin(MARS_TILT)) * axes[0] + axes[1] + 1.2 * shipH;
    var above = name === 'mars' ? radius + (ROCKET_BASE + MARS_HOVER_SHIPS + 1.2) * shipH : reachY;
    var loX = reachX, hiX = Math.max(reachX, width - reachX);
    var loY = Math.max(reachY, above), hiY = Math.max(reachY, above, height - reachY);
    var want = 0.35 * Math.hypot(width, height);
    var best = null;
    for (var i = 0; i < 40; i++) {
      var c = [rng.uniform(loX, hiX), rng.uniform(loY, hiY)];
      if (dist(c, start) >= want) return [c, radius];
      if (!best || dist(c, start) > dist(best, start)) best = c;
    }
    return [best, radius];
  }

  function sAtFor(times) {
    return function (e) {
      var lo = 0, hi = times.length - 1;
      while (lo < hi - 1) {
        var mid = (lo + hi) >> 1;
        if (times[mid][0] < e) lo = mid; else hi = mid;
      }
      var t0 = times[lo][0], a = times[lo][1], t1 = times[hi][0], b = times[hi][1];
      return t1 <= t0 ? a : a + (b - a) * (e - t0) / (t1 - t0);
    };
  }
  /** (time, distance) pairs: cruising on the legs, ORBIT_SPEED round the planet. */
  function timetable(length, sIn, sOut) {
    var blend = 140, ramp = 160, step = 4;
    var out = [[0, 0]], t = 0, s = 0;
    while (s < length) {
      var into = smoothstep((s - (sIn - blend)) / blend);
      var leaving = smoothstep((s - sOut) / blend);
      var v = SPEED + (ORBIT_SPEED - SPEED) * (into - leaving);
      v *= Math.max(0.12, Math.min(smoothstep(s / ramp), smoothstep((length - s) / ramp)));
      var ds = Math.min(step, length - s);
      t += ds / v * 1000;
      s += ds;
      out.push([t, s]);
    }
    return [out, t];
  }
  function timeAt(times, target) {
    var best = times[0], gap = Infinity;
    for (var i = 0; i < times.length; i++) {
      var g = Math.abs(times[i][1] - target);
      if (g < gap) { gap = g; best = times[i]; }
    }
    return best[0];
  }

  /** Out to a planet, an orbit round it (behind it on the far side) and home. */
  function PlanetTrip(name, start, width, height, shipH, rng, spot) {
    rng = rng || Rng();
    this.kind = name;
    this.name = name;
    spot = spot || planetSpot(start, width, height, shipH, rng, name);
    var mx = spot[0][0], my = spot[0][1];
    this.centre = [mx, my];
    this.radius = spot[1];
    this.shipH = shipH;
    var axes = orbitAxes(name, this.radius, shipH);
    this.rx = axes[0];
    this.ry = axes[1];
    this.dir = rng.choice([-1, 1]);
    this.spin0 = rng.uniform(0, TAU);
    // Join the orbit on the side facing home, then go round until it is out at a side.
    var theta0 = Math.atan2((start[1] - my) / this.ry, (start[0] - mx) / this.rx);
    var lo = Math.round(MARS_ORBITS[0] * MARS_ORBIT_POINTS), hi = Math.round(MARS_ORBITS[1] * MARS_ORBIT_POINTS);
    var steps = lo, bestSide = Infinity, k;
    for (k = lo; k <= hi; k++) {
      var side = Math.abs(Math.sin(theta0 + this.dir * TAU * k / MARS_ORBIT_POINTS));
      if (side < bestSide) { bestSide = side; steps = k; }
    }
    this.orbit = [];
    for (k = 0; k <= steps; k++) this.orbit.push(this.onOrbit(theta0 + this.dir * TAU * k / MARS_ORBIT_POINTS));
    this.viaOut = [(start[0] + this.orbit[0][0]) / 2 + rng.uniform(-0.1, 0.1) * width,
      (start[1] + this.orbit[0][1]) / 2 + rng.uniform(-0.1, 0.1) * height];
    this.build(start, width, height, rng);
  }
  PlanetTrip.prototype = Object.create(Trip.prototype);
  PlanetTrip.prototype.build = function (start, width, height, rng) {
    var end = this.orbit[this.orbit.length - 1];
    var viaBack = [(start[0] + end[0]) / 2 + rng.uniform(-0.1, 0.1) * width,
      (start[1] + end[1]) / 2 + rng.uniform(-0.1, 0.1) * height];
    var path = new Spline([start, this.viaOut].concat(this.orbit, [viaBack, start]));
    var sIn = path.arcAt(2), sOut = path.arcAt(2 + this.orbit.length - 1);
    var tt = timetable(path.length, sIn, sOut), times = tt[0], total = tt[1];
    this.init(start, [leg(path, total, LOOP_ANGLE, LOOP_ANGLE, sAtFor(times))]);
    this.orbitFrom = timeAt(times, sIn);
    this.orbitTo = timeAt(times, sOut);
    this.goneFrom = this.orbitTo + 1200;
    this.bendFrom = Math.max(0.85, Math.min(0.97, (this.orbitTo + 1500) / total));
  };
  PlanetTrip.prototype.onOrbit = function (theta) {
    var x = this.rx * Math.cos(theta), y = this.ry * Math.sin(theta);
    var c = Math.cos(MARS_TILT), s = Math.sin(MARS_TILT);
    return [this.centre[0] + x * c - y * s, this.centre[1] + x * s + y * c];
  };
  /** The planet: centre, radius, appear (0–1, its fade) and spin (its markings' turn). */
  PlanetTrip.prototype.planet = function (e) {
    var appear = Math.min(smoothstep(e / MARS_FADE_MS), 1 - smoothstep((e - this.goneFrom) / MARS_FADE_MS));
    return { name: this.name, x: this.centre[0], y: this.centre[1], radius: this.radius,
      appear: Math.max(0, appear), spin: this.spin0 + e / 9000 };
  };
  /** On the far half of the tilted orbit, the rocket passes behind the planet. */
  PlanetTrip.prototype.behind = function (e) {
    if (!(this.orbitFrom - 300 <= e && e <= this.orbitTo + 300)) return false;
    var p = this.pose(e);
    var dx = p.x - this.centre[0], dy = p.y - this.centre[1];
    return dx * Math.sin(-MARS_TILT) + dy * Math.cos(-MARS_TILT) < 0;
  };

  /** Out to Mars, an orbit, a landing, a take-off and home again. */
  function MarsTrip(start, width, height, shipH, rng, spot) {
    PlanetTrip.call(this, 'mars', start, width, height, shipH, rng, spot);
  }
  MarsTrip.prototype = Object.create(PlanetTrip.prototype);
  MarsTrip.prototype.bendFrom = 0.85;
  MarsTrip.prototype.build = function (start, width, height, rng) {
    var mx = this.centre[0], my = this.centre[1], r = this.radius, h = this.shipH;
    this.spin0 = 0;
    var side = this.orbit[this.orbit.length - 1][0] >= mx ? 1 : -1;
    var tilt = side * MARS_SITE;
    this.tilt = tilt;
    var ux = Math.sin(tilt), uy = -Math.cos(tilt);
    var stand = r + ROCKET_BASE * h;
    var landing = [mx + ux * stand, my + uy * stand];
    this.landing = landing;
    var hover = [mx + ux * (stand + MARS_HOVER_SHIPS * h), my + uy * (stand + MARS_HOVER_SHIPS * h)];
    var clear = [mx + ux * (stand + 2.4 * h), my + uy * (stand + 2.4 * h)];
    var viaBack = [(start[0] + clear[0]) / 2 + rng.uniform(-0.1, 0.1) * width,
      (start[1] + clear[1]) / 2 + rng.uniform(-0.1, 0.1) * height];
    var out = new Spline([start, this.viaOut].concat(this.orbit, [hover]));
    var sIn = out.arcAt(2), sOut = out.arcAt(2 + this.orbit.length - 1);
    var tt = timetable(out.length, sIn, sOut), times = tt[0], outMs = tt[1];
    var back = new Spline([clear, viaBack, start]);
    var backMs = Math.max(3500, Math.min(9000, back.length / SPEED * 1000));
    function held() { return tilt; }
    this.init(start, [
      leg(out, outMs, LOOP_ANGLE, tilt, sAtFor(times)),
      segment(MARS_DESCENT_MS, function (e) {
        var k = smoothstep(e / MARS_DESCENT_MS);
        return [hover[0] + (landing[0] - hover[0]) * k, hover[1] + (landing[1] - hover[1]) * k];
      }, held, function (e) { return 1 - 0.25 * smoothstep(e / MARS_DESCENT_MS); }),
      segment(MARS_STAY_MS, function () { return landing; }, held, function () { return 0; }),
      segment(MARS_LAUNCH_MS, function (e) {
        var k = smoothstep((e - IGNITION_MS) / (MARS_LAUNCH_MS - IGNITION_MS));
        return [landing[0] + (clear[0] - landing[0]) * k, landing[1] + (clear[1] - landing[1]) * k];
      }, held, function (e) { return smoothstep(e / IGNITION_MS); }),
      leg(back, backMs, tilt, LOOP_ANGLE)
    ]);
    this.orbitFrom = timeAt(times, sIn);
    this.orbitTo = timeAt(times, sOut);
    this.goneFrom = this.starts[4] + 1200;
  };

  // ── Near-Earth spacecraft passes ───────────────────────────────────────────

  /** One spacecraft (or a Starlink or Kuiper train) crossing the page along a gentle arc. */
  function CraftPass(name, width, height, shipH, rng) {
    rng = rng || Rng();
    this.name = name;
    this.size = CRAFT_SIZE[name] * shipH;
    var reach = 1.5 * this.size;
    var side = rng.choice([-1, 1]);
    var y0 = rng.uniform(0.1, 0.9) * height;
    var y1 = Math.max(0.1 * height, Math.min(0.9 * height, y0 + rng.uniform(-0.4, 0.4) * height));
    var x0 = side > 0 ? -reach : width + reach, x1 = side > 0 ? width + reach : -reach;
    this.p0 = [x0, y0];
    this.p2 = [x1, y1];
    this.p1 = [(x0 + x1) / 2, (y0 + y1) / 2 + rng.uniform(-0.15, 0.15) * height];
    var length = dist(this.p0, this.p1) + dist(this.p1, this.p2);
    this.crossMs = length / CRAFT_SPEED[name] * 1000;
    this.count = TRAINS[name] ? rng.randint(TRAINS[name][0], TRAINS[name][1]) : 1;
    this.gapMs = (TRAIN_GAP[name] || 0) * shipH / CRAFT_SPEED[name] * 1000;
    this.duration = this.crossMs + (this.count - 1) * this.gapMs;
    this.attitude = name === 'hubble' ? rng.uniform(-0.5, 0.5) : 0;
    this.glintAt = rng.uniform(0.3, 0.7);
  }
  CraftPass.prototype.done = function (e) { return e >= this.duration; };
  CraftPass.prototype.at = function (u) {
    var a = this.p0, b = this.p1, c = this.p2, v = 1 - u;
    var x = v * v * a[0] + 2 * v * u * b[0] + u * u * c[0];
    var y = v * v * a[1] + 2 * v * u * b[1] + u * u * c[1];
    var dx = 2 * v * (b[0] - a[0]) + 2 * u * (c[0] - b[0]);
    var dy = 2 * v * (b[1] - a[1]) + 2 * u * (c[1] - b[1]);
    return [x, y, Math.atan2(dx, -dy)];
  };
  /** Each craft now: x, y, angle (0 = the drawing's up, its direction of travel), glint 0–1. */
  CraftPass.prototype.crafts = function (e) {
    var out = [], train = !!TRAINS[this.name];
    for (var k = 0; k < this.count; k++) {
      var u = (e - k * this.gapMs) / this.crossMs;
      if (u < 0 || u > 1) continue;
      var p = this.at(u);
      var glint = train ? Math.max(0, 1 - Math.abs(u - this.glintAt - 0.02 * (k % 5)) / 0.02)
        : Math.max(0, 1 - Math.abs(u - this.glintAt) / 0.04);
      out.push({ x: p[0], y: p[1], glint: glint,
        angle: p[2] + this.attitude + (this.name === 'hubble' ? e / 60000 : 0) });
    }
    return out;
  };

  /** When the next outing may start, in ms of time spent with the rocket at home. */
  function Schedule(firstMs, gapMs, shares, rng) {
    this.rng = rng || Rng();
    this.shares = shares || OUTING_SHARES;
    this.gapMs = gapMs || [45000, 90000];
    this.dueAt = firstMs == null ? 12000 : firstMs;
  }
  Schedule.prototype.due = function (homeMs) { return homeMs >= this.dueAt; };
  Schedule.prototype.flown = function (homeMs) { this.dueAt = homeMs + this.rng.uniform(this.gapMs[0], this.gapMs[1]); };
  Schedule.prototype.nextKind = function () {
    var r = this.rng.random();
    for (var i = 0; i < this.shares.length; i++) {
      if (r < this.shares[i][1]) return this.shares[i][0];
      r -= this.shares[i][1];
    }
    return this.shares[this.shares.length - 1][0];
  };

  // ── Sky Calendar events on their day ───────────────────────────────────────

  var SHOWER_DAYS = { 0: 1.0, 1: 0.45, 2: 0.2 };   // activity by days from the peak
  var PEAK_PER_MINUTE = 7;       // meteors a minute at the peak of a 150/hr shower, dark sky
  var MIN_PER_MINUTE = 0.6;
  var METEOR_MS = [550, 1100];
  var METEOR_LENGTH = [0.12, 0.3];   // share of the page's diagonal
  var LUNAR_CYCLE_MS = 60000, LUNAR_SWEEP_MS = 38000;
  var UMBRA = 1.45, PENUMBRA = 2.3;   // the Earth's shadow, in Moon radii
  var LUNAR_PATH_Y = { total: 0, partial: 1.05, penumbral: 1.75 };
  var SOLAR_CYCLE_MS = 75000, SOLAR_SHOW_MS = 32000, SOLAR_FADE_MS = 2500;
  var SOLAR_PATH_Y = { total: 0, annular: 0, partial: 0.62 };
  var SOLAR_MOON_SIZE = { total: 1.06, annular: 0.9, partial: 1.0 };

  /** Whole days from local date `today` ("YYYY-MM-DD") to `date`. */
  function daysBetween(today, date) {
    return Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
  }
  function eclipseKind(e) { return String(e.key).split('_').slice(1).join('_'); }

  /** The meteor shower active today, from /api/sky-events entries, as {event, perMinute}, or null. */
  function showerToday(today, events) {
    var best = null;
    (events || []).forEach(function (e) {
      if (e.kind !== 'meteor_shower') return;
      var days = Math.abs(daysBetween(today, e.date));
      if (!(days in SHOWER_DAYS)) return;
      var moonlight = 1 - 0.6 * (e.moonLitPercent || 0) / 100;
      var rate = Math.max(MIN_PER_MINUTE, PEAK_PER_MINUTE * (e.zhr || 0) / 150 * SHOWER_DAYS[days] * moonlight);
      if (!best || rate > best.perMinute) best = { event: e, perMinute: rate };
    });
    return best;
  }
  /** Today's eclipse of `kind` ("solar_eclipse" or "lunar_eclipse"), or null. */
  function eclipseToday(today, events, kind) {
    var list = events || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].kind === kind && list[i].date === today) return list[i];
    }
    return null;
  }

  /** A shower's meteors, spawned at random and radiating from a point above the page. */
  function MeteorStream(key, perMinute, rng) {
    this.key = key;
    this.perMinute = perMinute;
    this.rng = rng || Rng();
    var seed = 0;
    for (var i = 0; i < key.length; i++) seed += key.charCodeAt(i);
    this.radiantU = 0.1 + (seed % 80) / 100;
    this.list = [];
    this.next = null;
  }
  MeteorStream.prototype.spawn = function (now, width, height) {
    var rng = this.rng, diag = Math.hypot(width, height);
    var rx = this.radiantU * width, ry = -0.25 * height;
    var sx = rng.uniform(0.05, 0.95) * width, sy = rng.uniform(0.05, 0.65) * height;
    this.list.push({ start: now, duration: rng.uniform(METEOR_MS[0], METEOR_MS[1]), sx: sx, sy: sy,
      angle: Math.atan2(sy - ry, sx - rx), path: rng.uniform(METEOR_LENGTH[0], METEOR_LENGTH[1]) * diag });
  };
  MeteorStream.prototype.update = function (now, width, height) {
    var rate = this.perMinute / 60000;
    if (this.next == null) this.next = now + this.rng.expovariate(rate);
    if (now - this.next > 5000) this.next = now;   // back from a hidden tab: no burst
    while (now >= this.next) {
      this.spawn(this.next, width, height);
      this.next += this.rng.expovariate(rate);
    }
    this.list = this.list.filter(function (m) { return now - m.start < m.duration; });
  };
  /** The meteors now: head x, y, angle of travel, visible trail length, brightness 0–1. */
  MeteorStream.prototype.meteors = function (now) {
    var out = [];
    this.list.forEach(function (m) {
      var u = (now - m.start) / m.duration;
      if (u < 0 || u > 1) return;
      var travelled = m.path * (1 - (1 - u) * (1 - u));
      out.push({ x: m.sx + Math.cos(m.angle) * travelled, y: m.sy + Math.sin(m.angle) * travelled,
        angle: m.angle, length: Math.min(travelled, 0.45 * m.path),
        brightness: Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.15)), 0.7) });
    });
    return out;
  };

  /** The Earth's shadow over the Moon: centre relative to the Moon's in Moon radii, and how
   *  dark the umbra is (0 for a penumbral eclipse); null between sweeps. */
  function lunarShadow(now, kind) {
    var t = now % LUNAR_CYCLE_MS;
    if (t > LUNAR_SWEEP_MS) return null;
    var reach = PENUMBRA + 1.1;
    return { dx: -reach + 2 * reach * (t / LUNAR_SWEEP_MS), dy: LUNAR_PATH_Y[kind] || 0,
      umbra: kind === 'penumbral' ? 0 : 1 };
  }

  function overlap(d, r1, r2) {
    if (d >= r1 + r2) return 0;
    if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) * Math.min(r1, r2);
    var a = r1 * r1 * Math.acos((d * d + r1 * r1 - r2 * r2) / (2 * d * r1));
    var b = r2 * r2 * Math.acos((d * d + r2 * r2 - r1 * r1) / (2 * d * r2));
    var c = 0.5 * Math.sqrt((-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2));
    return a + b - c;
  }

  /** The Moon against the Sun: its centre relative to the Sun's and its size, in Sun radii,
   *  how much of the Sun it covers (0–1) and appear (0–1); null while the Sun is not shown. */
  function solarEclipse(now, kind) {
    var t = now % SOLAR_CYCLE_MS;
    if (t > SOLAR_SHOW_MS) return null;
    var appear = Math.min(1, t / SOLAR_FADE_MS, (SOLAR_SHOW_MS - t) / SOLAR_FADE_MS);
    var u = t / SOLAR_SHOW_MS;
    var s = u + 0.06 * Math.sin(TAU * u);
    var moon = SOLAR_MOON_SIZE[kind] || 1;
    var reach = 1 + moon + 0.3;
    var dx = -reach + 2 * reach * s, dy = SOLAR_PATH_Y[kind] || 0;
    return { dx: dx, dy: dy, moon: moon, covered: Math.min(1, overlap(Math.hypot(dx, dy), 1, moon) / Math.PI),
      appear: Math.max(0, appear) };
  }

  root.OrbitlyFlight = {
    TAU: TAU, LANDING_LOOP_MS: LANDING_LOOP_MS, LOOP_ANGLE: LOOP_ANGLE, TOWER: TOWER, MARS_TILT: MARS_TILT,
    PLANETS: PLANETS, OUTING_SHARES: OUTING_SHARES, PASS_SHARES: PASS_SHARES, UMBRA: UMBRA, PENUMBRA: PENUMBRA,
    Rng: Rng, smoothstep: smoothstep, launchPoint: launchPoint, shipHeight: shipHeight,
    Tour: Tour, TowerTrip: TowerTrip, towerFor: towerFor, PlanetTrip: PlanetTrip, MarsTrip: MarsTrip,
    CraftPass: CraftPass, Schedule: Schedule,
    showerToday: showerToday, eclipseToday: eclipseToday, eclipseKind: eclipseKind,
    MeteorStream: MeteorStream, lunarShadow: lunarShadow, solarEclipse: solarEclipse
  };
})(window);

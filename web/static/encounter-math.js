/* Geometry for the Close approaches flyby.
 * Drag and projection match orrery-math.js so the camera grabs the near side
 * the same way as Solar System in Motion. Distances are lunar distances (LD).
 */
(function () {
  'use strict';

  var LD_KM = 384400;
  var CYCLE_MS = 7000;
  var FADE_MS = 420;
  var ZOOM_MIN = 0.45;
  var ZOOM_MAX = 3.4;
  var DEFAULT_AZIMUTH = -0.62;
  var DEFAULT_TILT = 0.96;
  var ECCENTRICITY = 1.45;
  var INCLINATION = 0.62;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function cleanMiss(missLd) {
    var miss = Number(missLd);
    if (!isFinite(miss) || miss <= 0) return 1;
    return miss;
  }

  function outerRing(miss) {
    var steps = [1, 2, 5, 10, 15, 20, 30, 50];
    if (miss <= 1) return 1;
    var need = miss * 1.05;
    var i;
    for (i = 0; i < steps.length; i++) {
      if (steps[i] >= need) return steps[i];
    }
    return steps[steps.length - 1];
  }

  /** 1 LD plus a few reference rings scaled to this miss distance. */
  function referenceRings(missLd) {
    var miss = cleanMiss(missLd);
    var outer = outerRing(miss);
    if (outer <= 1) {
      var inner = [];
      if (miss < 0.4) inner.push(0.25);
      if (miss < 0.85) inner.push(0.5);
      inner.push(1);
      return inner;
    }
    if (outer === 2) return [1, 2];
    var steps = [1, 5, 10, 15, 20, 30, 50];
    var rings = [];
    var i;
    for (i = 0; i < steps.length; i++) {
      if (steps[i] < outer) rings.push(steps[i]);
    }
    rings.push(outer);
    if (rings.length <= 4) return rings;
    var preferred = [1, 5, 10, outer];
    var kept = [];
    preferred.forEach(function (ring) {
      if (ring <= outer && kept.indexOf(ring) < 0) kept.push(ring);
    });
    return kept;
  }

  /** Camera fit in LD. Sub-lunar passes frame the Moon's orbit; wider passes leave room for the legs. */
  function sceneRadius(missLd) {
    var miss = cleanMiss(missLd);
    var rings = referenceRings(miss);
    var outer = rings[rings.length - 1];
    var padded = miss * 1.28;
    return padded > outer ? padded : outer;
  }

  function flybySamples(missLd, count) {
    var miss = cleanMiss(missLd);
    var n = count | 0;
    if (n < 2) n = 2;
    var room = sceneRadius(miss);
    var rMax = room * 0.94;
    var cosEdge = (miss * (1 + ECCENTRICITY) / rMax - 1) / ECCENTRICITY;
    if (cosEdge < -0.92) cosEdge = -0.92;
    if (cosEdge > 0.92) cosEdge = 0.92;
    var span = Math.acos(cosEdge);
    var inclCos = Math.cos(INCLINATION);
    var inclSin = Math.sin(INCLINATION);
    var samples = [];
    var i;
    for (i = 0; i < n; i++) {
      var t = i / (n - 1);
      var theta = -span + t * 2 * span;
      var radius = miss * (1 + ECCENTRICITY) / (1 + ECCENTRICITY * Math.cos(theta));
      var x = radius * Math.cos(theta);
      var y = radius * Math.sin(theta);
      samples.push({
        x: x,
        y: y * inclCos,
        z: y * inclSin,
        t: t
      });
    }
    return samples;
  }

  function sampleAt(samples, phase) {
    if (!samples || !samples.length) return null;
    var p = clamp(Number(phase) || 0, 0, 1);
    var last = samples.length - 1;
    var f = p * last;
    var i = Math.floor(f);
    if (i >= last) return samples[last];
    var t = f - i;
    var a = samples[i];
    var b = samples[i + 1];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      t: p
    };
  }

  function tangent(samples, index) {
    var i = index | 0;
    if (!samples || !samples.length) return { x: 0, y: 1, z: 0 };
    if (i < 0) i = 0;
    if (i > samples.length - 1) i = samples.length - 1;
    var a = samples[Math.max(0, i - 1)];
    var b = samples[Math.min(samples.length - 1, i + 1)];
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var dz = b.z - a.z;
    var len = Math.hypot(dx, dy, dz) || 1;
    return { x: dx / len, y: dy / len, z: dz / len };
  }

  /** Same grab as OrbitlyOrreryMath.applyPointerDrag. Tilt stays in [0, 1.2]. */
  function applyPointerDrag(azimuth, tilt, dx, dy) {
    return {
      azimuth: azimuth + dx * 0.0075,
      tilt: clamp(tilt - dy * 0.0055, 0, 1.2)
    };
  }

  /** Tilted ecliptic view. Screen y grows downward. Negative depth is the near side. */
  function project(x, y, z, azimuth, tilt) {
    var ca = Math.cos(azimuth);
    var sa = Math.sin(azimuth);
    var xr = x * ca - y * sa;
    var yr = x * sa + y * ca;
    var ct = Math.cos(tilt);
    var st = Math.sin(tilt);
    return { x: xr, y: -(yr * ct - z * st), depth: yr * st + z * ct };
  }

  function applyWheelZoom(zoom, deltaY) {
    var z = Number(zoom);
    if (!isFinite(z)) z = 1;
    var dy = Number(deltaY);
    if (!isFinite(dy) || dy === 0) return clamp(z, ZOOM_MIN, ZOOM_MAX);
    return clamp(z * Math.exp(-dy * 0.0016), ZOOM_MIN, ZOOM_MAX);
  }

  function applyPinchZoom(zoom, scale) {
    var z = Number(zoom);
    if (!isFinite(z)) z = 1;
    var s = Number(scale);
    if (!isFinite(s) || s <= 0) return clamp(z, ZOOM_MIN, ZOOM_MAX);
    return clamp(z * s, ZOOM_MIN, ZOOM_MAX);
  }

  function resetView() {
    return { azimuth: DEFAULT_AZIMUTH, tilt: DEFAULT_TILT, zoom: 1 };
  }

  function cycleIndex(index, count, direction) {
    var n = count | 0;
    if (n <= 0) return 0;
    var step = direction < 0 ? -1 : 1;
    return (((index | 0) + step) % n + n) % n;
  }

  function cycleProgress(elapsed, duration) {
    if (!(duration > 0)) return 0;
    var p = elapsed / duration;
    if (p < 0) return 0;
    if (p > 1) return 1;
    return p;
  }

  function shouldAdvance(elapsed, duration, paused, hidden) {
    if (paused || hidden) return false;
    if (!(duration > 0)) return false;
    return elapsed >= duration;
  }

  function tickCycle(state, dt) {
    state = state || {};
    var count = state.count | 0;
    var index = state.index | 0;
    var elapsed = Number(state.cycleElapsed) || 0;
    var paused = !!state.paused;
    var hidden = !!state.hidden;
    if (count < 1) {
      return { index: 0, count: 0, cycleElapsed: elapsed, advanced: false, paused: paused, hidden: hidden };
    }
    index = ((index % count) + count) % count;
    if (paused || hidden || !(dt > 0)) {
      return { index: index, count: count, cycleElapsed: elapsed, advanced: false, paused: paused, hidden: hidden };
    }
    elapsed += dt;
    var advanced = false;
    if (count > 1 && elapsed >= CYCLE_MS) {
      var steps = Math.floor(elapsed / CYCLE_MS);
      index = ((index + steps) % count + count) % count;
      elapsed = elapsed % CYCLE_MS;
      advanced = true;
    }
    return { index: index, count: count, cycleElapsed: elapsed, advanced: advanced, paused: paused, hidden: hidden };
  }

  function selectItem(state, index, count) {
    var n = count | 0;
    var paused = !!(state && state.paused);
    if (n <= 0) return { index: 0, cycleElapsed: 0, paused: paused };
    var i = (index | 0) % n;
    if (i < 0) i += n;
    return { index: i, cycleElapsed: 0, paused: paused };
  }

  function flybyPhase(elapsed, period) {
    if (!(period > 0)) return 0.5;
    var u = elapsed % period;
    if (u < 0) u += period;
    u /= period;
    var phase = u + 0.08 * Math.sin(Math.PI * 2 * u);
    if (phase < 0) return 0;
    if (phase > 1) return 1;
    return phase;
  }

  function fadeIn(elapsed, duration) {
    if (!(duration > 0)) return 1;
    var p = elapsed / duration;
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    return p * p * (3 - 2 * p);
  }

  function lunarKm(distanceLd) {
    var d = Number(distanceLd);
    if (!isFinite(d)) return null;
    return d * LD_KM;
  }

  function passage(distanceLd) {
    var d = Number(distanceLd);
    if (!isFinite(d)) return 'unknown';
    if (d < 1 - 1e-6) return 'inside';
    if (d > 1 + 1e-6) return 'outside';
    return 'at';
  }

  function moonAngle(ms) {
    var t = Number(ms);
    if (!isFinite(t)) t = 0;
    return (t / 90000) * Math.PI * 2;
  }

  function scenePalette(night) {
    if (night) {
      return {
        sky: '#000000',
        star: 'rgba(176,176,176,0.55)',
        earthLit: '#c4c4c4',
        earthMid: '#8a8a8a',
        earthShadow: '#2c2c2c',
        air: 'rgba(150,150,150,0.35)',
        moon: '#b0b0b0',
        moonShadow: '#4a4a4a',
        ring: 'rgba(148,148,148,0.55)',
        ringMoon: 'rgba(186,186,186,0.72)',
        path: 'rgba(168,168,168,0.75)',
        object: '#d2d2d2',
        objectGlow: 'rgba(176,176,176,0.4)',
        connector: 'rgba(160,160,160,0.8)',
        closest: '#dcdcdc',
        label: '#c8c8c8',
        arrow: '#d4d4d4',
        trail: 'rgba(170,170,170,0.45)'
      };
    }
    return {
      sky: '#000000',
      star: 'rgba(210,220,235,0.72)',
      earthLit: '#7eb6ff',
      earthMid: '#2c6fbe',
      earthShadow: '#071018',
      air: 'rgba(126,182,255,0.42)',
      moon: '#e6e0d4',
      moonShadow: '#6c665e',
      ring: 'rgba(176,196,214,0.4)',
      ringMoon: 'rgba(232,214,170,0.9)',
      path: 'rgba(255,196,120,0.82)',
      object: '#ffd27a',
      objectGlow: 'rgba(255,180,80,0.55)',
      connector: 'rgba(255,220,170,0.88)',
      closest: '#fff1d6',
      label: 'rgba(232,238,246,0.9)',
      arrow: '#ffe2a8',
      trail: 'rgba(255,196,120,0.4)'
    };
  }

  window.OrbitlyEncounterMath = {
    LD_KM: LD_KM,
    CYCLE_MS: CYCLE_MS,
    FADE_MS: FADE_MS,
    ZOOM_MIN: ZOOM_MIN,
    ZOOM_MAX: ZOOM_MAX,
    referenceRings: referenceRings,
    sceneRadius: sceneRadius,
    flybySamples: flybySamples,
    sampleAt: sampleAt,
    tangent: tangent,
    applyPointerDrag: applyPointerDrag,
    project: project,
    applyWheelZoom: applyWheelZoom,
    applyPinchZoom: applyPinchZoom,
    resetView: resetView,
    cycleIndex: cycleIndex,
    cycleProgress: cycleProgress,
    shouldAdvance: shouldAdvance,
    tickCycle: tickCycle,
    selectItem: selectItem,
    flybyPhase: flybyPhase,
    fadeIn: fadeIn,
    lunarKm: lunarKm,
    passage: passage,
    moonAngle: moonAngle,
    scenePalette: scenePalette
  };
})();

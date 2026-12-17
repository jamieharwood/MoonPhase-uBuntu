/* Near Earth orbits around a schematic Earth.
 *
 * Altitudes stay in kilometres. The picture spreads those altitudes out so
 * low Earth orbit is readable: visual radius grows with true altitude, and
 * every shell stays outside the globe. Station tracks use satellite.js when
 * elements are available, and a circular orbit at the catalog altitude until
 * then. Nothing here refreshes the dashboard or calls the network.
 */
(function (root) {
  'use strict';

  var EARTH_RADIUS_KM = 6371;
  var MU = 398600.4418;
  var OBLIQUITY = 23.439291 * Math.PI / 180;
  var ZOOM_MIN = 0.7;
  var ZOOM_MAX = 3.6;
  var MOTION_SCALE = 48;
  var HOME = { azimuth: -0.42, tilt: 0.78, zoom: 1 };

  /* Visual radius (Earth = 1) at anchor altitudes. Linear between anchors,
     so a higher true altitude is always drawn farther out. */
  var ANCHORS = [
    [200, 1.18],
    [390, 1.40],
    [420, 1.56],
    [535, 1.78],
    [550, 1.96],
    [610, 2.12],
    [630, 2.24],
    [900, 2.55]
  ];

  var CATALOG = {
    iss: { altKm: 420, incDeg: 51.6, raanDeg: 28, phase: 0.35, kind: 'station', nameKey: 'sat_iss' },
    tiangong: { altKm: 390, incDeg: 41.5, raanDeg: 128, phase: 1.7, kind: 'station', nameKey: 'sat_tiangong' },
    hubble: { altKm: 535, incDeg: 28.5, raanDeg: 214, phase: 3.1, kind: 'station', nameKey: 'sat_hubble' },
    starlink: { altKm: 550, incDeg: 53, raanDeg: 12, phase: 0.6, kind: 'shell', nameKey: 'neo_starlink' },
    kuiper: {
      altKm: 620, altLo: 610, altHi: 630, incDeg: 51.9, raanDeg: 80, phase: 2.2,
      kind: 'shell', nameKey: 'leo_kuiper'
    }
  };

  var IDS = ['iss', 'tiangong', 'hubble', 'starlink', 'kuiper'];

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function finite(value) {
    var n = Number(value);
    return isFinite(n) ? n : null;
  }

  function visualRadius(altKm) {
    var alt = finite(altKm);
    if (alt == null) alt = 400;
    if (alt <= ANCHORS[0][0]) return ANCHORS[0][1];
    var last = ANCHORS[ANCHORS.length - 1];
    if (alt >= last[0]) return last[1];
    var i;
    for (i = 1; i < ANCHORS.length; i++) {
      var b = ANCHORS[i];
      var a = ANCHORS[i - 1];
      if (alt <= b[0]) {
        var t = (alt - a[0]) / (b[0] - a[0]);
        return a[1] + (b[1] - a[1]) * t;
      }
    }
    return last[1];
  }

  function periodSeconds(altKm) {
    var alt = finite(altKm);
    if (alt == null) alt = 400;
    var a = EARTH_RADIUS_KM + alt;
    return Math.PI * 2 * Math.sqrt((a * a * a) / MU);
  }

  function circularSpeed(altKm) {
    var alt = finite(altKm);
    if (alt == null) alt = 400;
    var a = EARTH_RADIUS_KM + alt;
    return Math.sqrt(MU / a);
  }

  /** Circular position in kilometres. Angle is the argument of latitude. */
  function orbitPoint(altKm, incDeg, raanDeg, angle) {
    var r = EARTH_RADIUS_KM + (finite(altKm) == null ? 400 : altKm);
    var inc = (finite(incDeg) || 0) * Math.PI / 180;
    var raan = (finite(raanDeg) || 0) * Math.PI / 180;
    var u = finite(angle) || 0;
    var x = r * Math.cos(u);
    var y = r * Math.sin(u) * Math.cos(inc);
    var z = r * Math.sin(u) * Math.sin(inc);
    var c = Math.cos(raan);
    var s = Math.sin(raan);
    return { x: x * c - y * s, y: x * s + y * c, z: z };
  }

  /** Keep the inertial direction. Replace the radius with the exaggerated one. */
  function place(x, y, z, altKm) {
    var mag = Math.hypot(x, y, z) || 1;
    var radius = visualRadius(altKm);
    return { x: x / mag * radius, y: y / mag * radius, z: z / mag * radius };
  }

  function ringSamples(altKm, incDeg, raanDeg, count) {
    var n = count | 0;
    if (n < 8) n = 8;
    var pts = [];
    var i;
    for (i = 0; i < n; i++) {
      var p = orbitPoint(altKm, incDeg, raanDeg, (i / n) * Math.PI * 2);
      pts.push(place(p.x, p.y, p.z, altKm));
    }
    return pts;
  }

  function shellRings(id) {
    if (id === 'starlink') {
      return [
        { altKm: 550, incDeg: 53, raanDeg: 12 },
        { altKm: 550, incDeg: 53, raanDeg: 72 },
        { altKm: 550, incDeg: 53, raanDeg: 132 }
      ];
    }
    if (id === 'kuiper') {
      return [
        { altKm: 610, incDeg: 33, raanDeg: 28 },
        { altKm: 620, incDeg: 51.9, raanDeg: 88 },
        { altKm: 630, incDeg: 42, raanDeg: 148 }
      ];
    }
    return [];
  }

  function fallbackTrack(id, altKm, count) {
    var spec = CATALOG[id];
    if (!spec) return [];
    var alt = finite(altKm);
    if (alt == null) alt = spec.altKm;
    var n = count | 0;
    if (n < 8) n = 8;
    var pts = [];
    var i;
    for (i = 0; i < n; i++) {
      var p = orbitPoint(alt, spec.incDeg, spec.raanDeg, (i / n) * Math.PI * 2);
      pts.push(place(p.x, p.y, p.z, alt));
    }
    return pts;
  }

  /** Same grab as the orrery and the close-approaches view. Tilt stays in [0, 1.2]. */
  function applyPointerDrag(azimuth, tilt, dx, dy) {
    return {
      azimuth: azimuth + dx * 0.0075,
      tilt: clamp(tilt - dy * 0.0055, 0, 1.2)
    };
  }

  /** Tilted view. Screen y grows downward. Negative depth is the near side. */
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
    var z = finite(zoom);
    if (z == null) z = 1;
    var dy = finite(deltaY);
    if (dy == null || dy === 0) return clamp(z, ZOOM_MIN, ZOOM_MAX);
    return clamp(z * Math.exp(-dy * 0.0016), ZOOM_MIN, ZOOM_MAX);
  }

  function applyPinchZoom(zoom, scale) {
    var z = finite(zoom);
    if (z == null) z = 1;
    var s = finite(scale);
    if (s == null || s <= 0) return clamp(z, ZOOM_MIN, ZOOM_MAX);
    return clamp(z * s, ZOOM_MIN, ZOOM_MAX);
  }

  function resetView() {
    return { azimuth: HOME.azimuth, tilt: HOME.tilt, zoom: HOME.zoom };
  }

  function toggleSelection(current, id) {
    if (!id || !CATALOG[id]) return current || null;
    return current === id ? null : id;
  }

  /** A point behind the limb is hidden once its picture falls inside the disk. */
  function occluded(depth, sx, sy, cx, cy, earthR) {
    if (!(depth > 0) || !(earthR > 0)) return false;
    var dx = sx - cx;
    var dy = sy - cy;
    return dx * dx + dy * dy <= earthR * earthR * 0.96;
  }

  function hitMarker(markers, x, y) {
    var best = null;
    var bestD = Infinity;
    var i;
    for (i = (markers ? markers.length : 0) - 1; i >= 0; i--) {
      var marker = markers[i];
      if (!marker) continue;
      var slop = (marker.r || 4) + 10;
      var dx = x - marker.x;
      var dy = y - marker.y;
      var d = dx * dx + dy * dy;
      if (d <= slop * slop && d < bestD) {
        bestD = d;
        best = marker.id;
      }
    }
    return best;
  }

  function stepTime(simMs, dtMs, playing, reduced) {
    var t = finite(simMs);
    if (t == null) t = 0;
    if (!playing || reduced) return t;
    var dt = finite(dtMs);
    if (dt == null || dt <= 0) return t;
    if (dt > 48) dt = 48;
    return t + dt * MOTION_SCALE;
  }

  function sunVector(ms) {
    var t = finite(ms);
    if (t == null) t = 0;
    var n = t / 86400000 + 2440587.5 - 2451545.0;
    var L = (280.460 + 0.9856474 * n) * Math.PI / 180;
    var g = (357.528 + 0.9856003 * n) * Math.PI / 180;
    var lambda = L + (1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * Math.PI / 180;
    var x = Math.cos(lambda);
    var y = Math.cos(OBLIQUITY) * Math.sin(lambda);
    var z = Math.sin(OBLIQUITY) * Math.sin(lambda);
    var mag = Math.hypot(x, y, z) || 1;
    return { x: x / mag, y: y / mag, z: z / mag };
  }

  function gmstRad(ms) {
    var t = finite(ms);
    if (t == null) t = 0;
    var jd = t / 86400000 + 2440587.5;
    var centuries = (jd - 2451545.0) / 36525.0;
    var sec = 67310.54841
      + (876600 * 3600 + 8640184.812866) * centuries
      + 0.093104 * centuries * centuries
      - 6.2e-6 * centuries * centuries * centuries;
    var wrapped = ((sec % 86400) + 86400) % 86400;
    return wrapped / 86400 * Math.PI * 2;
  }

  function surfacePoint(latDeg, lonDeg, gmst) {
    var lat = (finite(latDeg) || 0) * Math.PI / 180;
    var lon = (finite(lonDeg) || 0) * Math.PI / 180;
    var ang = lon + (finite(gmst) || 0);
    var cl = Math.cos(lat);
    return { x: cl * Math.cos(ang), y: cl * Math.sin(ang), z: Math.sin(lat) };
  }

  function palette(night) {
    if (night) {
      return {
        sky: '#000000',
        star: 'rgba(176,176,176,0.55)',
        earthLit: '#dcdcdc',
        earthMid: '#6e6e6e',
        earthShadow: '#141414',
        land: 'rgba(214,214,214,0.78)',
        landNight: 'rgba(58,58,58,0.82)',
        graticule: 'rgba(232,232,232,0.7)',
        graticuleNight: 'rgba(86,86,86,0.55)',
        limb: '#e6e6e6',
        air: 'rgba(176,176,176,0.34)',
        specular: 'rgba(220,220,220,0.32)',
        label: '#d0d0d0',
        hint: 'rgba(184,184,184,0.72)',
        iss: '#c8c8c8',
        tiangong: '#a6a6a6',
        hubble: '#dedede',
        starlink: '#8e8e8e',
        kuiper: '#787878'
      };
    }
    return {
      sky: '#000000',
      star: 'rgba(214,224,238,0.72)',
      earthLit: '#d5ecff',
      earthMid: '#2d6fbe',
      earthShadow: '#07111c',
      land: 'rgba(86,148,104,0.72)',
      landNight: 'rgba(18,42,38,0.55)',
      graticule: 'rgba(214,232,255,0.38)',
      graticuleNight: 'rgba(120,150,190,0.16)',
      limb: '#e7f4ff',
      air: 'rgba(126,186,255,0.40)',
      specular: 'rgba(255,255,255,0.34)',
      label: 'rgba(236,242,248,0.92)',
      hint: 'rgba(255,255,255,0.46)',
      iss: '#7fd0ff',
      tiangong: '#ffc14d',
      hubble: '#e7eef8',
      starlink: 'rgba(186,206,224,0.85)',
      kuiper: 'rgba(214,186,140,0.85)'
    };
  }

  function trackColor(id, night) {
    var ink = palette(!!night);
    return ink[id] || ink.hubble;
  }

  function satrecFrom(entry, satelliteLib) {
    if (!entry || !satelliteLib) return null;
    try {
      var rec = null;
      if (entry.omm && entry.source !== 'tle') rec = satelliteLib.json2satrec(entry.omm);
      else if (entry.line1 && entry.line2) rec = satelliteLib.twoline2satrec(entry.line1, entry.line2);
      else if (entry.omm) rec = satelliteLib.json2satrec(entry.omm);
      if (!rec || rec.error) return null;
      return rec;
    } catch (e) {
      return null;
    }
  }

  function parseElements(body, satelliteLib) {
    var satellites = body && body.data && body.data.satellites;
    var out = {};
    if (!satellites || !satelliteLib) return out;
    var i;
    for (i = 0; i < satellites.length; i++) {
      var entry = satellites[i];
      if (!entry || !CATALOG[entry.craft] || CATALOG[entry.craft].kind !== 'station') continue;
      var rec = satrecFrom(entry, satelliteLib);
      if (rec) out[entry.craft] = rec;
    }
    return out;
  }

  function propagateCraft(satrec, date, satelliteLib) {
    if (!satrec || satrec.error || !satelliteLib || !date) return null;
    var pv;
    try {
      pv = satelliteLib.propagate(satrec, date);
    } catch (e) {
      return null;
    }
    if (!pv || !pv.position || !isFinite(pv.position.x)) return null;
    var alt = null;
    try {
      var gd = satelliteLib.eciToGeodetic(pv.position, satelliteLib.gstime(date));
      if (gd && isFinite(gd.height)) alt = gd.height;
    } catch (e) {
      alt = null;
    }
    if (alt == null) {
      alt = Math.hypot(pv.position.x, pv.position.y, pv.position.z) - 6378.135;
    }
    if (!isFinite(alt)) return null;
    var speed = null;
    if (pv.velocity && isFinite(pv.velocity.x)) {
      speed = Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z);
    }
    var inc = satrec.inclo != null && isFinite(satrec.inclo) ? satrec.inclo * 180 / Math.PI : null;
    return {
      x: pv.position.x,
      y: pv.position.y,
      z: pv.position.z,
      altKm: alt,
      speedKmS: speed,
      incDeg: inc
    };
  }

  function orbitTrack(satrec, ms, satelliteLib, count) {
    if (!satrec || !satelliteLib || !(satrec.no > 0)) return [];
    var n = count | 0;
    if (n < 8) n = 8;
    var periodMs = (Math.PI * 2 / satrec.no) * 60000;
    var pts = [];
    var i;
    for (i = 0; i < n; i++) {
      var prop = propagateCraft(satrec, new Date(ms + (i / n) * periodMs), satelliteLib);
      if (!prop || !(prop.altKm > 80)) continue;
      var placed = place(prop.x, prop.y, prop.z, prop.altKm);
      placed.altKm = prop.altKm;
      pts.push(placed);
    }
    return pts;
  }

  function altitudeOf(id, options) {
    var spec = CATALOG[id];
    if (!spec) return null;
    if (spec.kind === 'station' && options && options.altitudes) {
      var given = finite(options.altitudes[id]);
      if (given != null && given > 80 && given < 2000) return given;
    }
    return spec.altKm;
  }

  function craftState(id, ms, options) {
    var spec = CATALOG[id];
    if (!spec) return null;
    options = options || {};
    var when = finite(ms);
    if (when == null) when = 0;
    var satrec = options.satrecs && options.satrecs[id];
    var propagated = satrec && options.satellite ? propagateCraft(satrec, new Date(when), options.satellite) : null;
    var fromElements = !!(propagated && propagated.altKm > 80 && propagated.altKm < 2000);
    var alt = fromElements ? propagated.altKm : altitudeOf(id, options);
    var inc = fromElements && propagated.incDeg != null ? propagated.incDeg : spec.incDeg;
    var speed = fromElements && propagated.speedKmS != null ? propagated.speedKmS : circularSpeed(alt);
    var scene;
    if (fromElements) scene = place(propagated.x, propagated.y, propagated.z, alt);
    else {
      var angle = (when / 1000) / periodSeconds(alt) * Math.PI * 2 + spec.phase;
      var p = orbitPoint(alt, inc, spec.raanDeg, angle);
      scene = place(p.x, p.y, p.z, alt);
    }
    var count = null;
    if (spec.kind === 'shell' && options.counts) {
      var raw = finite(options.counts[id]);
      if (raw != null && raw > 0) count = raw;
    }
    return {
      id: id,
      kind: spec.kind,
      nameKey: spec.nameKey,
      altKm: alt,
      altLo: spec.altLo || alt,
      altHi: spec.altHi || alt,
      incDeg: inc,
      speedKmS: speed,
      count: count,
      source: fromElements ? 'elements' : 'fallback',
      scene: scene,
      visual: visualRadius(alt)
    };
  }

  var api = {
    EARTH_RADIUS_KM: EARTH_RADIUS_KM,
    ZOOM_MIN: ZOOM_MIN,
    ZOOM_MAX: ZOOM_MAX,
    MOTION_SCALE: MOTION_SCALE,
    HOME: HOME,
    CATALOG: CATALOG,
    IDS: IDS,
    visualRadius: visualRadius,
    periodSeconds: periodSeconds,
    circularSpeed: circularSpeed,
    orbitPoint: orbitPoint,
    place: place,
    ringSamples: ringSamples,
    shellRings: shellRings,
    fallbackTrack: fallbackTrack,
    applyPointerDrag: applyPointerDrag,
    project: project,
    applyWheelZoom: applyWheelZoom,
    applyPinchZoom: applyPinchZoom,
    resetView: resetView,
    toggleSelection: toggleSelection,
    occluded: occluded,
    hitMarker: hitMarker,
    stepTime: stepTime,
    sunVector: sunVector,
    gmstRad: gmstRad,
    surfacePoint: surfacePoint,
    palette: palette,
    trackColor: trackColor,
    satrecFrom: satrecFrom,
    parseElements: parseElements,
    propagateCraft: propagateCraft,
    orbitTrack: orbitTrack,
    craftState: craftState
  };

  root.OrbitlyNearEarthMath = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

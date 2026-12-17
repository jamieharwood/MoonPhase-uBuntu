/* ISS, Tiangong and Hubble: ground tracks and passes above 10°.
 *
 * Elements come from Orbitly without coordinates. A saved location stays in
 * localStorage (see location.js) and is used only in this browser. Geolocation
 * is never requested here. The Sun's altitude is only an internal darkness
 * check and is never shown.
 */
(function (root) {
  'use strict';

  var IDS = '25544,48274,20580';
  var POLL_MS = 60 * 60 * 1000;
  var STEP_MS = 30 * 1000;
  var WINDOW_MS = 48 * 60 * 60 * 1000;
  var TRACK_MIN = 45;
  var MIN_EL = 10;
  var NIGHT_SUN = -6;
  var EPOCH_MS = 7 * 24 * 60 * 60 * 1000;
  var CHUNK = 480;
  var AU_KM = 149597870.7;
  var EARTH_RADIUS_KM = 6378.137;
  var SUN_RADIUS_KM = 695700;

  var NAME_KEY = { iss: 'sat_iss', tiangong: 'sat_tiangong', hubble: 'sat_hubble' };
  var COMPASS_KEYS = [
    'passes_compass_n', 'passes_compass_nne', 'passes_compass_ne', 'passes_compass_ene',
    'passes_compass_e', 'passes_compass_ese', 'passes_compass_se', 'passes_compass_sse',
    'passes_compass_s', 'passes_compass_ssw', 'passes_compass_sw', 'passes_compass_wsw',
    'passes_compass_w', 'passes_compass_wnw', 'passes_compass_nw', 'passes_compass_nnw'
  ];

  var state = {
    body: null,
    records: [],
    passes: [],
    arcs: {},
    computing: false,
    generation: 0
  };
  var timer = null;

  function tr(key) {
    var i18n = root.I18n;
    if (i18n && typeof i18n.t === 'function') return i18n.t.apply(null, arguments);
    return key;
  }

  function locale() {
    return root.I18n && root.I18n.lang ? root.I18n.lang : undefined;
  }

  function readLocation() {
    if (root.OrbitlyLocation && typeof root.OrbitlyLocation.get === 'function') return root.OrbitlyLocation.get();
    return null;
  }

  function mag(v) {
    return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  }

  /** Conical Earth umbra. True when the Earth hides the Sun from the satellite. */
  function inEarthShadow(sat, sun) {
    if (!sat || !sun) return false;
    var n = mag(sat);
    var sunDist = mag(sun);
    if (!(n > 0) || !(sunDist > 0)) return false;
    if (n <= EARTH_RADIUS_KM) return true;
    var toSun = { x: sun.x - sat.x, y: sun.y - sat.y, z: sun.z - sat.z };
    var distSun = mag(toSun);
    if (!(distSun > 0)) return false;
    var cos = ((-sat.x) * toSun.x + (-sat.y) * toSun.y + (-sat.z) * toSun.z) / (n * distSun);
    if (cos > 1) cos = 1;
    if (cos < -1) cos = -1;
    var theta = Math.acos(cos);
    var thetaEarth = Math.asin(Math.min(1, EARTH_RADIUS_KM / n));
    var thetaSun = Math.asin(Math.min(1, SUN_RADIUS_KM / distSun));
    return thetaEarth > thetaSun && theta < (thetaEarth - thetaSun);
  }

  function sunlit(sat, sun) {
    if (!sat || !sun) return false;
    return !inEarthShadow(sat, sun);
  }

  /** 16-point compass key for an azimuth in degrees, north through east. */
  function compassKey(azimuthDeg) {
    var az = Number(azimuthDeg);
    if (!isFinite(az)) return COMPASS_KEYS[0];
    az = ((az % 360) + 360) % 360;
    var index = Math.round(az / 22.5) % 16;
    return COMPASS_KEYS[index];
  }

  function sunEciKm(date, satelliteLib) {
    var sun = satelliteLib.sunPos(satelliteLib.jday(date));
    return { x: sun.rsun[0] * AU_KM, y: sun.rsun[1] * AU_KM, z: sun.rsun[2] * AU_KM };
  }

  function sunAltitude(date, lat, lon, astronomyLib) {
    try {
      var observer = new astronomyLib.Observer(lat, lon, 0);
      var equ = astronomyLib.Equator('Sun', date, observer, true, true);
      return astronomyLib.Horizon(date, observer, equ.ra, equ.dec, 'normal').altitude;
    } catch (e) {
      return null;
    }
  }

  function observerGd(observer, satelliteLib) {
    return {
      longitude: satelliteLib.degreesToRadians(observer.lon),
      latitude: satelliteLib.degreesToRadians(observer.lat),
      height: 0
    };
  }

  function geodetic(satrec, date, satelliteLib) {
    if (!satrec || satrec.error) return null;
    var pv;
    try {
      pv = satelliteLib.propagate(satrec, date);
    } catch (e) {
      return null;
    }
    if (!pv || !pv.position || !isFinite(pv.position.x)) return null;
    try {
      var gd = satelliteLib.eciToGeodetic(pv.position, satelliteLib.gstime(date));
      var lat = satelliteLib.degreesLat(gd.latitude);
      var lon = satelliteLib.degreesLong(gd.longitude);
      if (!isFinite(lat) || !isFinite(lon) || gd.height < 80) return null;
      return { lat: lat, lon: lon, altKm: gd.height, position: pv.position };
    } catch (e) {
      return null;
    }
  }

  function satrecFrom(entry, satelliteLib) {
    if (!entry || !satelliteLib) return null;
    try {
      var rec = null;
      if (entry.omm && entry.source !== 'tle') rec = satelliteLib.json2satrec(entry.omm);
      else if (entry.line1 && entry.line2) rec = satelliteLib.twoline2satrec(entry.line1, entry.line2);
      else if (entry.omm) rec = satelliteLib.json2satrec(entry.omm);
      if (!rec || rec.error) return null;
      if (!geodetic(rec, new Date(), satelliteLib)) return null;
      return rec;
    } catch (e) {
      return null;
    }
  }

  function sampleAt(satrec, observer, timeMs, satelliteLib, astronomyLib) {
    var date = new Date(timeMs);
    var where = geodetic(satrec, date, satelliteLib);
    if (!where) return null;
    var look;
    try {
      var ecf = satelliteLib.eciToEcf(where.position, satelliteLib.gstime(date));
      look = satelliteLib.ecfToLookAngles(observerGd(observer, satelliteLib), ecf);
    } catch (e) {
      return null;
    }
    var el = satelliteLib.radiansToDegrees(look.elevation);
    var az = satelliteLib.radiansToDegrees(look.azimuth);
    if (!isFinite(el) || !isFinite(az)) return null;
    var rangeKm = look && isFinite(look.rangeSat) ? look.rangeSat : null;
    var lit = false;
    try {
      lit = sunlit(where.position, sunEciKm(date, satelliteLib));
    } catch (e) {
      lit = false;
    }
    var alt = astronomyLib ? sunAltitude(date, observer.lat, observer.lon, astronomyLib) : null;
    return { t: timeMs, el: el, az: ((az % 360) + 360) % 360, sunlit: lit, sunAlt: alt, rangeKm: rangeKm };
  }

  function lerpAngle(a, b, t) {
    var delta = ((b - a + 540) % 360) - 180;
    return (a + delta * t + 360) % 360;
  }

  function crossHorizon(a, b) {
    var span = b.el - a.el;
    var t = span === 0 ? 0 : (0 - a.el) / span;
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    return { t: a.t + (b.t - a.t) * t, az: lerpAngle(a.az, b.az, t) };
  }

  function passesFrom(craftKey, samples) {
    var passes = [];
    var pass = null;
    for (var i = 0; i < samples.length; i++) {
      var sample = samples[i];
      var prev = i > 0 ? samples[i - 1] : null;
      if (sample.el >= 0) {
        if (!pass) {
          var riseAz = sample.az;
          var start = sample.t;
          if (prev && prev.el < 0) {
            var rise = crossHorizon(prev, sample);
            riseAz = rise.az;
            start = rise.t;
          }
          pass = {
            start: start,
            maxEl: sample.el,
            riseAz: riseAz,
            setAz: sample.az,
            end: sample.t,
            visible: sample.el >= MIN_EL && sample.sunlit && sample.sunAlt != null && sample.sunAlt < NIGHT_SUN
          };
        } else {
          if (sample.el > pass.maxEl) pass.maxEl = sample.el;
          pass.setAz = sample.az;
          pass.end = sample.t;
          if (sample.el >= MIN_EL && sample.sunlit && sample.sunAlt != null && sample.sunAlt < NIGHT_SUN) {
            pass.visible = true;
          }
        }
      } else if (pass) {
        if (prev && prev.el >= 0) {
          var set = crossHorizon(prev, sample);
          pass.setAz = set.az;
          pass.end = set.t;
        }
        keep(passes, craftKey, pass);
        pass = null;
      }
    }
    if (pass) keep(passes, craftKey, pass);
    return passes;
  }

  function keep(passes, craftKey, pass) {
    if (pass.maxEl < MIN_EL) return;
    passes.push({
      key: craftKey,
      start: new Date(pass.start),
      end: new Date(pass.end),
      maxEl: pass.maxEl,
      riseKey: compassKey(pass.riseAz),
      setKey: compassKey(pass.setAz),
      visible: !!pass.visible
    });
  }

  /**
   * The overhead arc in progress, or the next one, thinned to about two dozen
   * points. Samples below the horizon are not part of the arc.
   */
  function nextArc(samples, nowMs) {
    if (!samples || !samples.length) return null;
    var now = isFinite(nowMs) ? nowMs : 0;
    var runs = [];
    var run = null;
    for (var i = 0; i < samples.length; i++) {
      var sample = samples[i];
      if (sample && sample.el >= 0) {
        if (!run) run = [];
        run.push(sample);
      } else if (run) {
        runs.push(run);
        run = null;
      }
    }
    if (run) runs.push(run);
    var chosen = null;
    for (var r = 0; r < runs.length; r++) {
      if (runs[r][runs[r].length - 1].t >= now) {
        chosen = runs[r];
        break;
      }
    }
    if (!chosen) return null;
    var points = [];
    var step = Math.max(1, Math.round(chosen.length / 24));
    for (var j = 0; j < chosen.length; j += step) {
      points.push({ t: chosen[j].t, az: chosen[j].az, el: chosen[j].el });
    }
    var tail = chosen[chosen.length - 1];
    if (points[points.length - 1].t !== tail.t) {
      points.push({ t: tail.t, az: tail.az, el: tail.el });
    }
    var maxEl = chosen[0].el;
    for (var k = 0; k < chosen.length; k++) if (chosen[k].el > maxEl) maxEl = chosen[k].el;
    return { start: chosen[0].t, end: tail.t, maxEl: maxEl, points: points };
  }

  /**
   * Passes with max elevation of at least 10° in the 48 hours from startMs.
   * libs.satellite and libs.astronomy override the page globals. The Sun's
   * altitude is not included in the result.
   */
  function predictPasses(satrec, observer, startMs, libs) {
    libs = libs || {};
    var satelliteLib = libs.satellite || root.satellite;
    var astronomyLib = libs.astronomy || root.Astronomy;
    var key = libs.key || 'iss';
    if (!satrec || !observer || !satelliteLib) return [];
    var samples = [];
    var end = startMs + WINDOW_MS;
    for (var t = startMs; t <= end; t += STEP_MS) {
      var sample = sampleAt(satrec, observer, t, satelliteLib, astronomyLib);
      if (sample) samples.push(sample);
    }
    return passesFrom(key, samples);
  }

  function trackSegments(satrec, when, satelliteLib) {
    var splitter = root.OrbitlySkyMap && root.OrbitlySkyMap.splitAtAntimeridian;
    var runs = [];
    var run = [];
    for (var minute = -TRACK_MIN; minute <= TRACK_MIN; minute++) {
      var where = geodetic(satrec, new Date(when.getTime() + minute * 60000), satelliteLib);
      if (!where) {
        if (run.length) runs.push(run);
        run = [];
        continue;
      }
      run.push({ lon: where.lon, lat: where.lat });
    }
    if (run.length) runs.push(run);
    var segments = [];
    runs.forEach(function (points) {
      var parts = splitter ? splitter(points) : [points];
      parts.forEach(function (part) {
        if (part.length > 1) segments.push(part);
      });
    });
    return segments;
  }

  function epochOld(iso, now) {
    var then = Date.parse(iso);
    if (!isFinite(then)) return false;
    return now - then > EPOCH_MS;
  }

  function formatWhen(date) {
    var lang = locale();
    var now = new Date();
    var same = date.getFullYear() === now.getFullYear()
      && date.getMonth() === now.getMonth()
      && date.getDate() === now.getDate();
    if (same) return date.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
    return date.toLocaleString(lang, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function openLocationSettings(event) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    var menu = document.getElementById('menu-dropdown');
    var menuBtn = document.getElementById('menu-btn');
    if (menu && menu.hidden && menuBtn) menuBtn.click();
    var section = document.getElementById('location-setting');
    if (section && section.scrollIntoView) section.scrollIntoView({ block: 'nearest' });
    var use = document.getElementById('location-use');
    if (use && use.focus) use.focus();
  }

  function paintMap() {
    var svg = document.getElementById('sky-map');
    if (!svg || !root.OrbitlySkyMap) return;
    var satelliteLib = root.satellite;
    var now = new Date();
    var loc = readLocation();
    var crafts = [];
    state.records.forEach(function (record) {
      if (!record.satrec || !satelliteLib) return;
      var where = geodetic(record.satrec, now, satelliteLib);
      if (!where) return;
      crafts.push({
        key: record.key,
        label: tr(record.nameKey),
        position: { lon: where.lon, lat: where.lat },
        segments: trackSegments(record.satrec, now, satelliteLib)
      });
    });
    root.OrbitlySkyMap.render(svg, {
      crafts: crafts,
      observer: loc ? { lon: loc.lon, lat: loc.lat } : null
    });
  }

  function paintWarnings() {
    var list = document.getElementById('passes-warnings');
    if (!list) return;
    list.textContent = '';
    var now = Date.now();
    state.records.forEach(function (record) {
      if (!epochOld(record.epoch, now)) return;
      var item = document.createElement('li');
      item.textContent = tr('passes_epoch_old', tr(record.nameKey));
      list.appendChild(item);
    });
  }

  function paintPasses() {
    var list = document.getElementById('passes-list');
    var empty = document.getElementById('passes-empty');
    var working = document.getElementById('passes-working');
    var prompt = document.getElementById('passes-prompt');
    var you = document.getElementById('passes-you');
    var loc = readLocation();
    if (you) you.hidden = !loc;
    if (prompt) prompt.hidden = !!loc;
    if (!list) return;
    if (!loc) {
      list.textContent = '';
      if (empty) empty.hidden = true;
      if (working) working.hidden = true;
      return;
    }
    if (working) working.hidden = !state.computing;
    list.textContent = '';
    var upcoming = state.passes.slice().sort(function (a, b) { return a.start - b.start; });
    upcoming.forEach(function (pass) {
      var item = document.createElement('li');
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'passes-row';
      row.setAttribute('data-craft', pass.key);
      row.setAttribute('data-start', String(pass.start.getTime()));
      row.setAttribute('aria-pressed', 'false');
      var name = document.createElement('span');
      name.className = 'passes-name';
      name.textContent = tr(NAME_KEY[pass.key] || pass.key);
      var when = document.createElement('time');
      when.className = 'passes-when';
      when.dateTime = pass.start.toISOString();
      when.textContent = formatWhen(pass.start);
      var meta = document.createElement('span');
      meta.className = 'passes-meta';
      var el = document.createElement('span');
      el.className = 'passes-el';
      el.textContent = tr('passes_max', pass.maxEl);
      var arc = document.createElement('span');
      arc.className = 'passes-arc';
      arc.textContent = tr('passes_rise_set', tr(pass.riseKey), tr(pass.setKey));
      meta.appendChild(el);
      meta.appendChild(arc);
      if (pass.visible) {
        var tag = document.createElement('span');
        tag.className = 'passes-visible';
        tag.textContent = tr('passes_visible');
        meta.appendChild(tag);
      }
      row.appendChild(name);
      row.appendChild(when);
      row.appendChild(meta);
      row.addEventListener('click', function () {
        if (!root.OrbitlySkyDome || typeof root.OrbitlySkyDome.select !== 'function') return;
        root.OrbitlySkyDome.select({
          id: 'sat:' + pass.key,
          craft: pass.key,
          start: pass.start.getTime()
        });
      });
      item.appendChild(row);
      list.appendChild(item);
    });
    if (empty) empty.hidden = state.computing || upcoming.length > 0;
    if (root.OrbitlySkyDome && typeof root.OrbitlySkyDome.selection === 'function') {
      var chosen = root.OrbitlySkyDome.selection();
      if (chosen && chosen.pass) {
        var selected = list.querySelector('[data-craft="' + chosen.craft + '"][data-start="' + chosen.start + '"]');
        if (selected) {
          selected.classList.add('is-selected');
          selected.setAttribute('aria-pressed', 'true');
        }
      }
    }
  }

  function domeSnapshot() {
    var loc = readLocation();
    var satelliteLib = root.satellite;
    var now = new Date();
    var crafts = [];
    if (loc && satelliteLib) {
      state.records.forEach(function (record) {
        if (!record.satrec) return;
        var look = sampleAt(record.satrec, loc, now.getTime(), satelliteLib, root.Astronomy);
        if (!look) return;
        crafts.push({
          key: record.key,
          az: look.az,
          el: look.el,
          rangeKm: look.rangeKm,
          sunlit: look.sunlit
        });
      });
    }
    return {
      observer: loc ? { lat: loc.lat, lon: loc.lon } : null,
      crafts: crafts,
      passes: state.passes,
      arcs: state.arcs
    };
  }

  function publishDome() {
    if (!root.OrbitlySkyDome || typeof root.OrbitlySkyDome.sync !== 'function') return;
    root.OrbitlySkyDome.sync(domeSnapshot());
  }

  function paint() {
    paintWarnings();
    paintMap();
    paintPasses();
    publishDome();
  }

  function predictAll(generation) {
    var loc = readLocation();
    if (!loc) {
      state.passes = [];
      state.arcs = {};
      state.computing = false;
      paint();
      announce([]);
      return;
    }
    var records = state.records.filter(function (record) { return record.satrec; });
    state.computing = true;
    state.passes = [];
    state.arcs = {};
    paint();
    var start = Date.now();
    var index = 0;
    var found = [];
    var arcs = {};

    function finish() {
      if (generation !== state.generation) return;
      state.passes = found;
      state.arcs = arcs;
      state.computing = false;
      paint();
      announce(found);
    }

    function nextCraft() {
      if (generation !== state.generation) return;
      if (index >= records.length) {
        finish();
        return;
      }
      var record = records[index++];
      var samples = [];
      var t = start;
      var end = start + WINDOW_MS;
      function chunk() {
        if (generation !== state.generation) return;
        var n = 0;
        var satelliteLib = root.satellite;
        var astronomyLib = root.Astronomy;
        while (t <= end && n < CHUNK) {
          var sample = sampleAt(record.satrec, loc, t, satelliteLib, astronomyLib);
          if (sample) samples.push(sample);
          t += STEP_MS;
          n++;
        }
        if (t <= end) {
          setTimeout(chunk, 0);
          return;
        }
        found = found.concat(passesFrom(record.key, samples));
        arcs[record.key] = nextArc(samples, start);
        setTimeout(nextCraft, 0);
      }
      chunk();
    }

    if (!records.length) finish();
    else nextCraft();
  }

  function applyBody(body) {
    var satellites = body && body.data && body.data.satellites;
    if (!satellites || !satellites.length) return false;
    var satelliteLib = root.satellite;
    state.body = body;
    state.records = [];
    satellites.forEach(function (entry) {
      var key = entry && NAME_KEY[entry.craft] ? entry.craft : null;
      if (!key) return;
      state.records.push({
        key: key,
        nameKey: NAME_KEY[key],
        epoch: entry.epoch,
        satrec: satrecFrom(entry, satelliteLib)
      });
    });
    return true;
  }

  function showCard(show) {
    var card = document.getElementById('card-passes');
    if (card) card.hidden = !show;
  }

  function recompute() {
    var generation = ++state.generation;
    predictAll(generation);
  }

  function onData(body) {
    if (!applyBody(body)) {
      if (!state.body) showCard(false);
      return;
    }
    showCard(true);
    recompute();
  }

  function onError() {
    if (!state.body) showCard(false);
  }

  function armTimer() {
    if (timer) clearInterval(timer);
    var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    timer = setInterval(function () {
      if (document.visibilityState === 'hidden') return;
      paintMap();
      publishDome();
    }, reduce ? 30000 : 5000);
  }

  function boot() {
    if (!document.getElementById('card-passes')) return;
    var button = document.getElementById('passes-location');
    if (button) button.addEventListener('click', openLocationSettings);
    root.addEventListener('orbitly:location-changed', function () { recompute(); });
    root.addEventListener('storage', function (event) {
      var key = root.OrbitlyLocation ? root.OrbitlyLocation.STORAGE_KEY : 'orbitly.location';
      if (event.key === key) recompute();
    });
    document.addEventListener('orbitly:translated', function () { paint(); });
    if (root.matchMedia) {
      var motion = root.matchMedia('(prefers-reduced-motion: reduce)');
      if (motion.addEventListener) motion.addEventListener('change', armTimer);
    }
    armTimer();
    if (root.OrbitlyFeeds && typeof root.OrbitlyFeeds.poll === 'function') {
      root.OrbitlyFeeds.poll('/api/satellites/elements?ids=' + IDS, {
        intervalMs: POLL_MS,
        onData: onData,
        onError: onError
      });
    }
  }

  /** Tells alerts.js which passes are ahead for the saved location. */
  function announce(passes) {
    if (typeof document === 'undefined' || typeof CustomEvent !== 'function') return;
    document.dispatchEvent(new CustomEvent('orbitly:passes', { detail: { passes: passes.slice() } }));
  }

  var api = {
    compassKey: compassKey,
    COMPASS_KEYS: COMPASS_KEYS,
    inEarthShadow: inEarthShadow,
    sunlit: sunlit,
    predictPasses: predictPasses,
    nextArc: nextArc,
    upcoming: function () { return state.passes.slice(); },
    splitReady: function () { return true; }
  };

  root.OrbitlyPasses = api;
  if (typeof module === 'object' && module.exports && typeof document === 'undefined') module.exports = api;

  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

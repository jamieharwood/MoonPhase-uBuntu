/* Visibility-aware polling for Orbitly's NOAA feeds.
 * The snapshot and its SSE stream stay in app.js. This file only paints the space-weather strip.
 */
(function () {
  'use strict';

  var DEFAULT_POLL_MS = 15 * 60 * 1000;
  var MAX_BACKOFF_MS = 2 * 60 * 60 * 1000;
  var MIN_RETRY_MS = 30 * 1000;
  var DELAY_MS = 3 * 60 * 60 * 1000;
  var LOCATION_EVENT = 'orbitly:location-changed';

  function tr(key) {
    if (!window.I18n) return key;
    return I18n.t.apply(I18n, arguments);
  }

  /** "updated N min ago", or "updated just now" when the sample is under a minute old. */
  function updatedAgo(iso) {
    var then = Date.parse(iso);
    if (!isFinite(then)) return '';
    var mins = Math.round((Date.now() - then) / 60000);
    if (mins < 1) return tr('swx_updated_just');
    return tr('swx_updated', mins);
  }

  /**
   * Poll `url` while the tab is visible. A hidden tab does not call upstream.
   * Becoming visible again refreshes when the last success is older than the interval.
   * Failures back off exponentially from that interval.
   */
  function poll(url, options) {
    options = options || {};
    var interval = options.intervalMs || DEFAULT_POLL_MS;
    var timer = null;
    var stopped = false;
    var failures = 0;
    var lastOk = 0;
    var lastAttempt = 0;
    var inFlight = false;
    var nextAt = 0;

    function backoff() {
      if (failures <= 0) return interval;
      var delay = interval * Math.pow(2, failures);
      return Math.min(MAX_BACKOFF_MS, delay);
    }

    function schedule() {
      if (timer) clearTimeout(timer);
      timer = null;
      if (stopped || document.visibilityState === 'hidden') return;
      var wait = Math.max(0, nextAt - Date.now());
      timer = setTimeout(tick, wait);
    }

    function arm(ms) {
      nextAt = Date.now() + ms;
      schedule();
    }

    function tick() {
      if (stopped || inFlight || document.visibilityState === 'hidden') return;
      if (Date.now() - lastAttempt < MIN_RETRY_MS && lastAttempt !== 0 && failures > 0) {
        arm(MIN_RETRY_MS - (Date.now() - lastAttempt));
        return;
      }
      inFlight = true;
      lastAttempt = Date.now();
      fetch(url, { headers: { 'Accept': 'application/json' } })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(function (body) {
          failures = 0;
          lastOk = Date.now();
          if (options.onData) options.onData(body);
          document.dispatchEvent(new CustomEvent('orbitly:feed', { detail: { url: url, body: body } }));
          arm(interval);
        })
        .catch(function (err) {
          failures += 1;
          if (options.onError) options.onError(err);
          arm(backoff());
        })
        .finally(function () {
          inFlight = false;
        });
    }

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible' || stopped) return;
      if (Date.now() - lastAttempt < MIN_RETRY_MS) return;
      if (lastOk === 0 || Date.now() - lastOk >= interval) tick();
      else schedule();
    });

    if (document.visibilityState !== 'hidden') tick();
    return {
      stop: function () {
        stopped = true;
        if (timer) clearTimeout(timer);
      }
    };
  }

  function num(value, digits) {
    var n = Number(value);
    if (!isFinite(n)) return null;
    var factor = Math.pow(10, digits);
    n = Math.round(n * factor) / factor;
    if (Object.is(n, -0)) n = 0;
    var lang = window.I18n ? I18n.lang : undefined;
    return n.toLocaleString(lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function formatKp(kp) {
    var text = num(kp, 1);
    if (text == null) return '—';
    var key = kp < 2 ? 'kp_quiet' : kp < 4 ? 'kp_unsettled' : kp < 5 ? 'kp_active' : 'kp_storm';
    return text + ' (' + tr(key) + ')';
  }

  function gLabel(scale) {
    if (scale == null || scale === '' || scale === '0' || scale === 'G0' || scale === 'none') return tr('g_scale_0');
    var match = String(scale).toUpperCase().match(/([1-5])/);
    if (!match) return tr('g_scale_0');
    return tr('g_scale_' + match[1]);
  }

  function levelFor(kp) {
    if (kp >= 9) return 'g5';
    if (kp >= 8) return 'g4';
    if (kp >= 7) return 'g3';
    if (kp >= 6) return 'g2';
    if (kp >= 5) return 'g1';
    if (kp >= 4) return 'active';
    return 'quiet';
  }

  function kindOf(kind) {
    if (kind === 'estimated' || kind === 'predicted' || kind === 'observed') return kind;
    return 'observed';
  }

  function normalizeLocation(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var lat = raw.latitude != null ? raw.latitude : raw.lat;
    var lon = raw.longitude != null ? raw.longitude : raw.lon;
    lat = Number(lat);
    if (!isFinite(lat) || lat < -90 || lat > 90) return null;
    if (lon == null || lon === '') return { lat: lat, lon: null };
    lon = Number(lon);
    if (!isFinite(lon)) return { lat: lat, lon: null };
    if (lon > 180) lon -= 360;
    if (lon < -180 || lon > 180) return { lat: lat, lon: null };
    return { lat: lat, lon: lon };
  }

  function readLocation() {
    if (window.OrbitlyLocation && typeof OrbitlyLocation.get === 'function') {
      var saved = OrbitlyLocation.get();
      return saved ? { lat: saved.lat, lon: saved.lon } : null;
    }
    try {
      var raw = localStorage.getItem('orbitly.location');
      if (!raw) return null;
      return normalizeLocation(JSON.parse(raw));
    } catch (e) {
      return null;
    }
  }

  /**
   * Aurora probability (percent) at the saved location, from the 2° oval.
   * With a longitude, the nearest cell. With only a latitude, the brightest cell on that parallel.
   * A dropped zero cell is 0. No location returns null.
   */
  function chanceAt(points, loc) {
    if (!points || !loc || !isFinite(loc.lat)) return null;
    var band = Math.round(loc.lat / 2) * 2;
    if (band > 90) band = 90;
    if (band < -90) band = -90;
    if (loc.lon == null) {
      var max = 0;
      var saw = false;
      for (var i = 0; i < points.length; i++) {
        if (points[i][1] !== band) continue;
        saw = true;
        if (points[i][2] > max) max = points[i][2];
      }
      return saw ? max : 0;
    }
    var lon = loc.lon < 0 ? loc.lon + 360 : loc.lon;
    var gridLon = Math.round(lon / 2) * 2;
    if (gridLon >= 360) gridLon = 0;
    for (var j = 0; j < points.length; j++) {
      if (points[j][0] === gridLon && points[j][1] === band) return points[j][2];
    }
    return 0;
  }

  var weather = null;
  var weatherError = false;
  var oval = null;

  function ageMs(iso) {
    var then = Date.parse(iso);
    if (!isFinite(then)) return Infinity;
    return Date.now() - then;
  }

  function feedDelayed() {
    if (!weather || !weather.fetchedAt) return weatherError;
    return ageMs(weather.fetchedAt) > DELAY_MS;
  }

  function renderChance() {
    var line = document.getElementById('swx-chance');
    if (!line) return;
    var points = oval && oval.data && oval.data.points;
    var loc = readLocation();
    var chance = chanceAt(points, loc);
    if (chance == null) {
      line.hidden = true;
      line.textContent = '';
      return;
    }
    line.hidden = false;
    line.textContent = tr('swx_chance', Math.round(chance));
  }

  function render() {
    var root = document.getElementById('space-weather');
    if (!root) return;
    var delayed = feedDelayed();
    root.classList.toggle('is-delayed', delayed);

    var updated = document.getElementById('swx-updated');
    if (updated) {
      if (!weather && weatherError) updated.textContent = tr('swx_unavailable');
      else if (delayed) updated.textContent = tr('swx_delayed');
      else if (weather && weather.fetchedAt) updated.textContent = updatedAgo(weather.fetchedAt);
      else updated.textContent = '';
    }

    var data = weather && weather.data;
    var points = data && data.kp ? data.kp : [];
    var bars = document.getElementById('swx-bars');
    var nowKp = null;
    if (bars) {
      bars.textContent = '';
      var nowIndex = -1;
      var slotCount = 0;
      points.forEach(function (point) {
        if (!point || typeof point.kp !== 'number') return;
        if (point.current) {
          nowIndex = slotCount;
          nowKp = point.kp;
        }
        var slot = document.createElement('span');
        slot.className = 'swx-slot';
        var bar = document.createElement('span');
        bar.className = 'swx-bar';
        bar.setAttribute('data-level', levelFor(point.kp));
        bar.setAttribute('data-kind', kindOf(point.kind));
        if (point.current) bar.classList.add('is-now');
        var height = Math.max(8, Math.round((Math.min(9, Math.max(0, point.kp)) / 9) * 100));
        bar.style.height = height + '%';
        var when = point.time ? point.time.replace('T', ' ').replace(':00Z', ' UTC').replace('Z', ' UTC') : '';
        slot.title = (point.current ? tr('swx_now') + ' · ' : '') + when + ' · ' + (num(point.kp, 1) || '—')
          + ' · ' + tr('swx_kind_' + kindOf(point.kind));
        slot.appendChild(bar);
        bars.appendChild(slot);
        slotCount += 1;
      });
      if (nowIndex >= 0 && slotCount) {
        var mark = document.createElement('span');
        mark.className = 'swx-now';
        mark.setAttribute('aria-hidden', 'true');
        mark.style.left = ((nowIndex + 0.5) / slotCount * 100) + '%';
        bars.appendChild(mark);
      }
      bars.setAttribute('aria-label', tr('swx_bars_label', nowKp == null ? '—' : formatKp(nowKp)));
    }

    var kpLine = document.getElementById('earth-aurora');
    if (kpLine && !delayed && nowKp != null) kpLine.textContent = formatKp(nowKp);

    var g = document.getElementById('swx-g');
    if (g) {
      var outlook = data && data.gScale && data.gScale.outlook;
      g.textContent = (!delayed && outlook && outlook.length)
        ? outlook.map(function (day) { return gLabel(day.scale); }).join(' · ')
        : '';
    }

    paintWind(data, delayed);
    renderChance();
  }

  function paintWind(data, delayed) {
    var wind = data && data.solarWind;
    var bz = document.getElementById('swx-bz');
    var speed = document.getElementById('swx-speed');
    var density = document.getElementById('swx-density');
    var note = document.getElementById('swx-wind-note');
    if (bz) bz.textContent = wind && wind.bzGsm != null && !delayed ? num(wind.bzGsm, 1) + ' nT' : '—';
    if (speed) speed.textContent = wind && wind.speed != null && !delayed ? num(wind.speed, 0) + ' km/s' : '—';
    if (density) density.textContent = wind && wind.density != null && !delayed ? num(wind.density, 1) + ' /cm³' : '—';
    if (note) {
      var sampleOld = wind && wind.timeTag && ageMs(wind.timeTag) > DELAY_MS;
      note.hidden = delayed || !sampleOld;
      note.textContent = sampleOld ? tr('swx_wind_delayed') : '';
    }
  }

  function onWeather(body) {
    weather = body;
    weatherError = false;
    render();
  }

  function onWeatherError() {
    weatherError = true;
    render();
  }

  function onOval(body) {
    oval = body;
    renderChance();
  }

  function start() {
    if (!document.getElementById('space-weather')) return;
    poll('/api/space-weather', { onData: onWeather, onError: onWeatherError });
    poll('/api/aurora/oval', { intervalMs: 30 * 60 * 1000, onData: onOval, onError: function () { renderChance(); } });
    window.addEventListener(LOCATION_EVENT, function () { renderChance(); });
    window.addEventListener('storage', function (event) {
      var key = window.OrbitlyLocation ? OrbitlyLocation.STORAGE_KEY : 'orbitly.location';
      if (event.key === key) renderChance();
    });
    document.addEventListener('orbitly:snapshot', render);
    document.addEventListener('orbitly:translated', render);
    render();
  }

  window.OrbitlyFeeds = {
    poll: poll,
    updatedAgo: updatedAgo,
    chanceAt: chanceAt,
    start: start
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();

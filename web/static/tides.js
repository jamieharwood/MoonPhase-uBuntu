/* Earth–Moon tides card.
 *
 * The curve, distances and phase dates come from GET /api/tides
 * (equilibrium tide on the lunar ephemeris). This file only draws them.
 * Play, pause and the scrubber move through that calculated month.
 * A saved location gets the equilibrium high and low for the scrubbed instant.
 * The clock times follow longitude; latitude only scales the semidiurnal range.
 */
(function () {
  'use strict';

  var MEAN_MOON_KM = 384400;
  var PERIGEE_BELOW_KM = 370000;
  var APOGEE_ABOVE_KM = 400000;
  var REGIME_THRESHOLD = 0.5;
  var MONTH_MS = 28000;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  function regimeOf(score) {
    if (score > REGIME_THRESHOLD) return 'spring';
    if (score < -REGIME_THRESHOLD) return 'neap';
    return 'moderate';
  }

  function alignmentOf(score) {
    if (score > REGIME_THRESHOLD) return 'syzygy';
    if (score < -REGIME_THRESHOLD) return 'quadrature';
    return 'intermediate';
  }

  /** Same bounds as TidalMechanics.phaseKey. */
  function phaseKey(elongationDeg) {
    var e = ((elongationDeg % 360) + 360) % 360;
    if (e < 22.5 || e >= 337.5) return 'phase_new_moon';
    if (e < 67.5) return 'phase_waxing_crescent';
    if (e < 112.5) return 'phase_first_quarter';
    if (e < 157.5) return 'phase_waxing_gibbous';
    if (e < 202.5) return 'phase_full_moon';
    if (e < 247.5) return 'phase_waning_gibbous';
    if (e < 292.5) return 'phase_last_quarter';
    return 'phase_waning_crescent';
  }

  function distanceClass(km) {
    if (km < PERIGEE_BELOW_KM) return 'perigee';
    if (km > APOGEE_ABOVE_KM) return 'apogee';
    return 'mean';
  }

  function lerpAngle(a, b, t) {
    if (!isFinite(a) || !isFinite(b)) return NaN;
    var d = b - a;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return (a + d * t + 360) % 360;
  }

  function normalizeDeg(deg) {
    return ((deg % 360) + 360) % 360;
  }

  /**
   * Greenwich mean sidereal time in degrees. Same polynomial as
   * TidalMechanics.greenwichSiderealDeg — keep the coefficients together.
   */
  function gmstDeg(epochMillis) {
    var jd = epochMillis / 86400000 + 2440587.5;
    var t = (jd - 2451545.0) / 36525;
    return normalizeDeg(280.46061837
      + 360.98564736629 * (jd - 2451545.0)
      + 0.000387933 * t * t
      - (t * t * t) / 38710000);
  }

  /** East longitude of the meridian the Moon is on. */
  function sublunarLongitudeDeg(moonLongitudeDeg, epochMillis) {
    return normalizeDeg(moonLongitudeDeg - gmstDeg(epochMillis));
  }

  /** 0° and 180° are the lunar bulges; 90° and 270° are the lows between them. */
  function lunarHourAngleDeg(longitudeDeg, moonLongitudeDeg, epochMillis) {
    return normalizeDeg(longitudeDeg - sublunarLongitudeDeg(moonLongitudeDeg, epochMillis));
  }

  /** Diagram angle counterclockwise from the Sun. Hour angle 0 faces the Moon. */
  function markerAngleDeg(elongationDeg, hourAngleDeg) {
    return normalizeDeg(elongationDeg + hourAngleDeg);
  }

  /** Diagram angle of the prime meridian, counterclockwise from the Sun. */
  function greenwichAngleDeg(sunLongitudeDeg, epochMillis) {
    return normalizeDeg(gmstDeg(epochMillis) - sunLongitudeDeg);
  }

  /**
   * Unit vector from the moon toward the drawn sun, in diagram space
   * (x right, y down). elongationDeg is counterclockwise from the sun,
   * the same angle the orbit uses. The lit limb faces this way at every
   * phase, including while the reader scrubs the date.
   */
  function litLimbTowardSun(elongationDeg, moonOrbit, sunX, sunY) {
    var theta = elongationDeg * Math.PI / 180;
    var mx = moonOrbit * Math.cos(theta);
    var my = -moonOrbit * Math.sin(theta);
    var dx = sunX - mx;
    var dy = sunY - my;
    var len = Math.hypot(dx, dy);
    if (len < 1e-6) return { x: 1, y: 0 };
    return { x: dx / len, y: dy / len };
  }

  var NEAR_TIDE = Math.cos(Math.PI / 4);
  /** Degrees of lunar hour angle per hour: sidereal spin minus the Moon's mean motion. */
  var HOUR_ANGLE_DEG_PER_HOUR = (360.98564736629 - 360 / 27.321661) / 24;

  /** high, low, rising, or falling. Near an extremum within 22.5° of hour angle. */
  function localTideState(hourAngleDeg) {
    var rad = 2 * normalizeDeg(hourAngleDeg) * Math.PI / 180;
    var level = Math.cos(rad);
    // 1e-9 keeps the 22.5° boundary inclusive when cos(45°) is not exact.
    if (level >= NEAR_TIDE - 1e-9) return 'high';
    if (level <= -NEAR_TIDE + 1e-9) return 'low';
    return Math.sin(rad) < 0 ? 'rising' : 'falling';
  }

  function forwardDeg(from, to) {
    return normalizeDeg(to - from);
  }

  /** Next bulge the hour angle is heading toward: { kind: 'high'|'low', hours }. */
  function nextTideExtremum(hourAngleDeg) {
    var state = localTideState(hourAngleDeg);
    var towardHigh = state === 'low' || state === 'rising';
    var targets = towardHigh ? [0, 180] : [90, 270];
    var best = 360;
    for (var i = 0; i < targets.length; i++) {
      var delta = forwardDeg(hourAngleDeg, targets[i]);
      if (delta < best) best = delta;
    }
    return { kind: towardHigh ? 'high' : 'low', hours: best / HOUR_ANGLE_DEG_PER_HOUR };
  }

  /** −1 at low water, +1 at high water. */
  function relativeLevel(hourAngleDeg) {
    return Math.cos(2 * normalizeDeg(hourAngleDeg) * Math.PI / 180);
  }

  /** 0 at low water, 1 at high water. */
  function relativeHeight(hourAngleDeg) {
    return (relativeLevel(hourAngleDeg) + 1) / 2;
  }

  /** Semidiurnal equilibrium range, cos²(latitude). 1 at the equator, 0 at the poles. */
  function semidiurnalFactor(latitudeDeg) {
    var c = Math.cos(latitudeDeg * Math.PI / 180);
    return c * c;
  }

  /**
   * Hours until targetDeg. strictFuture skips an angle we are already on,
   * so the next high after a high is the following bulge.
   */
  function hoursUntilAngle(hourAngleDeg, targetDeg, strictFuture) {
    var delta = forwardDeg(hourAngleDeg, targetDeg);
    if (strictFuture && delta < 1e-4) delta = 360;
    return delta / HOUR_ANGLE_DEG_PER_HOUR;
  }

  /** Next high and next low strictly after this hour angle, in hours. */
  function nextHighAndLow(hourAngleDeg) {
    return {
      highHours: Math.min(
        hoursUntilAngle(hourAngleDeg, 0, true),
        hoursUntilAngle(hourAngleDeg, 180, true)),
      lowHours: Math.min(
        hoursUntilAngle(hourAngleDeg, 90, true),
        hoursUntilAngle(hourAngleDeg, 270, true))
    };
  }

  function resolvedZone(timeZone) {
    if (timeZone) return timeZone;
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch (e) {
      return 'UTC';
    }
  }

  function zonedParts(ms, timeZone) {
    var fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    var bag = { year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
    fmt.formatToParts(new Date(ms)).forEach(function (part) {
      if (Object.prototype.hasOwnProperty.call(bag, part.type)) bag[part.type] = Number(part.value);
    });
    if (bag.hour === 24) bag.hour = 0;
    return bag;
  }

  function zoneOffsetMs(ms, timeZone) {
    var p = zonedParts(ms, timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  }

  /** [start, end) of the civil day containing epochMillis, in milliseconds. */
  function localDayBounds(epochMillis, timeZone) {
    var zone = resolvedZone(timeZone);
    try {
      return dayBoundsIn(epochMillis, zone);
    } catch (e) {
      return dayBoundsIn(epochMillis, 'UTC');
    }
  }

  function dayBoundsIn(epochMillis, zone) {
    var p = zonedParts(epochMillis, zone);
    var midnight = Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0);
    var start = midnight - zoneOffsetMs(midnight, zone);
    start = midnight - zoneOffsetMs(start, zone);
    var next = Date.UTC(p.year, p.month - 1, p.day + 1, 0, 0, 0);
    var end = next - zoneOffsetMs(next, zone);
    end = next - zoneOffsetMs(end, zone);
    return { start: start, end: end };
  }

  /**
   * Equilibrium highs and lows on the civil day of epochMillis.
   * Hour angle advances at the mean lunar rate. Not a harbour prediction.
   */
  function localDayTides(hourAngleDeg, epochMillis, timeZone) {
    var bounds = localDayBounds(epochMillis, timeZone);
    var period = 360 / HOUR_ANGLE_DEG_PER_HOUR;
    var events = [];
    function collect(kind, targets) {
      for (var i = 0; i < targets.length; i++) {
        var first = hoursUntilAngle(hourAngleDeg, targets[i], false);
        for (var k = -3; k <= 3; k++) {
          var hours = first + k * period;
          var ms = Math.round(epochMillis + hours * 3600000);
          if (ms >= bounds.start && ms < bounds.end) events.push({ kind: kind, epochMillis: ms });
        }
      }
    }
    collect('high', [0, 180]);
    collect('low', [90, 270]);
    events.sort(function (a, b) { return a.epochMillis - b.epochMillis; });
    var unique = [];
    for (var n = 0; n < events.length; n++) {
      var prev = unique[unique.length - 1];
      if (prev && events[n].kind === prev.kind && events[n].epochMillis - prev.epochMillis < 60000) continue;
      unique.push(events[n]);
    }
    var upcoming = nextHighAndLow(hourAngleDeg);
    return {
      start: bounds.start,
      end: bounds.end,
      hour: hourAngleDeg,
      epochMillis: epochMillis,
      events: unique,
      state: localTideState(hourAngleDeg),
      height: relativeHeight(hourAngleDeg),
      level: relativeLevel(hourAngleDeg),
      nextHighMillis: Math.round(epochMillis + upcoming.highHours * 3600000),
      nextLowMillis: Math.round(epochMillis + upcoming.lowHours * 3600000)
    };
  }

  /** Day's highs and lows, plus the next high or low when it falls on another date. */
  function tideList(day) {
    var events = day.events.map(function (event) {
      return { kind: event.kind, epochMillis: event.epochMillis, upcoming: false };
    });
    function ensure(kind, ms) {
      for (var i = 0; i < events.length; i++) {
        if (events[i].kind === kind && Math.abs(events[i].epochMillis - ms) < 120000) return;
      }
      events.push({ kind: kind, epochMillis: ms, upcoming: true });
    }
    ensure('high', day.nextHighMillis);
    ensure('low', day.nextLowMillis);
    events.sort(function (a, b) { return a.epochMillis - b.epochMillis; });
    return events;
  }

  /**
   * Slider clock in the user's locale and time zone.
   * Returns { date, time, text } with text like "Mon, 14 Dec 2026 · 18:30".
   */
  function formatSliderWhen(epochMillis, locale, timeZone) {
    if (!isFinite(epochMillis)) return { date: '', time: '', text: '' };
    var dateOpts = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };
    var timeOpts = { hour: '2-digit', minute: '2-digit' };
    if (timeZone) {
      dateOpts.timeZone = timeZone;
      timeOpts.timeZone = timeZone;
    }
    try {
      var date = new Date(epochMillis).toLocaleDateString(locale || undefined, dateOpts);
      var time = new Date(epochMillis).toLocaleTimeString(locale || undefined, timeOpts);
      return { date: date, time: time, text: date + ' · ' + time };
    } catch (e) {
      return { date: '', time: '', text: '' };
    }
  }

  /** Date, state and the day's tides for one scrubbed instant at a longitude. */
  function sliderReadout(epochMillis, longitudeDeg, moonLongitudeDeg, locale, timeZone) {
    var zone = resolvedZone(timeZone);
    var hour = lunarHourAngleDeg(longitudeDeg, moonLongitudeDeg, epochMillis);
    var day = localDayTides(hour, epochMillis, zone);
    return {
      when: formatSliderWhen(epochMillis, locale, zone),
      state: day.state,
      height: day.height,
      events: day.events,
      nextHighMillis: day.nextHighMillis,
      nextLowMillis: day.nextLowMillis,
      list: tideList(day)
    };
  }

  /**
   * Place label. A saved name wins; otherwise decimal degrees with hemisphere letters.
   * letters is { n, s, e, w }. formatNumber defaults to two decimal places.
   */
  function formatPlace(lat, lon, name, letters, formatNumber) {
    var trimmed = name == null ? '' : String(name).replace(/\s+/g, ' ').trim();
    if (trimmed) return trimmed.slice(0, 80);
    var fmt = formatNumber || function (n) { return Math.abs(n).toFixed(2); };
    return coordLabel(lat, letters.n, letters.s, fmt) + ', ' + coordLabel(lon, letters.e, letters.w, fmt);
  }

  function coordLabel(value, positive, negative, formatNumber) {
    var text = formatNumber(value) + '°';
    if (value > 0) return text + positive;
    if (value < 0) return text + negative;
    return text;
  }

  function nightOn() {
    return typeof document !== 'undefined' && document.documentElement &&
      document.documentElement.getAttribute('data-night') === 'on';
  }

  /**
   * Canvas inks. Day keeps the blue Earth, gold pin and theme colours.
   * Night is grey so the red filter stays dim: lunar and solar stay apart
   * by brightness, and the ocean is no longer blue.
   */
  function scenePalette(night) {
    if (night) {
      return {
        lunar: '#d4d4d4',
        solar: '#8f8f8f',
        moon: '#c8c8c8',
        muted: '#8a8a8a',
        text: '#d0d0d0',
        ocean0: '#6a6a6a',
        ocean1: '#3a3a3a',
        ocean2: '#101010',
        shine: 'rgba(200,200,200,0.12)',
        pin: '#d4d4d4',
        pinRing: '#161616',
        pinCore: '#8f8f8f',
        moonDisc: '#121212',
        bulgeBlur: 5
      };
    }
    return {
      ocean0: '#2f7dff',
      ocean1: '#0c3f86',
      ocean2: '#041018',
      shine: 'rgba(255,255,255,0.28)',
      pin: '#fff6d8',
      pinRing: '#1b1406',
      pinCore: '#ffb703',
      moonDisc: '#141820',
      bulgeBlur: 18
    };
  }

  var api = {
    regimeOf: regimeOf,
    alignmentOf: alignmentOf,
    phaseKey: phaseKey,
    distanceClass: distanceClass,
    lerpAngle: lerpAngle,
    gmstDeg: gmstDeg,
    sublunarLongitudeDeg: sublunarLongitudeDeg,
    lunarHourAngleDeg: lunarHourAngleDeg,
    markerAngleDeg: markerAngleDeg,
    greenwichAngleDeg: greenwichAngleDeg,
    litLimbTowardSun: litLimbTowardSun,
    localTideState: localTideState,
    nextTideExtremum: nextTideExtremum,
    formatPlace: formatPlace,
    scenePalette: scenePalette,
    relativeLevel: relativeLevel,
    relativeHeight: relativeHeight,
    semidiurnalFactor: semidiurnalFactor,
    nextHighAndLow: nextHighAndLow,
    localDayTides: localDayTides,
    tideList: tideList,
    formatSliderWhen: formatSliderWhen,
    sliderReadout: sliderReadout,
    hourAngleDegPerHour: HOUR_ANGLE_DEG_PER_HOUR
  };
  if (typeof window !== 'undefined') window.OrbitlyTides = api;
  if (typeof document === 'undefined' || !document.querySelector) return;

  var STARS = [];
  for (var s = 0; s < 32; s++) STARS.push(star(s));

  function star(n) {
    return {
      x: frac(n * 12.9898),
      y: frac(n * 78.233),
      r: 0.4 + frac(n * 4.1) * 1.1,
      a: 0.25 + frac(n * 9.2) * 0.55
    };
  }

  function frac(n) {
    var x = Math.sin(n) * 43758.5453;
    return x - Math.floor(x);
  }

  function tr(key) {
    if (window.I18n && typeof I18n.t === 'function') return I18n.t.apply(I18n, arguments);
    return key;
  }

  function lang() {
    return window.I18n && I18n.lang ? I18n.lang : undefined;
  }

  var report = null;
  var fraction = 0;
  var playing = false;
  var raf = 0;
  var lastTs = 0;
  var chartKey = '';
  var placeCurveKey = '';
  var plot = null;
  var placePlot = null;
  var colors = null;

  var card, canvas, chart, scrub, playBtn, playLabel, playIcon, nowBtn, retryBtn;
  var regimeEl, indexEl, markerEl, barEl, whenEl, statusEl;
  var siderealEl, synodicEl, springEl, neapEl, distanceEl, phaseEl;
  var localBtn, placePanel, placeTitle, placeState, placeLevel, placeDay, placeTimes, placeCurve, placeSmall;

  function invalidateCharts() {
    chartKey = '';
    placeCurveKey = '';
  }

  function boot() {
    card = document.getElementById('card-tides');
    canvas = document.getElementById('tides-canvas');
    chart = document.getElementById('tides-chart');
    if (!card || !canvas || !chart) return;
    scrub = document.getElementById('tides-scrub');
    playBtn = document.getElementById('tides-play');
    playLabel = document.getElementById('tides-play-label');
    playIcon = document.getElementById('tides-play-icon');
    nowBtn = document.getElementById('tides-now');
    retryBtn = document.getElementById('tides-retry');
    regimeEl = document.getElementById('tides-regime');
    indexEl = document.getElementById('tides-index');
    markerEl = document.getElementById('tides-bar-marker');
    barEl = document.getElementById('tides-bar');
    whenEl = document.getElementById('tides-when');
    statusEl = document.getElementById('tides-status');
    siderealEl = document.getElementById('tides-sidereal');
    synodicEl = document.getElementById('tides-synodic');
    springEl = document.getElementById('tides-next-spring');
    neapEl = document.getElementById('tides-next-neap');
    distanceEl = document.getElementById('tides-distance');
    phaseEl = document.getElementById('tides-phase');
    localBtn = document.getElementById('tides-location');
    placePanel = document.getElementById('tides-place');
    placeTitle = document.getElementById('tides-place-title');
    placeState = document.getElementById('tides-place-state');
    placeLevel = document.getElementById('tides-place-level');
    placeDay = document.getElementById('tides-place-day');
    placeTimes = document.getElementById('tides-place-times');
    placeCurve = document.getElementById('tides-place-curve');
    placeSmall = document.getElementById('tides-place-small');

    if (playBtn) playBtn.addEventListener('click', function () { setPlaying(!playing); });
    if (localBtn) localBtn.addEventListener('click', openLocationSettings);
    if (nowBtn) nowBtn.addEventListener('click', goNow);
    if (retryBtn) retryBtn.addEventListener('click', function () { load(true); });
    if (scrub) {
      scrub.addEventListener('pointerdown', function () { setPlaying(false); });
      scrub.addEventListener('input', function () {
        fraction = clamp(Number(scrub.value) / 1000, 0, 1);
        paint();
      });
    }
    document.addEventListener('orbitly:translated', onTranslate);
    window.addEventListener('orbitly:location-changed', function () { paint(); });
    document.addEventListener('orbitly:card-layout', function () {
      invalidateCharts();
      paint();
      startLoop();
    });
    document.addEventListener('orbitly:night', function () {
      invalidateCharts();
      paint();
    });
    if (window.MutationObserver && document.documentElement) {
      var themeWatch = new MutationObserver(function () {
        invalidateCharts();
        paint();
      });
      themeWatch.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme']
      });
    }
    document.addEventListener('visibilitychange', onVisible);
    if (window.ResizeObserver) {
      var observer = new ResizeObserver(function () {
        invalidateCharts();
        paint();
      });
      observer.observe(canvas.parentNode || canvas);
      observer.observe(chart);
      if (placeCurve) observer.observe(placeCurve);
    }
    window.addEventListener('resize', function () { invalidateCharts(); paint(); });
    setStatus('waiting');
    paint();
    load(true);
    startLoop();
  }

  function onVisible() {
    if (document.hidden) {
      stopLoop();
      return;
    }
    if (report && !playing && ageMs() > 20 * 60 * 1000) load(false);
    startLoop();
  }

  function onTranslate() {
    invalidateCharts();
    syncPlayButton();
    paint();
  }

  function ageMs() {
    var then = Date.parse(report && report.calculatedAt);
    if (!isFinite(then)) return Infinity;
    return Date.now() - then;
  }

  function load(snap) {
    if (!report) setStatus('waiting');
    fetch('/api/tides', { headers: { Accept: 'application/json' } })
      .then(function (res) {
        if (!res.ok) throw new Error(String(res.status));
        return res.json();
      })
      .then(function (body) {
        if (!body || !Array.isArray(body.samples) || body.samples.length < 2) throw new Error('shape');
        report = body;
        if (snap || !playing) fraction = clamp(Number(body.nowFraction) || 0, 0, 1);
        invalidateCharts();
        setStatus('ready');
        document.dispatchEvent(new CustomEvent('orbitly:feed', {
          detail: { url: '/api/tides', body: body }
        }));
        paint();
      })
      .catch(function () {
        setStatus('error');
      });
  }

  function setStatus(mode) {
    if (!statusEl) return;
    var waiting = mode === 'waiting';
    var error = mode === 'error';
    statusEl.hidden = mode === 'ready';
    statusEl.textContent = error ? tr('tides_error') : tr('tides_waiting');
    if (retryBtn) retryBtn.hidden = !error;
    card.classList.toggle('is-tides-waiting', waiting && !report);
  }

  function setPlaying(next) {
    if (next && !report) return;
    playing = next;
    syncPlayButton();
    if (playing) startLoop();
  }

  function syncPlayButton() {
    if (!playBtn) return;
    playBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    var key = playing ? 'tides_pause' : 'tides_play';
    var text = tr(key);
    playBtn.setAttribute('aria-label', text);
    if (playLabel) playLabel.textContent = text;
    if (playIcon) playIcon.textContent = playing ? '❚❚' : '▶';
  }

  function goNow() {
    setPlaying(false);
    if (!report || ageMs() > 15 * 60 * 1000) {
      load(true);
      return;
    }
    fraction = clamp(Number(report.nowFraction) || 0, 0, 1);
    paint();
  }

  function hiddenCard() {
    return !card || card.hidden || card.classList.contains('is-layout-hidden');
  }

  function startLoop() {
    if (raf || document.hidden || hiddenCard() || !playing) return;
    lastTs = 0;
    raf = window.requestAnimationFrame(frame);
  }

  function stopLoop() {
    if (!raf) return;
    window.cancelAnimationFrame(raf);
    raf = 0;
    lastTs = 0;
  }

  function frame(ts) {
    raf = 0;
    if (document.hidden || hiddenCard() || !playing) return;
    var dt = lastTs ? Math.min(50, ts - lastTs) : 16;
    lastTs = ts;
    fraction += dt / MONTH_MS;
    if (fraction >= 1) fraction -= 1;
    paint();
    raf = window.requestAnimationFrame(frame);
  }

  function readLocation() {
    if (!window.OrbitlyLocation || typeof OrbitlyLocation.get !== 'function') return null;
    var loc = OrbitlyLocation.get();
    if (!loc || !isFinite(loc.lat) || !isFinite(loc.lon)) return null;
    return loc;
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

  function hemiLetters() {
    return {
      n: tr('tides_hem_n'),
      s: tr('tides_hem_s'),
      e: tr('tides_hem_e'),
      w: tr('tides_hem_w')
    };
  }

  function placeLabel(loc) {
    var fmt = function (n) {
      try {
        return Math.abs(n).toLocaleString(lang(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      } catch (e) {
        return Math.abs(n).toFixed(2);
      }
    };
    return formatPlace(loc.lat, loc.lon, loc.name, hemiLetters(), fmt);
  }

  function sampleAt(f) {
    var samples = report.samples;
    var x = clamp(f, 0, 1) * (samples.length - 1);
    var i = Math.floor(x);
    var j = Math.min(samples.length - 1, i + 1);
    var t = x - i;
    var a = samples[i];
    var b = samples[j];
    var elong = lerpAngle(a.elongationDeg, b.elongationDeg, t);
    var score = Math.cos(2 * elong * Math.PI / 180);
    return {
      elongationDeg: elong,
      moonDistanceKm: mix(a.moonDistanceKm, b.moonDistanceKm, t),
      illuminated: mix(a.illuminated, b.illuminated, t),
      lunarForce: mix(a.lunarForce, b.lunarForce, t),
      solarForce: mix(a.solarForce, b.solarForce, t),
      amplitude: mix(a.amplitude, b.amplitude, t),
      alignmentScore: score,
      regime: regimeOf(score),
      alignment: alignmentOf(score),
      phaseKey: phaseKey(elong),
      distanceClass: distanceClass(mix(a.moonDistanceKm, b.moonDistanceKm, t)),
      epochMillis: mix(a.epochMillis, b.epochMillis, t),
      moonLongitudeDeg: lerpAngle(a.moonLongitudeDeg, b.moonLongitudeDeg, t),
      sunLongitudeDeg: lerpAngle(a.sunLongitudeDeg, b.sunLongitudeDeg, t)
    };
  }

  function placeAt(sample, loc) {
    if (!sample || !loc || !isFinite(sample.moonLongitudeDeg) || !isFinite(sample.sunLongitudeDeg)) return null;
    var hour = lunarHourAngleDeg(loc.lon, sample.moonLongitudeDeg, sample.epochMillis);
    return {
      hour: hour,
      marker: markerAngleDeg(sample.elongationDeg, hour),
      state: localTideState(hour),
      next: nextTideExtremum(hour)
    };
  }

  function paint() {
    readColors();
    drawScene();
    drawChart();
    writeReadouts();
  }

  function readColors() {
    var ink = scenePalette(nightOn());
    if (nightOn()) {
      colors = ink;
      return;
    }
    var style = getComputedStyle(document.documentElement);
    function pick(name, fallback) {
      var v = style.getPropertyValue(name);
      return (v && v.trim()) || fallback;
    }
    colors = {
      lunar: pick('--text-glow', '#00d4ff'),
      solar: pick('--tide-solar', '#ff4fd8'),
      moon: pick('--moon-color', '#f0e68c'),
      muted: pick('--text-secondary', '#7aa8cc'),
      text: pick('--text-primary', '#c8dff0'),
      ocean0: ink.ocean0,
      ocean1: ink.ocean1,
      ocean2: ink.ocean2,
      shine: ink.shine,
      pin: ink.pin,
      pinRing: ink.pinRing,
      pinCore: ink.pinCore,
      moonDisc: ink.moonDisc,
      bulgeBlur: ink.bulgeBlur
    };
  }

  function drawScene() {
    var box = fitCanvas(canvas);
    if (!box) return;
    var ctx = box.ctx;
    var w = box.w;
    var h = box.h;
    ctx.clearRect(0, 0, w, h);
    STARS.forEach(function (item) {
      ctx.globalAlpha = item.a;
      ctx.fillStyle = colors.muted;
      ctx.beginPath();
      ctx.arc(item.x * w, item.y * h, item.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    var sample = report ? sampleAt(fraction) : idleSample();
    var here = readLocation();
    var place = placeAt(sample, here);
    var margin = 16;
    var sunPad = 26;
    var orbitR = Math.min((w - margin * 2 - sunPad) / 2.2, (h - margin * 2) / 2.15);
    if (orbitR < 36) orbitR = Math.min(w, h) * 0.28;
    var earthR = orbitR * 0.36;
    var moonR = Math.max(5, earthR * 0.28);
    var cx = w * 0.48;
    var cy = h * 0.5;
    var theta = sample.elongationDeg * Math.PI / 180;
    var distScale = clamp(sample.moonDistanceKm / MEAN_MOON_KM, 0.9, 1.12);
    var moonOrbit = orbitR * distScale;
    var maxOrbit = Math.min(cx - moonR - 6, w - cx - moonR - 8, cy - moonR - 6, h - cy - moonR - 6);
    if (moonOrbit > maxOrbit) moonOrbit = maxOrbit;

    var sunX = Math.min(w - 14, cx + orbitR + moonR + 18);
    var sunY = cy;
    drawOrbit(ctx, cx, cy, orbitR);
    drawSun(ctx, cx, cy, earthR, sunX, sunY);
    drawBulge(ctx, cx, cy, earthR, -theta, sample.lunarForce, 0.2, colors.lunar, 0.55);
    drawBulge(ctx, cx, cy, earthR, 0, sample.solarForce, 0.34, colors.solar, 0.7);
    var greenwich = isFinite(sample.sunLongitudeDeg) && isFinite(sample.epochMillis)
      ? greenwichAngleDeg(sample.sunLongitudeDeg, sample.epochMillis) : 0;
    drawEarth(ctx, cx, cy, earthR * 0.92, greenwich);
    if (place) drawPlace(ctx, cx, cy, earthR * 0.92, place.marker);
    drawPull(ctx, cx, cy, theta, moonOrbit, earthR, moonR, sample.lunarForce);
    if (sample.alignment === 'quadrature') drawRightAngle(ctx, cx, cy, earthR, -theta);
    var moonX = cx + moonOrbit * Math.cos(theta);
    var moonY = cy - moonOrbit * Math.sin(theta);
    var sunward = litLimbTowardSun(sample.elongationDeg, moonOrbit, sunX - cx, sunY - cy);
    var limbAngle = Math.atan2(sunward.y, sunward.x);
    drawMoon(ctx, moonX, moonY, moonR, sample.elongationDeg / 360, limbAngle);

    if (!playing) {
      if (report && place) {
        canvas.setAttribute('aria-label', tr('tides_canvas_at',
          tr('tides_regime_' + sample.regime), tr('tides_align_' + sample.alignment),
          tr(sample.phaseKey), sample.moonDistanceKm,
          placeLabel(here), tr('tides_local_' + place.state)));
      } else if (report) {
        canvas.setAttribute('aria-label', tr('tides_canvas',
          tr('tides_regime_' + sample.regime), tr('tides_align_' + sample.alignment),
          tr(sample.phaseKey), sample.moonDistanceKm));
      } else {
        canvas.setAttribute('aria-label', tr('tides_canvas_idle'));
      }
    }
  }

  function idleSample() {
    return {
      elongationDeg: 42,
      moonDistanceKm: MEAN_MOON_KM,
      lunarForce: 1,
      solarForce: 0.46,
      alignment: 'intermediate'
    };
  }

  function drawOrbit(ctx, cx, cy, orbitR) {
    ctx.save();
    ctx.strokeStyle = colors.muted;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.arc(cx, cy, orbitR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawSun(ctx, cx, cy, earthR, sunX, sunY) {
    var x = sunX;
    var y = sunY;
    ctx.save();
    ctx.strokeStyle = colors.solar;
    ctx.fillStyle = colors.solar;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.moveTo(cx + earthR, y);
    ctx.lineTo(x - 9, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, Math.PI * 2);
    ctx.fill();
    for (var i = 0; i < 8; i++) {
      var a = i * Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8);
      ctx.lineTo(x + Math.cos(a) * 12, y + Math.sin(a) * 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawBulge(ctx, cx, cy, radius, rotation, force, gain, color, alpha) {
    var stretch = 1 + gain * force;
    var squash = 1 / Math.sqrt(stretch);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.scale(stretch, squash);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha * 0.55;
    ctx.shadowColor = color;
    ctx.shadowBlur = colors && colors.bulgeBlur ? colors.bulgeBlur : 18;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.restore();
  }

  function drawEarth(ctx, cx, cy, radius, greenwichDeg) {
    ctx.save();
    ctx.translate(cx, cy);
    var globe = ctx.createRadialGradient(-radius * 0.32, -radius * 0.38, radius * 0.15, 0, 0, radius);
    globe.addColorStop(0, colors.ocean0);
    globe.addColorStop(0.45, colors.ocean1);
    globe.addColorStop(1, colors.ocean2);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fillStyle = globe;
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = colors.lunar;
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 1;
    var g = (greenwichDeg || 0) * Math.PI / 180;
    var lon;
    for (lon = 0; lon < 180; lon += 30) {
      var a = g + lon * Math.PI / 180;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * radius, -Math.sin(a) * radius);
      ctx.lineTo(-Math.cos(a) * radius, Math.sin(a) * radius);
      ctx.stroke();
    }
    ctx.restore();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = colors.lunar;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.45, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
    var shine = ctx.createRadialGradient(-radius * 0.35, -radius * 0.4, 0, -radius * 0.2, -radius * 0.3, radius);
    shine.addColorStop(0, colors.shine);
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = shine;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPlace(ctx, cx, cy, radius, angleDeg) {
    var a = angleDeg * Math.PI / 180;
    var ux = Math.cos(a);
    var uy = -Math.sin(a);
    var head = radius + 2;
    ctx.save();
    ctx.strokeStyle = colors.pin;
    ctx.fillStyle = colors.pin;
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx + ux * radius * 0.78, cy + uy * radius * 0.78);
    ctx.lineTo(cx + ux * head, cy + uy * head);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + ux * head, cy + uy * head, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.pinRing;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + ux * head, cy + uy * head, 1.4, 0, Math.PI * 2);
    ctx.fillStyle = colors.pinCore;
    ctx.fill();
    ctx.restore();
  }

  function drawPull(ctx, cx, cy, theta, moonOrbit, earthR, moonR, force) {
    var mx = cx + moonOrbit * Math.cos(theta);
    var my = cy - moonOrbit * Math.sin(theta);
    var ux = Math.cos(theta);
    var uy = -Math.sin(theta);
    var fromX = cx + ux * (earthR + 4);
    var fromY = cy + uy * (earthR + 4);
    var toX = mx - ux * (moonR + 5);
    var toY = my - uy * (moonR + 5);
    ctx.save();
    ctx.strokeStyle = colors.lunar;
    ctx.fillStyle = colors.lunar;
    ctx.globalAlpha = 0.35 + 0.4 * clamp(force - 0.7, 0, 1);
    ctx.lineWidth = 1.25;
    arrow(ctx, fromX, fromY, fromX + (toX - fromX) * 0.62, fromY + (toY - fromY) * 0.62);
    ctx.restore();
  }

  function drawRightAngle(ctx, cx, cy, earthR, rotation) {
    var s = earthR * 0.28;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.strokeStyle = colors.solar;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(s, 0);
    ctx.lineTo(s, -s);
    ctx.lineTo(0, -s);
    ctx.stroke();
    ctx.restore();
  }

  function arrow(ctx, x0, y0, x1, y1) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    var ang = Math.atan2(y1 - y0, x1 - x0);
    var len = 7;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 - len * Math.cos(ang - 0.45), y1 - len * Math.sin(ang - 0.45));
    ctx.lineTo(x1 - len * Math.cos(ang + 0.45), y1 - len * Math.sin(ang + 0.45));
    ctx.closePath();
    ctx.fill();
  }

  /**
   * Overhead view of the disc. phase 0 and 1 are new, 0.5 is full.
   * limbAngle is the canvas angle of the sun from this moon (0 = to the right).
   * The lit limb is drawn on local +x, then turned to face that sun.
   * How full the disc is still follows the phase.
   */
  function drawMoon(ctx, x, y, r, phase, limbAngle) {
    var p = ((phase % 1) + 1) % 1;
    var illum = (1 - Math.cos(p * 2 * Math.PI)) / 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(limbAngle);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = colors.moonDisc;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.moon;
    ctx.stroke();
    if (illum > 0.985) {
      ctx.fillStyle = colors.moon;
      ctx.fill();
      ctx.restore();
      return;
    }
    if (illum < 0.015) {
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();
    var limb = Math.cos(p * 2 * Math.PI);
    ctx.fillStyle = colors.moon;
    ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
    var rx = Math.max(0.4, Math.abs(limb) * r);
    ctx.ellipse(0, 0, rx, r, 0, Math.PI / 2, -Math.PI / 2, limb > 0);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  function drawChart() {
    if (!chart) return;
    var w = Math.max(10, chart.clientWidth || 0);
    var h = Math.max(10, chart.clientHeight || 0);
    var stamp = report ? report.calculatedAt : 'idle';
    var key = stamp + '@' + w + 'x' + h + ':' + (lang() || '') + (nightOn() ? ':night' : '');
    if (key !== chartKey) {
      chartKey = key;
      buildChart(w, h);
    }
    placePlayhead();
  }

  function buildChart(w, h) {
    while (chart.firstChild) chart.removeChild(chart.firstChild);
    chart.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    chart.setAttribute('aria-label', tr('tides_chart'));
    var padL = 4;
    var padR = 4;
    var labeled = h >= 96;
    var padT = labeled ? 18 : 8;
    var padB = labeled ? 26 : 16;
    var plotW = Math.max(1, w - padL - padR);
    var plotH = Math.max(1, h - padT - padB);
    plot = { padL: padL, padT: padT, plotW: plotW, plotH: plotH, lo: 0.4, hi: 1.6, n: 2 };

    if (!report) {
      var idle = svgEl('line', {
        x1: padL, x2: padL + plotW, y1: h / 2, y2: h / 2,
        stroke: colors.muted, 'stroke-dasharray': '3 4', 'stroke-width': '1'
      });
      chart.appendChild(idle);
      return;
    }

    var samples = report.samples;
    var lo = Infinity;
    var hi = -Infinity;
    samples.forEach(function (sample) {
      if (sample.amplitude < lo) lo = sample.amplitude;
      if (sample.amplitude > hi) hi = sample.amplitude;
    });
    var pad = (hi - lo) * 0.12 || 0.1;
    lo -= pad;
    hi += pad;
    plot = { padL: padL, padT: padT, plotW: plotW, plotH: plotH, lo: lo, hi: hi, n: samples.length };

    function xAt(i) { return padL + (samples.length === 1 ? 0 : i / (samples.length - 1)) * plotW; }
    function yAt(a) { return padT + (1 - (a - lo) / (hi - lo)) * plotH; }

    var line = '';
    var area = '';
    samples.forEach(function (sample, i) {
      var x = xAt(i);
      var y = yAt(sample.amplitude);
      line += (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2) + ' ';
      area += (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2) + ' ';
    });
    area += 'L' + xAt(samples.length - 1).toFixed(2) + ' ' + (padT + plotH).toFixed(2);
    area += 'L' + xAt(0).toFixed(2) + ' ' + (padT + plotH).toFixed(2) + 'Z';

    chart.appendChild(svgEl('path', { d: area, fill: colors.lunar, opacity: '0.16' }));
    if (1 >= lo && 1 <= hi) {
      var y1 = yAt(1);
      chart.appendChild(svgEl('line', {
        x1: padL, x2: padL + plotW, y1: y1, y2: y1,
        stroke: colors.muted, 'stroke-dasharray': '2 4', 'stroke-width': '1', opacity: '0.7'
      }));
    }
    chart.appendChild(svgEl('path', {
      d: line, fill: 'none', stroke: colors.lunar, 'stroke-width': '1.75',
      'stroke-linejoin': 'round', 'stroke-linecap': 'round'
    }));

    var peakI = -1;
    var troughI = -1;
    samples.forEach(function (sample, i) {
      if (i === 0 || i === samples.length - 1) return;
      var prev = samples[i - 1].amplitude;
      var next = samples[i + 1].amplitude;
      var peak = sample.regime === 'spring' && sample.amplitude >= prev && sample.amplitude >= next;
      var trough = sample.regime === 'neap' && sample.amplitude <= prev && sample.amplitude <= next;
      if (peak && (peakI < 0 || sample.amplitude > samples[peakI].amplitude)) peakI = i;
      if (trough && (troughI < 0 || sample.amplitude < samples[troughI].amplitude)) troughI = i;
      if (!peak && !trough) return;
      var dot = svgEl('circle', {
        cx: xAt(i), cy: yAt(sample.amplitude), r: peak ? 2.6 : 2.2,
        fill: peak ? colors.lunar : colors.solar
      });
      var title = document.createElementNS(SVG_NS, 'title');
      title.textContent = tr(peak ? 'tides_legend_spring' : 'tides_legend_neap') + ' · ' + tr(sample.phaseKey);
      dot.appendChild(title);
      chart.appendChild(dot);
    });
    if (labeled) {
      if (peakI >= 0) chartCue(xAt(peakI), 12, tr('tides_legend_spring'), colors.lunar);
      if (troughI >= 0) chartCue(xAt(troughI), h - 14, tr('tides_legend_neap'), colors.solar);
    }

    [0, samples.length - 1].forEach(function (i) {
      var label = document.createElementNS(SVG_NS, 'text');
      label.setAttribute('x', i === 0 ? padL : padL + plotW);
      label.setAttribute('y', h - 3);
      label.setAttribute('fill', colors.muted);
      label.setAttribute('font-size', '9');
      label.setAttribute('font-family', 'Courier New, Courier, monospace');
      label.setAttribute('text-anchor', i === 0 ? 'start' : 'end');
      label.textContent = shortDate(samples[i].epochMillis);
      chart.appendChild(label);
    });

    var head = svgEl('line', {
      id: 'tides-playhead',
      y1: padT, y2: padT + plotH,
      stroke: colors.text, 'stroke-width': '1.25'
    });
    chart.appendChild(head);
    chart.appendChild(svgEl('circle', {
      id: 'tides-playdot', r: '3.2', fill: colors.text, stroke: colors.lunar, 'stroke-width': '1'
    }));
  }

  function chartCue(x, y, text, fill) {
    var label = document.createElementNS(SVG_NS, 'text');
    var left = x < 36;
    var right = plot && x > plot.padL + plot.plotW - 36;
    label.setAttribute('x', x);
    label.setAttribute('y', Math.max(9, y));
    label.setAttribute('fill', fill);
    label.setAttribute('font-size', '9');
    label.setAttribute('font-family', 'Courier New, Courier, monospace');
    label.setAttribute('text-anchor', left ? 'start' : right ? 'end' : 'middle');
    label.textContent = text;
    chart.appendChild(label);
  }

  function placePlayhead() {
    if (!plot || !report) return;
    var head = chart.querySelector('#tides-playhead');
    var dot = chart.querySelector('#tides-playdot');
    if (!head || !dot) return;
    var sample = sampleAt(fraction);
    var x = plot.padL + fraction * plot.plotW;
    var y = plot.padT + (1 - (sample.amplitude - plot.lo) / (plot.hi - plot.lo)) * plot.plotH;
    head.setAttribute('x1', x);
    head.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', y);
  }

  function atNow() {
    if (!report) return false;
    return Math.abs(fraction - (Number(report.nowFraction) || 0)) <= 0.0015;
  }

  function writeReadouts() {
    if (scrub && document.activeElement !== scrub) scrub.value = String(Math.round(fraction * 1000));
    var sample = report ? sampleAt(fraction) : null;
    writeLocal(sample);
    if (nowBtn) nowBtn.classList.toggle('is-return', !!sample && !atNow());
    if (!sample) return;
    if (regimeEl) {
      regimeEl.textContent = tr('tides_regime_' + sample.regime) + ' · ' + tr('tides_align_' + sample.alignment);
      regimeEl.setAttribute('data-regime', sample.regime);
    }
    if (indexEl) indexEl.textContent = tr('tides_force', sample.amplitude);
    if (markerEl) markerEl.style.left = ((sample.alignmentScore + 1) / 2 * 100) + '%';
    if (barEl) barEl.setAttribute('aria-label', tr('tides_bar', tr('tides_align_' + sample.alignment)));
    var when = formatSliderWhen(sample.epochMillis, lang());
    var whenText = when.text;
    if (whenText && atNow()) whenText = whenText + ' · ' + tr('tides_now');
    if (whenEl) whenEl.textContent = whenText;
    if (scrub) scrub.setAttribute('aria-valuetext', whenText);
    if (siderealEl) siderealEl.textContent = tr('tides_days', report.siderealDays);
    if (synodicEl) synodicEl.textContent = tr('tides_days', report.synodicDays);
    if (springEl) springEl.textContent = day(report.nextSpring);
    if (neapEl) neapEl.textContent = day(report.nextNeap);
    if (phaseEl) phaseEl.textContent = tr(sample.phaseKey);
    if (distanceEl) {
      var word = sample.distanceClass === 'perigee' ? tr('tides_perigee')
        : sample.distanceClass === 'apogee' ? tr('tides_apogee') : tr('tides_mean');
      writeDistance(tr('tides_km', sample.moonDistanceKm), word);
    }
  }

  function writeDistance(km, word) {
    while (distanceEl.firstChild) distanceEl.removeChild(distanceEl.firstChild);
    var kmEl = document.createElement('span');
    kmEl.className = 'tides-distance-km';
    kmEl.textContent = km;
    var wordEl = document.createElement('span');
    wordEl.className = 'tides-distance-word';
    wordEl.textContent = word;
    distanceEl.appendChild(kmEl);
    distanceEl.appendChild(wordEl);
  }

  function writeLocal(sample) {
    if (!localBtn || !placePanel) return;
    var loc = readLocation();
    if (!loc) {
      localBtn.hidden = false;
      placePanel.hidden = true;
      drawPlaceCurve(null);
      return;
    }
    localBtn.hidden = true;
    placePanel.hidden = false;
    var place = placeLabel(loc);
    if (placeTitle) placeTitle.textContent = tr('tides_place_for', place);
    if (placeSmall) placeSmall.hidden = !(semidiurnalFactor(loc.lat) < 0.12);
    var at = sample && isFinite(sample.epochMillis) ? placeAt(sample, loc) : null;
    if (!at) {
      if (placeState) {
        placeState.textContent = '—';
        placeState.removeAttribute('data-state');
      }
      if (placeLevel) placeLevel.textContent = '';
      if (placeDay) placeDay.textContent = '';
      fillTimes([], 0);
      drawPlaceCurve(null);
      return;
    }
    var zone = resolvedZone();
    var tideDay = localDayTides(at.hour, sample.epochMillis, zone);
    var when = formatSliderWhen(sample.epochMillis, lang(), zone);
    if (placeState) {
      placeState.textContent = tr('tides_state_' + tideDay.state);
      placeState.setAttribute('data-state', tideDay.state);
    }
    if (placeLevel) placeLevel.textContent = tr('tides_place_level', tideDay.height * 100);
    if (placeDay) placeDay.textContent = when.date;
    if (placeTimes) placeTimes.setAttribute('aria-label', tr('tides_place_times'));
    fillTimes(tideList(tideDay), sample.epochMillis);
    if (placeCurve) {
      placeCurve.setAttribute('aria-label', tr('tides_place_curve', place, tr('tides_state_' + tideDay.state), when.text));
    }
    drawPlaceCurve(tideDay);
  }

  function fillTimes(events, nowMs) {
    if (!placeTimes) return;
    while (placeTimes.firstChild) placeTimes.removeChild(placeTimes.firstChild);
    var nextIndex = -1;
    for (var i = 0; i < events.length; i++) {
      if (events[i].epochMillis >= nowMs - 60 * 1000) {
        nextIndex = i;
        break;
      }
    }
    events.forEach(function (event, index) {
      var li = document.createElement('li');
      li.className = 'tides-place-time';
      if (Math.abs(event.epochMillis - nowMs) <= 25 * 60 * 1000) li.classList.add('is-current');
      else if (index === nextIndex) li.classList.add('is-next');
      if (event.upcoming) li.classList.add('is-upcoming');
      var kind = document.createElement('span');
      kind.className = 'tides-place-kind';
      kind.textContent = tr(event.kind === 'high' ? 'tides_place_high' : 'tides_place_low');
      var when = document.createElement('time');
      when.className = 'tides-place-clock';
      when.dateTime = new Date(event.epochMillis).toISOString();
      var clockLabel = formatSliderWhen(event.epochMillis, lang());
      when.textContent = event.upcoming ? clockLabel.text : clockLabel.time;
      li.appendChild(kind);
      li.appendChild(when);
      placeTimes.appendChild(li);
    });
  }

  function drawPlaceCurve(day) {
    if (!placeCurve || !colors) return;
    if (!day) {
      placeCurveKey = '';
      while (placeCurve.firstChild) placeCurve.removeChild(placeCurve.firstChild);
      placePlot = null;
      return;
    }
    var w = Math.max(10, placeCurve.clientWidth || 0);
    var h = Math.max(10, placeCurve.clientHeight || 0);
    if (w < 12 || h < 12) return;
    var key = w + 'x' + h + ':' + colors.lunar + ':' + colors.solar + ':' + colors.text + ':' + (nightOn() ? 'n' : 'd');
    if (key !== placeCurveKey) {
      placeCurveKey = key;
      buildPlaceCurve(w, h);
    }
    if (!placePlot) return;
    var span = Math.max(1, day.end - day.start);
    placePlot.start = day.start;
    placePlot.span = span;
    var d = '';
    var steps = 48;
    for (var i = 0; i <= steps; i++) {
      var t = day.start + span * i / steps;
      var hours = (t - day.epochMillis) / 3600000;
      var height = relativeHeight(day.hour + hours * HOUR_ANGLE_DEG_PER_HOUR);
      var x = placePlot.padL + (t - day.start) / span * placePlot.plotW;
      var y = placePlot.padT + (1 - height) * placePlot.plotH;
      d += (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2) + ' ';
    }
    var path = placeCurve.querySelector('#tides-place-path');
    if (path) path.setAttribute('d', d);
    var dots = placeCurve.querySelector('#tides-place-dots');
    if (dots) {
      while (dots.firstChild) dots.removeChild(dots.firstChild);
      day.events.forEach(function (event) {
        if (event.epochMillis < day.start || event.epochMillis >= day.end) return;
        var hours = (event.epochMillis - day.epochMillis) / 3600000;
        var height = relativeHeight(day.hour + hours * HOUR_ANGLE_DEG_PER_HOUR);
        var x = placePlot.padL + (event.epochMillis - day.start) / span * placePlot.plotW;
        var y = placePlot.padT + (1 - height) * placePlot.plotH;
        dots.appendChild(svgEl('circle', {
          cx: x.toFixed(2),
          cy: y.toFixed(2),
          r: '2.2',
          fill: event.kind === 'high' ? colors.lunar : colors.solar
        }));
      });
    }
    var head = placeCurve.querySelector('#tides-place-marker');
    var dot = placeCurve.querySelector('#tides-place-dot');
    if (!head || !dot) return;
    var mx = placePlot.padL + (day.epochMillis - day.start) / span * placePlot.plotW;
    var my = placePlot.padT + (1 - day.height) * placePlot.plotH;
    head.setAttribute('x1', mx);
    head.setAttribute('x2', mx);
    head.setAttribute('y1', placePlot.padT);
    head.setAttribute('y2', placePlot.padT + placePlot.plotH);
    dot.setAttribute('cx', mx);
    dot.setAttribute('cy', my);
  }

  function buildPlaceCurve(w, h) {
    while (placeCurve.firstChild) placeCurve.removeChild(placeCurve.firstChild);
    placeCurve.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    var padL = 2;
    var padR = 2;
    var padT = 8;
    var padB = 8;
    placePlot = {
      padL: padL,
      padT: padT,
      plotW: Math.max(1, w - padL - padR),
      plotH: Math.max(1, h - padT - padB),
      start: 0,
      span: 1
    };
    var mid = padT + placePlot.plotH / 2;
    placeCurve.appendChild(svgEl('line', {
      x1: padL, x2: padL + placePlot.plotW, y1: mid, y2: mid,
      stroke: colors.muted, 'stroke-dasharray': '2 3', 'stroke-width': '1'
    }));
    var path = svgEl('path', {
      id: 'tides-place-path',
      d: '',
      fill: 'none',
      stroke: colors.lunar,
      'stroke-width': '1.75',
      'stroke-linejoin': 'round',
      'stroke-linecap': 'round'
    });
    placeCurve.appendChild(path);
    var dots = svgEl('g', { id: 'tides-place-dots' });
    placeCurve.appendChild(dots);
    placeCurve.appendChild(svgEl('line', {
      id: 'tides-place-marker',
      y1: padT,
      y2: padT + placePlot.plotH,
      stroke: colors.text,
      'stroke-width': '1.25'
    }));
    placeCurve.appendChild(svgEl('circle', {
      id: 'tides-place-dot',
      r: '3.1',
      fill: colors.text,
      stroke: colors.lunar,
      'stroke-width': '1'
    }));
  }

  function shortDate(ms) {
    try {
      return new Date(ms).toLocaleDateString(lang(), { month: 'short', day: 'numeric' });
    } catch (e) { return ''; }
  }

  function day(iso) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return '—';
    try {
      return new Date(t).toLocaleDateString(lang(), { month: 'short', day: 'numeric', year: 'numeric' });
    } catch (e) { return '—'; }
  }

  function fitCanvas(node) {
    var rect = node.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return null;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var bw = Math.max(1, Math.round(rect.width * dpr));
    var bh = Math.max(1, Math.round(rect.height * dpr));
    if (node.width !== bw || node.height !== bh) {
      node.width = bw;
      node.height = bh;
    }
    var ctx = node.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: rect.width, h: rect.height };
  }

  function svgEl(name, attrs) {
    var el = document.createElementNS(SVG_NS, name);
    Object.keys(attrs).forEach(function (key) {
      if (key === 'id') el.id = attrs[key];
      else el.setAttribute(key, attrs[key]);
    });
    return el;
  }

  function mix(a, b, t) { return a + (b - a) * t; }

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

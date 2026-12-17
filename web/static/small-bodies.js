/* Close approaches and bright comets.
 * Polls through feeds.js. The snapshot, history, and notifications stay elsewhere.
 */
(function () {
  'use strict';

  var ASTEROID_POLL_MS = 6 * 60 * 60 * 1000;
  var COMET_POLL_MS = 3 * 60 * 60 * 1000;
  var SHOW = 5;
  var TICK_MS = 60 * 1000;

  var asteroids = null;
  var comets = null;
  var timer = null;

  function tr(key) {
    if (!window.I18n) return key;
    return I18n.t.apply(I18n, arguments);
  }

  function lang() {
    return window.I18n ? I18n.lang : undefined;
  }

  function finite(value) {
    if (value == null || value === '') return null;
    var n = Number(value);
    return isFinite(n) ? n : null;
  }

  function fmt(n, digits) {
    return n.toLocaleString(lang(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function upcoming(approaches) {
    var now = Date.now();
    var list = [];
    (approaches || []).forEach(function (item) {
      if (!item) return;
      var time = Date.parse(item.time);
      if (!isFinite(time) || time < now) return;
      list.push(item);
    });
    list.sort(function (a, b) { return Date.parse(a.time) - Date.parse(b.time); });
    return list.slice(0, SHOW);
  }

  function localWhen(iso) {
    var time = Date.parse(iso);
    if (!isFinite(time)) return '';
    return new Intl.DateTimeFormat(lang(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(time));
  }

  function calendar(value) {
    if (!value) return '';
    var match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return String(value);
    var date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return new Intl.DateTimeFormat(lang(), {
      day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
    }).format(date);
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

  function opticsKey(mag) {
    if (mag <= 6) return 'comet_optics_binoculars';
    if (mag <= 9) return 'comet_optics_either';
    return 'comet_optics_telescope';
  }

  function opticsCode(mag) {
    if (mag <= 6) return 'binoculars';
    if (mag <= 9) return 'either';
    return 'telescope';
  }

  function renderAsteroids() {
    var card = document.getElementById('card-asteroids');
    var list = document.getElementById('asteroid-list');
    var rows = asteroids && asteroids.data && asteroids.data.approaches;
    var next = upcoming(rows);
    if (card) card.hidden = next.length === 0;
    if (!list) {
      arm();
      return;
    }
    list.textContent = '';
    next.forEach(function (item, i) { list.appendChild(asteroidRow(item, i)); });
    if (window.OrbitlyEncounter) OrbitlyEncounter.setApproaches(next);
    paintUpdated('asteroid-updated', asteroids);
    arm();
  }

  function asteroidRow(item, index) {
    var distance = finite(item.distanceLd);
    var close = distance != null && distance <= 1;
    var row = document.createElement('li');
    row.className = 'small-body-row' + (close ? ' is-close' : '');
    if (close) row.setAttribute('data-close', 'true');

    var select = document.createElement('button');
    select.type = 'button';
    select.className = 'small-body-select';
    select.addEventListener('click', function () {
      if (window.OrbitlyEncounter) OrbitlyEncounter.focus(index, { pause: true });
    });

    var name = document.createElement('div');
    name.className = 'small-body-name';
    name.textContent = item.name || '';
    select.appendChild(name);

    var when = document.createElement('div');
    when.className = 'small-body-when';
    when.textContent = localWhen(item.time);
    select.appendChild(when);
    if (item.timeUncertain) {
      var uncertain = document.createElement('div');
      uncertain.className = 'small-body-uncertain';
      uncertain.textContent = tr('ast_uncertain');
      select.appendChild(uncertain);
    }

    var meta = document.createElement('div');
    meta.className = 'small-body-meta';
    if (distance != null) meta.appendChild(chip(tr('ast_distance', distance), close));
    if (close) meta.appendChild(chip(tr('ast_within'), true));
    var size = formatSize(item.sizeMinKm, item.sizeMaxKm);
    if (size) meta.appendChild(span(size));
    var speed = finite(item.speedKmS);
    if (speed != null) meta.appendChild(span(tr('ast_speed', speed)));
    if (meta.childNodes.length) select.appendChild(meta);
    row.appendChild(select);
    return row;
  }

  function chip(text, close) {
    var el = document.createElement('span');
    el.className = 'small-body-chip' + (close ? ' is-close' : '');
    el.textContent = text;
    return el;
  }

  function span(text) {
    var el = document.createElement('span');
    el.textContent = text;
    return el;
  }

  function calendarDays(item) {
    var days = [];
    if (!item) return days;
    [item.eventDate, item.perihelionDate, item.peakMagDate].forEach(function (raw) {
      var match = String(raw || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (!match) return;
      days.push(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    });
    return days;
  }

  function nextDay(item, start) {
    var ahead = calendarDays(item).filter(function (day) { return day >= start; });
    if (!ahead.length) return NaN;
    return Math.min.apply(null, ahead);
  }

  function upcomingComets(list, now) {
    var moment = now && typeof now.getUTCFullYear === 'function' ? now : new Date();
    var start = Date.UTC(moment.getUTCFullYear(), moment.getUTCMonth(), moment.getUTCDate());
    var rows = [];
    (list || []).forEach(function (item) {
      if (!item || !isFinite(nextDay(item, start))) return;
      rows.push(item);
    });
    rows.sort(function (a, b) { return nextDay(a, start) - nextDay(b, start); });
    return rows.slice(0, SHOW);
  }

  function renderComets() {
    var card = document.getElementById('card-comets');
    var list = document.getElementById('comet-list');
    var rows = upcomingComets(comets && comets.data && comets.data.comets, new Date());
    if (card) card.hidden = rows.length === 0;
    if (!list) {
      arm();
      return;
    }
    list.textContent = '';
    rows.forEach(function (item) {
      if (item) list.appendChild(cometRow(item));
    });
    paintUpdated('comet-updated', comets);
    arm();
  }

  function cometRow(item) {
    var mag = finite(item.eventMag);
    if (mag == null) mag = finite(item.currentMag);
    var row = document.createElement('li');
    row.className = 'small-body-row';

    var name = document.createElement('div');
    name.className = 'small-body-name';
    name.textContent = item.fullname || '';
    row.appendChild(name);

    if (mag != null) {
      var brightness = document.createElement('div');
      brightness.className = 'small-body-when';
      brightness.textContent = tr('comet_mag', fmt(mag, 1));
      row.appendChild(brightness);

      var optics = document.createElement('div');
      optics.className = 'small-body-optics';
      optics.setAttribute('data-optics', opticsCode(mag));
      optics.textContent = tr(opticsKey(mag));
      row.appendChild(optics);
    }

    var dates = cometDates(item);
    if (dates) {
      var line = document.createElement('div');
      line.className = 'small-body-meta';
      line.textContent = dates;
      row.appendChild(line);
    }
    return row;
  }

  function cometDates(item) {
    var bits = [];
    var peakWhen = calendar(item.peakMagDate);
    var peakMag = finite(item.peakMag);
    if (peakWhen && peakMag != null) bits.push(tr('comet_peak_mag', fmt(peakMag, 1), peakWhen));
    else if (peakWhen) bits.push(tr('comet_peak', peakWhen));
    var peri = calendar(item.perihelionDate);
    if (peri) bits.push(tr('comet_perihelion', peri));
    return bits.join(' · ');
  }

  function paintUpdated(id, body) {
    var updated = document.getElementById(id);
    if (!updated) return;
    if (window.OrbitlyFeeds && body && body.fetchedAt) updated.textContent = OrbitlyFeeds.updatedAgo(body.fetchedAt);
    else updated.textContent = '';
  }

  function arm() {
    var asteroidsCard = document.getElementById('card-asteroids');
    var cometsCard = document.getElementById('card-comets');
    var shown = (asteroidsCard && !asteroidsCard.hidden) || (cometsCard && !cometsCard.hidden);
    if (!shown) {
      if (timer) clearInterval(timer);
      timer = null;
      return;
    }
    if (timer) return;
    timer = setInterval(function () {
      renderAsteroids();
      renderComets();
    }, TICK_MS);
  }

  function onAsteroids(body) {
    if (!body || !body.data || !Array.isArray(body.data.approaches)) return;
    asteroids = upcoming(body.data.approaches).length ? body : null;
    renderAsteroids();
  }

  function onComets(body) {
    if (!body || !body.data || !Array.isArray(body.data.comets)) return;
    comets = body.data.comets.length ? body : null;
    renderComets();
  }

  function start() {
    if (!window.OrbitlyFeeds) return;
    if (document.getElementById('card-asteroids')) {
      OrbitlyFeeds.poll('/api/asteroids?max=8', {
        intervalMs: ASTEROID_POLL_MS,
        onData: onAsteroids,
        onError: renderAsteroids
      });
    }
    if (document.getElementById('card-comets')) {
      OrbitlyFeeds.poll('/api/comets', {
        intervalMs: COMET_POLL_MS,
        onData: onComets,
        onError: renderComets
      });
    }
    document.addEventListener('orbitly:translated', function () {
      renderAsteroids();
      renderComets();
    });
    renderAsteroids();
    renderComets();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  window.OrbitlySmallBodies = { upcomingComets: upcomingComets };
})();

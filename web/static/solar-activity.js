/* Solar activity card: GOES flare class, monthly sunspots, and a DONKI CME when one is en route.
 * Polls through feeds.js. Notifications stay with geomagnetic storms and full moons.
 */
(function () {
  'use strict';

  var POLL_MS = 10 * 60 * 1000;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var LOG_MIN = -8;
  var LOG_MAX = -3;
  var BANDS = [
    { flux: 3.162e-8, label: 'A' },
    { flux: 3.162e-7, label: 'B' },
    { flux: 3.162e-6, label: 'C' },
    { flux: 3.162e-5, label: 'M' },
    { flux: 3.162e-4, label: 'X' }
  ];
  var GRID = [1e-7, 1e-6, 1e-5, 1e-4];

  function tr(key) {
    if (!window.I18n) return key;
    return I18n.t.apply(I18n, arguments);
  }

  function lang() {
    return window.I18n ? I18n.lang : undefined;
  }

  function num(value, digits) {
    var n = Number(value);
    if (!isFinite(n)) return null;
    return n.toLocaleString(lang(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function periodLabel(period, daily) {
    if (!period) return '';
    var month = /^(\d{4})-(\d{2})$/.exec(period);
    if (month && !daily) {
      var stamp = Date.UTC(Number(month[1]), Number(month[2]) - 1, 1);
      return new Intl.DateTimeFormat(lang(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(stamp);
    }
    var day = /^(\d{4})-(\d{2})-(\d{2})/.exec(period);
    if (day) {
      var dayStamp = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
      return new Intl.DateTimeFormat(lang(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(dayStamp);
    }
    return String(period);
  }

  function clock(time, utc) {
    var options = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
    if (utc) options.timeZone = 'UTC';
    return new Intl.DateTimeFormat(lang(), options).format(new Date(time));
  }

  function arrivalText(iso) {
    var time = Date.parse(iso);
    if (!isFinite(time) || time <= Date.now()) return null;
    return tr('sol_cme_when', clock(time, false), clock(time, true));
  }

  function positiveSeries(series) {
    var points = [];
    (series || []).forEach(function (point) {
      if (!point || typeof point.flux !== 'number' || !(point.flux > 0) || !isFinite(point.flux)) return;
      if (!isFinite(Date.parse(point.time))) return;
      points.push(point);
    });
    return points;
  }

  function yOf(flux, top, height) {
    var log = Math.log10(flux);
    if (log < LOG_MIN) log = LOG_MIN;
    if (log > LOG_MAX) log = LOG_MAX;
    return top + (LOG_MAX - log) / (LOG_MAX - LOG_MIN) * height;
  }

  /** Pixel box when the card is maximized, so the trace fills the extra space. */
  function sparkBox(svg) {
    var card = svg.closest ? svg.closest('.card') : null;
    var maximized = card && card.classList.contains('is-maximized');
    if (!maximized) return { width: 240, height: 72, padL: 16, padR: 4, padY: 8 };
    var rect = svg.getBoundingClientRect();
    return {
      width: Math.max(240, Math.round(rect.width) || 240),
      height: Math.max(160, Math.round(rect.height) || 160),
      padL: 28,
      padR: 8,
      padY: 16
    };
  }

  function sparkline(svg, series, label) {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var points = positiveSeries(series);
    if (!points.length) {
      svg.setAttribute('aria-hidden', 'true');
      svg.removeAttribute('aria-label');
      return;
    }
    svg.setAttribute('aria-hidden', 'false');
    svg.setAttribute('aria-label', label);
    var box = sparkBox(svg);
    var width = box.width;
    var height = box.height;
    var padL = box.padL;
    var padR = box.padR;
    var padY = box.padY;
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    var plotH = height - padY * 2;
    GRID.forEach(function (flux) {
      var line = document.createElementNS(SVG_NS, 'line');
      var y = yOf(flux, padY, plotH);
      line.setAttribute('x1', String(padL));
      line.setAttribute('x2', String(width - padR));
      line.setAttribute('y1', y.toFixed(2));
      line.setAttribute('y2', y.toFixed(2));
      line.setAttribute('class', 'sol-grid');
      svg.appendChild(line);
    });
    BANDS.forEach(function (band) {
      var text = document.createElementNS(SVG_NS, 'text');
      text.setAttribute('x', '1');
      text.setAttribute('y', (yOf(band.flux, padY, plotH) + 3).toFixed(2));
      text.setAttribute('class', 'sol-grid-label');
      text.textContent = band.label;
      svg.appendChild(text);
    });
    var t0 = Date.parse(points[0].time);
    var t1 = Date.parse(points[points.length - 1].time);
    var span = Math.max(1, t1 - t0);
    function xOf(time) {
      return padL + (Date.parse(time) - t0) / span * (width - padL - padR);
    }
    var coords = points.map(function (point) {
      return xOf(point.time).toFixed(2) + ',' + yOf(point.flux, padY, plotH).toFixed(2);
    });
    if (coords.length === 1) coords.push(coords[0]);
    var poly = document.createElementNS(SVG_NS, 'polyline');
    poly.setAttribute('class', 'sol-line');
    poly.setAttribute('points', coords.join(' '));
    svg.appendChild(poly);
  }

  var last = null;

  function render() {
    var root = document.getElementById('solar-activity');
    if (!root) return;
    var data = last && last.data;
    var xray = data && data.xray;
    var spots = data && data.sunspots;
    var show = !!(xray && (xray.currentClass || (xray.series && xray.series.length)))
      || !!(spots && typeof spots.ssn === 'number' && spots.ssn >= 0);
    root.hidden = !show;
    if (!show) return;

    var updated = document.getElementById('sol-updated');
    if (updated) {
      updated.textContent = (window.OrbitlyFeeds && last.fetchedAt) ? OrbitlyFeeds.updatedAgo(last.fetchedAt) : '';
    }

    var badge = document.getElementById('sol-current');
    if (badge) {
      var scale = xray && xray.currentScale ? String(xray.currentScale) : '';
      badge.textContent = xray && xray.currentClass ? xray.currentClass : '—';
      badge.setAttribute('data-scale', scale);
    }

    var peak = document.getElementById('sol-peak');
    if (peak) {
      peak.textContent = xray && xray.peak24hClass ? tr('sol_peak', xray.peak24hClass) : '';
    }

    var svg = document.getElementById('sol-spark');
    if (svg) {
      var nowClass = xray && xray.currentClass ? xray.currentClass : '—';
      sparkline(svg, xray && xray.series, tr('sol_spark_label', nowClass));
    }

    var sunspotLine = document.getElementById('sol-sunspots');
    if (sunspotLine) {
      if (spots && typeof spots.ssn === 'number' && spots.ssn >= 0) {
        var daily = spots.cadence === 'daily';
        var ssnText = num(spots.ssn, spots.ssn % 1 === 0 ? 0 : 1);
        sunspotLine.hidden = false;
        sunspotLine.textContent = tr(daily ? 'sol_sunspots_daily' : 'sol_sunspots_monthly',
          ssnText == null ? '—' : ssnText, periodLabel(spots.period, daily));
      } else {
        sunspotLine.hidden = true;
        sunspotLine.textContent = '';
      }
    }

    var cme = document.getElementById('sol-cme');
    var cmeWhen = document.getElementById('sol-cme-when');
    var arrival = data.cme && arrivalText(data.cme.estimatedArrival);
    if (cme) {
      cme.hidden = !arrival;
      if (cmeWhen) cmeWhen.textContent = arrival || '';
    }

    var attr = document.getElementById('sol-attr');
    if (attr) attr.textContent = tr(data.donkiConfigured ? 'sol_attr_donki' : 'sol_attr_noaa');
  }

  function onData(body) {
    last = body;
    render();
  }

  function onError() {
    if (!last) render();
  }

  function start() {
    if (!document.getElementById('solar-activity') || !window.OrbitlyFeeds) return;
    OrbitlyFeeds.poll('/api/solar-activity', { intervalMs: POLL_MS, onData: onData, onError: onError });
    document.addEventListener('orbitly:translated', render);
    document.addEventListener('orbitly:snapshot', render);
    document.addEventListener('orbitly:card-layout', function () { if (last) render(); });
    window.addEventListener('resize', function () { if (last) render(); });
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();

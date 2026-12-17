/* Orbitly micro-card. Draws the compact JSON from /api/micro-cards and from a device session.
   The face matches the 172x320 mock-ups: dark ground, cyan titles, Orbitly footer.
   The Sun's rise and set times are left off: they belong to one place, and a card may sit anywhere. */
(function () {
  'use strict';

  var W = 172;
  var H = 320;

  function palette(night) {
    if (night) {
      return {
        bg: '#141414', accent: '#c8c8c8', muted: '#8d8d8d', white: '#d2d2d2',
        moon: '#c4c4c4', amber: '#b0b0b0', orange: '#9a9a9a', purple: '#b4b4b4',
        red: '#d8d8d8', green: '#a8a8a8', line: '#3a3a3a',
        lit: '#d4d4d4', dark: '#2c2c2c', edge: '#6e6e6e'
      };
    }
    return {
      bg: '#030a1a', accent: '#38d6ff', muted: '#7f93b0', white: '#ffffff',
      moon: '#f3e08a', amber: '#ffc857', orange: '#ff8a5b', purple: '#d46cff',
      red: '#ff4d6d', green: '#3ddc84', line: '#1b2a44',
      lit: '#f0e68c', dark: '#21242c', edge: '#424855'
    };
  }

  function nightOn() {
    return document.documentElement.getAttribute('data-night') === 'on';
  }

  function waitingText() {
    return tr('w_waiting') || 'Waiting for data…';
  }

  function tr(key) {
    if (!window.I18n || !I18n.t) return '';
    var value = I18n.t.apply(I18n, arguments);
    return value && value !== key ? value : '';
  }

  function showerName(data) {
    return tr('shower_' + (data && data.id)) || (data && data.name) || '';
  }

  function eclipseName(data) {
    return tr('eclipse_' + (data && data.eclipseKey)) || (data && data.eclipseName) || '';
  }

  function nextPass() {
    var api = window.OrbitlyPasses;
    if (!api || typeof api.upcoming !== 'function') return null;
    var list = api.upcoming();
    if (!list || !list.length) return null;
    var now = Date.now();
    var best = null;
    list.forEach(function (pass) {
      var start = pass && pass.start && pass.start.getTime ? pass.start.getTime() : NaN;
      if (!isFinite(start) || start < now - 60000) return;
      if (!best || start < best.start.getTime()) best = pass;
    });
    return best;
  }

  var LEVEL = { quiet: 'Quiet', unsettled: 'Unsettled', active: 'Active', storm: 'Storm', strong: 'Strong storm' };
  var RATING = { excellent: 'Excellent', good: 'Good', fair: 'Fair', poor: 'Poor' };
  var SOLAR = { very_low: 'Very low', low: 'Low', moderate: 'Moderate', high: 'High', very_high: 'Very high' };
  var LEVEL_COLOR = { quiet: 'green', unsettled: 'green', active: 'amber', storm: 'amber', strong: 'red' };
  var RATING_COLOR = { excellent: 'green', good: 'green', fair: 'amber', poor: 'orange' };
  var SOLAR_COLOR = { very_low: 'green', low: 'green', moderate: 'amber', high: 'orange', very_high: 'red' };

  function locale() {
    var lang = (window.I18n && I18n.lang) || 'en';
    return { en: 'en-GB', de: 'de-DE', es: 'es-ES', fr: 'fr-FR', pt: 'pt-PT' }[lang] || 'en-GB';
  }

  function london(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return null;
    var parts = new Intl.DateTimeFormat(locale(), {
      timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(date);
    function pick(type) {
      var found = parts.filter(function (part) { return part.type === type; })[0];
      return found ? found.value.replace(/\.$/, '') : '';
    }
    return { wd: pick('weekday'), day: pick('day'), mon: pick('month'), year: pick('year'), hm: pick('hour') + ':' + pick('minute') };
  }

  function sameLondonDay(iso, other) {
    var a = london(iso);
    var b = london(other || new Date().toISOString());
    return a && b && a.day === b.day && a.mon === b.mon && a.year === b.year;
  }

  function dayLabel(iso) {
    var parts = london(iso);
    if (!parts) return '';
    return parts.wd + ' ' + parts.day + ' ' + parts.mon;
  }

  function dayYear(iso) {
    var parts = london(iso);
    if (!parts) return '';
    return parts.wd + ' ' + parts.day + ' ' + parts.mon + ' ' + parts.year;
  }

  function clockLabel(iso) {
    var parts = london(iso);
    if (!parts) return '';
    if (sameLondonDay(iso)) return parts.hm;
    return parts.wd + ' ' + parts.hm;
  }

  function countdown(iso) {
    var when = new Date(iso).getTime();
    if (isNaN(when)) return '';
    var mins = Math.floor((when - Date.now()) / 60000);
    if (mins < 1) return '0m';
    if (mins >= 60) return Math.floor(mins / 60) + 'h ' + String(mins % 60).padStart(2, '0') + 'm';
    return mins + 'm';
  }

  function coarse(precision) {
    return precision === 'HR' || precision === 'DAY' || precision === 'MONTH'
        || precision === 'QUARTER' || precision === 'YEAR' || precision === 'M' || precision === 'Y' || precision === 'TBD';
  }

  function monthName(period) {
    if (!period || !/^\d{4}-\d{2}/.test(period)) return '';
    var date = new Date(period.slice(0, 7) + '-01T12:00:00Z');
    return new Intl.DateTimeFormat(locale(), { month: 'short', timeZone: 'UTC' }).format(date).replace(/\.$/, '');
  }

  var CSS = [
    ':host{display:block;width:172px;height:320px;position:relative;color-scheme:dark}',
    '.frame{width:172px;height:320px;position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;',
    'background:var(--mc-bg);color:var(--mc-white);font-family:Montserrat,"Segoe UI",system-ui,sans-serif}',
    '.kicker{position:absolute;top:14px;left:6px;right:6px;text-align:center;color:var(--mc-accent);',
    'font-size:13px;font-weight:600;letter-spacing:.04em}',
    '.footer{position:absolute;top:298px;left:0;right:0;text-align:center;color:var(--mc-muted);font-size:12px;font-weight:600}',
    '.line{position:absolute;left:50%;transform:translateX(-50%);white-space:nowrap;line-height:1.15;max-width:164px}',
    '.pin{position:absolute;top:10px;right:10px;width:8px;height:8px;border-radius:50%;background:var(--mc-amber)}',
    'canvas{position:absolute;display:block}',
    /* Dashboard compact cards use the same face as .card. Display pages have no data-dashboard. */
    ':host([data-dashboard]) .frame{background:var(--bg-card);border:1px solid var(--border);',
    'border-radius:var(--radius);box-sizing:border-box;transition:border-color .3s}',
    ':host([data-dashboard]:hover) .frame{background:var(--bg-card-hover)}'
  ].join('');

  function applyPalette(frame, pal) {
    frame.style.setProperty('--mc-bg', pal.bg);
    frame.style.setProperty('--mc-accent', pal.accent);
    frame.style.setProperty('--mc-muted', pal.muted);
    frame.style.setProperty('--mc-white', pal.white);
    frame.style.setProperty('--mc-amber', pal.amber);
  }

  function addLine(frame, top, text, size, color, weight, extra) {
    var node = document.createElement('div');
    node.className = 'line';
    node.style.top = top + 'px';
    node.style.color = color;
    node.style.fontSize = size + 'px';
    node.style.fontWeight = String(weight || 500);
    if (extra) Object.keys(extra).forEach(function (key) { node.setAttribute(key, extra[key]); });
    node.textContent = text == null ? '' : String(text);
    frame.appendChild(node);
    var guard = 16;
    var px = size;
    while (guard-- > 0 && node.offsetWidth > 164 && px > 11) {
      px -= 1;
      node.style.fontSize = px + 'px';
    }
    return node;
  }

  function canvas(frame, w, h, x, y, scale) {
    var node = document.createElement('canvas');
    scale = scale || 1;
    node.width = w * scale;
    node.height = h * scale;
    node.style.width = w + 'px';
    node.style.height = h + 'px';
    node.style.left = x + 'px';
    node.style.top = y + 'px';
    frame.appendChild(node);
    return node.getContext('2d');
  }

  function moonDisc(ctx, illum, waxing, pal) {
    var m = ctx.canvas.width;
    var r = m / 2 - 1;
    var k = Math.max(0, Math.min(100, Number(illum) || 0)) / 100;
    var image = ctx.createImageData(m, m);
    var bg = hex(pal.bg);
    var dark = hex(pal.dark);
    var lit = hex(pal.lit);
    var edge = hex(pal.edge);
    for (var y = 0; y < m; y++) {
      var dy = (y + 0.5) - m / 2;
      var half = Math.sqrt(Math.max(0, r * r - dy * dy));
      var term = half * (1 - 2 * k);
      for (var x = 0; x < m; x++) {
        var dx = (x + 0.5) - m / 2;
        var dd = dx * dx + dy * dy;
        var c = bg;
        if (dd <= r * r) c = dd > (r - 1.5) * (r - 1.5) ? edge : ((waxing ? dx > term : dx < -term) ? lit : dark);
        var i = (y * m + x) * 4;
        image.data[i] = c[0];
        image.data[i + 1] = c[1];
        image.data[i + 2] = c[2];
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
  }

  function hex(color) {
    var v = color.replace('#', '');
    return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
  }

  function paint(frame, payload, pal) {
    var data = (payload && payload.data) || {};
    var card = payload && payload.card;
    frame.textContent = '';
    applyPalette(frame, pal);
    addLine(frame, 12, tr('mc_kicker_' + card) || (payload && payload.kicker) || '', 13, pal.accent, 600);
    if (frame._pinned) {
      var pin = document.createElement('div');
      pin.className = 'pin';
      frame.appendChild(pin);
    }
    var pass = card === 'passes' ? nextPass() : null;
    if (pass) {
      paintClientPass(frame, pass, pal);
      addLine(frame, 298, (payload && payload.footer) || 'Orbitly', 12, pal.muted, 600);
      return;
    }
    if (!payload || payload.ready === false) {
      addLine(frame, 140, waitingText(), 14, pal.muted, 500);
      addLine(frame, 298, (payload && payload.footer) || 'Orbitly', 12, pal.muted, 600);
      return;
    }
    if (card === 'moon') paintMoon(frame, data, pal);
    else if (card === 'tides') paintTides(frame, data, pal);
    else if (card === 'tonight') paintTonight(frame, data, pal);
    else if (card === 'aurora') paintAurora(frame, data, pal);
    else if (card === 'meteors') paintMeteors(frame, data, pal);
    else if (card === 'launches') paintLaunch(frame, data, pal);
    else if (card === 'events') paintEvents(frame, data, pal);
    else if (card === 'solar') paintSolar(frame, data, pal);
    else if (card === 'radiant') paintRadiant(frame, data, pal);
    else if (card === 'system') paintSystem(frame, data, pal);
    else if (card === 'earth') paintEarth(frame, data, pal);
    else if (card === 'near') paintNear(frame, data, pal);
    else if (card === 'passes') paintPasses(frame, data, pal);
    else if (card === 'deep') paintDeep(frame, data, pal);
    else if (card === 'seasons') paintSeasons(frame, data, pal);
    else if (card === 'sky') paintSky(frame, data, pal);
    else if (card === 'asteroids') paintAsteroids(frame, data, pal);
    else if (card === 'comets') paintComets(frame, data, pal);
    else if (card === 'history') paintHistory(frame, data, pal);
    addLine(frame, 298, (payload && payload.footer) || 'Orbitly', 12, pal.muted, 600);
  }

  function paintMoon(frame, data, pal) {
    var ctx = canvas(frame, 112, 112, (W - 112) / 2, 36, 4);
    moonDisc(ctx, data.illumination, data.waxing !== false, pal);
    addLine(frame, 156, (data.illumination == null ? '—' : data.illumination) + '% lit', 28, pal.moon, 600);
    addLine(frame, 196, data.phase || '', 15, pal.white, 500);
    addLine(frame, 226, 'Next full moon', 13, pal.muted, 500);
    addLine(frame, 244, dayLabel(data.nextFullMoon), 15, pal.white, 500);
    addLine(frame, 272, 'Age ' + (data.ageDays == null ? '—' : data.ageDays) + ' days', 13, pal.muted, 500);
  }

  function paintTides(frame, data, pal) {
    var falling = !!data.falling;
    addLine(frame, 40, (falling ? 'Falling' : 'Rising') + (falling ? '  ▾' : '  ▴'), 26, pal.accent, 600);
    var rows = [
      { name: 'Next low', when: data.nextLow },
      { name: 'Next high', when: data.nextHigh }
    ].filter(function (row) { return row.when; });
    rows.sort(function (a, b) { return String(a.when).localeCompare(String(b.when)); });
    var y = 92;
    rows.forEach(function (row) {
      addLine(frame, y, row.name, 13, pal.muted, 500);
      addLine(frame, y + 16, clockLabel(row.when), 24, pal.white, 600);
      y += 56;
    });
    var regime = data.regime ? data.regime.charAt(0).toUpperCase() + data.regime.slice(1) : '';
    addLine(frame, 208, regime ? regime + ' tides' : '', 15, pal.purple, 500);
    addLine(frame, 232, 'Spring tides', 13, pal.muted, 500);
    addLine(frame, 248, dayLabel(data.nextSpring), 13, pal.white, 500);
    addLine(frame, 270, data.place || 'Greenwich, UK time', 11, pal.muted, 500);
    addLine(frame, 284, data.model || 'Equilibrium model', 11, pal.muted, 500);
  }

  function paintTonight(frame, data, pal) {
    addLine(frame, 40, 'Best to see', 13, pal.muted, 500);
    addLine(frame, 60, data.phase || '', 22, pal.moon, 600);
    var ctx = canvas(frame, 76, 76, (W - 76) / 2, 100, 4);
    moonDisc(ctx, data.illumination, data.waxing !== false, pal);
    addLine(frame, 184, (data.illumination == null ? '—' : data.illumination) + '% lit', 18, pal.white, 600);
    addLine(frame, 214, 'Moon sets', 13, pal.muted, 500);
    var set = london(data.moonset);
    addLine(frame, 230, set ? set.hm + ' UK time' : '—', 16, pal.white, 500);
    addLine(frame, 260, 'Full moon in ' + (data.daysUntilFullMoon == null ? '—' : data.daysUntilFullMoon) + ' days', 13, pal.muted, 500);
  }

  function paintAurora(frame, data, pal) {
    var level = LEVEL[data.level] || '';
    var tone = pal[LEVEL_COLOR[data.level] || 'green'];
    addLine(frame, 40, 'Kp', 13, pal.muted, 500);
    addLine(frame, 54, data.kp == null ? '—' : Number(data.kp).toFixed(1), 44, tone, 600);
    addLine(frame, 112, level, 22, tone, 600);
    var ctx = canvas(frame, W - 32, 10, 16, 156);
    var width = W - 32;
    roundRect(ctx, 0, 0, width, 10, 5, pal.line);
    var fill = width * Math.min(Number(data.kp) || 0, 9) / 9;
    if (fill > 0) roundRect(ctx, 0, 0, Math.max(fill, 10), 10, 5, tone);
    addLine(frame, 180, 'Solar wind', 13, pal.muted, 500);
    addLine(frame, 196, data.speed == null ? '—' : data.speed + ' km/s', 16, pal.white, 500);
    addLine(frame, 224, 'Bz', 13, pal.muted, 500);
    var bz = data.bz == null ? '—' : (Number(data.bz) >= 0 ? '+' : '') + Number(data.bz).toFixed(1) + ' nT';
    addLine(frame, 240, bz, 16, pal.white, 500);
    var g = data.gScale;
    addLine(frame, 270, !g || g === '0' ? 'No storm watch' : 'G' + g + ' storm', 13, pal.muted, 500);
  }

  function roundRect(ctx, x, y, w, h, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }

  function paintMeteors(frame, data, pal) {
    meteorIcon(canvas(frame, 80, 36, (W - 80) / 2, 36), pal.accent);
    addLine(frame, 78, 'Next peak', 13, pal.muted, 500);
    addLine(frame, 96, data.name || '', 24, pal.white, 600);
    addLine(frame, 134, dayYear(data.peakDate), 15, pal.white, 500);
    addLine(frame, 158, 'In ' + (data.daysToPeak == null ? '—' : data.daysToPeak) + ' days', 13, pal.muted, 500);
    addLine(frame, 186, 'Moon ' + (data.moonLit == null ? '—' : data.moonLit) + '% lit', 15, pal.white, 500);
    addLine(frame, 210, RATING[data.rating] || '', 22, pal[RATING_COLOR[data.rating] || 'white'] || pal.white, 600);
    addLine(frame, 248, 'Up to ' + (data.zhr == null ? '—' : data.zhr) + ' an hour', 13, pal.muted, 500);
  }

  function meteorIcon(ctx, color) {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2;
    [-10, 0, 10].forEach(function (off) {
      var drop = Math.abs(off) / 2;
      ctx.beginPath();
      ctx.moveTo(40 + off + 14, 8 + drop);
      ctx.lineTo(40 + off - 6, 26 + drop);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(40 + off - 8, 28 + drop, 2.2, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  function paintLaunch(frame, data, pal) {
    rocket(canvas(frame, 40, 56, (W - 40) / 2, 34), pal);
    addLine(frame, 96, data.mission || '', 22, pal.white, 600);
    addLine(frame, 126, data.rocket || '', 15, pal.accent, 500);
    addLine(frame, 146, data.provider || '', 13, pal.muted, 500);
    addLine(frame, 170, 'Launch in', 13, pal.muted, 500);
    addLine(frame, 186, countdown(data.net), 32, pal.amber, 600, { 'data-countdown': '1' });
    var when = london(data.net);
    var approx = coarse(data.netPrecision) ? '~' : '';
    addLine(frame, 236, when ? approx + when.hm + ' UK time' : '', 15, pal.white, 500);
    addLine(frame, 256, dayLabel(data.net), 13, pal.muted, 500);
    var go = data.status === 'Go';
    addLine(frame, 276, data.statusName || data.status || '', 12, go ? pal.green : pal.muted, 500);
  }

  function rocket(ctx, pal) {
    var cx = 20;
    var top = 0;
    ctx.fillStyle = pal.white;
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx - 7, top + 14);
    ctx.lineTo(cx + 7, top + 14);
    ctx.fill();
    ctx.fillRect(cx - 7, top + 14, 14, 24);
    ctx.fillStyle = pal.orange;
    ctx.beginPath();
    ctx.moveTo(cx - 7, top + 28);
    ctx.lineTo(cx - 13, top + 40);
    ctx.lineTo(cx - 7, top + 38);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx + 7, top + 28);
    ctx.lineTo(cx + 13, top + 40);
    ctx.lineTo(cx + 7, top + 38);
    ctx.fill();
    ctx.fillStyle = pal.bg;
    ctx.beginPath();
    ctx.arc(cx, top + 20, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.amber;
    ctx.beginPath();
    ctx.moveTo(cx - 4, top + 40);
    ctx.lineTo(cx + 4, top + 40);
    ctx.lineTo(cx, top + 50);
    ctx.fill();
  }

  function paintEvents(frame, data, pal) {
    addLine(frame, 42, 'Next sky event', 13, pal.muted, 500);
    addLine(frame, 60, data.name || '', 24, pal.white, 600);
    addLine(frame, 100, dayYear(data.date), 15, pal.accent, 500);
    addLine(frame, 128, data.days == null ? '—' : String(data.days), 44, pal.amber, 600);
    addLine(frame, 186, 'days to go', 13, pal.muted, 500);
    if (data.moonLit != null) addLine(frame, 216, 'Moon ' + data.moonLit + '% lit', 13, pal.muted, 500);
    if (data.thenName) {
      var then = london(data.thenDate);
      var label = 'Then: ' + data.thenName + (then ? ', ' + then.day + ' ' + then.mon : '');
      addLine(frame, 258, label, 13, pal.muted, 500);
    }
  }

  function paintSolar(frame, data, pal) {
    var ctx = canvas(frame, 70, 70, (W - 70) / 2, 36);
    ctx.strokeStyle = nightOn() ? pal.edge : '#5a3a10';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(35, 35, 29, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = pal.amber;
    ctx.beginPath();
    ctx.arc(35, 35, 24, 0, Math.PI * 2);
    ctx.fill();
    var tone = pal[SOLAR_COLOR[data.level] || 'white'] || pal.white;
    addLine(frame, 112, data.currentClass || '—', 40, tone, 600);
    addLine(frame, 162, SOLAR[data.level] || '', 20, tone, 600);
    addLine(frame, 192, 'X-ray flux class', 13, pal.muted, 500);
    addLine(frame, 214, '24h peak ' + (data.peak24hClass || '—'), 15, pal.white, 500);
    if (data.sunspots != null) {
      addLine(frame, 240, 'Sunspots ' + data.sunspots + (data.sunspotPeriod ? ' (' + monthName(data.sunspotPeriod) + ')' : ''), 13, pal.muted, 500);
    }
    addLine(frame, 264, data.cme ? 'CME en route' : 'No CME en route', 13, pal.muted, 500);
  }

  function paintRadiant(frame, data, pal) {
    addLine(frame, 44, showerName(data), 24, pal.white, 600);
    addLine(frame, 84, tr('meteor_radiant', data.constellation || '—') || ('Radiant in ' + (data.constellation || '—')), 14, pal.accent, 500);
    addLine(frame, 114, dayYear(data.peakDate), 15, pal.white, 500);
    addLine(frame, 140, data.daysToPeak == null ? '—' : (tr('mc_in_days', data.daysToPeak) || ('In ' + data.daysToPeak + ' days')), 14, pal.muted, 500);
    addLine(frame, 176, data.zhr == null ? '—' : (tr('mc_per_hour', data.zhr) || ('Up to ' + data.zhr + ' an hour')), 16, pal.white, 600);
    addLine(frame, 210, data.speed == null ? '—' : (tr('mc_km_s', data.speed) || (data.speed + ' km/s')), 15, pal.muted, 500);
  }

  function auLine(value) {
    if (value == null || value === '' || !isFinite(Number(value))) return '—';
    return tr('mc_au', Number(value)) || (Number(value).toFixed(2) + ' AU');
  }

  function paintSystem(frame, data, pal) {
    var rows = [
      [tr('mc_sun_earth') || 'Sun → Earth', data.sunAu],
      [tr('mc_mars') || 'Mars', data.marsAu],
      [tr('mc_jupiter') || 'Jupiter', data.jupiterAu],
      [tr('mc_saturn') || 'Saturn', data.saturnAu]
    ];
    var y = 48;
    rows.forEach(function (row) {
      addLine(frame, y, row[0], 13, pal.muted, 500);
      addLine(frame, y + 16, auLine(row[1]), 22, pal.white, 600);
      y += 54;
    });
  }

  function paintEarth(frame, data, pal) {
    addLine(frame, 44, tr('earth_orbital_speed') || 'Orbital speed', 13, pal.muted, 500);
    addLine(frame, 62, tr('mc_speed_kms', data.speed == null ? 0 : data.speed) || (Number(data.speed).toFixed(1) + ' km/s'), 28, pal.accent, 600);
    addLine(frame, 112, tr('earth_axial_tilt') || 'Axial tilt', 13, pal.muted, 500);
    addLine(frame, 130, (data.tilt == null ? '—' : Number(data.tilt).toFixed(1)) + '°', 26, pal.white, 600);
    var which = data.solstice === 'winter' ? (tr('ev_winter_solstice') || 'Winter solstice') : (tr('ev_summer_solstice') || 'Summer solstice');
    addLine(frame, 184, which, 14, pal.muted, 500);
    addLine(frame, 206, data.solsticeDays == null ? '—' : (tr('mc_in_days', data.solsticeDays) || ('In ' + data.solsticeDays + ' days')), 18, pal.white, 600);
  }

  function paintNear(frame, data, pal) {
    addLine(frame, 44, tr('mc_people') || 'People in space', 13, pal.muted, 500);
    addLine(frame, 62, data.people == null ? '—' : String(data.people), 48, pal.accent, 600);
    addLine(frame, 130, tr('mc_iss_crew') || 'ISS crew', 13, pal.muted, 500);
    addLine(frame, 148, data.issCrew == null ? '—' : String(data.issCrew), 28, pal.white, 600);
    addLine(frame, 196, tr('mc_iss_alt') || 'ISS altitude', 13, pal.muted, 500);
    addLine(frame, 214, data.issKm == null ? '—' : (tr('mc_km', data.issKm) || (data.issKm + ' km')), 20, pal.white, 600);
  }

  function paintPasses(frame, data, pal) {
    var rows = [
      [tr('sat_iss') || 'ISS', data.issKm],
      [tr('sat_tiangong') || 'Tiangong', data.tiangongKm],
      [tr('sat_hubble') || 'Hubble', data.hubbleKm]
    ];
    var y = 44;
    rows.forEach(function (row) {
      if (row[1] == null) return;
      addLine(frame, y, row[0], 13, pal.muted, 500);
      addLine(frame, y + 16, tr('mc_km', row[1]) || (row[1] + ' km'), 22, pal.white, 600);
      y += 52;
    });
    addLine(frame, 230, tr('mc_add_location') || 'Add a location for pass times', 13, pal.muted, 500);
  }

  function paintClientPass(frame, pass, pal) {
    var name = tr('sat_' + pass.key) || pass.key || '';
    addLine(frame, 44, tr('mc_next_pass') || 'Next pass', 13, pal.muted, 500);
    addLine(frame, 64, name, 26, pal.white, 600);
    var start = pass.start && pass.start.toISOString ? pass.start.toISOString() : '';
    addLine(frame, 110, countdown(start), 36, pal.amber, 600, { 'data-countdown': '1', 'data-pass': '1' });
    addLine(frame, 164, clockLabel(start), 16, pal.white, 500);
    addLine(frame, 196, tr('passes_max', pass.maxEl) || (Math.round(pass.maxEl) + '°'), 22, pal.accent, 600);
    if (pass.visible) addLine(frame, 232, tr('passes_visible') || 'Visible', 13, pal.green, 500);
  }

  function paintDeep(frame, data, pal) {
    var rows = [
      [tr('mc_jwst') || 'JWST', data.jwstKm == null ? '' : (tr('mc_km', data.jwstKm) || (data.jwstKm + ' km'))],
      [tr('mc_voyager1') || 'Voyager 1', data.voyager1Au == null ? '' : auLine(data.voyager1Au)],
      [tr('mc_voyager2') || 'Voyager 2', data.voyager2Au == null ? '' : auLine(data.voyager2Au)],
      [tr('mc_new_horizons') || 'New Horizons', data.newHorizonsAu == null ? '' : auLine(data.newHorizonsAu)]
    ];
    var y = 44;
    rows.forEach(function (row) {
      if (!row[1]) return;
      addLine(frame, y, row[0], 13, pal.muted, 500);
      addLine(frame, y + 16, row[1], 18, pal.white, 600);
      y += 52;
    });
  }

  function paintSeasons(frame, data, pal) {
    var rows = [
      { name: tr('ev_summer_solstice') || 'Summer solstice', days: data.summer },
      { name: tr('ev_winter_solstice') || 'Winter solstice', days: data.winter },
      { name: tr('ev_perihelion') || 'Perihelion', days: data.perihelion },
      { name: tr('ev_aphelion') || 'Aphelion', days: data.aphelion }
    ].filter(function (row) { return row.days != null; });
    rows.sort(function (a, b) { return Number(a.days) - Number(b.days); });
    var y = 44;
    rows.forEach(function (row) {
      addLine(frame, y, row.name, 13, pal.muted, 500);
      addLine(frame, y + 16, tr('mc_in_days', row.days) || ('In ' + row.days + ' days'), 16, pal.white, 600);
      y += 52;
    });
  }

  function paintSky(frame, data, pal) {
    meteorIcon(canvas(frame, 80, 28, (W - 80) / 2, 34), pal.accent);
    addLine(frame, 68, showerName(data), 20, pal.white, 600);
    addLine(frame, 96, dayLabel(data.peakDate), 14, pal.accent, 500);
    addLine(frame, 116, data.daysToPeak == null ? '—' : (tr('mc_in_days', data.daysToPeak) || ('In ' + data.daysToPeak + ' days')), 13, pal.muted, 500);
    if (data.eclipseName || data.eclipseKey) {
      addLine(frame, 156, tr('mc_next_eclipse') || 'Next eclipse', 13, pal.muted, 500);
      addLine(frame, 174, eclipseName(data), 16, pal.white, 600);
      addLine(frame, 202, dayYear(data.eclipseDate), 14, pal.accent, 500);
    }
  }

  function paintAsteroids(frame, data, pal) {
    addLine(frame, 44, data.name || '', 20, pal.white, 600);
    addLine(frame, 84, tr('mc_miss') || 'Miss distance', 13, pal.muted, 500);
    addLine(frame, 102, tr('mc_ld', data.distanceLd == null ? 0 : data.distanceLd) || (Number(data.distanceLd).toFixed(1) + ' LD'), 28, pal.amber, 600);
    addLine(frame, 150, countdown(data.time), 26, pal.accent, 600, { 'data-countdown': '1' });
    addLine(frame, 190, dayLabel(data.time), 14, pal.white, 500);
    if (data.speed != null) addLine(frame, 220, tr('mc_speed_kms', data.speed) || (Number(data.speed).toFixed(1) + ' km/s'), 14, pal.muted, 500);
  }

  function paintComets(frame, data, pal) {
    addLine(frame, 48, data.name || '', 20, pal.white, 600);
    addLine(frame, 96, dayYear(data.date), 16, pal.accent, 500);
    if (data.magnitude != null) {
      addLine(frame, 136, tr('mc_magnitude', data.magnitude) || ('Magnitude ' + Number(data.magnitude).toFixed(1)), 18, pal.white, 600);
    }
  }

  function paintHistory(frame, data, pal) {
    addLine(frame, 44, tr('mc_latest') || 'Latest reading', 13, pal.muted, 500);
    addLine(frame, 66, data.moonLit == null ? '—' : (tr('mc_moon_lit', data.moonLit) || ('Moon ' + data.moonLit + '%')), 22, pal.moon, 600);
    addLine(frame, 110, tr('mc_moon_km') || 'Moon distance', 13, pal.muted, 500);
    addLine(frame, 128, data.moonKm == null ? '—' : (tr('mc_km', data.moonKm) || (data.moonKm + ' km')), 18, pal.white, 600);
    addLine(frame, 168, tr('earth_orbital_speed') || 'Orbital speed', 13, pal.muted, 500);
    addLine(frame, 186, tr('mc_speed_kms', data.speed == null ? 0 : data.speed) || (Number(data.speed).toFixed(1) + ' km/s'), 18, pal.white, 600);
    addLine(frame, 224, tr('mc_tidal') || 'Tidal index', 13, pal.muted, 500);
    addLine(frame, 242, tr('mc_tidal_value', data.tidal == null ? 0 : data.tidal) || Number(data.tidal).toFixed(2), 18, pal.accent, 600);
  }

  function fit(host) {
    var frame = host.shadowRoot && host.shadowRoot.querySelector('.frame');
    if (!frame) return;
    var w = host.clientWidth || W;
    var h = host.clientHeight || H;
    var scale = Math.min(w / W, h / H);
    if (!isFinite(scale) || scale <= 0) scale = 1;
    frame.style.transform = 'scale(' + scale + ')';
  }

  class OrbitlyMicroCard extends HTMLElement {
    static get observedAttributes() { return ['card', 'live', 'pinned', 'scale']; }

    constructor() {
      super();
      var root = this.attachShadow({ mode: 'open' });
      var style = document.createElement('style');
      style.textContent = CSS;
      root.appendChild(style);
      this._frame = document.createElement('div');
      this._frame.className = 'frame';
      root.appendChild(this._frame);
      this._payload = null;
      this._timer = 0;
      this._poll = 0;
      this._inflight = null;
      this._snapTimer = 0;
    }

    connectedCallback() {
      var scale = Number(this.getAttribute('scale'));
      if (scale > 0 && !this.style.width) {
        this.style.width = (W * scale) + 'px';
        this.style.height = (H * scale) + 'px';
      }
      this._onNight = function () { this.render(); }.bind(this);
      document.addEventListener('orbitly:night', this._onNight);
      this._onLang = function () { this.render(); }.bind(this);
      document.addEventListener('orbitly:translated', this._onLang);
      this._onSnap = function () {
        if (this.getAttribute('live') == null) return;
        if (this.hasAttribute('data-dashboard')) scheduleBulk();
        else scheduleCard(this);
      }.bind(this);
      document.addEventListener('orbitly:snapshot', this._onSnap);
      this._onPasses = function () {
        if (this.getAttribute('card') === 'passes') this.render();
      }.bind(this);
      document.addEventListener('orbitly:passes', this._onPasses);
      if (typeof ResizeObserver === 'function') {
        this._observer = new ResizeObserver(function () { fit(this); }.bind(this));
        this._observer.observe(this);
      }
      this.render();
      var self = this;
      requestAnimationFrame(function () { fit(self); });
      this._timer = setInterval(function () { self.tick(); }, 1000);
      if (this.hasAttribute('data-dashboard')) {
        noteDashboard(true);
        if (!this._payload) fillCard(this);
      } else if (this.getAttribute('live') != null && !this._payload && !this._inflight && this.offsetParent != null) {
        this.refresh();
        this._poll = setInterval(function () {
          if (self.getAttribute('live') == null || self.offsetParent == null || self._inflight) return;
          self.refresh();
        }, 60000);
      }
    }

    disconnectedCallback() {
      document.removeEventListener('orbitly:night', this._onNight);
      document.removeEventListener('orbitly:translated', this._onLang);
      document.removeEventListener('orbitly:snapshot', this._onSnap);
      document.removeEventListener('orbitly:passes', this._onPasses);
      if (this._snapTimer) { clearTimeout(this._snapTimer); this._snapTimer = 0; }
      if (this.hasAttribute('data-dashboard')) noteDashboard(false);
      if (this._observer) this._observer.disconnect();
      clearInterval(this._timer);
      clearInterval(this._poll);
    }

    attributeChangedCallback(name) {
      if (!this.isConnected || !this._frame) return;
      if (name === 'pinned') this.render();
    }

    set payload(value) {
      this._payload = value;
      if (this._frame) this.render();
    }

    get payload() { return this._payload; }

    refresh() {
      if (this.hasAttribute('data-dashboard')) return loadAll();
      var card = this.getAttribute('card');
      if (!card || this._inflight) return this._inflight;
      var self = this;
      this._inflight = fetchJson('/api/micro-cards/' + encodeURIComponent(card)).then(function (body) {
        if (body) { self._payload = body; self.render(); }
        return body;
      }).finally(function () { self._inflight = null; });
      return this._inflight;
    }

    render() {
      if (!this._frame) return;
      this._frame._pinned = this.hasAttribute('pinned');
      paint(this._frame, this._payload || { card: this.getAttribute('card'), kicker: '', ready: false, footer: 'Orbitly' }, palette(nightOn()));
      var self = this;
      requestAnimationFrame(function () { fit(self); });
    }

    tick() {
      var node = this.shadowRoot && this.shadowRoot.querySelector('[data-countdown]');
      if (!node) return;
      if (node.getAttribute('data-pass') != null) {
        var pass = nextPass();
        if (pass && pass.start && pass.start.toISOString) node.textContent = countdown(pass.start.toISOString());
        return;
      }
      var net = this._payload && this._payload.data && (this._payload.data.net || this._payload.data.time);
      if (net) node.textContent = countdown(net);
    }
  }

  if (typeof customElements !== 'undefined' && !customElements.get('orbitly-micro-card')) {
    customElements.define('orbitly-micro-card', OrbitlyMicroCard);
  }

  function retryDelay(response, attempt) {
    var header = response && response.headers && response.headers.get && response.headers.get('Retry-After');
    if (header != null && header !== '') {
      var seconds = Number(header);
      if (isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 120000);
      var when = Date.parse(header);
      if (!isNaN(when)) return Math.min(Math.max(0, when - Date.now()), 120000);
    }
    return Math.min(1000 * Math.pow(2, attempt || 0), 30000);
  }

  function wait(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function fetchJson(url, attempt) {
    attempt = attempt || 0;
    return fetch(url, { cache: 'no-store' }).then(function (response) {
      if (response.ok) return response.json();
      if (attempt >= 4 || (response.status !== 429 && response.status < 500)) return null;
      return wait(retryDelay(response, attempt)).then(function () { return fetchJson(url, attempt + 1); });
    }).catch(function () {
      if (attempt >= 4) return null;
      return wait(retryDelay(null, attempt)).then(function () { return fetchJson(url, attempt + 1); });
    });
  }

  function singleFlight(slot, run) {
    if (slot.flight) return slot.flight;
    var promise = Promise.resolve().then(run);
    slot.flight = promise;
    var clear = function () { if (slot.flight === promise) slot.flight = null; };
    promise.then(clear, clear);
    return promise;
  }

  var bulk = { map: null, at: 0, flight: null };
  var bulkTimer = 0;
  var dashboardWatchers = 0;
  var dashboardPoll = 0;

  function distribute(map) {
    if (!map || typeof document === 'undefined' || !document.querySelectorAll) return;
    document.querySelectorAll('orbitly-micro-card[data-dashboard]').forEach(function (el) {
      var item = map[el.getAttribute('card')];
      if (item) el.payload = item;
    });
  }

  function loadAll() {
    return singleFlight(bulk, function () {
      return fetchJson('/api/micro-cards').then(function (list) {
        if (!list) return bulk.map;
        var map = {};
        list.forEach(function (item) { if (item && item.card) map[item.card] = item; });
        bulk.map = map;
        bulk.at = Date.now();
        distribute(map);
        return map;
      });
    });
  }

  /** Assign a cached bulk payload. Returns true when the card is filled without a new request. */
  function fillCard(el) {
    var item = bulk.map && el && bulk.map[el.getAttribute('card')];
    if (!item) return false;
    el.payload = item;
    return true;
  }

  function scheduleBulk() {
    if (bulkTimer) return;
    bulkTimer = setTimeout(function () {
      bulkTimer = 0;
      if (bulk.flight || Date.now() - bulk.at < 1000) return;
      var grid = document.getElementById && document.getElementById('compact-grid');
      if (!grid || grid.hidden) return;
      loadAll();
    }, 250);
  }

  function scheduleCard(el) {
    if (!el || el._snapTimer || el._inflight) return;
    el._snapTimer = setTimeout(function () {
      el._snapTimer = 0;
      if (!el._inflight) el.refresh();
    }, 250);
  }

  function noteDashboard(open) {
    dashboardWatchers += open ? 1 : -1;
    if (dashboardWatchers < 0) dashboardWatchers = 0;
    if (dashboardWatchers > 0 && !dashboardPoll) {
      dashboardPoll = setInterval(function () {
        var grid = document.getElementById && document.getElementById('compact-grid');
        if (grid && !grid.hidden) loadAll();
      }, 60000);
    }
    if (dashboardWatchers === 0 && dashboardPoll) {
      clearInterval(dashboardPoll);
      dashboardPoll = 0;
    }
  }

  var api = {
    palette: palette,
    countdown: countdown,
    dayLabel: dayLabel,
    retryDelay: retryDelay,
    singleFlight: singleFlight,
    loadAll: loadAll,
    fill: fillCard
  };
  if (typeof window !== 'undefined') window.OrbitlyMicroCard = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

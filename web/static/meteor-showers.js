/* Active meteor showers and a sketch of each radiant.
 * Polls /api/meteor-showers. Streaks follow the zenithal hourly rate.
 * They are a drawing, not a count of meteors overhead.
 * A saved location turns the radiant into a compass bearing in this browser.
 * On a phone, the dial, horizon ticks and sky follow the compass as the phone turns.
 */
(function (root) {
  'use strict';

  var POLL_MS = 30 * 60 * 1000;
  var URL = '/api/meteor-showers';

  var report = null;
  var chosen = null;
  var paused = false;
  var userSet = false;
  var meteors = [];
  var spawnAcc = 0;
  var raf = 0;
  var field = [];
  var fieldKey = '';
  var viewW = 0;
  var viewH = 0;
  var canvas = null;
  var ctx = null;
  var compassMemo = null;
  var phoneOn = false;
  var phonePaused = false;
  var phonePermission = 'unknown';
  var phoneHeading = null;
  var phoneTarget = null;
  var phoneAbsolute = false;
  var phoneNote = '';
  var phoneWaitTimer = 0;
  var headingShown = null;
  var smoothRaf = 0;
  var smoothStamp = 0;
  var cardInView = true;
  var compassTimer = 0;
  var SMOOTH_TAU_MS = 90;
  var SENSOR_WAIT_MS = 4500;

  function tr(key) {
    if (!window.I18n) return key;
    return I18n.t.apply(I18n, arguments);
  }

  function plural(key, n) {
    if (window.I18n && I18n.plural) return I18n.plural(key, n);
    return String(n);
  }

  function lang() {
    return window.I18n ? I18n.lang : undefined;
  }

  function motionReduced() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function hash(text) {
    var h = 2166136261;
    var s = String(text || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0;
      a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* Compass: right ascension and declination, at a place and a UTC instant,
   * become azimuth, altitude and a 16-point label. Azimuth is degrees clockwise
   * from true north. The 8-point names are the dial and the horizon ticks. */
  var DIR16 = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  var DIR8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  function wrap360(deg) {
    if (!Number.isFinite(deg)) return NaN;
    var x = deg % 360;
    return x < 0 ? x + 360 : x;
  }

  /** Shortest signed turn from `center` to `azimuth`, east positive (to the right when facing center). */
  function signedDelta(azimuth, center) {
    return wrap360(azimuth - center + 180) - 180;
  }

  function displayDeg(azimuthDeg) {
    var rounded = Math.round(wrap360(azimuthDeg));
    return rounded === 360 ? 0 : rounded;
  }

  function cardinal16(azimuthDeg) {
    var az = wrap360(azimuthDeg);
    if (!Number.isFinite(az)) return null;
    return DIR16[Math.round(az / 22.5) % 16];
  }

  function cardinal8(azimuthDeg) {
    var az = wrap360(azimuthDeg);
    if (!Number.isFinite(az)) return null;
    return DIR8[Math.round(az / 45) % 8];
  }

  /**
   * Clockwise screen rotation from the expression
   * `screen.orientation.angle ?? window.orientation ?? 0`.
   * Zero is a real portrait angle, so it must not fall through.
   */
  function readScreenAngle(screenObj, windowOrientation) {
    if (screenObj && screenObj.orientation && Number.isFinite(Number(screenObj.orientation.angle))) {
      return Number(screenObj.orientation.angle);
    }
    if (Number.isFinite(Number(windowOrientation))) return Number(windowOrientation);
    return 0;
  }

  /**
   * Compass direction of the screen's look vector, degrees clockwise from north.
   * This is the W3C alpha/beta/gamma example, with atan2 so the quadrant is stable.
   * Near the zenith the horizontal part vanishes and the result flips as beta
   * crosses flat, so those poses return null and the caller keeps `360 - alpha`.
   */
  function tiltCompensatedHeading(alpha, beta, gamma) {
    if (!Number.isFinite(alpha) || !Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
    var rad = Math.PI / 180;
    var cZ = Math.cos(alpha * rad);
    var sZ = Math.sin(alpha * rad);
    var sX = Math.sin(beta * rad);
    var cY = Math.cos(gamma * rad);
    var sY = Math.sin(gamma * rad);
    var vx = -cZ * sY - sZ * sX * cY;
    var vy = -sZ * sY + cZ * sX * cY;
    if (vx * vx + vy * vy < 0.12) return null;
    return wrap360(Math.atan2(vx, vy) * 180 / Math.PI);
  }

  /**
   * Heading for one orientation event, already compensated for screen rotation.
   * iOS uses webkitCompassHeading (tilt-stable). Android prefers an absolute
   * sample and the tilt formula, and falls back to `360 - alpha`.
   */
  function headingFromEvent(event, screenAngle) {
    if (!event) return null;
    var offset = Number.isFinite(screenAngle) ? screenAngle : 0;
    if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
      return {
        heading: wrap360(event.webkitCompassHeading + offset),
        absolute: true,
        source: 'webkit'
      };
    }
    if (typeof event.alpha !== 'number' || !Number.isFinite(event.alpha)) return null;
    var beta = (typeof event.beta === 'number' && Number.isFinite(event.beta)) ? event.beta : null;
    var gamma = (typeof event.gamma === 'number' && Number.isFinite(event.gamma)) ? event.gamma : null;
    var device = null;
    if (beta != null && gamma != null) device = tiltCompensatedHeading(event.alpha, beta, gamma);
    if (device == null) device = wrap360(360 - event.alpha);
    var absolute = event.absolute === true || event.type === 'deviceorientationabsolute';
    return {
      heading: wrap360(device + offset),
      absolute: absolute,
      source: absolute ? 'absolute' : 'alpha'
    };
  }

  /** Keep an absolute fix once one has arrived; otherwise accept a relative alpha. */
  function acceptHeading(sample, absoluteSeen) {
    var seen = !!absoluteSeen;
    if (!sample || !Number.isFinite(sample.heading)) return { accept: false, absoluteSeen: seen };
    if (sample.absolute) return { accept: true, absoluteSeen: true };
    if (seen) return { accept: false, absoluteSeen: true };
    return { accept: true, absoluteSeen: false };
  }

  /** Move toward `target` along the short arc. `factor` is 0..1 of the remaining turn. */
  function smoothHeading(current, target, factor) {
    if (!Number.isFinite(target)) return Number.isFinite(current) ? wrap360(current) : NaN;
    var goal = wrap360(target);
    if (!Number.isFinite(current)) return goal;
    var t = Number(factor);
    if (!Number.isFinite(t) || t >= 1) return goal;
    if (t <= 0) return wrap360(current);
    return wrap360(current + signedDelta(goal, current) * t);
  }

  function headingReadout(deg) {
    if (!Number.isFinite(deg)) return null;
    var degrees = displayDeg(deg);
    return { cardinal: cardinal16(degrees), degrees: degrees };
  }

  /**
   * What the compass control should do. Phones without a permission gesture
   * listen while the card is on screen. iOS waits for a tap. Desktops stay quiet.
   */
  function compassControl(input) {
    var mobile = !!(input && input.mobile);
    var needsGesture = !!(input && input.needsGesture);
    var cardVisible = !!(input && input.cardVisible);
    var permission = input && input.permission ? input.permission : 'unknown';
    var userPaused = !!(input && input.userPaused);
    if (!mobile) {
      return { listen: false, button: 'hidden', prompt: false, note: '', showHeading: false };
    }
    var blocked = permission === 'denied' || permission === 'unsupported';
    var listen = cardVisible && !userPaused && !blocked && (!needsGesture || permission === 'granted');
    var button = 'hidden';
    var prompt = false;
    if (cardVisible && permission !== 'unsupported') {
      if (listen) button = 'pause';
      else {
        button = 'use';
        prompt = needsGesture && permission !== 'granted';
      }
    }
    return {
      listen: listen,
      button: button,
      prompt: prompt,
      note: permission === 'denied' ? 'denied' : (permission === 'unsupported' ? 'unsupported' : ''),
      showHeading: listen
    };
  }

  function needsCompassGesture(sensor) {
    return !!(sensor && typeof sensor.requestPermission === 'function');
  }

  /** Pause while tracking; otherwise start, or ask iOS for permission first. */
  function toggleCompass(state) {
    var tracking = !!(state && state.tracking);
    var needsGesture = !!(state && state.needsGesture);
    var permission = state && state.permission ? state.permission : 'unknown';
    if (tracking) {
      return { tracking: false, paused: true, permission: permission, request: false };
    }
    if (needsGesture && permission !== 'granted') {
      return { tracking: false, paused: false, permission: permission, request: true };
    }
    return { tracking: true, paused: false, permission: permission, request: false };
  }

  function applyCompassPermission(state, result) {
    if (result === 'granted') {
      return { tracking: true, paused: false, permission: 'granted', request: false };
    }
    return { tracking: false, paused: false, permission: 'denied', request: false };
  }

  /** Horizontal pixel shift that puts the radiant on the phone's facing azimuth. */
  function skyShiftPx(radiantAzimuth, facing, widthPx, halfDeg) {
    if (!Number.isFinite(radiantAzimuth) || !Number.isFinite(facing)) return 0;
    if (!Number.isFinite(halfDeg) || halfDeg <= 1) return 0;
    var halfPx = Math.max(0, Number(widthPx) || 0) * 0.5 - 16;
    if (halfPx <= 0) return 0;
    return signedDelta(radiantAzimuth, facing) / halfDeg * halfPx;
  }

  function dirLabel(code) {
    if (!code) return '';
    var key = 'rad_dir_' + String(code).toLowerCase();
    var text = tr(key);
    return text === key ? code : text;
  }

  /** Mean solar clock at a longitude, HH:MM. Approximate, and enough for a rise hint. */
  function clockAtLongitude(date, lon) {
    if (!(date instanceof Date) || !Number.isFinite(date.getTime()) || !Number.isFinite(lon)) return '';
    var shifted = new Date(date.getTime() + lon * 4 * 60 * 1000);
    var h = shifted.getUTCHours();
    var m = shifted.getUTCMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function nextRise(Astronomy, when, observer, raHours, decDeg) {
    var start = when.getTime();
    if (!Number.isFinite(start)) return null;
    var step = 5 * 60 * 1000;
    var prevAlt;
    try {
      prevAlt = Astronomy.Horizon(when, observer, raHours, decDeg, 'normal').altitude;
    } catch (e) {
      return null;
    }
    var prevT = start;
    var limit = start + 24 * 60 * 60 * 1000;
    for (var t = start + step; t <= limit; t += step) {
      var alt;
      try {
        alt = Astronomy.Horizon(new Date(t), observer, raHours, decDeg, 'normal').altitude;
      } catch (e2) {
        return null;
      }
      if (prevAlt < 0 && alt >= 0) {
        var frac = prevAlt === alt ? 0 : prevAlt / (prevAlt - alt);
        var ms = prevT + frac * (t - prevT);
        var hor;
        try {
          hor = Astronomy.Horizon(new Date(ms), observer, raHours, decDeg, 'normal');
        } catch (e3) {
          return null;
        }
        var az = wrap360(hor.azimuth);
        var azDeg = displayDeg(az);
        return {
          time: new Date(ms),
          azimuth: az,
          azimuthDeg: azDeg,
          cardinal: cardinal16(azDeg)
        };
      }
      prevAlt = alt;
      prevT = t;
    }
    return null;
  }

  /**
   * Azimuth, altitude and cardinal label for a radiant.
   * `up` follows the rounded altitude, so 0° counts as above the horizon.
   * When the radiant is below, `rise` is the next climb through the horizon
   * in the coming day, or null when it stays down.
   */
  function bearing(Astronomy, when, lat, lon, raHours, decDeg) {
    if (!Astronomy || !(when instanceof Date) || !Number.isFinite(when.getTime())) return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    if (!Number.isFinite(raHours) || !Number.isFinite(decDeg) || decDeg < -90 || decDeg > 90) return null;
    var observer = new Astronomy.Observer(lat, lon, 0);
    var hor;
    try {
      hor = Astronomy.Horizon(when, observer, raHours, decDeg, 'normal');
    } catch (e) {
      return null;
    }
    if (!hor || !Number.isFinite(hor.azimuth) || !Number.isFinite(hor.altitude)) return null;
    var azimuth = wrap360(hor.azimuth);
    var altitude = hor.altitude;
    var azimuthDeg = displayDeg(azimuth);
    var altitudeDeg = Math.round(altitude);
    var up = altitudeDeg >= 0;
    var rise = up ? null : nextRise(Astronomy, when, observer, raHours, decDeg);
    return {
      azimuth: azimuth,
      altitude: altitude,
      azimuthDeg: azimuthDeg,
      altitudeDeg: altitudeDeg,
      cardinal: cardinal16(azimuthDeg),
      cardinal8: cardinal8(azimuthDeg),
      up: up,
      rise: rise,
      staysDown: !up && !rise
    };
  }

  /**
   * Azimuth window along the canvas horizon, centered on the radiant.
   * `scalePxPerRad` is the chart's horizontal scale (pixels per tangent-plane radian).
   * The full width is 2 * atan(halfWidth / scale), so the ticks match the sketch.
   */
  function horizonSpan(centerAzimuthDeg, widthPx, scalePxPerRad) {
    var center = wrap360(centerAzimuthDeg);
    if (!Number.isFinite(center)) return null;
    var halfPx = Math.max(0, Number(widthPx) || 0) / 2;
    var scale = Number(scalePxPerRad);
    var halfRad = (Number.isFinite(scale) && scale > 1 && halfPx > 0)
      ? Math.atan(halfPx / scale)
      : Math.PI / 3;
    return { center: center, halfDeg: halfRad * 180 / Math.PI };
  }

  /** Cardinal and 15° ticks inside a horizon span. `u` is -1 at the left edge and +1 at the right. */
  function horizonTicks(span) {
    if (!span || !Number.isFinite(span.center) || !Number.isFinite(span.halfDeg) || span.halfDeg <= 1) return [];
    var ticks = [];
    for (var az = 0; az < 360; az += 15) {
      var delta = signedDelta(az, span.center);
      if (Math.abs(delta) > span.halfDeg - 0.01) continue;
      var major = az % 45 === 0;
      ticks.push({
        azimuth: az,
        delta: delta,
        u: delta / span.halfDeg,
        major: major,
        code: major ? DIR8[az / 45] : null,
        center: false
      });
    }
    ticks.push({ azimuth: span.center, delta: 0, u: 0, major: false, code: null, center: true });
    return ticks;
  }

  /** Short HUD lines and the one-line status, in the active language. */
  function phrases(fix, t, clockText) {
    if (!fix || typeof t !== 'function') return null;
    var dir = t('rad_dir_' + String(fix.cardinal || '').toLowerCase());
    var bearingText = t('rad_bearing', dir, fix.azimuthDeg);
    var altText = t('rad_alt', fix.altitudeDeg);
    var look;
    var status;
    if (fix.up) {
      look = t('rad_look', dir);
      status = t('rad_face', dir, fix.azimuthDeg, fix.altitudeDeg);
    } else if (fix.rise) {
      var riseDir = t('rad_dir_' + String(fix.rise.cardinal || '').toLowerCase());
      look = t('rad_look_rise', riseDir);
      status = t('rad_below_rises', riseDir, clockText || '');
    } else {
      look = t('rad_look_down');
      status = t('rad_below_stays');
    }
    return { bearing: bearingText, alt: altText, look: look, status: status, cardinal: dir };
  }

  function showers() {
    return report && report.showers ? report.showers : [];
  }

  function find(id) {
    var list = showers();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function current() {
    return find(chosen) || showers()[0] || null;
  }

  function cardShown() {
    var card = document.getElementById('card-radiant');
    return !!(card && !card.hidden && !card.classList.contains('is-layout-hidden'));
  }

  function dayLabel(iso, withYear) {
    var match = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return '';
    var date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    var opts = { day: 'numeric', month: 'short', timeZone: 'UTC' };
    if (withYear) opts.year = 'numeric';
    return new Intl.DateTimeFormat(lang(), opts).format(date);
  }

  function showerName(shower) {
    var key = 'shower_' + shower.id;
    var name = tr(key);
    return name === key ? shower.name : name;
  }

  function statusLabel(status) {
    var key = 'rad_status_' + status;
    var text = tr(key);
    return text === key ? status : text;
  }

  function moonWord(rating) {
    var key = 'rad_moon_' + rating;
    var text = tr(key);
    return text === key ? rating : text;
  }

  function whenText(shower) {
    if (shower.daysToPeak === 0) return tr('rad_peak_tonight');
    if (shower.status === 'upcoming') {
      if (shower.daysUntilActive <= 1) return tr('rad_starts_tomorrow');
      return plural('rad_starts_in', shower.daysUntilActive);
    }
    if (shower.daysToPeak === 1) return tr('rad_peak_tomorrow');
    if (shower.daysToPeak > 1) return plural('rad_peak_in', shower.daysToPeak);
    if (shower.daysRemaining <= 0) return tr('rad_ends_tonight');
    return plural('rad_peak_ago', -shower.daysToPeak);
  }

  function intervalFor(zhr) {
    var z = Math.max(1, Number(zhr) || 1);
    return Math.max(180, 2200 / Math.pow(z, 0.55));
  }

  function tangent(raDeg, decDeg, ra0, dec0) {
    var toR = Math.PI / 180;
    var a = raDeg * toR;
    var d = decDeg * toR;
    var a0 = ra0 * toR;
    var d0 = dec0 * toR;
    var cosc = Math.sin(d0) * Math.sin(d) + Math.cos(d0) * Math.cos(d) * Math.cos(a - a0);
    if (cosc <= 0.08) return null;
    return {
      x: Math.cos(d) * Math.sin(a - a0) / cosc,
      y: (Math.cos(d0) * Math.sin(d) - Math.sin(d0) * Math.cos(d) * Math.cos(a - a0)) / cosc
    };
  }

  function project(shower) {
    var centerDec = Math.max(-68, Math.min(68, Number(shower.radiantDecDeg) - 16));
    var centerRa = Number(shower.radiantRaDeg);
    var raw = [];
    (shower.guideStars || []).forEach(function (star) {
      if (!star) return;
      var t = tangent(star.raDeg, star.decDeg, centerRa, centerDec);
      if (!t) return;
      raw.push({ name: star.name, mag: Number(star.magnitude), t: t });
    });
    var radiantT = tangent(shower.radiantRaDeg, shower.radiantDecDeg, centerRa, centerDec) || { x: 0, y: 0 };
    var maxX = Math.max(0.18, Math.abs(radiantT.x));
    var maxY = Math.max(0.18, Math.abs(radiantT.y));
    raw.forEach(function (star) {
      maxX = Math.max(maxX, Math.abs(star.t.x));
      maxY = Math.max(maxY, Math.abs(star.t.y));
    });
    var scale = Math.min((viewW * 0.5 - 28) / maxX, (viewH * 0.34) / maxY);
    function place(t) {
      return { x: viewW * 0.5 + t.x * scale, y: viewH * 0.5 - t.y * scale };
    }
    return {
      radiant: place(radiantT),
      scale: scale,
      stars: raw.map(function (star) {
        var p = place(star.t);
        return { name: star.name, mag: star.mag, x: p.x, y: p.y };
      })
    };
  }

  function ensureField(shower) {
    var key = (shower ? shower.id : 'sky') + ':' + Math.round(viewW) + 'x' + Math.round(viewH);
    if (key === fieldKey) return;
    fieldKey = key;
    var rng = mulberry32(hash(shower ? shower.id : 'sky'));
    var count = Math.max(90, Math.min(380, Math.round((viewW * viewH) / 2600)));
    field = [];
    for (var i = 0; i < count; i++) {
      field.push({
        x: rng(),
        y: rng() * 0.86,
        r: rng() < 0.08 ? 1.15 : (rng() < 0.3 ? 0.8 : 0.45),
        a: 0.25 + rng() * 0.65
      });
    }
  }

  function starRadius(mag) {
    if (mag < 0.2) return 2.15;
    if (mag < 1) return 1.8;
    if (mag < 1.6) return 1.5;
    if (mag < 2.5) return 1.25;
    return 1.05;
  }

  function nightOn() {
    return typeof document !== 'undefined' && document.documentElement &&
      document.documentElement.getAttribute('data-night') === 'on';
  }

  /**
   * Sky, streaks, radiant and horizon ticks. Day keeps the deep-blue scene.
   * Night is grey only: the page filter turns that grey into dim red, so a
   * white or cyan stroke here would still glare once it is tinted.
   */
  function skyPalette(night) {
    if (night) {
      return {
        sky: ['#000000', '#080808', '#101010'],
        fieldStar: '#8a8a8a',
        star: 'rgba(168,168,168,',
        starCap: 0.75,
        meteorTail: 'rgba(170,170,170,0)',
        meteor: 'rgba(186,186,186,0.58)',
        fireball: 'rgba(200,200,200,0.68)',
        fireGlow: ['rgba(190,190,190,0.4)', 'rgba(150,150,150,0.14)', 'rgba(150,150,150,0)'],
        fireRadius: 9,
        radiant: 'rgba(208,208,208,0.7)',
        radiantCore: '#d0d0d0',
        label: '#d8d8d8',
        horizon: '#050505',
        horizonLine: 'rgba(154,154,154,0.32)',
        tick: 'rgba(154,154,154,0.42)',
        tickCenter: 'rgba(216,216,216,0.7)',
        tickLabel: 'rgba(184,184,184,0.8)'
      };
    }
    return {
      sky: ['#02030a', '#07101c', '#0b1424'],
      fieldStar: '#fff',
      star: 'rgba(255,255,255,',
      starCap: 0,
      meteorTail: 'rgba(255,255,255,0)',
      meteor: 'rgba(255,255,255,0.92)',
      fireball: 'rgba(255, 244, 220, 0.98)',
      fireGlow: ['rgba(255, 236, 200, 0.95)', 'rgba(255, 220, 160, 0.35)', 'rgba(255, 220, 160, 0)'],
      fireRadius: 16,
      radiant: 'rgba(255,255,255,0.88)',
      radiantCore: '#fff',
      label: '#f7f9fc',
      horizon: '#04060c',
      horizonLine: 'rgba(190, 202, 216, 0.28)',
      tick: 'rgba(190, 206, 220, 0.38)',
      tickCenter: 'rgba(220, 236, 248, 0.7)',
      tickLabel: 'rgba(214, 226, 236, 0.62)'
    };
  }

  function horizonY(x) {
    return viewH * 0.905
      - Math.sin(x * 0.012 + 0.5) * viewH * 0.011
      - Math.sin(x * 0.0037) * viewH * 0.018;
  }

  function drawHorizon(ticks, ink) {
    ctx.beginPath();
    ctx.moveTo(0, viewH);
    var steps = 40;
    for (var i = 0; i <= steps; i++) {
      var x = (viewW * i) / steps;
      ctx.lineTo(x, horizonY(x));
    }
    ctx.lineTo(viewW, viewH);
    ctx.closePath();
    ctx.fillStyle = ink.horizon;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, horizonY(0));
    for (var j = 1; j <= steps; j++) {
      var hx = (viewW * j) / steps;
      ctx.lineTo(hx, horizonY(hx));
    }
    ctx.strokeStyle = ink.horizonLine;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (!ticks || !ticks.length) return;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.font = '500 10px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    var lastLabel = -999;
    ticks.forEach(function (tick) {
      var x = viewW * 0.5 + tick.u * (viewW * 0.5 - 16);
      if (x < 8 || x > viewW - 8) return;
      var y = horizonY(x);
      var tall = tick.center ? 11 : (tick.major ? 7 : 4);
      ctx.strokeStyle = tick.center ? ink.tickCenter : ink.tick;
      ctx.beginPath();
      ctx.moveTo(x, y - 1);
      ctx.lineTo(x, y - tall);
      ctx.stroke();
      if (!tick.label) return;
      if (x - lastLabel < 28) return;
      lastLabel = x;
      ctx.fillStyle = ink.tickLabel;
      ctx.fillText(tick.label, x, y - tall - 2);
    });
    ctx.restore();
  }

  /** Canvas-space box of the compass pill, so star names can step out from under it. */
  function compassAvoid() {
    var box = document.getElementById('radiant-compass');
    if (!box || box.hidden || !canvas) return null;
    var frame = canvas.getBoundingClientRect();
    var rect = box.getBoundingClientRect();
    if (!frame.width || !rect.width) return null;
    return {
      left: rect.left - frame.left - 6,
      top: rect.top - frame.top - 4,
      right: rect.right - frame.left + 10,
      bottom: rect.bottom - frame.top + 6
    };
  }

  function labelHits(avoid, left, right, y, size) {
    if (!avoid) return false;
    return left < avoid.right && right > avoid.left && (y + size / 2) > avoid.top && (y - size / 2) < avoid.bottom;
  }

  function drawLabels(stars, avoid, ink) {
    var size = viewW > 720 ? 14 : 12;
    ctx.font = '500 ' + size + 'px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
    ctx.shadowBlur = 3;
    ctx.fillStyle = ink.label;
    var placed = [];
    stars.forEach(function (star) {
      var width = ctx.measureText(star.name).width;
      var rightSide = star.x + 8 + width <= viewW - 8;
      var anchor = rightSide ? star.x + 8 : star.x - 8;
      var left = rightSide ? anchor : anchor - width;
      var y = star.y;
      if (labelHits(avoid, left, left + width, y, size)) y = avoid.bottom + size * 0.65;
      var guard = 0;
      while (guard < 8 && (labelHits(avoid, left, left + width, y, size) || placed.some(function (p) {
        return Math.abs(p.y - y) < size && left < p.right && left + width > p.left;
      }))) {
        y += size;
        guard++;
      }
      placed.push({ y: y, left: left, right: left + width });
      ctx.textAlign = rightSide ? 'left' : 'right';
      ctx.fillText(star.name, anchor, y);
    });
    ctx.shadowBlur = 0;
  }

  function drawMeteors(origin, ink) {
    meteors.forEach(function (m) {
      var x2 = origin.x + Math.cos(m.ang) * m.dist;
      var y2 = origin.y + Math.sin(m.ang) * m.dist;
      var x1 = origin.x + Math.cos(m.ang) * (m.dist - m.len);
      var y1 = origin.y + Math.sin(m.ang) * (m.dist - m.len);
      var grad = ctx.createLinearGradient(x1, y1, x2, y2);
      grad.addColorStop(0, ink.meteorTail);
      grad.addColorStop(1, m.fireball ? ink.fireball : ink.meteor);
      ctx.strokeStyle = grad;
      ctx.lineWidth = m.fireball ? 2.2 : 1.15;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (m.fireball) {
        var glow = ctx.createRadialGradient(x2, y2, 0, x2, y2, ink.fireRadius);
        glow.addColorStop(0, ink.fireGlow[0]);
        glow.addColorStop(0.45, ink.fireGlow[1]);
        glow.addColorStop(1, ink.fireGlow[2]);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x2, y2, ink.fireRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  function draw() {
    if (!ctx || viewW < 2 || viewH < 2) return;
    var shower = current();
    var ink = skyPalette(nightOn());
    var sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, ink.sky[0]);
    sky.addColorStop(0.62, ink.sky[1]);
    sky.addColorStop(1, ink.sky[2]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);

    ensureField(shower);
    field.forEach(function (star) {
      ctx.globalAlpha = star.a;
      ctx.fillStyle = ink.fieldStar;
      ctx.beginPath();
      ctx.arc(star.x * viewW, star.y * viewH, star.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    if (!shower) {
      drawHorizon(null, ink);
      return;
    }
    var plot = project(shower);
    var fix = compassFor(shower);
    var face = facingNow();
    var centerAz = face != null && fix ? face : (fix ? fix.azimuth : null);
    var span = fix && plot.scale && centerAz != null ? horizonSpan(centerAz, viewW, plot.scale) : null;
    var shift = fix && face != null && span ? skyShiftPx(fix.azimuth, face, viewW, span.halfDeg) : 0;
    var ticks = span ? horizonTicks(span).map(function (tick) {
      return {
        u: tick.u,
        major: tick.major,
        center: tick.center,
        label: tick.code ? dirLabel(tick.code) : ''
      };
    }) : null;
    var origin = { x: plot.radiant.x + shift, y: plot.radiant.y };
    var stars = plot.stars.map(function (star) {
      return { name: star.name, mag: star.mag, x: star.x + shift, y: star.y };
    });
    drawMeteors(origin, ink);
    stars.forEach(function (star) {
      var alpha = star.mag < 1.4 ? 1 : star.mag < 2.4 ? 0.92 : 0.78;
      if (ink.starCap) alpha = Math.min(alpha, ink.starCap);
      ctx.fillStyle = ink.star + alpha + ')';
      ctx.beginPath();
      ctx.arc(star.x, star.y, starRadius(star.mag), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.strokeStyle = ink.radiant;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, 6.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = ink.radiantCore;
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, 1.5, 0, Math.PI * 2);
    ctx.fill();
    drawLabels(stars, compassAvoid(), ink);
    drawHorizon(ticks, ink);
  }

  function spawn(shower) {
    var fast = Math.max(0, Math.min(1, (Number(shower.velocityKmS) || 30) / 70));
    var fireball = Math.random() < (shower.zhr >= 40 ? 0.09 : 0.045);
    var ang = Math.random() < 0.22
      ? Math.random() * Math.PI * 2
      : (0.08 + Math.random() * 0.84) * Math.PI;
    return {
      ang: ang,
      dist: 8 + Math.random() * 20,
      len: (fireball ? 76 : 40) + (1 - fast) * 28,
      speed: (0.1 + fast * 0.2) * (fireball ? 0.8 : 1),
      fireball: fireball
    };
  }

  function step(dt) {
    var shower = current();
    if (!shower) return;
    spawnAcc += dt;
    var every = intervalFor(shower.zhr);
    var guard = 0;
    while (spawnAcc >= every && meteors.length < 16 && guard < 4) {
      spawnAcc -= every;
      meteors.push(spawn(shower));
      guard++;
    }
    var limit = Math.hypot(viewW, viewH) + 40;
    for (var i = meteors.length - 1; i >= 0; i--) {
      meteors[i].dist += meteors[i].speed * dt;
      if (meteors[i].dist - meteors[i].len > limit) meteors.splice(i, 1);
    }
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function pump() {
    if (raf || paused || !cardShown() || !current()) return;
    var last = performance.now();
    function frame(now) {
      var dt = Math.min(50, now - last);
      last = now;
      if (paused || !cardShown()) {
        raf = 0;
        settleHeading(dt);
        draw();
        if (phoneOn) kickSmooth();
        return;
      }
      settleHeading(dt);
      step(dt);
      draw();
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
  }

  function fit() {
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = Math.max(0, rect.width);
    viewH = Math.max(0, rect.height);
    var w = Math.max(2, Math.round(viewW * dpr));
    var h = Math.max(2, Math.round(viewH * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    fieldKey = '';
  }

  function paintMotion() {
    var btn = document.getElementById('radiant-motion');
    if (!btn) return;
    btn.textContent = tr(paused ? 'rad_play' : 'rad_pause');
    btn.setAttribute('aria-pressed', paused ? 'false' : 'true');
  }

  function setText(id, text) {
    var node = document.getElementById(id);
    if (!node) return;
    node.textContent = text || '';
    node.hidden = !text;
  }

  function setMoon(id, key, shower, percent, rating) {
    var node = document.getElementById(id);
    if (!node) return;
    node.textContent = tr(key, percent, moonWord(rating));
    node.hidden = false;
    node.setAttribute('data-rating', rating || '');
  }

  function readLocation() {
    if (root.OrbitlyLocation && typeof root.OrbitlyLocation.get === 'function') return root.OrbitlyLocation.get();
    return null;
  }

  function compassFor(shower) {
    var loc = readLocation();
    if (!shower || !loc || !root.Astronomy) return null;
    var ra = Number(shower.radiantRaHours);
    var dec = Number(shower.radiantDecDeg);
    if (!Number.isFinite(ra) || !Number.isFinite(dec)) return null;
    var minute = Math.floor(Date.now() / 60000);
    var key = [shower.id, loc.lat, loc.lon, minute, ra, dec].join('|');
    if (compassMemo && compassMemo.key === key) return compassMemo.fix;
    var fix = bearing(root.Astronomy, new Date(), loc.lat, loc.lon, ra, dec);
    compassMemo = { key: key, fix: fix };
    return fix;
  }

  function phoneHardware() {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var touch = navigator.maxTouchPoints > 0;
    // iOS exposes requestPermission on phones and iPads. Desktop Chrome does too,
    // so a touch point or a coarse pointer is what marks a device that can face a heading.
    var ios = typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function';
    if (ios) return !!(touch || coarse);
    return !!(coarse && touch);
  }

  function compassCardVisible() {
    return cardShown() && cardInView;
  }

  function currentControl() {
    if (phoneHardware() && typeof DeviceOrientationEvent === 'undefined') phonePermission = 'unsupported';
    return compassControl({
      mobile: phoneHardware(),
      needsGesture: needsCompassGesture(typeof DeviceOrientationEvent !== 'undefined' ? DeviceOrientationEvent : null),
      cardVisible: compassCardVisible(),
      permission: phonePermission,
      userPaused: phonePaused
    });
  }

  function facingNow() {
    if (!phoneOn || phoneHeading == null || !Number.isFinite(phoneHeading)) return null;
    return wrap360(phoneHeading);
  }

  function svgEl(name, attrs) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', name);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) { node.setAttribute(key, attrs[key]); });
    }
    return node;
  }

  function ensureBearingLine() {
    if (document.getElementById('radiant-bearing')) return;
    var detail = document.getElementById('radiant-detail');
    if (!detail) return;
    var line = document.createElement('p');
    line.id = 'radiant-bearing';
    line.className = 'radiant-line radiant-bearing';
    line.hidden = true;
    var after = document.getElementById('radiant-constellation');
    if (after && after.parentNode === detail) detail.insertBefore(line, after.nextSibling);
    else detail.insertBefore(line, detail.firstChild);
    var note = document.createElement('p');
    note.id = 'radiant-compass-noloc';
    note.className = 'radiant-note';
    note.hidden = true;
    detail.insertBefore(note, line.nextSibling);
  }

  function ensureCompass() {
    var frame = canvas && canvas.parentNode;
    if (!frame || document.getElementById('radiant-compass')) return;
    var box = document.createElement('div');
    box.id = 'radiant-compass';
    box.className = 'radiant-compass';
    box.hidden = true;

    var dial = svgEl('svg', {
      class: 'radiant-compass-dial',
      viewBox: '0 0 120 120',
      'aria-hidden': 'true'
    });
    dial.appendChild(svgEl('circle', { cx: '60', cy: '60', r: '54', class: 'radiant-compass-ring' }));
    var rose = svgEl('g', { id: 'radiant-compass-rose' });
    DIR8.forEach(function (code, i) {
      var ang = i * Math.PI / 4;
      var c = Math.sin(ang);
      var s = -Math.cos(ang);
      var mark = svgEl('line', {
        x1: String(60 + c * 46),
        y1: String(60 + s * 46),
        x2: String(60 + c * 52),
        y2: String(60 + s * 52),
        class: 'radiant-compass-mark' + (code === 'N' ? ' is-n' : '')
      });
      rose.appendChild(mark);
      var text = svgEl('text', {
        x: String(60 + c * 36),
        y: String(60 + s * 36),
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        class: 'radiant-compass-tick' + (code === 'N' ? ' is-n' : ''),
        'data-dir': code
      });
      text.textContent = code;
      rose.appendChild(text);
    });
    dial.appendChild(rose);
    var needle = svgEl('g', { id: 'radiant-compass-needle' });
    needle.appendChild(svgEl('polygon', {
      points: '60,16 67,64 60,56 53,64',
      class: 'radiant-compass-needle'
    }));
    needle.appendChild(svgEl('circle', { cx: '60', cy: '64', r: '2.2', class: 'radiant-compass-hub' }));
    dial.appendChild(needle);
    box.appendChild(dial);

    var copy = document.createElement('div');
    copy.className = 'radiant-compass-copy';
    var readout = document.createElement('div');
    readout.className = 'radiant-compass-readout';
    readout.setAttribute('aria-hidden', 'true');
    ['bearing', 'alt', 'look'].forEach(function (part) {
      var p = document.createElement('p');
      p.id = 'radiant-compass-' + part;
      p.className = 'radiant-compass-' + part;
      readout.appendChild(p);
    });
    copy.appendChild(readout);

    var head = document.createElement('p');
    head.id = 'radiant-compass-head';
    head.className = 'radiant-compass-head';
    head.hidden = true;
    var dot = document.createElement('span');
    dot.className = 'radiant-compass-dot';
    dot.setAttribute('aria-hidden', 'true');
    var headText = document.createElement('span');
    headText.id = 'radiant-compass-head-text';
    head.appendChild(dot);
    head.appendChild(headText);
    copy.appendChild(head);

    var phone = document.createElement('button');
    phone.type = 'button';
    phone.id = 'radiant-compass-phone';
    phone.className = 'radiant-compass-phone';
    phone.hidden = true;
    phone.setAttribute('aria-pressed', 'false');
    phone.addEventListener('click', onPhoneClick);
    copy.appendChild(phone);

    var sensor = document.createElement('p');
    sensor.id = 'radiant-compass-sensor';
    sensor.className = 'radiant-compass-sensor';
    sensor.hidden = true;
    copy.appendChild(sensor);
    box.appendChild(copy);

    var motion = document.getElementById('radiant-motion');
    if (motion && motion.parentNode === frame) frame.insertBefore(box, motion);
    else frame.appendChild(box);
  }

  function setRotate(node, deg) {
    if (!node || !Number.isFinite(deg)) return;
    node.setAttribute('transform', 'rotate(' + deg.toFixed(2) + ' 60 60)');
  }

  function paintPhoneChrome() {
    var btn = document.getElementById('radiant-compass-phone');
    var sensor = document.getElementById('radiant-compass-sensor');
    var box = document.getElementById('radiant-compass');
    var ctl = currentControl();
    if (phoneOn) ctl = { listen: true, button: 'pause', prompt: false, note: ctl.note, showHeading: true };
    if (btn) {
      var show = ctl.button !== 'hidden';
      btn.hidden = !show;
      btn.classList.toggle('is-prompt', !!(show && ctl.prompt));
      btn.setAttribute('aria-pressed', phoneOn ? 'true' : 'false');
      if (ctl.button === 'pause') {
        btn.textContent = tr('rad_compass_pause');
        btn.setAttribute('aria-label', tr('rad_compass_pause_aria'));
      } else if (ctl.button === 'use') {
        btn.textContent = tr('rad_compass_use');
        btn.setAttribute('aria-label', tr('rad_compass_use_aria'));
      }
    }
    if (box) box.classList.toggle('is-prompt', !!(ctl.prompt && ctl.button === 'use'));
    if (sensor) {
      var note = phoneNote || ctl.note;
      var noteKey = note === 'denied' ? 'rad_compass_denied' : (note === 'unsupported' ? 'rad_compass_unsupported' : '');
      sensor.hidden = !noteKey;
      sensor.textContent = noteKey ? tr(noteKey) : '';
    }
    paintFacing();
  }

  function paintFacing() {
    var box = document.getElementById('radiant-compass');
    var shower = current();
    var fix = shower ? compassFor(shower) : null;
    var face = facingNow();
    var head = document.getElementById('radiant-compass-head');
    var headText = document.getElementById('radiant-compass-head-text');
    if (head && headText) {
      if (!phoneOn) {
        head.hidden = true;
        headText.textContent = '';
        headingShown = null;
      } else if (face == null) {
        if (headingShown !== 'wait') {
          headingShown = 'wait';
          headText.textContent = tr('rad_compass_tracking');
        }
        head.hidden = false;
      } else {
        var readout = headingReadout(face);
        if (readout && readout.degrees !== headingShown) {
          headingShown = readout.degrees;
          headText.textContent = tr('rad_compass_heading', dirLabel(readout.cardinal), readout.degrees);
        }
        head.hidden = false;
      }
    }
    if (box) box.classList.toggle('is-tracking', !!phoneOn);
    if (!fix) return;
    var dial = face == null ? 0 : face;
    setRotate(document.getElementById('radiant-compass-rose'), -dial);
    setRotate(document.getElementById('radiant-compass-needle'), fix.azimuth - dial);
  }

  function paintCompass() {
    ensureBearingLine();
    ensureCompass();
    var box = document.getElementById('radiant-compass');
    var line = document.getElementById('radiant-bearing');
    var note = document.getElementById('radiant-compass-noloc');
    var shower = current();
    var fix = shower ? compassFor(shower) : null;
    paintPhoneChrome();
    if (!shower || !fix) {
      if (box) box.hidden = true;
      if (line) {
        line.hidden = true;
        line.textContent = '';
      }
      if (note) {
        var showNote = !!(shower && !readLocation());
        note.hidden = !showNote;
        note.textContent = showNote ? tr('rad_compass_noloc') : '';
      }
      return;
    }
    var loc = readLocation();
    var clock = fix.rise ? clockAtLongitude(fix.rise.time, loc ? loc.lon : NaN) : '';
    var copy = phrases(fix, tr, clock);
    if (note) note.hidden = true;
    if (line && copy) {
      line.hidden = false;
      line.textContent = copy.status;
      line.setAttribute('data-up', fix.up ? 'true' : 'false');
    }
    if (!box || !copy) return;
    box.hidden = false;
    box.setAttribute('data-up', fix.up ? 'true' : 'false');
    var bearingNode = document.getElementById('radiant-compass-bearing');
    var altNode = document.getElementById('radiant-compass-alt');
    var lookNode = document.getElementById('radiant-compass-look');
    if (bearingNode) bearingNode.textContent = copy.bearing;
    if (altNode) altNode.textContent = copy.alt;
    if (lookNode) lookNode.textContent = copy.look;
    document.querySelectorAll('.radiant-compass-tick').forEach(function (node) {
      node.textContent = dirLabel(node.getAttribute('data-dir'));
    });
    paintFacing();
  }

  function settleHeading(dt) {
    if (!phoneOn || phoneTarget == null || !Number.isFinite(phoneTarget)) return false;
    var factor = motionReduced() ? 1 : (1 - Math.exp(-(Number(dt) > 0 ? Number(dt) : 16) / SMOOTH_TAU_MS));
    var next = smoothHeading(phoneHeading, phoneTarget, factor);
    var changed = phoneHeading == null || Math.abs(signedDelta(next, phoneHeading)) >= 0.03;
    phoneHeading = next;
    if (changed) paintFacing();
    return Math.abs(signedDelta(phoneTarget, phoneHeading)) > 0.2;
  }

  function kickSmooth() {
    if (smoothRaf || raf || typeof requestAnimationFrame !== 'function') return;
    smoothStamp = 0;
    function tick(now) {
      if (!phoneOn) {
        smoothRaf = 0;
        return;
      }
      var dt = smoothStamp ? Math.min(50, now - smoothStamp) : 16;
      smoothStamp = now;
      var pending = settleHeading(dt);
      draw();
      if (pending && phoneOn) smoothRaf = requestAnimationFrame(tick);
      else smoothRaf = 0;
    }
    smoothRaf = requestAnimationFrame(tick);
  }

  function onPhoneOrient(event) {
    if (!phoneOn || !event) return;
    var sample = headingFromEvent(event, readScreenAngle(
      typeof screen !== 'undefined' ? screen : null,
      typeof window !== 'undefined' ? window.orientation : undefined
    ));
    var gate = acceptHeading(sample, phoneAbsolute);
    phoneAbsolute = gate.absoluteSeen;
    if (!gate.accept) return;
    if (phoneWaitTimer) {
      clearTimeout(phoneWaitTimer);
      phoneWaitTimer = 0;
    }
    if (phoneNote === 'unsupported') phoneNote = '';
    phoneTarget = sample.heading;
    if (phoneHeading == null) {
      phoneHeading = sample.heading;
      paintFacing();
      draw();
    }
    if (!raf) kickSmooth();
  }

  function startPhone() {
    if (typeof window === 'undefined' || phonePermission === 'denied' || phonePermission === 'unsupported') return;
    phonePaused = false;
    if (!phoneOn) {
      phoneOn = true;
      phoneAbsolute = false;
      phoneTarget = null;
      phoneHeading = null;
      headingShown = null;
      window.addEventListener('deviceorientationabsolute', onPhoneOrient, true);
      window.addEventListener('deviceorientation', onPhoneOrient, true);
      if (phoneWaitTimer) clearTimeout(phoneWaitTimer);
      phoneWaitTimer = window.setTimeout(function () {
        phoneWaitTimer = 0;
        if (phoneOn && phoneHeading == null && phoneTarget == null) {
          phoneNote = 'unsupported';
          paintPhoneChrome();
        }
      }, SENSOR_WAIT_MS);
    }
    paintPhoneChrome();
    paintCompass();
  }

  function stopPhone() {
    phoneOn = false;
    phoneHeading = null;
    phoneTarget = null;
    phoneAbsolute = false;
    headingShown = null;
    if (phoneWaitTimer) {
      clearTimeout(phoneWaitTimer);
      phoneWaitTimer = 0;
    }
    if (smoothRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(smoothRaf);
    smoothRaf = 0;
    if (typeof window !== 'undefined') {
      window.removeEventListener('deviceorientationabsolute', onPhoneOrient, true);
      window.removeEventListener('deviceorientation', onPhoneOrient, true);
    }
    paintPhoneChrome();
    paintCompass();
    draw();
  }

  function syncPhone() {
    var ctl = currentControl();
    if (ctl.listen) startPhone();
    else if (phoneOn) stopPhone();
    else paintPhoneChrome();
  }

  function onPhoneClick() {
    var sensor = window.DeviceOrientationEvent;
    var next = toggleCompass({
      tracking: phoneOn,
      needsGesture: needsCompassGesture(sensor),
      permission: phonePermission
    });
    if (next.request && sensor) {
      phonePaused = false;
      sensor.requestPermission().then(function (state) {
        var applied = applyCompassPermission({ permission: phonePermission }, state);
        phonePermission = applied.permission;
        phonePaused = applied.paused;
        phoneNote = applied.tracking ? '' : 'denied';
        if (applied.tracking) startPhone();
        else {
          if (phoneOn) stopPhone();
          else paintPhoneChrome();
        }
      }).catch(function () {
        var applied = applyCompassPermission({ permission: phonePermission }, 'denied');
        phonePermission = applied.permission;
        phoneNote = 'denied';
        paintPhoneChrome();
      });
      return;
    }
    phonePaused = next.paused;
    phoneNote = '';
    if (next.tracking) startPhone();
    else stopPhone();
  }

  function renderList(shower) {
    var list = document.getElementById('radiant-list');
    if (!list) return;
    var restoreFocus = list.contains(document.activeElement);
    var scroll = list.scrollTop;
    list.textContent = '';
    showers().forEach(function (item) {
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'radiant-pick' + (item.id === shower.id ? ' is-selected' : '');
      btn.setAttribute('aria-pressed', item.id === shower.id ? 'true' : 'false');
      var name = document.createElement('span');
      name.className = 'radiant-pick-name';
      name.textContent = showerName(item);
      var when = document.createElement('span');
      when.className = 'radiant-pick-when';
      when.textContent = statusLabel(item.status);
      btn.appendChild(name);
      btn.appendChild(when);
      btn.addEventListener('click', function () { select(item.id); });
      li.appendChild(btn);
      list.appendChild(li);
    });
    list.scrollTop = scroll;
    if (restoreFocus) {
      var selected = list.querySelector('.is-selected');
      if (selected) selected.focus();
    }
  }

  function render() {
    var shower = current();
    var detail = document.getElementById('radiant-detail');
    var empty = document.getElementById('radiant-empty');
    if (canvas) {
      var label = shower ? tr('rad_canvas_named', showerName(shower)) : tr('rad_canvas');
      canvas.setAttribute('aria-label', label);
    }
    if (!shower) {
      if (detail) detail.hidden = true;
      if (empty) empty.hidden = report ? true : empty.hidden;
      paintCompass();
      draw();
      return;
    }
    if (detail) detail.hidden = false;
    if (empty) empty.hidden = true;
    var name = document.getElementById('radiant-name');
    if (name) name.textContent = showerName(shower);
    var status = document.getElementById('radiant-status');
    if (status) {
      status.textContent = statusLabel(shower.status);
      status.setAttribute('data-status', shower.status || '');
    }
    setText('radiant-when', whenText(shower));
    setText('radiant-peak', tr('rad_peak', dayLabel(shower.peakDate, true)));
    setText('radiant-window', tr('rad_window', dayLabel(shower.activeStart, false), dayLabel(shower.activeEnd, false)));
    var constellation = tr('const_' + shower.constellation);
    setText('radiant-constellation', tr('meteor_radiant', constellation));
    setText('radiant-facts', tr('rad_facts', shower.zhr, shower.velocityKmS));
    setText('radiant-parent', tr('rad_parent', shower.parentBody));
    setMoon('radiant-moon', 'rad_moon_today', shower, shower.moonIlluminationPercent, shower.moonRating);
    setMoon('radiant-peak-moon', 'rad_moon_peak', shower, shower.peakMoonIlluminationPercent, shower.peakMoonRating);
    var hintKey = 'meteor_view_' + shower.viewingHint;
    var hint = tr(hintKey);
    setText('radiant-tip', hint === hintKey ? '' : hint);
    renderList(shower);
    paintMotion();
    paintCompass();
    draw();
  }

  function select(id) {
    if (!find(id) || chosen === id) return;
    chosen = id;
    meteors = [];
    spawnAcc = 0;
    fieldKey = '';
    render();
    pump();
  }

  function showEmpty() {
    var detail = document.getElementById('radiant-detail');
    var empty = document.getElementById('radiant-empty');
    if (detail) detail.hidden = true;
    if (empty) empty.hidden = false;
    paintCompass();
    draw();
  }

  function onData(body) {
    var data = body && body.data;
    if (!data || !data.showers || !data.showers.length) {
      if (!report) showEmpty();
      return;
    }
    report = data;
    if (!find(chosen)) chosen = data.highlightId;
    render();
    pump();
  }

  function onError() {
    if (!report) showEmpty();
  }

  function bind() {
    canvas = document.getElementById('radiant-sky');
    if (!canvas || !canvas.getContext) return;
    ctx = canvas.getContext('2d');
    paused = motionReduced();
    paintMotion();
    var motion = document.getElementById('radiant-motion');
    if (motion) {
      motion.addEventListener('click', function () {
        userSet = true;
        paused = !paused;
        paintMotion();
        if (paused) {
          stop();
          draw();
        } else {
          pump();
        }
      });
    }
    var query = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (query && query.addEventListener) {
      query.addEventListener('change', function () {
        if (userSet) return;
        paused = query.matches;
        paintMotion();
        if (paused) {
          stop();
          draw();
        } else {
          pump();
        }
      });
    }
    if (window.ResizeObserver) {
      var frame = canvas.parentNode;
      if (frame) new ResizeObserver(function () { fit(); draw(); }).observe(frame);
    } else {
      window.addEventListener('resize', function () { fit(); draw(); });
    }
    document.addEventListener('orbitly:card-layout', function () {
      fit();
      draw();
      pump();
      syncPhone();
    });
    document.addEventListener('orbitly:translated', function () {
      paintMotion();
      render();
    });
    document.addEventListener('orbitly:night', function () {
      draw();
      paintPhoneChrome();
    });
    window.addEventListener('orbitly:location-changed', function () {
      compassMemo = null;
      paintCompass();
      draw();
    });
    ensureBearingLine();
    ensureCompass();
    var card = document.getElementById('card-radiant');
    if (card && window.IntersectionObserver) {
      new IntersectionObserver(function (entries) {
        var entry = entries && entries[0];
        cardInView = !!(entry && entry.isIntersecting);
        syncPhone();
      }, { threshold: 0.2 }).observe(card);
    }
    syncPhone();
    if (!compassTimer) {
      compassTimer = window.setInterval(function () {
        if (!cardShown()) return;
        compassMemo = null;
        paintCompass();
        draw();
      }, 60000);
    }
    fit();
    draw();
    if (window.OrbitlyFeeds) {
      OrbitlyFeeds.poll(URL, { intervalMs: POLL_MS, onData: onData, onError: onError });
    } else {
      fetch(URL, { headers: { 'Accept': 'application/json' } })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then(onData)
        .catch(onError);
    }
  }

  var api = {
    wrap360: wrap360,
    signedDelta: signedDelta,
    cardinal16: cardinal16,
    cardinal8: cardinal8,
    bearing: bearing,
    horizonSpan: horizonSpan,
    horizonTicks: horizonTicks,
    clockAtLongitude: clockAtLongitude,
    phrases: phrases,
    skyPalette: skyPalette,
    readScreenAngle: readScreenAngle,
    tiltCompensatedHeading: tiltCompensatedHeading,
    headingFromEvent: headingFromEvent,
    acceptHeading: acceptHeading,
    smoothHeading: smoothHeading,
    headingReadout: headingReadout,
    compassControl: compassControl,
    needsCompassGesture: needsCompassGesture,
    toggleCompass: toggleCompass,
    applyCompassPermission: applyCompassPermission,
    skyShiftPx: skyShiftPx
  };

  root.OrbitlyRadiantCompass = api;
  if (typeof module === 'object' && module.exports && typeof document === 'undefined') module.exports = api;

  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
